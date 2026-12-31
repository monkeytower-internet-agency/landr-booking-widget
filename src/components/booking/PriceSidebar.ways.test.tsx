/**
 * The sidebar takes the booking's ways to pay from the estimates and reports the
 * cart's to the review step.
 */
import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import * as client from '@/api/client'
import type { EstimateResponse, Product } from '@/api/types'
import { inheritLine, type ExtraLine } from './crossSell'
import PriceSidebar from './PriceSidebar'

function product(id: string, own?: Product['payment_methods']): Product {
  return {
    product_id: id,
    slug: id,
    name: id,
    name_localized: null,
    product_kind: 'service',
    service_time_shape: 'days_range',
    currency: 'EUR',
    payment_methods: own,
  } as unknown as Product
}

function estimate(id: string, over: Partial<EstimateResponse> = {}): EstimateResponse {
  return {
    line_items: [
      {
        product_id: id,
        label: id,
        qty: 1,
        units: 1,
        unit_price: '120.00',
        line_total: '120.00',
        paid_to: 'operator',
      },
    ],
    operator_total: '120.00',
    hotel_total: '0.00',
    grand_total: '120.00',
    currency: 'EUR',
    applied_rules: [],
    warnings: [],
    un_priceable: false,
    ...over,
  }
}

const DAYS = ['2031-03-10']

function added(own?: Product['payment_methods'], over: Partial<ExtraLine> = {}): ExtraLine {
  return {
    ...inheritLine(product('course', own), DAYS, 'x-o1', null),
    lineId: 'o1',
    offerId: 'offer-course',
    parentLineId: 'main',
    checking: false,
    ...over,
  }
}

function renderSidebar(
  estimates: Record<string, Partial<EstimateResponse>>,
  extraLines?: ExtraLine[],
) {
  vi.spyOn(client, 'estimateBookingPrice').mockImplementation(async (_t, id) =>
    estimate(id, estimates[id]),
  )
  const onCartWaysChange = vi.fn()
  render(
    <PriceSidebar
      operatorToken="tok"
      product={product('flight')}
      selectedDays={DAYS}
      participantCount={1}
      accommodationRooms={[]}
      offerPicks={[]}
      extraLines={extraLines}
      operatorName="Sky Club"
      paymentTerms={{ payment_methods: ['online'], deposit_percent: 30, deposit_refundable: false }}
      onCartWaysChange={onCartWaysChange}
    />,
  )
  return onCartWaysChange
}

const desktop = () => screen.getByTestId('price-sidebar-desktop')
// The report is sent from an effect, which can run after the text is on screen:
// every assertion on it waits.

afterEach(() => {
  vi.restoreAllMocks()
})

describe('PriceSidebar: ways to pay of the booking', () => {
  it('without the field: the operator setting, nothing reported', async () => {
    const report = renderSidebar({})
    await waitFor(() => expect(desktop()).toHaveTextContent('30% deposit'))
    expect(screen.queryByTestId('price-sidebar-pay-directly')).toBeNull()
    await waitFor(() => expect(report).toHaveBeenLastCalledWith(null))
  })

  it('a product paid on site: "pay directly", no deposit, for an operator that takes cards', async () => {
    const report = renderSidebar({ flight: { ways_to_pay: ['on_site'] } })
    await waitFor(() =>
      expect(desktop()).toHaveTextContent("You pay Sky Club directly — there's no online payment."),
    )
    expect(desktop()).not.toHaveTextContent('deposit')
    await waitFor(() =>
      expect(report).toHaveBeenLastCalledWith({ ways: ['on_site'], conflict: null }),
    )
  })

  it('an added product without a way in common is reported with both names', async () => {
    const report = renderSidebar(
      { flight: { ways_to_pay: ['on_site'] }, course: { ways_to_pay: ['card', 'paypal'] } },
      [added(['card', 'paypal'])],
    )
    await waitFor(() =>
      expect(report).toHaveBeenLastCalledWith({
        ways: [],
        conflict: [
          { productId: 'flight', name: 'flight', nameLocalized: null, ways: ['on_site'] },
          { productId: 'course', name: 'course', nameLocalized: null, ways: ['card', 'paypal'] },
        ],
      }),
    )
  })

  it('an extra without its own choice follows the product it belongs to', async () => {
    const report = renderSidebar({ flight: { ways_to_pay: ['on_site'] } }, [added()])
    await waitFor(() => expect(desktop()).toHaveTextContent('240'))
    await waitFor(() =>
      expect(report).toHaveBeenLastCalledWith({ ways: ['on_site'], conflict: null }),
    )
  })

  it('a line paid to the pilot never causes it', async () => {
    // Its own choice and nothing in common: only "paid to the pilot" keeps it out.
    const report = renderSidebar(
      {
        flight: { ways_to_pay: ['on_site'] },
        course: {
          ways_to_pay: ['card'],
          line_items: estimate('course').line_items.map((l) => ({ ...l, paid_to: 'performer' })),
        },
      },
      [added(['card'])],
    )
    await waitFor(() => expect(desktop()).toHaveTextContent('240'))
    await waitFor(() =>
      expect(report).toHaveBeenLastCalledWith({ ways: ['on_site'], conflict: null }),
    )
  })

  it('a cart in which nothing costs anything is never a conflict', async () => {
    const free = (id: string) =>
      estimate(id).line_items.map((l) => ({ ...l, unit_price: '0.00', line_total: '0.00' }))
    const report = renderSidebar(
      {
        flight: { ways_to_pay: ['on_site'], line_items: free('flight') },
        course: { ways_to_pay: ['card'], line_items: free('course') },
      },
      [added(['card'])],
    )
    await waitFor(() =>
      expect(report).toHaveBeenLastCalledWith({ ways: ['on_site'], conflict: null }),
    )
  })

  it('carried units are priced on top and no one-unit split is shown', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockImplementation(async (_t, id) => estimate(id))
    render(
      <PriceSidebar
        operatorToken="tok"
        product={product('flight')}
        selectedDays={DAYS}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
        mainQuantity={3}
      />,
    )
    await waitFor(() => expect(desktop()).toHaveTextContent('360'))
    expect(client.estimateBookingPrice).toHaveBeenCalledTimes(2)
    // One row for the three units.
    expect(desktop()).not.toHaveTextContent('240')
    expect(desktop().querySelectorAll('li').length).toBe(1)
  })
})
