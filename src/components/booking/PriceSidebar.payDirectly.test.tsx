import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as client from '@/api/client'
import type { EstimateResponse, Product } from '@/api/types'
import PriceSidebar from './PriceSidebar'

const PRODUCT = {
  product_id: '00000000-0000-0000-0000-000000000001',
  slug: 'tandem-classic',
  name: 'Tandem Classic',
  name_localized: null,
  short_description: null,
  short_description_localized: null,
  description: null,
  product_kind: 'service',
  service_time_shape: 'time_slot',
  is_contiguous: false,
  duration_minutes: 25,
  fixed_start_date: null,
  fixed_end_date: null,
  product_group_id: null,
  group_slug: null,
  group_name: null,
  sort_order: 0,
  sport_subcategory_codes: [],
  location_ids: [],
  needs_pickup: false,
  hotel_offering: 'optional',
  hotel_location_id: null,
  price_per_unit: null,
  currency: 'EUR',
} as unknown as Product

const ESTIMATE: EstimateResponse = {
  line_items: [
    {
      product_id: 'svc',
      label: 'Tandem Classic',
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
}

function renderSidebar(extra: {
  payDirectly?: boolean
  operatorName?: string | null
  paymentTerms?: React.ComponentProps<typeof PriceSidebar>['paymentTerms']
  estimate?: EstimateResponse
}) {
  const { estimate, ...props } = extra
  vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(estimate ?? ESTIMATE)
  render(
    <PriceSidebar
      operatorToken="tok"
      product={PRODUCT}
      selectedDays={['2031-03-10']}
      participantCount={1}
      accommodationRooms={[]}
      offerPicks={[]}
      {...props}
    />,
  )
}

describe('PriceSidebar: operator without online payment', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows the price with "pay directly to <operator>"', async () => {
    renderSidebar({ payDirectly: true, operatorName: 'Sky Club' })
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-pay-directly').length).toBeGreaterThan(0)
    })
    const desktop = screen.getByTestId('price-sidebar-desktop')
    expect(desktop).toHaveTextContent('120')
    expect(desktop).toHaveTextContent("You pay Sky Club directly — there's no online payment.")
  })

  it('shows the German wording for a German browser', async () => {
    const spy = vi.spyOn(navigator, 'language', 'get').mockReturnValue('de-DE')
    try {
      renderSidebar({ payDirectly: true, operatorName: 'Sky Club' })
      await waitFor(() => {
        expect(screen.getAllByTestId('price-sidebar-pay-directly').length).toBeGreaterThan(0)
      })
      expect(screen.getByTestId('price-sidebar-desktop')).toHaveTextContent(
        'Sie zahlen direkt bei Sky Club, nicht online.',
      )
    } finally {
      spy.mockRestore()
    }
  })

  it('uses generic wording when the operator has no name', async () => {
    renderSidebar({ payDirectly: true, operatorName: null })
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-pay-directly').length).toBeGreaterThan(0)
    })
    expect(screen.getByTestId('price-sidebar-desktop')).toHaveTextContent(
      "You pay the operator directly — there's no online payment.",
    )
  })

  it('shows no such line for an operator that takes online payment', async () => {
    renderSidebar({ operatorName: 'Sky Club' })
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-amount-due').length).toBeGreaterThan(0)
    })
    expect(screen.queryAllByTestId('price-sidebar-pay-directly')).toHaveLength(0)
  })
})


describe('PriceSidebar: payment terms before booking', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('states the non-refundable deposit and the balance due date in the summary', async () => {
    renderSidebar({
      paymentTerms: {
        payment_methods: ['bank_transfer'],
        deposit_percent: 30,
        deposit_refundable: false,
        balance_due_days_before_arrival: 30,
      },
    })
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-payment-terms').length).toBeGreaterThan(0)
    })
    // selectedDays 2031-03-10 minus 30 days = 8 Feb 2031.
    expect(screen.getByTestId('price-sidebar-desktop')).toHaveTextContent(
      /30% deposit today \(non-refundable\), the rest by .*(Feb 8|8 Feb)/,
    )
  })

  it('shows nothing extra with default terms', async () => {
    renderSidebar({ paymentTerms: { payment_methods: ['online'], deposit_percent: 30 } })
    await waitFor(() => {
      expect(screen.getByTestId('price-sidebar-desktop')).toHaveTextContent('120')
    })
    expect(screen.queryByTestId('price-sidebar-payment-terms')).not.toBeInTheDocument()
  })

  it('with the pay-now block shown, the percent sentence is dropped and non-refundable stays', async () => {
    renderSidebar({
      estimate: {
        ...ESTIMATE,
        charge_plan: {
          amount_now: '30.00', rest_amount: '90.00', is_deposit: true,
          deposit_percent: 10, adjusted: 'rounding', currency: 'EUR',
        },
      },
      paymentTerms: {
        payment_methods: ['bank_transfer'],
        deposit_percent: 10,
        deposit_refundable: false,
        deposit_round_step: 10,
        balance_due_days_before_arrival: 30,
      },
    })
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-charge-plan').length).toBeGreaterThan(0)
    })
    const desktop = screen.getByTestId('price-sidebar-desktop')
    expect(desktop).toHaveTextContent(/Pay now/)
    expect(desktop).toHaveTextContent(/Rest by/)
    expect(desktop).not.toHaveTextContent(/10% deposit today/)
    expect(desktop).toHaveTextContent('The deposit is non-refundable.')
  })
})

