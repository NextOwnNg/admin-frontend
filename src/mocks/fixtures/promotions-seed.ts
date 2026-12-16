import type { AdminPromotion, PromotionPackage } from '@/lib/api/types/promotions'

/**
 * Promotions in every state on this console's sample listings (design 2026-12-16 §5.8). The marketplace's mock
 * has its own listings; these share its categories, not its IDs. References are FICTIONAL.
 */

export type StoredPromotion = AdminPromotion & { lastTickAt: number }

export const PROMOTION_PACKAGES: PromotionPackage[] = [
  { id: 'p3', days: 3, priceKobo: 150_000 },
  { id: 'p7', days: 7, priceKobo: 300_000 },
  { id: 'p14', days: 14, priceKobo: 500_000 },
]

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

type Seed = {
  listingId: string
  sellerId: string
  days: 3 | 7 | 14
  /** When the checkout started, before now */
  startedAgo: number
  status: AdminPromotion['status']
  remaining: number
  ended?: Pick<AdminPromotion, 'endedReason'> & { ago: number; endedBy?: AdminPromotion['endedBy'] }
  paid?: boolean
  checkoutReference?: string
}

/** A fictional six-character reference, stable per seed row */
const reference = (prefix: string, n: number) =>
  `${prefix}-${(n * 1_000_003 + 917_331).toString(36).toUpperCase().padStart(6, '0').slice(-6)}`

const price = (days: number) => PROMOTION_PACKAGES.find((p) => p.days === days)!.priceKobo

export function buildPromotions(now: number, sellerOf: (listingId: string) => string): StoredPromotion[] {
  const iso = (ms: number) => new Date(ms).toISOString()
  const seeds: Seed[] = [
    {
      listingId: 'L-5201',
      sellerId: '',
      days: 7,
      startedAgo: 20 * HOUR,
      status: 'running',
      remaining: 6 * DAY + 4 * HOUR,
    },
    { listingId: 'L-5203', sellerId: '', days: 3, startedAgo: 2 * DAY, status: 'running', remaining: DAY },
    { listingId: 'L-5210', sellerId: '', days: 14, startedAgo: 4 * DAY, status: 'running', remaining: 10 * DAY },
    { listingId: 'L-4502', sellerId: '', days: 7, startedAgo: 3 * DAY, status: 'running', remaining: 4 * DAY },
    { listingId: 'L-5235', sellerId: '', days: 7, startedAgo: 2 * DAY, status: 'running', remaining: 5 * DAY },
    { listingId: 'L-5233', sellerId: '', days: 7, startedAgo: 4 * MINUTE, status: 'waiting', remaining: 7 * DAY },
    { listingId: 'L-5236', sellerId: '', days: 7, startedAgo: 6 * DAY, status: 'waiting', remaining: 2 * DAY },
    {
      listingId: 'L-5207',
      sellerId: '',
      days: 3,
      startedAgo: 30 * DAY,
      status: 'ended',
      remaining: 0,
      ended: { endedReason: 'days_used', ago: 27 * DAY },
    },
    {
      listingId: 'L-5207',
      sellerId: '',
      days: 7,
      startedAgo: 9 * DAY,
      status: 'ended',
      remaining: 0,
      ended: { endedReason: 'days_used', ago: 2 * DAY },
    },
    {
      listingId: 'L-5208',
      sellerId: '',
      days: 3,
      startedAgo: 3 * DAY,
      status: 'ended',
      remaining: DAY + 6 * HOUR,
      ended: { endedReason: 'listing_closed', ago: 30 * HOUR },
    },
    {
      listingId: 'L-5214',
      sellerId: '',
      days: 7,
      startedAgo: 5 * DAY,
      status: 'ended',
      remaining: 4 * DAY,
      ended: { endedReason: 'listing_removed', ago: 2 * DAY },
    },
    {
      listingId: 'L-5212',
      sellerId: '',
      days: 7,
      startedAgo: 20 * MINUTE,
      status: 'awaiting_payment',
      remaining: 7 * DAY,
      paid: false,
    },
    {
      listingId: 'L-5209',
      sellerId: '',
      days: 3,
      startedAgo: 2 * DAY,
      status: 'ended',
      remaining: 3 * DAY,
      paid: false,
      checkoutReference: 'CHK-77Q2LM',
      ended: { endedReason: 'checkout_lapsed', ago: 2 * DAY - HOUR },
    },
    {
      listingId: 'L-5202',
      sellerId: '',
      days: 7,
      startedAgo: 6 * DAY,
      status: 'ended',
      remaining: 3 * DAY,
      ended: {
        endedReason: 'ended_by_staff',
        ago: DAY,
        endedBy: {
          name: 'Ngozi Adeyemi',
          reasonCode: 'PROMO_AD_RULES',
          reasonLabel: 'Breaks advertising rules',
          sellerMessage: "Please remove 'cheapest in Lagos' from the title.",
          note: null,
        },
      },
    },
  ]
  return seeds.map((s, i) => {
    const created = now - s.startedAgo
    const paid = s.paid !== false
    const started = paid && s.status !== 'waiting' ? created + 2 * MINUTE : null
    return {
      id: `PR-${String(9001 + i)}`,
      listingId: s.listingId,
      sellerId: sellerOf(s.listingId),
      days: s.days,
      priceKobo: price(s.days),
      status: s.status,
      waitingBecause: null,
      remainingSeconds: s.remaining / 1000,
      createdAt: iso(created),
      paidAt: paid ? iso(created + MINUTE) : null,
      startedAt: s.listingId === 'L-5236' ? iso(created + 2 * MINUTE) : started ? iso(started) : null,
      endsAt: null,
      endedAt: s.ended ? iso(now - s.ended.ago) : null,
      endedReason: s.ended?.endedReason ?? null,
      endedBy: s.ended?.endedBy ?? null,
      checkoutReference: s.checkoutReference ?? reference('CHK', i + 11),
      providerReference: paid ? reference('PSK', i + 3) : null,
      lastTickAt: now,
    }
  })
}
