/** The page behind the on-site QR code, one test per state. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { HttpError } from '@/api/client'

import { OfferPage } from './OfferPage'

const { mocks } = vi.hoisted(() => ({
  mocks: {
    getBookingByToken: vi.fn<(token: string) => Promise<unknown>>(),
    getBookingDetails: vi.fn<(token: string) => Promise<unknown>>(),
    getOnSitePaymentPage: vi.fn<(token: string, session?: string | null) => Promise<unknown>>(),
    initiatePayment: vi.fn<(body: unknown) => Promise<unknown>>(),
    capturePayPalPayment: vi.fn<(token: string, paymentId: string) => Promise<unknown>>(),
  },
}))

vi.mock('@/api/client', async () => ({
  ...(await vi.importActual<typeof import('@/api/client')>('@/api/client')),
  ...mocks,
}))

const TOKEN = 'abc123.1999999999.os.sig'
const BASE = `http://stub.invalid/pay/${TOKEN}`

const page = (over: Record<string, unknown> = {}) => ({
  state: 'open',
  operator_name: 'Example Tours',
  booking_reference: 'AB12CD34',
  amount: '224.00',
  currency: 'EUR',
  card: true,
  paypal: true,
  payment: null,
  ...over,
})
const card = (state: string) => ({ state, amount: '224.00', currency: 'EUR' })
const refusal = (status: number, error: string) =>
  new HttpError(status, 'x', JSON.stringify({ detail: { error } }))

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

const renderPage = () => render(<OfferPage token={TOKEN} mode="pay" />)
const click = async (testId: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(testId))
  })
}

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset())
  visit()
})
afterEach(() => {
  // Never the booking routes: the on-site token opens none of them.
  expect(mocks.getBookingByToken).not.toHaveBeenCalled()
  expect(mocks.getBookingDetails).not.toHaveBeenCalled()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('on-site link', () => {
  it('shows only who, the amount and the ways to pay', async () => {
    mocks.getOnSitePaymentPage.mockResolvedValue(page())
    renderPage()
    const open = await screen.findByTestId('onsite-open')
    expect(open).toHaveTextContent('Example Tours · #AB12CD34')
    expect(open).toHaveTextContent('€224.00')
    expect(open).toHaveTextContent('Amount due')
    expect(screen.getByTestId('pay-way-card')).toHaveTextContent('Pay €224.00 by card')
    expect(screen.getByTestId('pay-way-paypal')).toHaveTextContent('Pay €224.00 with')
    expect(screen.getAllByRole('button')).toHaveLength(2)
    await waitFor(() => expect(document.title).toBe('Payment Example Tours'))
  })

  it('starts the chosen way with this token', async () => {
    mocks.getOnSitePaymentPage.mockResolvedValue(page())
    mocks.initiatePayment.mockResolvedValue({
      checkout_url: 'https://checkout.invalid/go',
      amount: 224,
    })
    renderPage()
    await screen.findByTestId('onsite-open')
    await click('pay-way-card')
    expect(mocks.initiatePayment).toHaveBeenCalledWith({
      booking_token: TOKEN,
      way: 'card',
      return_url: `${BASE}?paid=1`,
      cancel_url: `${BASE}?paid=cancelled`,
    })
    expect(visited).toEqual(['https://checkout.invalid/go'])
  })

  it('AC-03: back from the card page, asks until the money is in', async () => {
    vi.useFakeTimers()
    visit('?paid=1&card_session=cs_test_1')
    mocks.getOnSitePaymentPage
      .mockResolvedValueOnce(page({ payment: card('checking') }))
      .mockResolvedValue(
        page({ state: 'nothing_due', amount: null, payment: card('received') }),
      )
    renderPage()
    await act(async () => {})

    expect(mocks.getOnSitePaymentPage).toHaveBeenCalledWith(TOKEN, 'cs_test_1')
    expect(screen.getByTestId('pay-checking')).toHaveTextContent('One payment is enough')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000)
    })
    const done = screen.getByTestId('onsite-received')
    expect(done).toHaveTextContent('Payment complete')
    expect(done).toHaveTextContent('Paid by card€224.00')
  })

  it('received with something added since: shows the rest and how to pay it', async () => {
    visit('?paid=1&card_session=cs_test_1')
    mocks.getOnSitePaymentPage.mockResolvedValue(
      page({ amount: '35.00', payment: card('received') }),
    )
    renderPage()
    const done = await screen.findByTestId('onsite-received')
    expect(done).toHaveTextContent('Still to pay€35.00')
    expect(screen.getByTestId('pay-way-card')).toHaveTextContent('Pay €35.00 by card')
  })

  it('card page came to nothing: says so and offers both again', async () => {
    visit('?paid=1&card_session=cs_test_1')
    mocks.getOnSitePaymentPage.mockResolvedValue(page({ payment: card('nothing_taken') }))
    renderPage()
    expect(await screen.findByTestId('onsite-open')).toHaveTextContent("You haven't been charged")
    expect(screen.getByTestId('pay-ways')).toBeInTheDocument()
  })

  it.each([
    ['checking', 'pay-checking'],
    ['nothing_due', 'onsite-nothing-due'],
    ['not_payable', 'onsite-ask-guide'],
    ['no_way', 'onsite-ask-guide'],
    ['expired', 'onsite-expired'],
  ])('state %s has no way to pay', async (state, testId) => {
    mocks.getOnSitePaymentPage.mockResolvedValue(
      page({ state, amount: null, card: false, paypal: false }),
    )
    renderPage()
    expect(await screen.findByTestId(testId)).toBeInTheDocument()
    expect(screen.queryByTestId('pay-ways')).not.toBeInTheDocument()
  })

  it('a code too old to read asks for a new one', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.getOnSitePaymentPage.mockRejectedValue(refusal(403, 'invalid_token'))
    renderPage()
    expect(await screen.findByTestId('onsite-expired')).toBeInTheDocument()
  })

  it('a start refused with link_expired asks for a new code', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.getOnSitePaymentPage.mockResolvedValue(page())
    mocks.initiatePayment.mockRejectedValue(refusal(403, 'link_expired'))
    renderPage()
    await screen.findByTestId('onsite-open')
    await click('pay-way-card')
    expect(await screen.findByTestId('onsite-expired')).toBeInTheDocument()
  })

  async function refuseInProgress() {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.initiatePayment.mockRejectedValue(refusal(409, 'payment_in_progress'))
    renderPage()
    await act(async () => {})
    await click('pay-way-card')
    await act(async () => {})
  }
  const later = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(3000)
    })

  it('payment_in_progress, card money not booked yet: keeps asking until it is', async () => {
    mocks.getOnSitePaymentPage
      .mockResolvedValueOnce(page())
      .mockResolvedValueOnce(page())
      .mockResolvedValue(page({ state: 'nothing_due', amount: null }))
    await refuseInProgress()

    expect(screen.getByTestId('pay-checking')).toHaveTextContent('One payment is enough')
    expect(screen.queryByTestId('pay-ways')).not.toBeInTheDocument()
    await later()
    expect(screen.getByTestId('onsite-nothing-due')).toBeInTheDocument()
  })

  it('payment_in_progress, PayPal ends without money: the page is open again', async () => {
    mocks.getOnSitePaymentPage
      .mockResolvedValueOnce(page())
      .mockResolvedValueOnce(page({ state: 'checking', amount: null }))
      .mockResolvedValue(page())
    await refuseInProgress()

    expect(screen.getByTestId('pay-checking')).toBeInTheDocument()
    await later()
    expect(screen.getByTestId('onsite-open')).toBeInTheDocument()
    expect(screen.queryByTestId('onsite-note')).not.toBeInTheDocument()
  })

  it('payment_in_progress, then less is owed: says a payment arrived', async () => {
    mocks.getOnSitePaymentPage
      .mockResolvedValueOnce(page())
      .mockResolvedValue(page({ amount: '35.00' }))
    await refuseInProgress()
    expect(screen.getByTestId('onsite-note')).toHaveTextContent('Payment received')
    expect(screen.getByTestId('onsite-open')).toHaveTextContent('€35.00')
  })

  it.each([
    ['expired', 'onsite-expired'],
    ['nothing_due', 'onsite-nothing-due'],
    ['checking', 'pay-checking'],
    ['not_payable', 'onsite-ask-guide'],
  ])('declined on PayPal and the page is %s: shows that', async (state, testId) => {
    visit('?paypal_payment=pay-9')
    mocks.capturePayPalPayment.mockResolvedValue({
      payment_id: 'pay-9',
      state: 'declined',
      amount: '224.00',
      currency: 'EUR',
      rest_amount: '224.00',
      new_amount: '224.00',
    })
    mocks.getOnSitePaymentPage.mockResolvedValue(
      page({ state, amount: null, card: false, paypal: false }),
    )
    renderPage()
    expect(await screen.findByTestId(testId)).toBeInTheDocument()
    expect(screen.queryByTestId('pay-declined')).not.toBeInTheDocument()
    expect(screen.queryByTestId('pay-ways')).not.toBeInTheDocument()
  })

  it('another payment started meanwhile: asks again and says so', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.getOnSitePaymentPage.mockResolvedValue(page())
    mocks.initiatePayment.mockRejectedValue(refusal(409, 'payment_replaced'))
    renderPage()
    await screen.findByTestId('onsite-open')
    await click('pay-way-card')
    expect(await screen.findByTestId('onsite-note')).toHaveTextContent('Another payment was started')
    expect(mocks.getOnSitePaymentPage).toHaveBeenCalledTimes(2)
  })

  it('back from PayPal: takes the named payment and shows it', async () => {
    visit('?paypal_payment=pay-9')
    mocks.capturePayPalPayment.mockResolvedValue({
      payment_id: 'pay-9',
      state: 'received',
      amount: '224.00',
      currency: 'EUR',
      deposit: false,
      rest_amount: '0.00',
    })
    renderPage()
    expect(await screen.findByTestId('offer-paid')).toHaveTextContent('Paid with PayPal€224.00')
    expect(mocks.capturePayPalPayment).toHaveBeenCalledWith(TOKEN, 'pay-9')
  })
})
