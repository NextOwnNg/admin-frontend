import { describe, expect, it } from 'vitest'
import { apiClient } from '@/lib/api/client'
import { idempotencyHeaders, newIdempotencyKey } from '@/lib/api/idempotency'
import type { CaseActionBody, CaseDetail } from '@/lib/api/types/cases'
import type { EndPromotionBody } from '@/lib/api/types/promotions'
import type { ListingDetail, ListingRow, RecordPage } from '@/lib/api/types/records'
import type { PilotSettings } from '@/lib/api/types/settings'
import { auditDb } from '@/mocks/db/audit'
import { casesDb } from '@/mocks/db/cases'
import { staffMember } from '@/mocks/fixtures/staff'
import { promotionsDb } from '@/mocks/db/promotions'
import { SCENARIO } from '@/mocks/seed'
import { signInAs } from '@/test/auth'

type Answer = { status?: number; code?: string; fieldErrors?: Record<string, string> }
const failure = (promise: Promise<unknown>): Promise<Answer> =>
  promise.then(
    (): Answer => ({ status: 200 }),
    (e: Answer) => e,
  )
const listing = async (id: string) => (await apiClient.get<ListingDetail>(`/admin/records/listings/${id}`)).data
const listings = async (query: string) =>
  (await apiClient.get<RecordPage<ListingRow>>(`/admin/records/listings?${query}`)).data
const endPromotion = async (id: string, patch: Partial<EndPromotionBody> = {}, key = newIdempotencyKey()) => {
  const detail = await listing(id)
  return apiClient.post<ListingDetail>(
    `/admin/listings/${id}/promotion/end`,
    { promotionId: detail.promotion?.id, expectedVersion: detail.version, reasonCode: 'PROMO_AD_RULES', ...patch },
    { headers: idempotencyHeaders(key) },
  )
}
const caseAction = async (action: 'hide' | 'remove') => {
  const c = (await apiClient.get<CaseDetail>(`/admin/cases/${SCENARIO.expiringEvidence}`)).data
  const body: CaseActionBody = {
    action,
    target: { type: 'listing', id: c.content!.id },
    reasonCode: 'MISLEADING',
    expectedVersion: c.version,
  }
  await apiClient.post(`/admin/cases/${c.id}/actions`, body, { headers: idempotencyHeaders(newIdempotencyKey()) })
}
const HOUR = 3_600_000

