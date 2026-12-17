import { describe, expect, it } from 'vitest'
import type { AdminPromotion, PromotionSummary } from '@/lib/api/types/promotions'
import { endedLine, formatRemaining, promotionConsequence } from '@/lib/copy/promotion'

const DAY = 86_400
const summary = (status: PromotionSummary['status'], remainingSeconds = 4 * DAY): PromotionSummary => ({
  id: 'pr-1',
  status,
  waitingBecause: status === 'waiting' ? 'under_review' : null,
  remainingSeconds,
  endsAt: null,
})
const ended = (patch: Partial<AdminPromotion>): AdminPromotion => ({
  id: 'pr-1',
  listingId: 'L-1',
  sellerId: 'u-1',
  days: 7,
  priceKobo: 300_000,
  status: 'ended',
  waitingBecause: null,
  remainingSeconds: 4 * DAY,
  createdAt: '2026-12-01T10:00:00Z',
  paidAt: '2026-12-01T10:05:00Z',
  startedAt: '2026-12-01T10:05:00Z',
  endsAt: null,
  endedAt: '2026-12-04T10:05:00Z',
  endedReason: 'listing_removed',
  endedBy: null,
  checkoutReference: 'CHK-1',
  providerReference: 'PSK-1',
  ...patch,
})

describe('promotion wording (design 2026-12-16)', () => {
  it('formats remaining time', () => {
    expect(formatRemaining(30)).toBe('under a minute')
    expect(formatRemaining(45 * 60)).toBe('45 min')
    expect(formatRemaining(5 * 3600)).toBe('5 h')
    expect(formatRemaining(DAY + 3 * 3600)).toBe('1 day 3 h')
    expect(formatRemaining(6 * DAY + 4 * 3600)).toBe('6 days 4 h')
    expect(formatRemaining(2 * DAY)).toBe('2 days')
  })

  it('states what each action does to a live or waiting promotion', () => {
    expect(promotionConsequence('hide', summary('running'))).toBe(
      "Its promotion pauses while the listing is hidden. Paid days aren't used.",
    )
    expect(promotionConsequence('remove', summary('waiting'))).toBe(
      "Its promotion ends. What's left (4 days) is lost; this console can't refund it.",
    )
    expect(promotionConsequence('overturn_approval', summary('running'))).toBe(
      'Its promotion pauses until the listing is live again.',
    )
  })

  it('says the checkout closes, or stays open', () => {
    const open = summary('awaiting_payment')
    const closes = "Its open checkout for promotion closes, so the seller can't pay for it."
    expect(promotionConsequence('hide', open)).toBe(closes)
    expect(promotionConsequence('remove', open)).toBe(closes)
    expect(promotionConsequence('overturn_approval', open)).toBe(
      'Its open checkout for promotion stays open; the days wait until the listing is live again.',
    )
  })

  it('adds nothing for an ended promotion or none', () => {
    expect(promotionConsequence('remove', summary('ended'))).toBeNull()
    expect(promotionConsequence('hide', null)).toBeNull()
  })

  it('words the ended reasons', () => {
    expect(endedLine(ended({}))).toContain('listing removed, 4 days unused')
    expect(
      endedLine(ended({ endedReason: 'checkout_lapsed', providerReference: null, checkoutReference: 'CHK-77Q2LM' })),
    ).toContain('checkout not paid within an hour · checkout reference CHK-77Q2LM')
    expect(
      endedLine(
        ended({
          endedReason: 'ended_by_staff',
          remainingSeconds: 3 * DAY,
          endedBy: {
            name: 'Ngozi Adeyemi',
            reasonCode: 'PROMO_AD_RULES',
            reasonLabel: 'Breaks advertising rules',
            sellerMessage: null,
            note: null,
          },
        }),
      ),
    ).toContain('ended by Ngozi Adeyemi: Breaks advertising rules, 3 days unused')
  })
})

describe('final review fixes', () => {
  it('words lost time correctly for one day and less than an hour', () => {
    expect(promotionConsequence('remove', summary('running', 86_400))).toBe(
      "Its promotion ends. What's left (1 day) is lost; this console can't refund it.",
    )
    expect(promotionConsequence('remove', summary('running', 30))).toBe(
      "Its promotion ends. What's left (under a minute) is lost; this console can't refund it.",
    )
  })

  it('dates an unpaid checkout by when it was started', () => {
    const line = endedLine(
      ended({
        endedReason: 'checkout_lapsed',
        startedAt: null,
        paidAt: null,
        providerReference: null,
        createdAt: '2026-12-01T10:00:00Z',
      }),
    )
    expect(line).toContain('Checkout 1 Dec 2026, 11:00 WAT')
  })
})
