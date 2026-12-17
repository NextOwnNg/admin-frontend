import { Button } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { KeyValueList } from '@/components/data/KeyValueList'
import { Banner } from '@/components/ui/Banner'
import { Section } from '@/components/ui/Section'
import { recordQueryKey } from '@/features/records/api/records-api'
import { EndPromotionDialog } from '@/features/promotions/components/EndPromotionDialog'
import { useNow } from '@/hooks/useNow'
import type { ListingDetail } from '@/lib/api/types/records'
import { endedLine, PROMOTION_COPY, promotionStatusLine } from '@/lib/copy/promotion'
import { formatWAT } from '@/lib/time/time'
import { useSessionStore } from '@/stores/session'

/**
 * A listing's paid promotion and the earlier ones (design 2026-12-16 §5.1). Read only: the console shows payment
 * state as the backend reports it, and nothing here moves money.
 */
export function PromotionSection({ listing }: { listing: ListingDetail }) {
  const now = useNow()
  const queryClient = useQueryClient()
  const isAdmin = useSessionStore((s) => s.roles.includes('administrator'))
  const [ending, setEnding] = useState(0)
  const [outcome, setOutcome] = useState<{ tone: 'success' | 'warning'; title: string } | null>(null)
  const { promotion: current, promotionHistory: history } = listing
  // Ending costs the seller paid days, so it's for administrators, on a promotion that's running or waiting (§6.2)
  const canEnd = isAdmin && (current?.status === 'running' || current?.status === 'waiting')

  return (
    <Section
      title={PROMOTION_COPY.section}
      action={
        canEnd ? (
          <Button size="sm" variant="danger-soft" onPress={() => setEnding((n) => n + 1)}>
            End promotion
          </Button>
        ) : undefined
      }
    >
      {outcome && <Banner key={outcome.title} tone={outcome.tone} title={outcome.title} focusOnShow />}
      {!current && history.length === 0 && <p className="text-body text-muted">{PROMOTION_COPY.never}</p>}

      {current && (
        <div className="flex flex-col gap-3">
          <p className="text-body text-ink tabular-nums">{promotionStatusLine(current, now)}</p>
          {current.status === 'waiting' && <p className="text-compact text-muted">{PROMOTION_COPY.waitingHint}</p>}
          <KeyValueList
            items={[
              { term: 'Package', value: PROMOTION_COPY.package(current.days, current.priceKobo) },
              { term: 'Bought', value: <span className="tabular-nums">{formatWAT(current.createdAt)}</span> },
              {
                term: 'Started',
                value: current.startedAt ? (
                  <span className="tabular-nums">{formatWAT(current.startedAt)}</span>
                ) : (
                  'Not started'
                ),
              },
              { term: 'Payment', value: PROMOTION_COPY.paid(current.providerReference) },
            ]}
          />
        </div>
      )}

      {history.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-compact font-semibold text-ink">{PROMOTION_COPY.earlier}</h3>
          <ul className="flex flex-col divide-y divide-border text-compact text-ink">
            {history.map((p) => (
              <li key={p.id} className="py-2 tabular-nums first:pt-0 last:pb-0">
                {endedLine(p)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {ending > 0 && current && (
        <EndPromotionDialog
          key={ending}
          listing={listing}
          promotion={current}
          onOpenChange={(open) => !open && setEnding(0)}
          onDone={() => setOutcome({ tone: 'success', title: PROMOTION_COPY.endBanner })}
          onConflict={() => {
            setOutcome({ tone: 'warning', title: PROMOTION_COPY.endConflict })
            void queryClient.invalidateQueries({ queryKey: recordQueryKey('listings', listing.id) })
          }}
        />
      )}
    </Section>
  )
}