describe('mock promotions, staff side (design 2026-12-16 §5.8, §7)', () => {
  it('shows the current promotion and history on the listing read', async () => {
    await signInAs('moderator')
    const running = await listing('L-5201')
    expect(running.promotion).toMatchObject({ status: 'running', days: 7, priceKobo: 300_000 })
    expect(running.promotion?.providerReference).toMatch(/^PSK-/)
    const twice = await listing('L-5207')
    expect(twice.promotion).toBeNull()
    expect(twice.promotionHistory).toHaveLength(2)
    expect(twice.promotionHistory[0]!.endedAt! > twice.promotionHistory[1]!.endedAt!).toBe(true)
  })

  it('filters the browser by promotion', async () => {
    await signInAs('moderator')
    const running = (await listings('promotion=running')).items.map((r) => r.id).sort()
    expect(running).toEqual(['L-4502', 'L-5201', 'L-5203', 'L-5210', 'L-5235'])
    const none = (await listings('promotion=none')).items.map((r) => r.id)
    expect(none).not.toContain('L-5207')
    expect(none).not.toContain('L-5212')
  })

  it('finds a listing by any of its references, ignoring case', async () => {
    await signInAs('moderator')
    const ref = (await listing('L-5201')).promotion!.providerReference!
    expect((await listings(`q=${ref.toLowerCase()}`)).items.map((r) => r.id)).toEqual(['L-5201'])
    expect((await listings('q=chk-77q2lm')).items.map((r) => r.id)).toEqual(['L-5209'])
    const older = (await listing('L-5207')).promotionHistory[1]!.providerReference!
    expect((await listings(`q=${older}`)).items.map((r) => r.id)).toEqual(['L-5207'])
  })

  it('counts down only while live, without changing the version', async () => {
    await signInAs('moderator')
    const before = await listing('L-5201')
    promotionsDb.sync(Date.now() + HOUR)
    const after = await listing('L-5201')
    expect(before.promotion!.remainingSeconds - after.promotion!.remainingSeconds).toBeGreaterThanOrEqual(3599)
    expect(after.version).toBe(before.version)
    const waiting = await listing('L-5233')
    promotionsDb.sync(Date.now() + HOUR)
    expect((await listing('L-5233')).promotion!.remainingSeconds).toBe(waiting.promotion!.remainingSeconds)
  })

  it('pauses when hidden', async () => {
    await signInAs('moderator')
    await caseAction('hide')
    const hidden = await listing('L-4502')
    expect(hidden.promotion).toMatchObject({ status: 'waiting', waitingBecause: 'hidden' })
    promotionsDb.sync(Date.now() + HOUR)
    expect((await listing('L-4502')).promotion!.remainingSeconds).toBe(hidden.promotion!.remainingSeconds)
  })

  it('ends when removed, keeping the unused time', async () => {
    await signInAs('moderator')
    await caseAction('remove')
    const removed = await listing('L-4502')
    expect(removed.promotion).toBeNull()
    expect(removed.promotionHistory[0]).toMatchObject({ endedReason: 'listing_removed' })
    expect(removed.promotionHistory[0]!.remainingSeconds).toBeGreaterThan(3 * 24 * 3600)
  })

  it('closes an open checkout when the listing is hidden or removed', async () => {
    await signInAs('moderator')
    promotionsDb.onModeration('L-5212', 'hide')
    expect((await listing('L-5212')).promotionHistory[0]).toMatchObject({ endedReason: 'checkout_cancelled' })
  })

  it('pauses on overturn approval and resumes on approval', async () => {
    await signInAs('administrator')
    const before = await listing('L-5235')
    await apiClient.post(
      '/admin/listings/L-5235/review/overturn',
      { expectedVersion: before.version, reasonCode: 'REJECT_MISLEADING' },
      { headers: idempotencyHeaders(newIdempotencyKey()) },
    )
    const paused = await listing('L-5235')
    expect(paused.promotion).toMatchObject({ status: 'waiting', waitingBecause: 'changes_needed' })
    promotionsDb.sync(Date.now() + HOUR)
    expect((await listing('L-5235')).promotion!.remainingSeconds).toBe(paused.promotion!.remainingSeconds)
  })

  it('lapses an unpaid checkout after an hour', async () => {
    await signInAs('moderator')
    promotionsDb.sync(Date.now() + 61 * 60_000)
    const lapsed = await listing('L-5212')
    expect(lapsed.promotion).toBeNull()
    expect(lapsed.promotionHistory[0]).toMatchObject({ endedReason: 'checkout_lapsed', providerReference: null })
  })

  it('ends a promotion for administrators only', async () => {
    await signInAs('moderator')
    expect((await failure(endPromotion('L-5201'))).status).toBe(403)
    await apiClient.post('/admin/auth/sign-out')
    await signInAs('administrator')
    const { data } = await endPromotion('L-5201', { sellerMessage: 'Please remove the claim.' })
    expect(data.promotion).toBeNull()
    expect(data.promotionHistory[0]).toMatchObject({
      endedReason: 'ended_by_staff',
      endedBy: {
        name: 'Ngozi Adeyemi',
        reasonLabel: 'Breaks advertising rules',
        sellerMessage: 'Please remove the claim.',
      },
    })
    expect(data.status).toBe('ACTIVE')
    expect(auditDb.forTarget('L-5201').map((e) => e.action)).toEqual(['end_promotion'])
  })

  it('refuses ending an ended promotion, a non-promotion reason, or Something else without a message', async () => {
    await signInAs('administrator')
    const ended = await listing('L-5207')
    expect(
      await failure(
        apiClient.post(
          '/admin/listings/L-5207/promotion/end',
          { promotionId: ended.promotionHistory[0]!.id, expectedVersion: ended.version, reasonCode: 'PROMO_AD_RULES' },
          { headers: idempotencyHeaders(newIdempotencyKey()) },
        ),
      ),
    ).toMatchObject({ status: 409, code: 'CONFLICT' })
    expect(await failure(endPromotion('L-5201', { reasonCode: 'SPAM' }))).toMatchObject({
      status: 422,
      fieldErrors: { reasonCode: 'Choose a reason' },
    })
    expect(await failure(endPromotion('L-5201', { reasonCode: 'PROMO_OTHER', sellerMessage: ' ' }))).toMatchObject({
      status: 422,
      fieldErrors: { sellerMessage: 'Write a message for the seller.' },
    })
  })

  it('replays a repeated end without a second entry', async () => {
    await signInAs('administrator')
    const detail = await listing('L-5201')
    const send = () =>
      apiClient.post(
        '/admin/listings/L-5201/promotion/end',
        { promotionId: detail.promotion!.id, expectedVersion: detail.version, reasonCode: 'PROMO_AD_RULES' },
        { headers: idempotencyHeaders('end-once') },
      )
    expect((await send()).status).toBe(200)
    expect((await send()).status).toBe(200)
    expect(auditDb.forTarget('L-5201')).toHaveLength(1)
  })

  it('shows content promotion on a listing case', async () => {
    await signInAs('moderator')
    const c = (await apiClient.get<CaseDetail>(`/admin/cases/${SCENARIO.expiringEvidence}`)).data
    expect(c.content?.promotion).toMatchObject({ status: 'running' })
  })

  it('keeps promotion away from support agents', async () => {
    await signInAs('support_agent')
    expect((await failure(listing('L-5201'))).status).toBe(403)
  })

  it('saves promotion packages with validation and history', async () => {
    await signInAs('administrator')
    const save = async (value: unknown) => {
      const { data } = await apiClient.get<PilotSettings>('/admin/settings')
      return apiClient.put(
        '/admin/settings/promotionPackages',
        { value, expectedVersion: data.version, reason: 'Pilot pricing from the PM' },
        { headers: idempotencyHeaders(newIdempotencyKey()) },
      )
    }
    expect(
      await failure(
        save([
          { id: 'p7', days: 7, priceKobo: 300_000 },
          { id: '', days: 7, priceKobo: 350_000 },
        ]),
      ),
    ).toMatchObject({ status: 422, fieldErrors: { 'value.1.days': 'Each package needs a different number of days.' } })
    expect(
      (
        await save([
          { id: '', days: 21, priceKobo: 800_000 },
          { id: 'p3', days: 3, priceKobo: 150_000 },
        ])
      ).status,
    ).toBe(200)
    const { data } = await apiClient.get<PilotSettings>('/admin/settings')
    expect(data.promotionPackages.map((p) => p.days)).toEqual([3, 21])
    expect(data.promotionPackages[1]!.id).not.toBe('')
    expect((await save([])).status).toBe(200)
  })
})

describe('final review fixes', () => {
  it('sends no promotion data to a support agent on a listing case', async () => {
    const record = casesDb.record(SCENARIO.expiringEvidence)!
    record.assignee = staffMember('s-agent')
    await signInAs('support_agent')
    const c = (await apiClient.get<CaseDetail>(`/admin/cases/${SCENARIO.expiringEvidence}`)).data
    expect(c.content?.type).toBe('listing')
    expect(c.content).not.toHaveProperty('promotion')
  })
})
