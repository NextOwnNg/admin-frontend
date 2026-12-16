import { describe, expect, it } from 'vitest'
import { endPromotionSchema } from '@/features/promotions/schemas'

const errorOn = (value: unknown, field: string) => {
  const result = endPromotionSchema.safeParse(value)
  return result.success ? undefined : result.error.issues.find((i) => i.path[0] === field)?.message
}

describe('end promotion form (design 2026-12-16 §5.4)', () => {
  it('requires a reason, and a message with Something else', () => {
    expect(errorOn({ reasonCode: '', sellerMessage: '', note: '' }, 'reasonCode')).toBe('Choose a reason')
    expect(errorOn({ reasonCode: 'PROMO_OTHER', sellerMessage: ' ', note: '' }, 'sellerMessage')).toBe(
      'Write a message for the seller.',
    )
    expect(endPromotionSchema.safeParse({ reasonCode: 'PROMO_AD_RULES', sellerMessage: '', note: '' }).success).toBe(
      true,
    )
  })

  it('keeps the seller message to 500 characters', () => {
    expect(errorOn({ reasonCode: 'PROMO_AD_RULES', sellerMessage: 'a'.repeat(501), note: '' }, 'sellerMessage')).toBe(
      'Keep the message to 500 characters.',
    )
  })
})
