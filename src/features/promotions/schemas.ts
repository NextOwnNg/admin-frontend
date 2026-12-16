import { z } from 'zod'
import { REVIEW_COPY, SELLER_MESSAGE_MAX } from '@/lib/copy/review'

/** "Something else" needs words for the seller (design 2026-12-16 §5.4) */
export const PROMO_OTHER = 'PROMO_OTHER'

export const endPromotionSchema = z
  .object({
    reasonCode: z.string().min(1, REVIEW_COPY.reasonRequired),
    sellerMessage: z.string().trim().max(SELLER_MESSAGE_MAX, REVIEW_COPY.messageTooLong),
    note: z.string().trim(),
  })
  .refine((v) => v.reasonCode !== PROMO_OTHER || v.sellerMessage.length > 0, {
    path: ['sellerMessage'],
    message: REVIEW_COPY.messageRequired,
  })

export type EndPromotionValues = z.input<typeof endPromotionSchema>
