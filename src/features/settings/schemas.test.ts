import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { SECTION_SCHEMAS } from '@/features/settings/schemas'

const check = <S extends keyof typeof SECTION_SCHEMAS>(section: S, value: unknown) =>
  z.safeParse(SECTION_SCHEMAS[section], value)
const messages = (result: ReturnType<typeof check>) => (result.success ? [] : result.error.issues.map((i) => i.message))
const area = (name: string, active = true) => ({ id: `a-${name}`, name, active })
const lagos = (areas = [area('Yaba')], active = true) => [{ id: 'c-lagos', name: 'Lagos', active, areas }]

describe('name rules (C2 review)', () => {
  it('treats names differing only in inner spaces as the same', () => {
    expect(messages(check('locations', lagos([area('Victoria Island'), area('Victoria  Island')])))).toContain(
      'Victoria  Island is already in the list.',
    )
  })

  it('treats prohibited items differing only in case or spaces as the same', () => {
    const rules = { prohibitedItems: ['Live animals', ' live  ANIMALS '], rulesUrl: 'https://nextown.ng/rules' }
    expect(check('contentRules', rules).success).toBe(false)
  })

  it('trims the support email before checking and saving it', () => {
    const result = check('supportContacts', {
      phone: '+2348000000100',
      email: '  help@nextown.ng ',
      hours: 'Mon–Sat, 8am–6pm WAT',
    })
    expect(result.success).toBe(true)
    expect(result.success && (result.data as { email: string }).email).toBe('help@nextown.ng')
  })
})

describe('settings rules (Phase C design §4.5)', () => {
  it('keeps the offer lifetime to whole hours from 24 to 168', () => {
    for (const bad of [23, 169, 72.5]) {
      expect(messages(check('offerLifetimeHours', bad))).toEqual(['Enter a whole number of hours from 24 to 168.'])
    }
    expect(check('offerLifetimeHours', 24).success).toBe(true)
    expect(check('offerLifetimeHours', 168).success).toBe(true)
  })

  it('keeps reservations to whole days from 1 to 14', () => {
    expect(messages(check('reservationDays', 15))).toEqual(['Enter a whole number of days from 1 to 14.'])
    expect(check('reservationDays', 7).success).toBe(true)
  })

  it('needs at least as many photos allowed as required, up to 12', () => {
    expect(check('photoLimits', { min: 9, max: 8 }).success).toBe(false)
    expect(check('photoLimits', { min: 1, max: 13 }).success).toBe(false)
    expect(check('photoLimits', { min: 3, max: 8 }).success).toBe(true)
  })

  it('treats names that differ only in case or spaces as duplicates', () => {
    expect(messages(check('locations', lagos([area('Yaba'), area(' yaba ')])))).toContain(
      'yaba is already in the list.',
    )
  })

  it('keeps one active city with an active area', () => {
    expect(messages(check('locations', lagos([area('Yaba')], false)))).toContain(
      'Keep at least one active city with an active area.',
    )
    expect(messages(check('locations', lagos([area('Yaba', false)])))).toContain(
      'Keep at least one active city with an active area.',
    )
    expect(check('locations', lagos()).success).toBe(true)
  })

  it('needs an active category and a Quick Sell option', () => {
    expect(check('categories', [{ id: 'k', name: 'Phones', active: false }]).success).toBe(false)
    expect(check('quickSellOptions', []).success).toBe(false)
    expect(check('quickSellOptions', ['24h', '7d']).success).toBe(true)
  })

  it('checks content rules and support contacts', () => {
    expect(check('contentRules', { prohibitedItems: ['Guns'], rulesUrl: 'http://x' }).success).toBe(false)
    expect(check('contentRules', { prohibitedItems: ['x'], rulesUrl: 'https://nextown.ng/rules' }).success).toBe(false)
    const support = { phone: '08031234567', email: 'support@nextown.ng', hours: 'Mon–Sat, 8am–6pm WAT' }
    expect(check('supportContacts', support).success).toBe(true)
    expect(check('supportContacts', { ...support, phone: '12345' }).success).toBe(false)
    // The hint's own example, with spaces, is accepted and stored without them (final review)
    const spaced = check('supportContacts', { ...support, phone: '0803 123 4567' })
    expect(spaced.success && spaced.data).toMatchObject({ phone: '08031234567' })
    expect(check('supportContacts', { ...support, phone: '+234 803 123 4567' }).success).toBe(true)
    expect(check('supportContacts', { ...support, email: 'nope' }).success).toBe(false)
  })
})

describe('promotion packages (design 2026-12-16 §5.5)', () => {
  const pkg = (days: number, priceKobo: number, id = '') => ({ id, days, priceKobo })
  const errors = (value: unknown) => {
    const result = SECTION_SCHEMAS.promotionPackages.safeParse(value)
    return result.success ? {} : Object.fromEntries(result.error.issues.map((i) => [i.path.join('.'), i.message]))
  }

  it('accepts the placeholder packages, and none at all', () => {
    expect(errors([pkg(3, 150_000, 'p3'), pkg(7, 300_000, 'p7')])).toEqual({})
    expect(errors([])).toEqual({})
  })

  it('refuses a repeated number of days on the second row', () => {
    expect(errors([pkg(7, 300_000), pkg(7, 350_000)])).toEqual({
      '1.days': 'Each package needs a different number of days.',
    })
  })

  it('refuses a price under ₦100, part naira, and more than 60 days', () => {
    expect(errors([pkg(3, 9_900)])['0.priceKobo']).toBe('Price must be at least ₦100.')
    expect(errors([pkg(3, 150_050)])['0.priceKobo']).toBe('Use whole naira.')
    expect(errors([pkg(61, 150_000)])['0.days']).toBe('Up to 60 days.')
  })

  it('refuses six packages', () => {
    expect(errors([1, 2, 3, 4, 5, 6].map((d) => pkg(d, 100_000)))['']).toBe('Up to 5 packages.')
  })
})
