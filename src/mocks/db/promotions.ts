import type { ListingDetail } from '@/lib/api/types/records'
import type {
  AdminPromotion,
  EndPromotionBody,
  PromotionSummary,
  PromotionWaitingReason,
} from '@/lib/api/types/promotions'
import { REVIEW_COPY, SELLER_MESSAGE_MAX } from '@/lib/copy/review'
import { auditDb } from '@/mocks/db/audit'
import { listingModeration, recordsDb } from '@/mocks/db/records'
import { store } from '@/mocks/db/store'
import { REASON_CODES } from '@/mocks/fixtures/reason-codes'
import type { StoredPromotion } from '@/mocks/fixtures/promotions-seed'
import type { ListingRec } from '@/mocks/records-seed'

/**
 * Promotions, staff side (design 2026-12-16 §5.8, §6). Each promotion's state follows its listing on every read:
 * paid time counts down only while the listing is ACTIVE and not hidden. The countdown never changes a listing's
 * `version`; only writes do (§6.9).
 */

const CHECKOUT_LIFETIME_MS = 60 * 60_000
const FINISHED = new Set(['CLOSED', 'COMPLETED', 'REMOVED'])

type Actor = { staffId: string; displayName: string }
export type EndOutcome =
  { ok: ListingDetail } | { failure: 'not_found' | 'conflict' } | { invalid: Record<string, string> }

const promotions = () => store().promotions
const listingOf = (id: string) => store().records.listings.find((l) => l.id === id)
const iso = (ms: number) => new Date(ms).toISOString()

function end(p: StoredPromotion, reason: NonNullable<AdminPromotion['endedReason']>, at: number) {
  p.status = 'ended'
  p.endedReason = reason
  p.endedAt = iso(at)
  p.endsAt = null
  p.waitingBecause = null
}

function waitingReason(l: ListingRec, hidden: boolean): PromotionWaitingReason | null {
  if (hidden) return 'hidden'
  if (l.status === 'PENDING_REVIEW') return 'under_review'
  if (l.status === 'DRAFT') return 'changes_needed'
  if (l.status === 'RESERVED') return 'reserved'
  return null
}

/** Moves one promotion forward to `at` */
function tick(p: StoredPromotion, at: number) {
  if (p.status === 'ended') return
  // Time only moves forward: a read after a test moved the clock on must not give the time back
  const elapsedMs = Math.max(0, at - p.lastTickAt)
  at = Math.max(at, p.lastTickAt)
  const l = listingOf(p.listingId)
  if (p.status === 'awaiting_payment') {
    if (at - Date.parse(p.createdAt) > CHECKOUT_LIFETIME_MS)
      end(p, 'checkout_lapsed', Date.parse(p.createdAt) + CHECKOUT_LIFETIME_MS)
    p.lastTickAt = at
    return
  }
  if (p.status === 'running') {
    p.remainingSeconds -= elapsedMs / 1000
    if (p.remainingSeconds <= 0) {
      const ranOut = at + p.remainingSeconds * 1000
      p.remainingSeconds = 0
      end(p, 'days_used', ranOut)
      p.lastTickAt = at
      return
    }
  }
  p.lastTickAt = at
  const moderation = l ? listingModeration(l) : 'removed'
  if (!l || moderation === 'removed' || FINISHED.has(l.status)) {
    end(
      p,
      l?.status === 'CLOSED' ? 'listing_closed' : l?.status === 'COMPLETED' ? 'listing_completed' : 'listing_removed',
      at,
    )
    return
  }
  if (l.status === 'ACTIVE' && moderation === 'clear') {
    p.status = 'running'
    p.waitingBecause = null
    p.startedAt ??= iso(at)
    p.endsAt = iso(at + p.remainingSeconds * 1000)
    return
  }
  p.status = 'waiting'
  p.waitingBecause = waitingReason(l, moderation === 'hidden')
  p.endsAt = null
}

const publicShape = ({ lastTickAt: _tick, ...p }: StoredPromotion): AdminPromotion => ({
  ...p,
  remainingSeconds: Math.round(p.remainingSeconds),
})

