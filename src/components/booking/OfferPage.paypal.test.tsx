/**
 * Card on top and PayPal below on the payment page, and what the page says
 * after paying, one test per state.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { HttpError } from '@/api/client'
import { readAttempt, saveAttempt } from '@/lib/checkoutAttempt'

import { OfferPage } from './OfferPage'

const { mocks } = vi.hoisted(() => ({
  mocks: {
    getBookingByToken: vi.fn<(token: string) => Promise<unknown>>(),
    getBookingDetails: vi.fn<(token: string) => Promise<unknown>>(),
    initiatePayment: vi.fn<(body: unknown) => Promise<unknown>>(),
    capturePayPalPayment: vi.fn<(token: string, paymentId: string) => Promise<unknown>>(),
    acceptOffer: vi.fn<(token: string) => Promise<unknown>>(),
  },
}))

vi.mock('@/api/client', async () => ({
  ...(await vi.importActual<typeof import('@/api/client')>('@/api/client')),
  ...mocks,
}))

const TOKEN = 'abc123.1999999999.sig'
const BASE = `http://stub.invalid/pay/${TOKEN}`

function offer(over: Record<string, unknown> = {}, payment: Record<string, unknown> | null = {}) {
  return {
    booking_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    customer_semantic_state: 'confirmed',
    cancellation_deadline: null,
    operator_name: 'Example Tours',
    totals: { gross_total: 280, tax_total: 0, net_total: 280, balance_due: 280, currency: 'EUR' },
    customer: { first_name: 'Jane', last_name: 'Doe', email: 'jane@example.com' },
    product_lines: [
      {
        product_id: 'p1',
        name: 'Tandem flight',
        name_localized: null,
        date_range_start: '2027-01-16',
        date_range_end: '2027-01-16',
        selected_days: ['2027-01-16'],
        quantity: 2,
      },
    ],
    participants: [],
    payment:
      payment === null
        ? null
        : {
            methods: ['online'],
            online_available: true,
            paypal_available: true,
            amount_now: '56.00',
            bank: null,
            ...payment,
          },
    charge_plan: {
      amount_now: '56.00',
      rest_amount: '224.00',
      is_deposit: true,
      adjusted: 'none',
      currency: 'EUR',
    },
    ...over,
  }
}

const started = (over: Record<string, unknown> = {}) => ({
  checkout_url: 'https://checkout.invalid/go',
  payment_id: 'pay-1',
  stripe_payment_intent_id: null,
  amount: 56,
  rest_amount: '224.00',
  currency: 'EUR',
  balance_due: 280,
  balance_due_date: null,
  ...over,
})

const withBalance = (due: number) =>
  offer({
    totals: { gross_total: 280, tax_total: 0, net_total: 280, balance_due: due, currency: 'EUR' },
  })

const answer = (over: Record<string, unknown> = {}) => ({
  payment_id: 'pay-1',
  state: 'received',
  reason: null,
  amount: '56.00',
  currency: 'EUR',
  deposit: true,
  rest_amount: '224.00',
  balance_due_date: null,
  new_amount: null,
  ...over,
})

let visited: string[] = []

function visit(search = '') {
  visited = []
  const stub = {
    ...window.location,
    search,
    origin: 'http://stub.invalid',
    pathname: `/pay/${TOKEN}`,
  }
  Object.defineProperty(stub, 'href', {
    get: () => `${BASE}${search}`,
    set: (url: string) => void visited.push(url),
  })
  Object.defineProperty(window, 'location', { configurable: true, value: stub })
}

const renderPay = () => render(<OfferPage token={TOKEN} mode="pay" />)
const click = async (testId: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(testId))
  })
}

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset())
  window.sessionStorage.clear()
  visit()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('the ways to pay', () => {
  it('AC-01: card first with the card marks, PayPal with its logo below', async () => {
    mocks.getBookingByToken.mockResolvedValue(offer())
    renderPay()

    const card = await screen.findByTestId('pay-way-card')
    const paypal = screen.getByTestId('pay-way-paypal')
    expect(card.compareDocumentPosition(paypal)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(card).toHaveTextContent('Pay €56.00 by card')
    expect(card).toHaveTextContent('Mastercard')
    expect(card.querySelector('img[alt="Visa"]')).not.toBeNull()
    expect(paypal).toHaveTextContent('Pay €56.00 with')
    const logo = paypal.querySelector('img[alt="PayPal"]')
    expect(logo).not.toBeNull()
    // Files of the app: nothing is fetched from PayPal.
    expect(logo!.getAttribute('src')).not.toContain('paypalobjects')
    expect(screen.queryByTestId('offer-accept-pay-btn')).not.toBeInTheDocument()
  })

  it.each([
    ['an API without PayPal', { paypal_available: undefined }],
    ['PayPal off', { paypal_available: false }],
  ])('AC-02: %s leaves the page as before', async (_name, payment) => {
    mocks.getBookingByToken.mockResolvedValue(offer({}, payment))
    mocks.initiatePayment.mockResolvedValue(started({ amount: 280 }))
    renderPay()

    expect(await screen.findByTestId('offer-accept-pay-btn')).toHaveTextContent('Pay now')
    expect(screen.queryByTestId('pay-ways')).not.toBeInTheDocument()
    await click('offer-accept-pay-btn')
    expect(mocks.initiatePayment).toHaveBeenCalledExactlyOnceWith({
      booking_token: TOKEN,
      return_url: `${BASE}?paid=1`,
      cancel_url: `${BASE}?paid=cancelled`,
    })
    expect(visited).toEqual(['https://checkout.invalid/go'])
  })

  it('PayPal only: just the PayPal button', async () => {
    mocks.getBookingByToken.mockResolvedValue(offer({}, { online_available: false }))
    renderPay()
    expect(await screen.findByTestId('pay-way-paypal')).toBeInTheDocument()
    expect(screen.queryByTestId('pay-way-card')).not.toBeInTheDocument()
  })

  it('card names the way and keeps what was owed for the return', async () => {
    mocks.getBookingByToken.mockResolvedValue(offer())
    mocks.initiatePayment.mockResolvedValue(started())
    renderPay()
    await screen.findByTestId('pay-way-card')
    await click('pay-way-card')

    expect(mocks.initiatePayment).toHaveBeenCalledExactlyOnceWith({
      booking_token: TOKEN,
      way: 'card',
      return_url: `${BASE}?paid=1`,
      cancel_url: `${BASE}?paid=cancelled`,
    })
    expect(visited).toEqual(['https://checkout.invalid/go'])
    expect(readAttempt(TOKEN, 'card')).toEqual({
      way: 'card',
      due: 280,
      gross: 280,
      amount: 56,
      restBy: null,
    })
  })

  it('PayPal opens by redirect, returning to this page', async () => {
    mocks.getBookingByToken.mockResolvedValue(offer())
    mocks.initiatePayment.mockResolvedValue(started())
    renderPay()
    await screen.findByTestId('pay-way-paypal')
    await click('pay-way-paypal')

    expect(mocks.initiatePayment).toHaveBeenCalledExactlyOnceWith({
      booking_token: TOKEN,
      way: 'paypal',
      return_url: BASE,
      cancel_url: `${BASE}?paid=cancelled`,
    })
    expect(visited).toEqual(['https://checkout.invalid/go'])
  })

  it('shows another figure than the button before leaving (rounded at PayPal)', async () => {
    mocks.getBookingByToken.mockResolvedValue(offer())
    mocks.initiatePayment.mockResolvedValue(started({ amount: 57, rest_amount: '223.00' }))
    renderPay()
    await screen.findByTestId('pay-way-paypal')
    await click('pay-way-paypal')

    expect(screen.getByTestId('pay-confirm-amount')).toHaveTextContent('€57.00')
    expect(visited).toEqual([])
    await click('pay-confirm-btn')
    expect(visited).toEqual(['https://checkout.invalid/go'])
  })

  it('PayPal gone since the page loaded: says so and shows what is left', async () => {
    mocks.getBookingByToken
      .mockResolvedValueOnce(offer())
      .mockResolvedValue(offer({}, { paypal_available: false }))
    mocks.initiatePayment.mockRejectedValue(
      new HttpError(409, 'Conflict', JSON.stringify({ detail: { error: 'paypal_unavailable' } })),
    )
    renderPay()
    await screen.findByTestId('pay-way-paypal')
    await click('pay-way-paypal')

    expect(await screen.findByTestId('pay-note')).toHaveTextContent("PayPal isn't available")
    expect(screen.queryByTestId('pay-way-paypal')).not.toBeInTheDocument()
    expect(screen.getByTestId('offer-accept-pay-btn')).toBeInTheDocument()
  })
})

describe('back from PayPal', () => {
  beforeEach(() => visit('?paypal_payment=pay-1'))

  it('AC-03: says nothing about the money until the server has', () => {
    mocks.capturePayPalPayment.mockReturnValue(new Promise(() => {}))
    renderPay()
    expect(screen.getByTestId('offer-payment-verifying')).toBeInTheDocument()
    expect(screen.queryByText(/received|complete/i)).not.toBeInTheDocument()
    expect(mocks.capturePayPalPayment).toHaveBeenCalledWith(TOKEN, 'pay-1')
  })

  it('AC-03: a paid deposit says so and shows the rest', async () => {
    mocks.capturePayPalPayment.mockResolvedValue(answer())
    renderPay()
    const card = await screen.findByTestId('pay-deposit-received')
    expect(card).toHaveTextContent('Deposit received')
    expect(card).toHaveTextContent('Paid with PayPal€56.00')
    expect(card).toHaveTextContent('Pay on site€224.00')
  })

  it('a rest due before arrival is named by its date', async () => {
    mocks.capturePayPalPayment.mockResolvedValue(answer({ balance_due_date: '2027-01-02' }))
    renderPay()
    expect(await screen.findByTestId('pay-result-rest')).toHaveTextContent(/Rest by .*2/)
  })

  it('AC-03: all paid', async () => {
    mocks.capturePayPalPayment.mockResolvedValue(
      answer({ amount: '280.00', deposit: false, rest_amount: '0.00' }),
    )
    renderPay()
    const card = await screen.findByTestId('offer-paid')
    expect(card).toHaveTextContent('Payment complete')
    expect(screen.queryByTestId('pay-result-rest')).not.toBeInTheDocument()
  })

  it('checking: no way to pay again, and asks until PayPal has decided', async () => {
    vi.useFakeTimers()
    mocks.capturePayPalPayment
      .mockResolvedValueOnce(answer({ state: 'checking' }))
      .mockResolvedValue(answer())
    renderPay()
    await act(async () => {})

    expect(screen.getByTestId('pay-checking')).toHaveTextContent('PayPal is checking the payment')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000)
    })
    expect(screen.getByTestId('pay-deposit-received')).toBeInTheDocument()
    expect(mocks.capturePayPalPayment).toHaveBeenCalledTimes(2)
  })

  it('checking stops asking after ten minutes', async () => {
    vi.useFakeTimers()
    mocks.capturePayPalPayment.mockResolvedValue(answer({ state: 'checking' }))
    renderPay()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30 * 60_000)
    })
    // 20 times in the first minute, then every 10 s: inside the hourly limit.
    expect(mocks.capturePayPalPayment.mock.calls.length).toBe(75)
  })

  it('declined: retry with PayPal or card', async () => {
    mocks.capturePayPalPayment.mockResolvedValue(
      answer({ state: 'declined', reason: 'INSTRUMENT_DECLINED', new_amount: '56.00' }),
    )
    mocks.getBookingByToken.mockResolvedValue(offer())
    mocks.initiatePayment.mockResolvedValue(started())
    renderPay()

    const paypal = await screen.findByTestId('pay-way-paypal')
    const card = screen.getByTestId('pay-declined')
    expect(card).toHaveTextContent('PayPal declined the payment')
    expect(card).toHaveTextContent("You haven't been charged")
    expect(card).toHaveTextContent('or pay by card here')
    expect(paypal).toHaveTextContent('Try again with')
    expect(screen.getByTestId('pay-way-card')).toHaveTextContent('Pay €56.00 by card')
    await click('pay-way-paypal')
    expect(mocks.initiatePayment).toHaveBeenCalledWith(expect.objectContaining({ way: 'paypal' }))
    expect(visited).toEqual(['https://checkout.invalid/go'])
  })

  it('nothing taken because the price changed: before, now and the rest', async () => {
    mocks.capturePayPalPayment.mockResolvedValue(
      answer({
        state: 'nothing_taken',
        reason: 'amount_changed',
        rest_amount: '320.00',
        new_amount: '64.00',
      }),
    )
    mocks.getBookingByToken.mockResolvedValue(offer({}, { amount_now: '64.00' }))
    renderPay()

    expect(await screen.findByTestId('pay-way-paypal')).toHaveTextContent('Pay €64.00 with')
    const card = screen.getByTestId('pay-amount-changed')
    expect(card).toHaveTextContent('Please check the new amount')
    expect(card).toHaveTextContent('Before€56.00')
    expect(card).toHaveTextContent('Pay now€64.00')
    expect(card).toHaveTextContent('Pay on site€256.00')
    expect(screen.getByTestId('pay-way-card')).toHaveTextContent('Pay €64.00 by card')
  })

  it('nothing taken (not_approved) says why and offers both again', async () => {
    mocks.capturePayPalPayment.mockResolvedValue(
      answer({ state: 'nothing_taken', reason: 'not_approved', new_amount: '56.00' }),
    )
    mocks.getBookingByToken.mockResolvedValue(offer())
    renderPay()
    expect(await screen.findByTestId('pay-nothing-taken')).toHaveTextContent(
      "PayPal didn't complete the payment",
    )
    expect(await screen.findByTestId('pay-way-paypal')).toBeInTheDocument()
  })

  it('paid by card meanwhile: never offers to pay again, reads until it is booked', async () => {
    vi.useFakeTimers()
    saveAttempt(TOKEN, { way: 'paypal', due: 280, gross: 280, amount: 56, restBy: null })
    mocks.capturePayPalPayment.mockResolvedValue(
      answer({
        state: 'nothing_taken',
        reason: 'paid_by_card',
        rest_amount: '280.00',
        new_amount: '56.00',
      }),
    )
    mocks.getBookingByToken
      .mockResolvedValueOnce(offer())
      .mockResolvedValue(withBalance(224))
    renderPay()
    await act(async () => {})

    const card = screen.getByTestId('pay-nothing-taken')
    expect(card).toHaveTextContent('paid by card, so PayPal took nothing')
    expect(screen.queryByTestId('pay-ways')).not.toBeInTheDocument()
    expect(screen.queryByTestId('pay-result-rest')).not.toBeInTheDocument()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000)
    })
    expect(screen.getByTestId('pay-result-rest')).toHaveTextContent('Pay on site€224.00')
    expect(screen.queryByTestId('pay-ways')).not.toBeInTheDocument()
  })

  it.each([
    ['a card deposit arrived', 224, '56.00', 'Pay on site€224.00'],
    ['nothing is due any more', 0, null, 'Nothing left to pay'],
  ])('amount_changed because %s: already received', async (_name, due, newAmount, text) => {
    saveAttempt(TOKEN, { way: 'paypal', due: 280, gross: 280, amount: 56, restBy: null })
    mocks.capturePayPalPayment.mockResolvedValue(
      answer({
        state: 'nothing_taken',
        reason: 'amount_changed',
        rest_amount: `${due}.00`,
        new_amount: newAmount,
      }),
    )
    mocks.getBookingByToken.mockResolvedValue(withBalance(due))
    renderPay()

    const card = await screen.findByTestId('pay-already-received')
    expect(card).toHaveTextContent('Payment already received')
    expect(card).toHaveTextContent(text)
    expect(card).not.toHaveTextContent("haven't been charged")
    expect(card).not.toHaveTextContent('price of your booking changed')
    expect(screen.queryByTestId('pay-ways')).not.toBeInTheDocument()
  })

  it('declined with PayPal and card both gone: no empty box, a way on', async () => {
    mocks.capturePayPalPayment.mockResolvedValue(
      answer({ state: 'declined', new_amount: '56.00' }),
    )
    mocks.getBookingByToken.mockResolvedValue(
      offer({}, { online_available: false, paypal_available: false }),
    )
    renderPay()
    await screen.findByRole('button', { name: 'Continue' })
    expect(screen.queryByTestId('pay-ways')).not.toBeInTheDocument()
    expect(screen.getByTestId('pay-declined')).not.toHaveTextContent('Choose another')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    })
    expect(visited).toEqual([`http://stub.invalid/pay/${TOKEN}`])
  })

  it('a booking that can no longer be paid offers no retry', async () => {
    mocks.capturePayPalPayment.mockResolvedValue(
      answer({ state: 'nothing_taken', reason: 'booking_not_live', new_amount: '56.00' }),
    )
    renderPay()
    expect(await screen.findByTestId('pay-nothing-taken')).toHaveTextContent('can no longer be paid')
    expect(screen.queryByTestId('pay-ways')).not.toBeInTheDocument()
    expect(mocks.getBookingByToken).not.toHaveBeenCalled()
  })

  it('no answer: neutral words, never a confirmation', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.capturePayPalPayment.mockRejectedValue(new Error('offline'))
    renderPay()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000)
    })
    expect(screen.getByTestId('offer-payment-unknown')).toBeInTheDocument()
    expect(mocks.capturePayPalPayment).toHaveBeenCalledTimes(5)
  })
})

describe('back from the card page with a deposit', () => {
  beforeEach(() => visit('?paid=1'))
  const afterDeposit = (totals: Record<string, unknown> = {}) =>
    offer({
      totals: { gross_total: 280, tax_total: 0, net_total: 280, balance_due: 224, currency: 'EUR', ...totals },
    })

  it('AC-03: received once the server balance dropped by it', async () => {
    saveAttempt(TOKEN, { way: 'card', due: 280, gross: 280, amount: 56, restBy: null })
    mocks.getBookingByToken.mockResolvedValue(afterDeposit())
    renderPay()
    const card = await screen.findByTestId('pay-deposit-received')
    expect(card).toHaveTextContent('Paid by card€56.00')
    expect(card).toHaveTextContent('Pay on site€224.00')
  })

  it.each([
    ['the balance has not moved', { balance_due: 280 }],
    ['the price changed too', { gross_total: 250, balance_due: 224 }],
  ])('keeps confirming while %s', async (_name, totals) => {
    vi.useFakeTimers()
    saveAttempt(TOKEN, { way: 'card', due: 280, gross: 280, amount: 56, restBy: null })
    mocks.getBookingByToken.mockResolvedValue(afterDeposit(totals))
    renderPay()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000)
    })
    expect(screen.getByTestId('offer-payment-pending')).toBeInTheDocument()
  })

  it('the address alone proves nothing', async () => {
    vi.useFakeTimers()
    mocks.getBookingByToken.mockResolvedValue(afterDeposit())
    renderPay()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000)
    })
    expect(screen.getByTestId('offer-payment-pending')).toBeInTheDocument()
  })
})

describe('refused with payment_in_progress: the page keeps asking', () => {
  const refused = () =>
    new HttpError(409, 'Conflict', JSON.stringify({ detail: { error: 'payment_in_progress' } }))
  const noPayPalPayment = () =>
    new HttpError(404, 'Not Found', JSON.stringify({ detail: { error: 'payment_not_found' } }))

  async function refuseCard() {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.initiatePayment.mockRejectedValue(refused())
    renderPay()
    await act(async () => {})
    await click('pay-way-card')
    await act(async () => {})
  }
  const later = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(3000)
    })

  it('a PayPal payment: follows it, declined shows by itself', async () => {
    mocks.getBookingByToken.mockResolvedValue(offer())
    mocks.capturePayPalPayment
      .mockResolvedValueOnce(answer({ state: 'checking' }))
      .mockResolvedValueOnce(answer({ state: 'checking' }))
      .mockResolvedValue(answer({ state: 'declined', new_amount: '56.00' }))
    await refuseCard()

    expect(mocks.capturePayPalPayment).toHaveBeenNthCalledWith(1, TOKEN)
    expect(screen.getByTestId('pay-checking')).toHaveTextContent('PayPal is checking')
    await later()
    expect(screen.getByTestId('pay-declined')).toBeInTheDocument()
  })

  it('a card payment being booked: shows it once the balance dropped', async () => {
    mocks.getBookingByToken
      .mockResolvedValueOnce(offer())
      .mockResolvedValueOnce(offer())
      .mockResolvedValue(withBalance(224))
    mocks.capturePayPalPayment.mockRejectedValue(noPayPalPayment())
    await refuseCard()

    expect(screen.getByTestId('pay-checking')).toHaveTextContent('One payment is enough')
    expect(screen.queryByTestId('pay-ways')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument()
    await later()
    const card = screen.getByTestId('pay-deposit-received')
    expect(card).toHaveTextContent('Payment received')
    expect(card).toHaveTextContent('Pay on site€224.00')
  })

  it('paid in full meanwhile', async () => {
    mocks.getBookingByToken.mockResolvedValueOnce(offer()).mockResolvedValue(withBalance(0))
    mocks.capturePayPalPayment.mockRejectedValue(noPayPalPayment())
    await refuseCard()
    expect(screen.getByTestId('offer-paid')).toHaveTextContent('Payment complete')
  })

  it('the price changed meanwhile: back to the page with the new figures', async () => {
    mocks.getBookingByToken
      .mockResolvedValueOnce(offer())
      .mockResolvedValue(
        offer({
          totals: { gross_total: 320, tax_total: 0, net_total: 320, balance_due: 320, currency: 'EUR' },
        }),
      )
    mocks.capturePayPalPayment.mockRejectedValue(noPayPalPayment())
    await refuseCard()
    expect(screen.getByTestId('offer-balance-due')).toHaveTextContent('€320.00')
    expect(screen.getByTestId('pay-ways')).toBeInTheDocument()
  })
})

describe('offer page: a start that fails right after Accept & pay', () => {
  const unaccepted = (payment: Record<string, unknown>) =>
    offer({ offer_requires_acceptance: true, offer_accepted_at: null }, payment)
  const unavailable = () =>
    new HttpError(503, 'Unavailable', JSON.stringify({ detail: { error: 'try_again' } }))
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.getBookingDetails.mockResolvedValue({ pending: false, forms: [] })
    mocks.acceptOffer.mockResolvedValue({
      offer_accepted_at: '2026-12-30T10:00:00Z',
      offer_hotel_pending: false,
      payment_allowed: true,
    })
  })

  it('without PayPal: stays accepted, Try again shows Pay now', async () => {
    mocks.getBookingByToken.mockResolvedValue(unaccepted({ paypal_available: false }))
    mocks.initiatePayment.mockRejectedValue(unavailable())
    render(<OfferPage token={TOKEN} />)
    await screen.findByTestId('offer-accept-pay-btn')
    await click('offer-accept-pay-btn')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    })
    expect(screen.getByTestId('offer-accept-pay-btn')).toHaveTextContent('Pay now')
  })

  it('with PayPal: the confirm stop keeps the offer accepted', async () => {
    mocks.getBookingByToken.mockResolvedValue(unaccepted({}))
    mocks.initiatePayment.mockResolvedValue(started({ amount: 57, rest_amount: '223.00' }))
    render(<OfferPage token={TOKEN} />)
    expect(await screen.findByTestId('pay-way-paypal')).toHaveTextContent('Accept & pay')
    await click('pay-way-paypal')
    expect(screen.getByTestId('pay-confirm-amount')).toBeInTheDocument()
    expect(screen.getByTestId('offer-description')).toHaveTextContent(/accepted/i)
  })
})

describe('payment page: ways to pay of the booking', () => {
  it('PayPal only: only the PayPal button', async () => {
    mocks.getBookingByToken.mockResolvedValue(
      offer({}, { online_available: false, paypal_available: true, ways_to_pay: ['paypal'] }),
    )
    render(<OfferPage token={TOKEN} mode="pay" />)
    expect(await screen.findByTestId('pay-way-paypal')).toBeInTheDocument()
    expect(screen.queryByTestId('pay-way-card')).toBeNull()
    expect(screen.queryByTestId('offer-pay-contact')).toBeNull()
  })

  it('none works right now: whom to ask, no button', async () => {
    mocks.getBookingByToken.mockResolvedValue(
      offer(
        {},
        { methods: [], online_available: false, paypal_available: false, ways_to_pay: [] },
      ),
    )
    render(<OfferPage token={TOKEN} mode="pay" />)
    expect(await screen.findByTestId('offer-pay-contact')).toHaveTextContent(
      'Please contact Example Tours to arrange payment.',
    )
    expect(screen.queryByTestId('pay-ways')).toBeNull()
    expect(screen.queryByTestId('offer-accept-pay-btn')).toBeNull()
    expect(screen.getByTestId('offer-description')).not.toHaveTextContent(/below/i)
  })

  it('refused at the click because none works: the same sentence', async () => {
    mocks.getBookingByToken.mockResolvedValue(offer({}, { paypal_available: false }))
    mocks.initiatePayment.mockRejectedValue(
      new HttpError(
        409,
        'Conflict',
        JSON.stringify({
          detail: {
            error: 'payment_mode_not_online',
            reason: 'payment_mode=None',
            payment_methods: [],
          },
        }),
      ),
    )
    render(<OfferPage token={TOKEN} mode="pay" />)
    const button = await screen.findByTestId('offer-accept-pay-btn')
    await act(async () => {
      fireEvent.click(button)
    })
    expect(screen.getByTestId('offer-pay-mode-not-online')).toHaveTextContent(
      'Please contact Example Tours to arrange payment.',
    )
  })
})
