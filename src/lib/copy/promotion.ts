import type {
  AdminPromotion,
  PromotionEndedReason,
  PromotionSummary,
  PromotionWaitingReason,
} from '@/lib/api/types/promotions'
import { formatNaira } from '@/lib/money/money'
import { formatWAT, timeAgo } from '@/lib/time/time'

/**
 * Promotion wording (design 2026-12-16 §5). The console shows payment state and never claims it: "Paid, provider
 * reference …", nothing stronger, and no refund except to say it can't give one.
 */

const MINUTE = 60
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** `"6 days 4 h"`, `"1 day 3 h"`, `"2 days"`, `"5 h"`, `"45 min"`, `"under a minute"` */
export function formatRemaining(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  if (s < MINUTE) return 'under a minute'
  if (s < HOUR) return `${Math.floor(s / MINUTE)} min`
  if (s < DAY) return `${Math.floor(s / HOUR)} h`
  const d = Math.floor(s / DAY)
  const h = Math.floor((s % DAY) / HOUR)
  const days = d === 1 ? '1 day' : `${d} days`
  return h === 0 ? days : `${days} ${h} h`
}

export const WAITING_REASONS: Record<PromotionWaitingReason, string> = {
  under_review: 'under review',
  changes_needed: 'sent back for changes',
  reserved: 'reserved',
  hidden: 'hidden by moderation',
}

export const PROMOTION_COPY = {
  section: 'Promotion',
  never: 'Never promoted.',
  waitingHint: "Paid days don't count down until the listing is live.",
  earlier: 'Earlier promotions',
  badge: 'Promoted',
  package: (days: number, priceKobo: number) => `${days} days · ${formatNaira(priceKobo)}`,
  paid: (ref: string | null) => (ref ? `Paid, provider reference ${ref}` : 'Not paid'),
  endTitle: (id: string) => `End the promotion on ${id}?`,
  endConsequence: (remainingSeconds: number) =>
    `The promotion ends now and the listing stays as it is. What's left (${formatRemaining(remainingSeconds)}) is lost; this console can't refund it. The seller is told the reason and your message.`,
  endBanner: 'Promotion ended.',
  endConflict: "This promotion changed since you opened it. Here's the latest.",
  packagesOff: "Promotion is switched off. Sellers can't promote listings.",
  packagesKept: 'Promotions already bought keep the days and price paid.',
  packagesSwitchingOff: "Sellers won't be able to start new promotions. Running promotions continue.",
  dashboardPaidCaption: "As reported by the payment provider. Refunds, if any, aren't shown here.",
  dashboardComparisonCaption:
    "For comparison only. Sellers who promote may differ in other ways, so this doesn't show that promotion causes offers.",
  dashboardEmpty: 'No promotions yet.',
} as const

/** The current promotion in one line */
export function promotionStatusLine(p: PromotionSummary & Partial<AdminPromotion>, now: number): string {
  const left = `${formatRemaining(p.remainingSeconds)} left`
  switch (p.status) {
    case 'running':
      return p.endsAt ? `Running · ends ${formatWAT(p.endsAt)} · ${left}` : `Running · ${left}`
    case 'waiting':
      return `Waiting: ${p.waitingBecause ? WAITING_REASONS[p.waitingBecause] : 'listing not live'} · ${left}`
    case 'awaiting_payment':
      return `Checkout started ${p.createdAt ? timeAgo(p.createdAt, now).toLowerCase() : ''}, not paid · checkout reference ${p.checkoutReference ?? ''}`
    case 'ended':
      return 'Ended'
  }
}

const ENDED: Record<PromotionEndedReason, (p: AdminPromotion) => string> = {
  days_used: () => 'all days used',
  listing_closed: () => 'listing closed',
  listing_completed: () => 'listing sold',
  listing_removed: (p) => `listing removed, ${formatRemaining(p.remainingSeconds)} unused`,
  ended_by_staff: (p) =>
    `ended by ${p.endedBy?.name ?? 'staff'}: ${p.endedBy?.reasonLabel ?? ''}, ${formatRemaining(p.remainingSeconds)} unused`,
  checkout_lapsed: (p) => `checkout not paid within an hour · checkout reference ${p.checkoutReference}`,
  checkout_cancelled: (p) => `checkout closed by moderation before payment · checkout reference ${p.checkoutReference}`,
}

/** An earlier promotion in one line: package, dates and why it ended */
export function endedLine(p: AdminPromotion): string {
  // A promotion that never ran is dated by its checkout, so "I paid on Tuesday" can be checked (final review)
  const range = p.startedAt
    ? `${formatWAT(p.startedAt)} – ${p.endedAt ? formatWAT(p.endedAt) : ''} · `
    : `Checkout ${formatWAT(p.createdAt)} · `
  const reason = p.endedReason ? ENDED[p.endedReason](p) : 'ended'
  return `${PROMOTION_COPY.package(p.days, p.priceKobo)} · ${range}Ended: ${reason}`
}

/**
 * What a moderation action does to the listing's promotion, said before it's confirmed (design §5.3); null when
 * there's nothing to say. Only paid time frozen or lost is mentioned: approving says nothing (§6.8).
 */
export function promotionConsequence(
  action: 'hide' | 'remove' | 'overturn_approval',
  p: PromotionSummary | null | undefined,
): string | null {
  if (!p || p.status === 'ended') return null
  if (p.status === 'awaiting_payment') {
    return action === 'overturn_approval'
      ? 'Its open checkout for promotion stays open; the days wait until the listing is live again.'
      : "Its open checkout for promotion closes, so the seller can't pay for it."
  }
  if (action === 'hide') return "Its promotion pauses while the listing is hidden. Paid days aren't used."
  if (action === 'remove') {
    return `Its promotion ends. What's left (${formatRemaining(p.remainingSeconds)}) is lost; this console can't refund it.`
  }
  return 'Its promotion pauses until the listing is live again.'
}