const forListing = (listingId: string) =>
  promotions()
    .filter((p) => p.listingId === listingId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

const promotionReason = (code: string | undefined) =>
  REASON_CODES.find((c) => c.code === code && c.kind === 'promotion' && c.appliesTo.includes('listing'))

export const promotionsDb = {
  /** Brings every promotion up to `now` */
  sync(now = Date.now()) {
    for (const p of promotions()) tick(p, now)
  },

  current(listingId: string): AdminPromotion | null {
    const p = forListing(listingId).find((x) => x.status !== 'ended')
    return p ? publicShape(p) : null
  },

  history(listingId: string): AdminPromotion[] {
    return forListing(listingId)
      .filter((p) => p.status === 'ended')
      .sort((a, b) => (b.endedAt ?? '').localeCompare(a.endedAt ?? ''))
      .map(publicShape)
  },

  latest(listingId: string): AdminPromotion | null {
    const current = promotionsDb.current(listingId)
    return current ?? promotionsDb.history(listingId)[0] ?? null
  },

  summary(listingId: string): PromotionSummary | null {
    const p = promotionsDb.latest(listingId)
    return p
      ? {
          id: p.id,
          status: p.status,
          waitingBecause: p.waitingBecause,
          remainingSeconds: p.remainingSeconds,
          endsAt: p.endsAt,
        }
      : null
  },

  /** Exact match on any provider or checkout reference of the listing's promotions, ignoring case */
  matchesReference(listingId: string, q: string): boolean {
    const wanted = q.trim().toLowerCase()
    if (!wanted) return false
    return forListing(listingId).some(
      (p) => p.checkoutReference.toLowerCase() === wanted || p.providerReference?.toLowerCase() === wanted,
    )
  },

  /** Hide and Remove close an open checkout, so nobody pays for a listing that can't run (design §6.4a) */
  onModeration(listingId: string, _action: 'hide' | 'remove', now = Date.now()) {
    for (const p of promotions()) {
      if (p.listingId === listingId && p.status === 'awaiting_payment') end(p, 'checkout_cancelled', now)
    }
  },

  end(listingId: string, body: Partial<EndPromotionBody>, actor: Actor, key: string | null): EndOutcome {
    promotionsDb.sync()
    const l = listingOf(listingId)
    if (!l) return { failure: 'not_found' }
    const fields: Record<string, string> = {}
    const message = (body.sellerMessage ?? '').trim()
    const reason = promotionReason(body.reasonCode)
    if (!reason) fields.reasonCode = REVIEW_COPY.reasonRequired
    if (message.length > SELLER_MESSAGE_MAX) fields.sellerMessage = REVIEW_COPY.messageTooLong
    else if (body.reasonCode === 'PROMO_OTHER' && !message) fields.sellerMessage = REVIEW_COPY.messageRequired
    if (Object.keys(fields).length > 0) return { invalid: fields }

    const p = promotions().find((x) => x.id === body.promotionId && x.listingId === listingId)
    if (!p || (p.status !== 'running' && p.status !== 'waiting') || body.expectedVersion !== l.version) {
      return { failure: 'conflict' }
    }
    const now = Date.now()
    end(p, 'ended_by_staff', now)
    p.endedBy = {
      name: actor.displayName,
      reasonCode: reason!.code,
      reasonLabel: reason!.label,
      sellerMessage: message || null,
      note: body.note?.trim() || null,
    }
    l.version += 1
    auditDb.append({
      entry: {
        actor: actor.displayName,
        action: 'end_promotion',
        target: { type: 'listing', id: l.id, label: l.title },
        reasonCode: reason!.code,
        note: p.endedBy.note,
        before: { promotion: 'running' },
        after: { promotion: 'ended' },
        caseId: null,
        transactionId: null,
      },
      actorId: actor.staffId,
      caseId: null,
      transactionId: null,
      idempotencyKey: key,
    })
    return { ok: recordsDb.detail('listings', l.id)! }
  },

  /** Tests: one promotion's state, set directly */
  set(listingId: string, patch: Partial<StoredPromotion>) {
    const p = forListing(listingId).find((x) => x.status !== 'ended') ?? forListing(listingId)[0]
    if (p) Object.assign(p, patch)
  },
}