describe('PriceSidebar: deposit top block (landr-21f4f)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const PLAN = {
    amount_now: '30.00', rest_amount: '90.00', is_deposit: true,
    deposit_percent: 25, adjusted: 'none' as const, currency: 'EUR',
  }
  const TERMS = {
    payment_methods: ['online'] as const,
    deposit_percent: 25,
    deposit_round_step: 10,
    balance_due_days_before_arrival: 30,
  }

  it('does not say "You pay now" over the full total when a deposit plan is shown', async () => {
    renderSidebar({ estimate: { ...ESTIMATE, charge_plan: PLAN }, paymentTerms: TERMS })
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-charge-plan').length).toBeGreaterThan(0)
    })
    const op = screen.getByTestId('price-sidebar-desktop')
    expect(op).not.toHaveTextContent('You pay now')
    expect(screen.getByTestId('price-sidebar-mobile-toggle')).toHaveTextContent('Pay now')
    expect(screen.getByTestId('price-sidebar-mobile-toggle')).toHaveTextContent('30.00')
    expect(screen.getByTestId('price-sidebar-mobile-toggle')).not.toHaveTextContent('120.00')
  })

  it('keeps today\'s top block without a deposit plan', async () => {
    renderSidebar({})
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-amount-due').length).toBeGreaterThan(0)
    })
    expect(screen.getByTestId('price-sidebar-desktop')).toHaveTextContent('You pay now')
    expect(screen.getByTestId('price-sidebar-mobile-toggle')).toHaveTextContent('120.00')
  })
})

describe('PriceSidebar: plain percent deposit (landr-kcly2)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })
  const plan = {
    amount_now: '36.00', rest_amount: '84.00', is_deposit: true,
    deposit_percent: 30, adjusted: 'none', currency: 'EUR',
  } as const

  it('an online operator with a plain 30% deposit shows total, pay now and the rest', async () => {
    renderSidebar({
      estimate: { ...ESTIMATE, charge_plan: plan },
      paymentTerms: { payment_methods: ['online'], deposit_percent: 30, balance_due_days_before_arrival: 30 },
    })
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-charge-now').length).toBeGreaterThan(0)
    })
    const desktop = screen.getByTestId('price-sidebar-desktop')
    expect(desktop).toHaveTextContent('120')
    expect(screen.getAllByTestId('price-sidebar-charge-now')[0]).toHaveTextContent('36')
    expect(screen.getAllByTestId('price-sidebar-charge-rest')[0]).toHaveTextContent('84')
    expect(desktop).toHaveTextContent(/Rest by/)
  })

  it('a bank-transfer-only operator keeps its own wording (no pay-now lines)', async () => {
    renderSidebar({
      estimate: { ...ESTIMATE, charge_plan: plan },
      paymentTerms: { payment_methods: ['bank_transfer'], deposit_percent: 30 },
    })
    await waitFor(() => {
      expect(screen.getByTestId('price-sidebar-desktop')).toHaveTextContent('120')
    })
    expect(screen.queryByTestId('price-sidebar-charge-now')).not.toBeInTheDocument()
  })
})

describe('PriceSidebar: party not eligible (landr-yzx6h)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('clears the old price and names the age limit', async () => {
    const spy = vi.spyOn(client, 'estimateBookingPrice').mockResolvedValueOnce(ESTIMATE)
    const { rerender } = render(
      <PriceSidebar operatorToken="tok" product={PRODUCT} selectedDays={['2031-03-10']}
        participantCount={1} accommodationRooms={[]} offerPicks={[]} />,
    )
    await waitFor(() => {
      expect(screen.getByTestId('price-sidebar-desktop')).toHaveTextContent('120')
    })
    spy.mockRejectedValueOnce(
      new client.HttpError(
        422, 'Unprocessable', JSON.stringify({
          detail: {
            error: 'product_not_eligible', product_id: 'p', reason_key: 'guest_attr_all.age',
            reason_params: { op: 'gte', value: 10 },
          },
        }),
      ),
    )
    rerender(
      <PriceSidebar operatorToken="tok" product={PRODUCT} selectedDays={['2031-03-10']}
        participantCount={2} accommodationRooms={[]} offerPicks={[]} />,
    )
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-not-eligible').length).toBeGreaterThan(0)
    })
    const desktop = screen.getByTestId('price-sidebar-desktop')
    expect(desktop).toHaveTextContent("Not bookable for your party: This accommodation doesn't accept guests under 10.")
    expect(desktop).not.toHaveTextContent('120')
  })
})
