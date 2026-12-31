/**
 * The review step and the ways to pay of the booking: one product, products with
 * a way in common, products without one (before the send and on the server's
 * 409), added products, and an API without the field.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Product } from '@/api/types'
import { HttpError, submitBooking } from '@/api/client'
import type { CartWays } from '@/lib/cartWays'
import { BookingForm } from './BookingForm'
import { inheritLine, type ExtraLine } from './crossSell'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return {
    ...actual,
    submitBooking: vi.fn(),
    getAvailability: vi.fn(async () => []),
    listProducts: vi.fn(async () => []),
    getOffers: vi.fn(async (b: Parameters<typeof actual.getOffers>[0]) =>
      (await import('@/api/mocks')).mockEvaluateOffers(b),
    ),
  }
})

function product(id: string, name: string): Product {
  return {
    product_id: id,
    slug: id,
    name,
    name_localized: null,
    short_description: null,
    short_description_localized: null,
    description: null,
    product_kind: 'service',
    service_time_shape: 'days_range',
    is_contiguous: true,
    duration_minutes: null,
    fixed_start_date: null,
    fixed_end_date: null,
    product_group_id: null,
    group_slug: null,
    group_name: null,
    sort_order: 0,
    sport_subcategory_codes: [],
    location_ids: [],
    needs_pickup: false,
    hotel_offering: 'none',
    hotel_location_id: null,
    price_per_unit: null,
    currency: 'EUR',
  } as Product
}

const FLIGHT = product('flight', 'Tandem flight')
const COURSE = product('course', 'Paragliding course')
const DAYS = ['2031-03-10']
const COURSE_LINE: ExtraLine = {
  ...inheritLine(COURSE, DAYS, 'x-o1', null),
  lineId: 'o1',
  offerId: 'offer-course',
  parentLineId: 'main',
  checking: false,
}

const BOOKER = {
  first_name: 'Ada',
  last_name: 'Lovelace',
  email: 'ada@example.com',
  phone: '+34 600 000 000',
  billing: {
    address_line1: 'Calle Mayor 1',
    address_line2: '',
    postal_code: '28013',
    city: 'Madrid',
    region: '',
    country: 'ES',
    company: '',
    tax_id: '',
    name: '',
  },
}

const CONFLICT: CartWays = {
  ways: [],
  conflict: [
    { productId: 'flight', name: 'Tandem flight', ways: ['on_site'] },
    { productId: 'course', name: 'Paragliding course', ways: ['card', 'paypal'] },
  ],
}

type Props = Partial<React.ComponentProps<typeof BookingForm>>

async function renderForm(props: Props = {}) {
  const view = render(
    <BookingForm
      widgetToken="tok"
      product={FLIGHT}
      selection={{ kind: 'days', selectedDays: DAYS }}
      booker={BOOKER}
      participants={[{ ...BOOKER, service_role_code: '' }]}
      pickupLocationId={null}
      paymentTerms={{ payment_methods: ['online'], deposit_percent: 30, deposit_refundable: false }}
      onBack={vi.fn()}
      onConfirmed={vi.fn()}
      {...props}
    />,
  )
  await act(async () => {})
  return view
}

const confirmButton = () => screen.getByRole('button', { name: /confirm booking/i })

beforeEach(() => {
  vi.mocked(submitBooking).mockReset()
})
afterEach(() => {
  vi.clearAllMocks()
})

describe('review step: ways to pay of the booking', () => {
  it('without the field: the operator terms, no line, no box', async () => {
    await renderForm()
    expect(screen.queryByTestId('review-ways')).toBeNull()
    expect(screen.queryByTestId('review-ways-conflict')).toBeNull()
    expect(screen.getByTestId('review-payment-terms')).toHaveTextContent(/30% deposit/)
    expect(confirmButton()).toBeEnabled()
  })

  it('a single product: its ways are listed and the terms follow them', async () => {
    await renderForm({ cartWays: { ways: ['on_site'], conflict: null } })
    expect(screen.getByTestId('review-ways')).toHaveTextContent('Ways to pay: on site')
    // Paid on site: no deposit to announce.
    expect(screen.queryByTestId('review-payment-terms')).toBeNull()
    expect(confirmButton()).toBeEnabled()
  })

  it('a way in common: listed, deposit terms stay', async () => {
    await renderForm({
      extraLines: [COURSE_LINE],
      onExtraLinesChange: vi.fn(),
      cartWays: { ways: ['card', 'paypal'], conflict: null },
    })
    expect(screen.getByTestId('review-ways')).toHaveTextContent('Ways to pay: card or PayPal')
    expect(screen.getByTestId('review-payment-terms')).toHaveTextContent(/30% deposit/)
  })

  it('nothing in common: names both, blocks Confirm and takes the added one out', async () => {
    const onExtraLinesChange = vi.fn()
    const onOpenCrossSellHint = vi.fn()
    await renderForm({
      extraLines: [COURSE_LINE],
      onExtraLinesChange,
      onOpenCrossSellHint,
      cartWays: CONFLICT,
    })
    const box = screen.getByTestId('review-ways-conflict')
    expect(box).toHaveTextContent('Please book these two separately')
    expect(box).toHaveTextContent('Tandem flight: on site')
    expect(box).toHaveTextContent('Paragliding course: card or PayPal')
    expect(box).toHaveTextContent('Remove one now and book it right after this one.')
    expect(confirmButton()).toBeDisabled()
    expect(screen.queryByTestId('review-ways')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Remove Paragliding course' }))
    const update = onExtraLinesChange.mock.lastCall![0] as (l: ExtraLine[]) => ExtraLine[]
    expect(update([COURSE_LINE])).toEqual([])

  })

  it.each([
    ['its own days', { days: ['2031-03-12', '2031-03-13'], quantity: 2 }, {}],
    [
      'its own start time',
      {
        mode: 'slot' as const,
        days: ['2031-03-12'],
        slot: { start_time: '14:00:00' } as ExtraLine['slot'],
      },
      { startTime: '14:00:00' },
    ],
    [
      'its own course window',
      { mode: 'window' as const, days: ['2031-05-04', '2031-05-05'], windowId: 'may' },
      { windowId: 'may' },
    ],
  ])('taking the main product out opens the added one with %s', async (_name, over, extra) => {
    const onOpenCrossSellHint = vi.fn()
    const line: ExtraLine = { ...COURSE_LINE, ...over }
    await renderForm({
      extraLines: [line],
      onExtraLinesChange: vi.fn(),
      onOpenCrossSellHint,
      cartWays: CONFLICT,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Remove Tandem flight' }))
    expect(onOpenCrossSellHint).toHaveBeenCalledExactlyOnceWith(
      { product_id: 'course' },
      { days: line.days, seats: 1, quantity: line.quantity, ...extra },
    )
  })

  it('carried units are shown, can be lowered, and go into the submit', async () => {
    vi.mocked(submitBooking).mockRejectedValue(new Error('stop here'))
    const onMainQuantityChange = vi.fn()
    await renderForm({ mainQuantity: { quantity: 2, max: 2 }, onMainQuantityChange })
    expect(screen.getByTestId('review-main-quantity-value')).toHaveTextContent('2')
    expect(screen.getByRole('button', { name: /increase tandem flight/i })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /decrease tandem flight/i }))
    expect(onMainQuantityChange).toHaveBeenCalledExactlyOnceWith(1)
    await act(async () => {
      fireEvent.click(confirmButton())
    })
    expect(vi.mocked(submitBooking).mock.lastCall![0].products[0]).toMatchObject({
      product_id: 'flight',
      quantity: 2,
    })
  })

  it('a line the guest cannot remove offers no button for it', async () => {
    await renderForm({
      extraLines: [{ ...COURSE_LINE, mandatory: true }],
      onExtraLinesChange: vi.fn(),
      cartWays: CONFLICT,
    })
    expect(screen.queryByRole('button', { name: 'Remove Paragliding course' })).toBeNull()
  })

  it('the 409 of the submit shows the same box until the cart changes', async () => {
    vi.mocked(submitBooking).mockRejectedValue(
      new HttpError(
        409,
        'Conflict',
        JSON.stringify({
          detail: {
            error: 'no_common_payment_method',
            message: 'These products cannot be paid together.',
            products: [
              { product_id: 'flight', name: 'Tandem flight', ways: ['on_site'] },
              { product_id: 'course', name: 'Paragliding course', ways: ['card', 'paypal'] },
            ],
          },
        }),
      ),
    )
    const onExtraLinesChange = vi.fn()
    const view = await renderForm({ extraLines: [COURSE_LINE], onExtraLinesChange })
    expect(screen.queryByTestId('review-ways-conflict')).toBeNull()
    await act(async () => {
      fireEvent.click(confirmButton())
    })
    const box = screen.getByTestId('review-ways-conflict')
    expect(box).toHaveTextContent('Please book these two separately')
    expect(box).toHaveTextContent('Paragliding course: card or PayPal')
    expect(screen.queryByTestId('review-error')).toBeNull()
    expect(confirmButton()).toBeDisabled()

    view.rerender(
      <BookingForm
        widgetToken="tok"
        product={FLIGHT}
        selection={{ kind: 'days', selectedDays: DAYS }}
        booker={BOOKER}
        participants={[{ ...BOOKER, service_role_code: '' }]}
        pickupLocationId={null}
        extraLines={[]}
        onExtraLinesChange={onExtraLinesChange}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    expect(screen.queryByTestId('review-ways-conflict')).toBeNull()
  })

  it('none of the ways works right now: whom to ask, booking still possible', async () => {
    await renderForm({ cartWays: { ways: [], conflict: null } })
    expect(screen.getByTestId('review-ways')).toHaveTextContent(
      'Please contact the organiser to arrange payment.',
    )
    expect(confirmButton()).toBeEnabled()
  })
})
