import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartFrame } from '@/features/dashboard/components/ChartFrame'
import { AXIS, CHART, GRID, LEGEND, SERIES, TOOLTIP } from '@/features/dashboard/components/chart-style'
import { FigureList } from '@/features/dashboard/components/FigureList'
import { FigureTable } from '@/features/dashboard/components/FigureTable'
import { MetricSection } from '@/features/dashboard/components/MetricSection'
import { formatDay, noneInRange, percentOf } from '@/features/dashboard/format'
import type { DashboardData } from '@/lib/api/types/dashboard'
import { DASHBOARD_COPY } from '@/lib/copy/dashboard'
import { PROMOTION_COPY } from '@/lib/copy/promotion'
import { formatNaira } from '@/lib/money/money'

/** Offers per listing, one decimal; null when there are no listings to divide by */
const perListing = ({ listings, offers }: { listings: number; offers: number }) =>
  listings === 0 ? null : (offers / listings).toFixed(1)

/**
 * Promoted listings (design 2026-12-16 §5.6). The total paid is the provider's figure as the backend reports it;
 * the offers comparison is shown as a comparison only, never as an effect of promotion.
 */
export function PromotionSection({ data }: { data: DashboardData }) {
  const { title, definition } = DASHBOARD_COPY.promotion
  const { promotion } = data
  const { promoted, ordinary } = promotion.offers
  const weeks = promotion.weekly.map((w) => ({ week: formatDay(w.weekStart), started: w.started }))
  const promotedRate = perListing(promoted)
  const ordinaryRate = perListing(ordinary)
  const nothingYet = promotion.started === 0 && promotion.runningNow === 0 && promotion.weekly.length === 0

  return (
    <MetricSection
      id="promotion"
      title={title}
      definition={<p>{definition}</p>}
      summary={
        nothingYet ? (
          <p className="text-body text-muted">{PROMOTION_COPY.dashboardEmpty}</p>
        ) : (
          <div className="flex flex-col gap-3">
            <FigureList
              items={[
                { label: 'Promotions started', value: promotion.started },
                { label: 'Running now', value: promotion.runningNow },
                {
                  label: 'Share of active listings promoted',
                  value: percentOf(promotion.runningNow, promotion.activeListings) ?? noneInRange('active listings'),
                },
                {
                  label: 'Total paid',
                  value: (
                    <>
                      <span>{formatNaira(promotion.paidKobo)}</span>
                      <span className="block text-caption text-muted">{PROMOTION_COPY.dashboardPaidCaption}</span>
                    </>
                  ),
                },
              ]}
            />
            <div className="text-compact text-ink">
              <p className="tabular-nums">
                Promoted:{' '}
                {promotedRate === null
                  ? noneInRange('promoted listings')
                  : `${promotedRate} offers per listing (${promoted.listings} listings)`}{' '}
                · Ordinary:{' '}
                {ordinaryRate === null
                  ? noneInRange('ordinary listings')
                  : `${ordinaryRate} (${ordinary.listings} listings)`}
              </p>
              <p className="text-caption text-muted">{PROMOTION_COPY.dashboardComparisonCaption}</p>
            </div>
          </div>
        )
      }
      empty={promotion.weekly.length === 0 ? noneInRange('promotions') : undefined}
      chart={
        <ChartFrame>
          <BarChart {...CHART} data={weeks} margin={{ top: 8 }}>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="week" {...AXIS} />
            <YAxis allowDecimals={false} {...AXIS} />
            <Tooltip {...TOOLTIP} />
            <Legend {...LEGEND} />
            <Bar dataKey="started" name="Started" fill={SERIES[0]} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ChartFrame>
      }
      table={
        <FigureTable
          caption="Promotions by week"
          columns={['Week of', 'Started', 'Paid']}
          rows={promotion.weekly.map((w) => ({
            key: w.weekStart,
            head: formatDay(w.weekStart),
            cells: [w.started, formatNaira(w.paidKobo)],
          }))}
        />
      }
    />
  )
}
