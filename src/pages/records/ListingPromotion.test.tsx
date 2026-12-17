import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/router'
import { apiClient } from '@/lib/api/client'
import { idempotencyHeaders, newIdempotencyKey } from '@/lib/api/idempotency'
import type { ListingDetail } from '@/lib/api/types/records'
import { auditDb } from '@/mocks/db/audit'
import { droppedAnswers } from '@/mocks/db/store'
import { signInAs } from '@/test/auth'
import { expectNoA11yViolations } from '@/test/axe'
import { renderWithProviders } from '@/test/utils'

const open = async (id: string, title: string) => {
  const view = renderWithProviders(routes, { initialPath: `/records/listings/${id}` })
  await screen.findByRole('heading', { level: 1, name: title })
  return { ...view, section: () => within(screen.getByRole('region', { name: 'Promotion' })) }
}

describe('promotion on the listing record (design 2026-12-16 §5.1)', () => {
  it('shows a running promotion with its package and payment', async () => {
    await signInAs('moderator')
    const { section, container } = await open('L-5201', 'iPhone 13 Pro, 256 GB')
    expect(section().getByText(/^Running · ends .+ · 6 days [34] h left$/)).toBeInTheDocument()
    expect(section().getByText('7 days · ₦3,000')).toBeInTheDocument()
    expect(section().getByText(/^Paid, provider reference PSK-/)).toBeInTheDocument()
    expect(screen.getByText('Promoted')).toBeInTheDocument()
    await expectNoA11yViolations(container)
  })

  it('explains a waiting promotion', async () => {
    await signInAs('moderator')
    const { section } = await open('L-5233', 'Wristwatch')
    expect(section().getByText('Waiting: under review · 7 days left')).toBeInTheDocument()
    expect(section().getByText("Paid days don't count down until the listing is live.")).toBeInTheDocument()
    expect(screen.queryByText('Promoted')).not.toBeInTheDocument()
  })

  it('shows an open checkout', async () => {
    await signInAs('moderator')
    const { section } = await open('L-5212', 'Lenovo ThinkPad T480')
    expect(section().getByText(/^Checkout started 20 min ago, not paid · checkout reference CHK-/)).toBeInTheDocument()
    expect(section().getByText('Not paid')).toBeInTheDocument()
  })

  it('lists earlier promotions with unused time', async () => {
    await signInAs('moderator')
    const removed = await open('L-5214', 'iPad Air, 4th generation')
    expect(removed.section().getByText(/listing removed, 4 days unused/)).toBeInTheDocument()
    removed.unmount()
    const staff = await open('L-5202', 'Dell XPS 13 laptop')
    expect(
      staff.section().getByText(/ended by Ngozi Adeyemi: Breaks advertising rules, 3 days unused/),
    ).toBeInTheDocument()
    staff.unmount()
    const lapsed = await open('L-5209', 'Samsung Galaxy S21')
    expect(
      lapsed.section().getByText(/checkout not paid within an hour · checkout reference CHK-77Q2LM/),
    ).toBeInTheDocument()
  })

  it('says Never promoted', async () => {
    await signInAs('moderator')
    const { section } = await open('L-5205', 'Xbox Series S')
    expect(section().getByText('Never promoted.')).toBeInTheDocument()
  })

  it('never offers money controls', async () => {
    await signInAs('administrator')
    await open('L-5201', 'iPhone 13 Pro, 256 GB')
    const money = /refund|mark as paid|add days|extend|free promotion/i
    expect(screen.queryAllByRole('button', { name: money })).toEqual([])
    expect(screen.queryAllByRole('link', { name: money })).toEqual([])
  })
})

