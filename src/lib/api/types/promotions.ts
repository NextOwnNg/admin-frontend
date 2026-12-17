/** Promoted listings, staff side (design 2026-12-16 §7). Hand-written until the OpenAPI spec lands. */

export type PromotionStatus = 'awaiting_payment' | 'waiting' | 'running' | 'ended'
export type PromotionWaitingReason = 'under_review' | 'changes_needed' | 'reserved' | 'hidden'
export type PromotionEndedReason =
  | 'days_used'
  | 'listing_closed'
  | 'listing_completed'
  | 'listing_removed'
  | 'ended_by_staff'
  | 'checkout_lapsed'
  | 'checkout_cancelled'

export type PromotionEndedBy = {
  name: string
  reasonCode: string
  reasonLabel: string
  sellerMessage: string | null
  note: string | null
}

export type AdminPromotion = {
  id: string
  listingId: string
  sellerId: string
  days: number
  priceKobo: number
  status: PromotionStatus
  /** Set only while waiting */
  waitingBecause: PromotionWaitingReason | null
  /** Frozen unless running */
  remainingSeconds: number
  /** Checkout started */
  createdAt: string
  paidAt: string | null
  /** The first time it ran */
  startedAt: string | null
  /** Set only while running */
  endsAt: string | null
  endedAt: string | null
  endedReason: PromotionEndedReason | null
  /** Set when ended by staff */
  endedBy: PromotionEndedBy | null
  /** The provider's checkout session, from the start */
  checkoutReference: string
  /** The payment's reference; null until paid */
  providerReference: string | null
}

/** For list rows and case targets */
export type PromotionSummary = Pick<AdminPromotion, 'id' | 'status' | 'waitingBecause' | 'remainingSeconds' | 'endsAt'>

export type PromotionPackage = { id: string; days: number; priceKobo: number }

/** `POST /admin/listings/:id/promotion/end` (administrators) */
export type EndPromotionBody = {
  promotionId: string
  expectedVersion: number
  reasonCode: string
  sellerMessage?: string
  note?: string
}
