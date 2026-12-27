import { describe, expect, it } from 'vitest'
import {
  cartVoucherDeposit,
  checkoutPaymentTermsNote,
  voucherPaymentTermsNote,
} from './paymentTerms'

const TERMS = {
  payment_methods: ['bank_transfer'] as const,
  deposit_percent: 30,
  deposit_refundable: false,
  balance_due_days_before_arrival: 30,
}
const TODAY = '2031-01-10'

describe('checkoutPaymentTermsNote', () => {
  it('deposit today (non-refundable), the rest by arrival minus N days', () => {
    expect(checkoutPaymentTermsNote(TERMS, ['2031-03-12', '2031-03-10'], 'en', TODAY)).toMatch(
      /^30% deposit today \(non-refundable\), the rest by .*(Feb 8|8 Feb)/,
    )
  })

  it('German wording', () => {
    expect(checkoutPaymentTermsNote(TERMS, ['2031-03-10'], 'de', TODAY)).toMatch(
      /^Heute 30 % Anzahlung \(nicht erstattbar\), Rest bis /,
    )
  })

  it('refundable deposit with a due date: no "non-refundable"', () => {
    const note = checkoutPaymentTermsNote(
      { ...TERMS, deposit_refundable: true }, ['2031-03-10'], 'en', TODAY,
    )
    expect(note).toMatch(/^30% deposit today, the rest by /)
  })

  it('booked inside the window: due in full now, only the deposit rule remains', () => {
    expect(checkoutPaymentTermsNote(TERMS, ['2031-01-20'], 'en', TODAY)).toBe(
      'The 30% deposit is non-refundable.',
    )
    expect(
      checkoutPaymentTermsNote({ ...TERMS, deposit_refundable: true }, ['2031-01-20'], 'en', TODAY),
    ).toBeNull()
  })

  it('non-refundable without a due date', () => {
    expect(
      checkoutPaymentTermsNote(
        { ...TERMS, balance_due_days_before_arrival: null }, ['2031-03-10'], 'en', TODAY,
      ),
    ).toBe('30% deposit today (non-refundable).')
  })

  it('nothing by default, without a deposit, on site only, or an older API', () => {
    expect(
      checkoutPaymentTermsNote(
        { payment_methods: ['online'], deposit_percent: 30 }, ['2031-03-10'], 'en', TODAY,
      ),
    ).toBeNull()
    expect(
      checkoutPaymentTermsNote({ ...TERMS, deposit_percent: null }, ['2031-03-10'], 'en', TODAY),
    ).toBeNull()
    expect(
      checkoutPaymentTermsNote({ ...TERMS, payment_methods: ['on_site'] }, ['2031-03-10'], 'en', TODAY),
    ).toBeNull()
    expect(checkoutPaymentTermsNote(undefined, ['2031-03-10'], 'en', TODAY)).toBeNull()
  })

  it('omitPercent (the pay-now block is shown): only the non-refundable sentence remains', () => {
    expect(checkoutPaymentTermsNote(TERMS, ['2031-03-12'], 'en', TODAY, true)).toBe(
      'The deposit is non-refundable.',
    )
    expect(
      checkoutPaymentTermsNote({ ...TERMS, deposit_refundable: true }, ['2031-03-12'], 'en', TODAY, true),
    ).toBeNull()
  })
})

describe('cartVoucherDeposit', () => {
  const terms = { deposit_percent: 30 }

  it('a deposit remains only while it is less than what is left to pay', () => {
    expect(cartVoucherDeposit(terms, '180.00', '80.00')).toBe('exact')
    expect(cartVoucherDeposit(terms, '180.00', '54.00')).toBe('none')
    expect(cartVoucherDeposit(terms, '180.00', '40.00')).toBe('none')
    expect(cartVoucherDeposit({ deposit_percent: null }, '180.00', '80.00')).toBe('none')
  })

  it('a minimum or a round step moves it off the percentage', () => {
    expect(cartVoucherDeposit({ ...terms, deposit_min_amount: '70' }, '180.00', '80.00')).toBe(
      'adjusted',
    )
    expect(cartVoucherDeposit({ ...terms, deposit_min_amount: 90 }, '180.00', '80.00')).toBe('none')
    // 80.00 - 54.00 = 26.00, rounded down to 20.00: 60.00 is asked now.
    expect(cartVoucherDeposit({ ...terms, deposit_round_step: 10 }, '180.00', '80.00')).toBe(
      'adjusted',
    )
    // The rest would round to nothing: the whole amount is asked.
    expect(cartVoucherDeposit({ ...terms, deposit_round_step: 50 }, '180.00', '80.00')).toBe('none')
  })
})

describe('voucherPaymentTermsNote', () => {
  const refundable = { ...TERMS, deposit_refundable: true }
  const days = ['2031-03-12']

  it('names the due date of an adjusted deposit without a percentage', () => {
    expect(voucherPaymentTermsNote(refundable, days, 'adjusted', false, 'en', TODAY)).toMatch(
      /^A deposit is due today, the rest by /,
    )
    expect(voucherPaymentTermsNote(TERMS, days, 'adjusted', false, 'en', TODAY)).toMatch(
      /The deposit is non-refundable\.$/,
    )
  })

  it('keeps only the refund rule without a remaining deposit', () => {
    expect(voucherPaymentTermsNote(TERMS, days, 'none', false, 'en', TODAY)).toBe(
      'The deposit is non-refundable.',
    )
    expect(voucherPaymentTermsNote(refundable, days, 'none', false, 'en', TODAY)).toBeNull()
  })

  it('says nothing without an up-front payment', () => {
    expect(
      voucherPaymentTermsNote(
        { ...TERMS, payment_methods: ['on_site'] }, days, 'adjusted', false, 'en', TODAY,
      ),
    ).toBeNull()
  })
})