describe('ending a promotion (design 2026-12-16 §5.4)', () => {
  async function startEnding(reason: string, message = '') {
    await userEvent.click(
      within(screen.getByRole('region', { name: 'Promotion' })).getByRole('button', { name: 'End promotion' }),
    )
    const dialog = await screen.findByRole('dialog', { name: /^End promotion/ })
    await within(dialog).findByRole('option', { name: reason })
    await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: 'Reason' }), reason)
    if (message) await userEvent.type(within(dialog).getByRole('textbox', { name: 'Message to the seller' }), message)
    return dialog
  }

  it('ends a promotion after a reason and confirmation', async () => {
    await signInAs('administrator')
    const { section } = await open('L-5201', 'iPhone 13 Pro, 256 GB')
    const dialog = await startEnding('Breaks advertising rules', 'Please remove the price claim.')
    expect(within(dialog).getByText('Breaks advertising rules. Please remove the price claim.')).toBeInTheDocument()
    await expectNoA11yViolations(dialog)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Continue' }))
    const modal = await screen.findByRole('dialog', { name: 'End the promotion on L-5201?' })
    expect(modal).toHaveTextContent(
      /The promotion ends now and the listing stays as it is\. What's left \(6 days [34] h\) is lost/,
    )
    await expectNoA11yViolations(modal)
    await userEvent.click(within(modal).getByRole('button', { name: 'End promotion' }))

    expect(await screen.findByText('Promotion ended.')).toBeInTheDocument()
    expect(section().getByText(/ended by Ngozi Adeyemi: Breaks advertising rules/)).toBeInTheDocument()
    expect(screen.getAllByText('Active').length).toBeGreaterThan(0)
    expect(section().queryByRole('button', { name: 'End promotion' })).not.toBeInTheDocument()
  })

  it('hides End promotion from moderators', async () => {
    await signInAs('moderator')
    const { section } = await open('L-5201', 'iPhone 13 Pro, 256 GB')
    expect(section().queryByRole('button', { name: 'End promotion' })).not.toBeInTheDocument()
  })

  it('offers it on a waiting promotion, not an ended one', async () => {
    await signInAs('administrator')
    const waiting = await open('L-5233', 'Wristwatch')
    expect(waiting.section().getByRole('button', { name: 'End promotion' })).toBeInTheDocument()
    waiting.unmount()
    const ended = await open('L-5214', 'iPad Air, 4th generation')
    expect(ended.section().queryByRole('button', { name: 'End promotion' })).not.toBeInTheDocument()
  })

  it('blocks Something else without a message', async () => {
    await signInAs('administrator')
    await open('L-5201', 'iPhone 13 Pro, 256 GB')
    const dialog = await startEnding('Something else')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Continue' }))
    expect(await within(dialog).findByText('Write a message for the seller.')).toBeInTheDocument()
  })

  it('shows the latest when the promotion ended meanwhile', async () => {
    await signInAs('administrator')
    const { section } = await open('L-5201', 'iPhone 13 Pro, 256 GB')
    const dialog = await startEnding('Misleading promotion')
    const { data } = await apiClient.get<ListingDetail>('/admin/records/listings/L-5201')
    await apiClient.post(
      '/admin/listings/L-5201/promotion/end',
      { promotionId: data.promotion!.id, expectedVersion: data.version, reasonCode: 'PROMO_AD_RULES' },
      { headers: idempotencyHeaders(newIdempotencyKey()) },
    )
    await userEvent.click(within(dialog).getByRole('button', { name: 'Continue' }))
    await userEvent.click(
      within(await screen.findByRole('dialog', { name: 'End the promotion on L-5201?' })).getByRole('button', {
        name: 'End promotion',
      }),
    )
    expect(
      await screen.findByText("This promotion changed since you opened it. Here's the latest."),
    ).toBeInTheDocument()
    await waitFor(() =>
      expect(section().getByText(/ended by Ngozi Adeyemi: Breaks advertising rules/)).toBeInTheDocument(),
    )
    expect(section().queryByRole('button', { name: 'End promotion' })).not.toBeInTheDocument()
  })

  it('reads back a lost answer instead of ending twice', async () => {
    await signInAs('administrator')
    await open('L-5201', 'iPhone 13 Pro, 256 GB')
    droppedAnswers().add('L-5201')
    const dialog = await startEnding('Breaks advertising rules')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Continue' }))
    await userEvent.click(
      within(await screen.findByRole('dialog', { name: 'End the promotion on L-5201?' })).getByRole('button', {
        name: 'End promotion',
      }),
    )
    expect(await screen.findByText('Promotion ended.')).toBeInTheDocument()
    expect(auditDb.forTarget('L-5201')).toHaveLength(1)
  })
})
