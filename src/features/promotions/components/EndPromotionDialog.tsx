import { zodResolver } from '@hookform/resolvers/zod'
import { Button, Modal } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Banner } from '@/components/ui/Banner'
import { ConfirmModal } from '@/components/ui/ConfirmModal'
import { Field } from '@/components/ui/Field'
import { ReasonCodeField } from '@/features/actions/components/ReasonCodeField'
import { useEndPromotion } from '@/features/promotions/api/useEndPromotion'
import { endPromotionSchema, type EndPromotionValues } from '@/features/promotions/schemas'
import { readBackListing } from '@/features/reviews/api/useReviews'
import { toApiError } from '@/lib/api/api-error'
import { errorMessage, fieldErrorsOf, isConflict } from '@/lib/api/error-message'
import { newIdempotencyKey } from '@/lib/api/idempotency'
import { useReasonCodes } from '@/lib/api/reference'
import type { AdminPromotion } from '@/lib/api/types/promotions'
import type { ListingDetail } from '@/lib/api/types/records'
import { ROLE_LABELS } from '@/lib/copy/labels'
import { PROMOTION_COPY } from '@/lib/copy/promotion'
import { REVIEW_COPY, SELLER_MESSAGE_MAX } from '@/lib/copy/review'
import { useSessionStore } from '@/stores/session'

type Props = {
  listing: ListingDetail
  promotion: AdminPromotion
  onOpenChange: (open: boolean) => void
  onDone: () => void
  onConflict: () => void
}

/**
 * End a promotion without touching the listing (design 2026-12-16 §5.4): a reason, a message the seller sees with
 * a preview, an internal note, then the confirmation. Nothing is refunded. One Idempotency-Key per opening.
 */
export function EndPromotionDialog({ onOpenChange, ...props }: Props) {
  return (
    <Modal isOpen onOpenChange={onOpenChange}>
      <Modal.Backdrop isDismissable={false}>
        <Modal.Container size="md" className="max-w-160">
          <Modal.Dialog className="rounded-card">
            <EndForm {...props} close={() => onOpenChange(false)} />
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  )
}

function EndForm({
  listing,
  promotion,
  onDone,
  onConflict,
  close,
}: Omit<Props, 'onOpenChange'> & { close: () => void }) {
  const queryClient = useQueryClient()
  const { displayName, roles } = useSessionStore()
  const reasons = useReasonCodes()
  const end = useEndPromotion(listing.id)
  const [idempotencyKey] = useState(newIdempotencyKey)
  const [confirming, setConfirming] = useState(false)
  const [checking, setChecking] = useState(false)
  const [notice, setNotice] = useState<{ title: string; retry?: boolean } | null>(null)

  const form = useForm<EndPromotionValues>({
    resolver: zodResolver(endPromotionSchema),
    defaultValues: { reasonCode: '', sellerMessage: '', note: '' },
  })
  const { register, control, formState, getValues, setError } = form
  const values = useWatch({ control })
  const reason = reasons.data?.find((r) => r.code === values.reasonCode && r.kind === 'promotion')
  const message = (values.sellerMessage ?? '').trim()
  const preview = reason ? (message ? `${reason.label}. ${message}` : reason.label) : null
  const actor = `${displayName ?? 'You'} (${roles.map((r) => ROLE_LABELS[r]).join(', ')})`

  async function confirm() {
    setNotice(null)
    const v = endPromotionSchema.parse(getValues())
    try {
      await end.mutateAsync({
        body: {
          promotionId: promotion.id,
          expectedVersion: listing.version,
          reasonCode: v.reasonCode,
          sellerMessage: v.sellerMessage || undefined,
          note: v.note || undefined,
        },
        idempotencyKey,
      })
      onDone()
      close()
    } catch (error) {
      if (isConflict(error)) {
        onConflict()
        close()
        return
      }
      if (toApiError(error).isOutcomeUnknown) {
        setChecking(true)
        const fresh = await readBackListing(queryClient, listing.id)
        setChecking(false)
        const ended = fresh?.promotionHistory.find((p) => p.id === promotion.id)
        if (ended?.endedReason === 'ended_by_staff' && ended.endedBy?.name === displayName) {
          onDone()
          close()
          return
        }
        setNotice({ title: REVIEW_COPY.unconfirmed, retry: true })
        return
      }
      const fields = fieldErrorsOf(error)
      if (fields) {
        for (const [field, text] of Object.entries(fields))
          setError(field as keyof EndPromotionValues, { message: text })
      }
      setNotice({ title: errorMessage(error, "The promotion wasn't ended.") })
    }
  }

  const errors = formState.errors
  return (
    <>
      <Modal.Header>
        <Modal.Heading className="text-h3 text-ink">End promotion on {listing.id}</Modal.Heading>
      </Modal.Header>
      <Modal.Body className="flex flex-col gap-4">
        {checking && <Banner tone="info" title="Checking the latest status…" />}
        {notice && (
          <Banner
            tone="error"
            title={notice.title}
            action={
              notice.retry ? (
                <Button size="sm" variant="secondary" onPress={() => void confirm()}>
                  Try again
                </Button>
              ) : undefined
            }
          />
        )}
        <ReasonCodeField
          kind="promotion"
          targetType="listing"
          error={errors.reasonCode?.message}
          {...register('reasonCode')}
        />
        <Field
          label="Message to the seller"
          hint={`Optional, unless the reason is "Something else". Up to ${SELLER_MESSAGE_MAX} characters. ${message.length}/${SELLER_MESSAGE_MAX}`}
          error={errors.sellerMessage?.message}
        >
          {({ inputId, describedBy, invalid }) => (
            <textarea
              id={inputId}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              rows={3}
              className="field-input min-h-20 py-3"
              {...register('sellerMessage')}
            />
          )}
        </Field>
        {preview && (
          <div className="rounded-small bg-cloud p-3 text-compact">
            <p className="text-muted">The seller will see</p>
            <p className="text-ink">{preview}</p>
          </div>
        )}
        <Field label="Internal note" hint="Optional. Only staff see it." error={errors.note?.message}>
          {({ inputId, describedBy, invalid }) => (
            <textarea
              id={inputId}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              rows={2}
              maxLength={1000}
              className="field-input min-h-16 py-3"
              {...register('note')}
            />
          )}
        </Field>
      </Modal.Body>
      <Modal.Footer className="flex justify-end gap-2">
        <Button variant="tertiary" onPress={close} isDisabled={checking}>
          Cancel
        </Button>
        <Button isDisabled={checking} onPress={() => void form.handleSubmit(() => setConfirming(true))()}>
          Continue
        </Button>
      </Modal.Footer>

      <ConfirmModal
        open={confirming}
        onOpenChange={setConfirming}
        title={PROMOTION_COPY.endTitle(listing.id)}
        actor={actor}
        target={`${listing.title} (${listing.id})`}
        consequence={PROMOTION_COPY.endConsequence(promotion.remainingSeconds)}
        reason={reason?.label}
        confirmLabel="End promotion"
        tone="destructive"
        onConfirm={confirm}
      />
    </>
  )
}
