import { describe, expect, it } from 'vitest'
import { chargePlanLines, smartDepositOn, showChargeSplit, type ChargePlan } from './chargePlan'
import { restCollection } from './paymentTerms'

const plan = (over: Partial<ChargePlan> = {}): ChargePlan => ({
  amount_now: '30.00',
  rest_amount: '210.00',
  is_deposit: true,
  deposit_percent: 10,
  adjusted: 'rounding',
  currency: 'EUR',
  ...over,
})

describe('chargePlanLines', () => {
  it('pay now / pay on site with the rounding reason (10 %, step 10, total 240)', () => {
    const l = chargePlanLines(plan(), { smartOn: true, locale: 'en' })
    expect(l?.nowLabel).toBe('Pay now')
    expect(l?.nowAmount).toMatch(/30/)
    expect(l?.restLabel).toBe('Pay on site')
    expect(l?.restAmount).toMatch(/210/)
    expect(l?.reason).toBe('Rounded so the amount on site is a round one.')
  })

  it('names the date when the operator collects the rest before arrival', () => {
    const l = chargePlanLines(plan(), { smartOn: true, restByDate: 'Mar 3', locale: 'en' })
    expect(l?.restLabel).toBe('Rest by Mar 3')
    expect(l?.reason).toBe('Rounded so the remaining amount is a round one.')
  })

  it('minimum only: the minimum deposit sentence with the amount', () => {
    const l = chargePlanLines(plan({ adjusted: 'minimum', amount_now: '50.00', rest_amount: '190.00' }), {
      smartOn: true,
      locale: 'en',
    })
    expect(l?.reason).toMatch(/^The minimum deposit is .*50/)
  })

  it('no reason when nothing changed the amount', () => {
    expect(chargePlanLines(plan({ adjusted: 'none' }), { smartOn: true, locale: 'en' })?.reason).toBeNull()
  })

  it('today\'s wording (null) without Smart deposit and without an adjustment', () => {
    expect(chargePlanLines(plan({ adjusted: 'none' }), { smartOn: false })).toBeNull()
  })

  it('an adjustment alone is enough to show the lines', () => {
    expect(chargePlanLines(plan(), { smartOn: false, locale: 'en' })).not.toBeNull()
  })

  it('null for no plan or a full charge', () => {
    expect(chargePlanLines(null, { smartOn: true })).toBeNull()
    expect(chargePlanLines(plan({ is_deposit: false }), { smartOn: true })).toBeNull()
  })

  it('speaks German', () => {
    const l = chargePlanLines(plan(), { smartOn: true, locale: 'de' })
    expect(l?.nowLabel).toBe('Jetzt zahlen')
    expect(l?.restLabel).toBe('Vor Ort zahlen')
    expect(l?.reason).toBe('Gerundet, damit der Betrag vor Ort ein runder ist.')
  })
})

describe('smartDepositOn', () => {
  it('on with a minimum or a step', () => {
    expect(smartDepositOn({ deposit_min_amount: '50.00' })).toBe(true)
    expect(smartDepositOn({ deposit_round_step: 10 })).toBe(true)
    expect(smartDepositOn({})).toBe(false)
    expect(smartDepositOn(null)).toBe(false)
  })
})

describe('restCollection', () => {
  it('a due date in the future: collected before arrival', () => {
    const r = restCollection({ balance_due_days_before_arrival: 7 }, ['2031-03-10'], 'en', '2031-01-10')
    expect(r.atOnce).toBe(false)
    expect(r.restByDate).toMatch(/Mar 3|3 Mar/)
  })
  it('no due date: paid on site', () => {
    expect(restCollection({}, ['2031-03-10'], 'en', '2031-01-10')).toEqual({ restByDate: null, atOnce: false })
  })
  it('due date already past: the whole amount is asked at once', () => {
    expect(restCollection({ balance_due_days_before_arrival: 30 }, ['2031-01-20'], 'en', '2031-01-10').atOnce).toBe(true)
  })
})

describe('showChargeSplit (landr-kcly2)', () => {
  it('plain percent online shows the split', () => {
    expect(showChargeSplit({ payment_methods: ['online'], deposit_percent: 30 })).toBe(true)
  })
  it('bank-transfer only, 100 %, none, or no terms keep today\'s wording', () => {
    expect(showChargeSplit({ payment_methods: ['bank_transfer'], deposit_percent: 30 })).toBe(false)
    expect(showChargeSplit({ payment_methods: ['online'], deposit_percent: 100 })).toBe(false)
    expect(showChargeSplit({ payment_methods: ['online'], deposit_percent: null })).toBe(false)
    expect(showChargeSplit(null)).toBe(false)
  })
  it('smart deposit rules show it for any method', () => {
    expect(showChargeSplit({ payment_methods: ['bank_transfer'], deposit_percent: 30, deposit_round_step: 10 })).toBe(true)
  })
})
