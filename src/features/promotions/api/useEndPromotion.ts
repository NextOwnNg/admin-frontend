import { useMutation, useQueryClient } from '@tanstack/react-query'
import { invalidateAfterAction } from '@/features/actions/api/useCaseAction'
import { recordQueryKey } from '@/features/records/api/records-api'
import { apiClient } from '@/lib/api/client'
import { idempotencyHeaders } from '@/lib/api/idempotency'
import type { EndPromotionBody } from '@/lib/api/types/promotions'
import type { ListingDetail } from '@/lib/api/types/records'

/** `POST /admin/listings/:id/promotion/end` (administrators). Never retried: a lost answer is read back. */
export function useEndPromotion(listingId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ body, idempotencyKey }: { body: EndPromotionBody; idempotencyKey: string }) =>
      (
        await apiClient.post<ListingDetail>(`/admin/listings/${listingId}/promotion/end`, body, {
          headers: idempotencyHeaders(idempotencyKey),
        })
      ).data,
    onSuccess: (listing) => queryClient.setQueryData(recordQueryKey('listings', listingId), listing),
    onSettled: () =>
      invalidateAfterAction(queryClient, [
        recordQueryKey('listings', listingId),
        ['admin', 'records', 'listings'],
        ['admin', 'dashboard'],
      ]),
  })
}
