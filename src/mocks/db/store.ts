import type { SettingsVersion } from '@/lib/api/types/settings'
import { initialSettings } from '@/mocks/fixtures/settings'
import { buildPromotions } from '@/mocks/fixtures/promotions-seed'
import { buildRecords } from '@/mocks/records-seed'
import { buildSeed } from '@/mocks/seed'

function build(now: number) {
  const base = buildSeed(now)
  const records = buildRecords(now, base)
  const sellerOf = (listingId: string) => records.listings.find((l) => l.id === listingId)?.sellerId ?? ''
  return {
    ...base,
    records,
    promotions: buildPromotions(now, sellerOf),
    settings: initialSettings(now),
    settingsHistory: [] as SettingsVersion[],
  }
}

/** The mock API's moderation data, seeded relative to now. Reloading the page reseeds it. */
let state = build(Date.now())
/** The first answer to each Idempotency-Key, replayed for repeats */
let replies = new Map<string, { status: number; body: unknown }>()
/** Record ids whose next write is applied but its answer lost (tests of uncertain outcomes) */
let dropAfterApply = new Set<string>()

export const store = () => state
export const idempotentReplies = () => replies
export const droppedAnswers = () => dropAfterApply

export function reseed() {
  state = build(Date.now())
  replies = new Map()
  dropAfterApply = new Set()
}
