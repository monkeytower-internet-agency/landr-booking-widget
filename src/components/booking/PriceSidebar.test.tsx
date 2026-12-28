import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as client from '@/api/client'
import type { EstimateResponse, Product } from '@/api/types'
import { EMBEDDED_ATTR } from '@/lib/autoHeight'
import { inheritLine } from './crossSell'
import PriceSidebar from './PriceSidebar'
import { newPick } from './offerCart'
import { evalOffer } from './offerFixtures'

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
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
    ...overrides,
  }
}

const SAMPLE: EstimateResponse = {
  line_items: [
    {
      product_id: 'svc',
      label: 'Guided Day Dive',
      qty: 1,
      units: 3,
      unit_price: '60.00',
      line_total: '180.00',
      paid_to: 'operator',
    },
    {
      product_id: 'room',
      label: 'Single Room',
      qty: 1,
      units: 4,
      unit_price: '49.00',
      line_total: '196.00',
      paid_to: 'hotel',
    },
    {
      product_id: 'bf',
      label: 'Breakfast',
      qty: 2,
      units: 4,
      unit_price: '10.00',
      line_total: '80.00',
      paid_to: 'hotel',
    },
  ],
  operator_total: '180.00',
  hotel_total: '276.00',
  grand_total: '456.00',
  currency: 'EUR',
  applied_rules: [
    {
      kind: 'per_total_days_tier',
      detail: {
        days: 3,
        tier: { threshold_min: 3 },
        base_tier: { threshold_min: 1, amount_per_unit: 90 },
      },
    },
  ],
  warnings: [],
  un_priceable: false,
}

describe('PriceSidebar (landr-qez0)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders the operator/hotel split with booking total and a discount tag (landr-kat8)', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(SAMPLE)
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23', '2026-05-24', '2026-05-25']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    await waitFor(() => {
      // landr-kat8: the grand-total testid is replaced by
      // price-sidebar-amount-due (operator-only) + a separate hotel
      // pill. Both render on desktop and mobile.
      expect(
        screen.getAllByTestId('price-sidebar-amount-due').length,
      ).toBeGreaterThan(0)
    })
    const desktop = screen.getByTestId('price-sidebar-desktop')
    expect(desktop).toHaveTextContent('Booking overview')
    expect(desktop).toHaveTextContent('You pay now')
    // landr-kat8: hotel pill header replaces the old "Pay at hotel" label.
    expect(desktop).toHaveTextContent('At-hotel total')
    expect(desktop).toHaveTextContent('Guided Day Dive')
    expect(desktop).toHaveTextContent('Single Room')
    expect(desktop).toHaveTextContent('Breakfast')
    // Booking total = operator only (180), NOT the old grand_total (456).
    const bookingTotal = desktop.querySelector(
      '[data-testid="price-sidebar-amount-due"]',
    )
    expect(bookingTotal?.textContent).toMatch(/Amount due/)
    expect(bookingTotal?.textContent).toMatch(/180/)
    expect(bookingTotal?.textContent).not.toMatch(/456/)
    // Hotel pill carries its own subtotal (276) and the caveat copy.
    const hotelSection = desktop.querySelector(
      '[data-testid="price-sidebar-hotel-section"]',
    )
    expect(hotelSection?.textContent).toMatch(/276/)
    const caveat = desktop.querySelector(
      '[data-testid="price-sidebar-hotel-caveat"]',
    )
    expect(caveat?.textContent).toMatch(/Paid directly to the hotel at check-in/)
    expect(caveat?.textContent).toMatch(/Not included in your booking total/)
    expect(desktop).toHaveTextContent('Multi-day discount')
  })

  it('labels the product line in the guest language (landr-752vu)', async () => {
    const lang = vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('de-DE')
    const product = { ...makeProduct(), name: 'Tour en canoa', name_localized: { de: 'Kanutour' } }
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue({
      ...SAMPLE,
      line_items: [{ ...SAMPLE.line_items[0]!, product_id: product.product_id, label: 'Tour en canoa' }],
    })
    render(
      <PriceSidebar
        operatorToken="para42"
        product={product}
        selectedDays={['2026-05-23']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    const desktop = await screen.findByTestId('price-sidebar-desktop')
    await waitFor(() => expect(desktop).toHaveTextContent('Kanutour'))
    expect(desktop).not.toHaveTextContent('Tour en canoa')
    lang.mockRestore()
  })

  it('shows the "Calculating…" placeholder before the first response lands', () => {
    vi.spyOn(client, 'estimateBookingPrice').mockImplementation(
      () => new Promise(() => {}),
    )
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    expect(screen.getAllByText(/Calculating/).length).toBeGreaterThan(0)
  })

  it('renders only the operator section when no hotel-paid lines are present', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue({
      ...SAMPLE,
      line_items: SAMPLE.line_items.filter((li) => li.paid_to === 'operator'),
      hotel_total: '0.00',
      grand_total: '180.00',
      applied_rules: [],
    })
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23', '2026-05-24', '2026-05-25']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    await waitFor(() => {
      expect(
        screen.getAllByTestId('price-sidebar-operator-section').length,
      ).toBeGreaterThan(0)
    })
    expect(screen.queryAllByTestId('price-sidebar-hotel-section')).toHaveLength(
      0,
    )
  })

  it('falls back to a friendly message when the API errors and no prior data exists', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockRejectedValue(
      new Error('500 boom'),
    )
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    await waitFor(() => {
      expect(
        screen.getAllByText(/you'll see your final total at confirmation/i)
          .length,
      ).toBeGreaterThan(0)
    })
  })

  it('exposes the price error as ONE live alert, also with the mobile drawer open', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockRejectedValue(new Error('500 boom'))
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
        debounceMs={0}
      />,
    )
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(1))
    fireEvent.click(screen.getByTestId('price-sidebar-mobile-toggle'))
    await waitFor(() =>
      expect(screen.getAllByTestId('price-sidebar-error')).toHaveLength(2),
    )
    expect(screen.getAllByRole('alert')).toHaveLength(1)
  })
})

describe('PriceSidebar — day chips + hotel span + names (landr-2wyi)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders one chip per selected day in the operator section (contiguous selection)', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(SAMPLE)
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-25', '2026-05-26', '2026-05-27']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    await waitFor(() => {
      expect(screen.getAllByTestId('day-chips').length).toBeGreaterThan(0)
    })
    const desktop = screen.getByTestId('price-sidebar-desktop')
    // Each picked day shows as its own chip — weekday + day + month.
    // Locale-agnostic regex: match any "<weekday short>, <month> <day>"
    // or "<weekday short> <day> <month>" the test env's Intl produces.
    expect(desktop).toHaveTextContent(/25/)
    expect(desktop).toHaveTextContent(/Mon/)
    expect(desktop).toHaveTextContent(/Tue/)
    expect(desktop).toHaveTextContent(/Wed/)
    // Three discrete chips inside the operator section.
    const chips = desktop.querySelectorAll(
      '[data-testid="day-chips"] [data-day]',
    )
    expect(chips.length).toBe(3)
  })

  it('labels the day chips in the widget locale, not the browser default', async () => {
    vi.stubGlobal('navigator', { ...navigator, language: 'de-DE' })
    try {
      vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(SAMPLE)
      render(
        <PriceSidebar
          operatorToken="para42"
          product={makeProduct()}
          selectedDays={['2026-11-09', '2026-11-11']}
          participantCount={1}
          accommodationRooms={[]}
          offerPicks={[]}
        />,
      )
      await waitFor(() => {
        expect(screen.getAllByTestId('day-chips').length).toBeGreaterThan(0)
      })
      const chips = screen
        .getByTestId('price-sidebar-desktop')
        .querySelectorAll('[data-testid="day-chips"] [data-day]')
      expect(chips[0]).toHaveTextContent('Mo., 9. Nov.')
      expect(chips[1]).toHaveTextContent('Mi., 11. Nov.')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('shows a companion add-on line on its own picked days, not the whole stay', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue({
      ...SAMPLE,
      line_items: [
        ...SAMPLE.line_items.filter((li) => li.product_id === 'svc'),
        { product_id: 'bike', label: 'City bike', qty: 3, units: 2, unit_price: '12.00', line_total: '72.00', paid_to: 'operator' },
      ],
    })
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12']}
        participantCount={3}
        accommodationRooms={[]}
        offerPicks={[
          {
            ...newPick(
              evalOffer('of-bike', { product_id: 'bike', binding: 'free', schedule: 'subset' }),
              'main',
              'o1',
              ['2026-11-10', '2026-11-12'],
            ),
            quantity: 3,
          },
        ]}
      />,
    )
    await waitFor(() => {
      expect(screen.getAllByTestId('day-chips').length).toBeGreaterThan(1)
    })
    const lists = screen.getByTestId('price-sidebar-desktop').querySelectorAll('[data-testid="day-chips"]')
    expect(lists[0].querySelectorAll('[data-day]')).toHaveLength(4)
    expect([...lists[1].querySelectorAll('[data-day]')].map((e) => e.getAttribute('data-day'))).toEqual([
      '2026-11-10',
      '2026-11-12',
    ])
  })

  it('shows one day chip for a last_day line and the cleaning fee on check-out day', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue({
      ...SAMPLE,
      line_items: [
        {
          product_id: 'stay',
          label: 'Studio',
          qty: 1,
          units: 3,
          unit_price: '85.00',
          line_total: '295.00',
          cleaning_fee: '40.00',
          paid_to: 'operator',
        },
        { product_id: 'late', label: 'Late check-out', qty: 1, units: 1, unit_price: '25.00', line_total: '25.00', paid_to: 'operator' },
      ],
      stay: { check_in: '2026-11-09', check_out: '2026-11-12', nights: 3, cleaning_fee: '40.00', errors: [] },
    })
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct({ product_kind: 'stay' })}
        selectedDays={['2026-11-09', '2026-11-10', '2026-11-11']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[
          newPick(
            evalOffer('of-late', { product_id: 'late', schedule: 'last_day' }),
            'main',
            'o1',
            [],
          ),
        ]}
      />,
    )
    const fee = (await screen.findAllByTestId('price-sidebar-cleaning-fee'))[0]!
    expect(fee.textContent).toMatch(/Cleaning fee · .*Nov.*12.*40/)
    const desktop = screen.getByTestId('price-sidebar-desktop')
    await waitFor(() => expect(desktop.querySelectorAll('[data-testid="day-chips"]').length).toBeGreaterThan(0))
    const chips = [...desktop.querySelectorAll('[data-testid="day-chips"]')].map((l) =>
      [...l.querySelectorAll('[data-day]')].map((e) => e.getAttribute('data-day')),
    )
    expect(chips).toContainEqual(['2026-11-12'])
  })

  it('lists per-guest on-site extras as one line (landr-l3uod)', async () => {
    const bf = (guest: string) => ({
      product_id: 'bf',
      label: 'Breakfast',
      qty: 1,
      units: 7,
      unit_price: '12.00',
      line_total: '84.00',
      paid_to: 'operator' as const,
      collection: 'on_site' as const,
      collection_amount: '84.00',
      participant_ids: [guest],
    })
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue({
      ...SAMPLE,
      line_items: [SAMPLE.line_items[0], bf('g1'), bf('g2')],
      operator_total: '180.00',
      hotel_total: '0.00',
      grand_total: '348.00',
      amount_due: '180.00',
      on_site_total: '168.00',
    })
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23']}
        participantCount={2}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    const group = await screen.findByTestId('price-sidebar-on-site')
    expect(group.querySelectorAll('li')).toHaveLength(1)
    expect(group.querySelector('li')!.textContent).toMatch(/Breakfast.*168/)
  })

  it('shows the qty x nights sub-line on a merged on-site row (landr-ckguc)', async () => {
    const bf = (guest: string) => ({
      product_id: 'bf',
      label: 'Breakfast',
      qty: 1,
      units: 7,
      unit_price: '12.00',
      line_total: '84.00',
      paid_to: 'operator' as const,
      collection: 'on_site' as const,
      collection_amount: '84.00',
      participant_ids: [guest],
    })
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue({
      ...SAMPLE,
      line_items: [SAMPLE.line_items[0], bf('g1'), bf('g2')],
      operator_total: '180.00',
      hotel_total: '0.00',
      grand_total: '348.00',
      amount_due: '180.00',
      on_site_total: '168.00',
    })
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23']}
        participantCount={2}
        accommodationRooms={[{ productId: 'room', quantity: 1 }]}
        offerPicks={[]}
      />,
    )
    const group = await screen.findByTestId('price-sidebar-on-site')
    expect(group.querySelectorAll('li')).toHaveLength(1)
    expect(group.querySelector('li')!.textContent).toMatch(/2 × 7 nights/)
  })

  it('lists an on-site line in its own group with on_site_total, apart from the amount due', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue({
      ...SAMPLE,
      line_items: [
        SAMPLE.line_items[0],
        {
          product_id: 'towel',
          label: 'Towel hire',
          qty: 2,
          units: 1,
          unit_price: '5.00',
          line_total: '10.00',
          paid_to: 'operator',
          collection: 'on_site',
          collection_amount: '10.00',
        },
      ],
      operator_total: '180.00',
      hotel_total: '0.00',
      grand_total: '190.00',
      amount_due: '180.00',
      on_site_total: '10.00',
    })
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23']}
        participantCount={2}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    const group = await screen.findByTestId('price-sidebar-on-site')
    expect(group.textContent).toContain('Towel hire')
    expect(screen.getByTestId('price-sidebar-on-site-total').textContent).toMatch(/10/)
    // The group holds only the on-site line; the operator block keeps the rest.
    expect(group.textContent).not.toContain('Guided Day Dive')
    const due = screen.getAllByTestId('price-sidebar-amount-due')[0]
    expect(due.textContent).toMatch(/180/)
    expect(due.textContent).not.toMatch(/190/)
  })

  it('renders separate chips (not a contiguous range) for a NON-contiguous selection', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(SAMPLE)
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        // 25 + 27 skipping 26 — the regression chips guard against.
        selectedDays={['2026-05-25', '2026-05-27']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    await waitFor(() => {
      expect(screen.getAllByTestId('day-chips').length).toBeGreaterThan(0)
    })
    const desktop = screen.getByTestId('price-sidebar-desktop')
    // Two chips, NOT a "25 → 27" range.
    const chips = desktop.querySelectorAll(
      '[data-testid="day-chips"] [data-day]',
    )
    expect(chips.length).toBe(2)
    expect(desktop).toHaveTextContent(/Mon/) // 25
    expect(desktop).toHaveTextContent(/Wed/) // 27
    // The middle day (Tue 26) is NOT in any chip.
    const chipsText = Array.from(chips).map((c) => c.textContent ?? '')
    expect(chipsText.some((t) => /Tue/.test(t))).toBe(false)
  })

  it('renders the explicit hotel span with weekday + nights above the hotel rows', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(SAMPLE)
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        // Guided days 25, 26, 27 → check-in Sun 24, check-out Thu 28
        // (deriveStayWindow shifts ±1 day; 3 days → 4 nights).
        selectedDays={['2026-05-25', '2026-05-26', '2026-05-27']}
        participantCount={1}
        accommodationRooms={[{ productId: 'room', quantity: 1 }]}
        offerPicks={[]}
      />,
    )
    await waitFor(() => {
      expect(
        screen.getAllByTestId('price-sidebar-hotel-span').length,
      ).toBeGreaterThan(0)
    })
    const desktop = screen.getByTestId('price-sidebar-desktop')
    const span = desktop.querySelector(
      '[data-testid="price-sidebar-hotel-span"]',
    )
    // Weekday is asserted explicitly to lock the spec's "with weekday"
    // requirement. Day/month digits are asserted separately so the test
    // tolerates US-style ("Sun, May 24") vs EU-style ("Sun 24 May").
    expect(span?.textContent).toMatch(/Sun/)
    expect(span?.textContent).toMatch(/Thu/)
    expect(span?.textContent).toMatch(/24/)
    expect(span?.textContent).toMatch(/28/)
    expect(span?.textContent).toMatch(/4 nights/)
  })

  it('omits the hotel span when there are no hotel-paid line items', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue({
      ...SAMPLE,
      line_items: SAMPLE.line_items.filter((li) => li.paid_to === 'operator'),
      hotel_total: '0.00',
      grand_total: '180.00',
      applied_rules: [],
    })
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-25', '2026-05-26', '2026-05-27']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    await waitFor(() => {
      expect(
        screen.getAllByTestId('price-sidebar-operator-section').length,
      ).toBeGreaterThan(0)
    })
    expect(screen.queryAllByTestId('price-sidebar-hotel-span')).toHaveLength(0)
  })

  it('renders the participant names line under the Booking overview header', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(SAMPLE)
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-25']}
        participantCount={2}
        participantNames={['Ada', 'Grace']}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    const desktop = screen.getByTestId('price-sidebar-desktop')
    const names = desktop.querySelector('[data-testid="price-sidebar-names"]')
    expect(names?.textContent).toMatch(/Ada/)
    expect(names?.textContent).toMatch(/Grace/)
    expect(names?.textContent).toMatch(/For/)
  })

  // landr-kat8: dedicated coverage for the hotel pill restructure.
  // Spec: booking total = operator only; hotel rendered as a distinct
  // visual pill with a header, per-line breakdown, subtotal, and an
  // explicit "paid at check-in" caveat. Mobile collapsed bar shows the
  // booking total + a small "+ €X at hotel" sub-line.
  it('booking total reflects operator only, not operator + hotel (landr-kat8)', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(SAMPLE)
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23', '2026-05-24', '2026-05-25']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    await waitFor(() =>
      expect(
        screen.getAllByTestId('price-sidebar-amount-due').length,
      ).toBeGreaterThan(0),
    )
    const desktop = screen.getByTestId('price-sidebar-desktop')
    const bookingTotal = desktop.querySelector(
      '[data-testid="price-sidebar-amount-due"]',
    )
    // 180 = operator_total, NOT 456 (operator + hotel).
    expect(bookingTotal?.textContent).toMatch(/180/)
    expect(bookingTotal?.textContent).not.toMatch(/456/)
  })

  it('hotel pill carries the explicit pay-at-check-in caveat (landr-kat8)', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(SAMPLE)
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23', '2026-05-24', '2026-05-25']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    await waitFor(() =>
      expect(
        screen.getAllByTestId('price-sidebar-hotel-caveat').length,
      ).toBeGreaterThan(0),
    )
    const desktop = screen.getByTestId('price-sidebar-desktop')
    const caveat = desktop.querySelector(
      '[data-testid="price-sidebar-hotel-caveat"]',
    )
    expect(caveat?.textContent).toMatch(/Paid directly to the hotel at check-in/)
    expect(caveat?.textContent).toMatch(/Not included in your booking total/)
    // Hotel pill also gets its own subtotal-bearing row.
    const hotelTotal = desktop.querySelector(
      '[data-testid="price-sidebar-hotel-total"]',
    )
    expect(hotelTotal?.textContent).toMatch(/276/)
  })

  it('mobile collapsed bar shows booking total + "+ €X at hotel" sub-line (landr-kat8)', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(SAMPLE)
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    await waitFor(() =>
      expect(
        screen.getAllByTestId('price-sidebar-mobile-athotel').length,
      ).toBeGreaterThan(0),
    )
    const mobile = screen.getByTestId('price-sidebar-mobile')
    expect(mobile.textContent).toMatch(/Amount due/)
    expect(mobile.textContent).toMatch(/180/) // operator only
    const athotel = mobile.querySelector(
      '[data-testid="price-sidebar-mobile-athotel"]',
    )
    expect(athotel?.textContent).toMatch(/at hotel/)
    expect(athotel?.textContent).toMatch(/276/)
  })

  it('hides the mobile at-hotel sub-line when there are no hotel lines (landr-kat8)', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue({
      ...SAMPLE,
      line_items: SAMPLE.line_items.filter((li) => li.paid_to === 'operator'),
      hotel_total: '0.00',
      grand_total: '180.00',
      applied_rules: [],
    })
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    await waitFor(() =>
      expect(
        screen.getAllByTestId('price-sidebar-amount-due').length,
      ).toBeGreaterThan(0),
    )
    expect(
      screen.queryByTestId('price-sidebar-mobile-athotel'),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByTestId('price-sidebar-hotel-caveat'),
    ).not.toBeInTheDocument()
  })

  // landr-8s6c: each discount tag now carries a plain-language
  // explanation of why the price dropped — the consecutive-day count
  // + the applied per-day rate — so the customer sees the multi-day
  // rate working, not just a terse "Streak discount" pill.
  it('renders the consecutive-day explanation under a per_streak_tier discount tag (landr-8s6c)', async () => {
    // Realistic Para42 guided-day fixture: a 3-day consecutive run
    // priced at €75/day via the streak brackets (1-2=90, 3-5=75).
    const streakSample: EstimateResponse = {
      line_items: [
        {
          product_id: 'svc',
          label: 'Guided Day Dive',
          qty: 1,
          units: 3,
          unit_price: '75.00',
          line_total: '225.00',
          paid_to: 'operator',
        },
      ],
      operator_total: '225.00',
      hotel_total: '0.00',
      grand_total: '225.00',
      currency: 'EUR',
      applied_rules: [
        {
          kind: 'per_streak_tier',
          detail: {
            streaks: [[3, 75.0]],
            per_participant: false,
            participants: null,
          },
        },
      ],
      warnings: [],
      un_priceable: false,
    }
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(streakSample)
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23', '2026-05-24', '2026-05-25']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    await waitFor(() =>
      expect(
        screen.getAllByTestId('price-sidebar-discount-explanation').length,
      ).toBeGreaterThan(0),
    )
    const desktop = screen.getByTestId('price-sidebar-desktop')
    // Terse tag still present.
    expect(desktop).toHaveTextContent('Streak discount')
    // The WHY is now explicit.
    const explanation = desktop.querySelector(
      '[data-testid="price-sidebar-discount-explanation"]',
    )
    // landr-8sk6l: heading shares the chip's line, just above the explanation.
    const discount = desktop.querySelector('[data-testid="price-sidebar-discount"]')
    expect(discount?.textContent).toMatch(/Streak discount\s*Multi-day rate applied/)
    expect(explanation?.textContent).toMatch(/3 consecutive days/)
    expect(explanation?.textContent).toMatch(/75/)
    expect(explanation?.textContent).toMatch(/\/day/)
    // landr-8sk6l: the block sits inside the price breakdown, before Amount
    // due, so Grand total is the sidebar's last priced line.
    const order = Array.from(
      desktop.querySelectorAll(
        '[data-testid="price-sidebar-discounts"], [data-testid="price-sidebar-amount-due"], [data-testid="price-sidebar-grand-total"]',
      ),
    ).map((el) => el.getAttribute('data-testid'))
    expect(order).toEqual([
      'price-sidebar-discounts',
      'price-sidebar-amount-due',
      'price-sidebar-grand-total',
    ])
  })

  it('reflects the per-participant multiplier in the discount explanation (landr-8s6c)', async () => {
    const perParticipantSample: EstimateResponse = {
      line_items: [
        {
          product_id: 'svc',
          label: 'Guided Day Dive',
          qty: 2,
          units: 3,
          unit_price: '75.00',
          line_total: '450.00',
          paid_to: 'operator',
        },
      ],
      operator_total: '450.00',
      hotel_total: '0.00',
      grand_total: '450.00',
      currency: 'EUR',
      applied_rules: [
        {
          kind: 'per_streak_tier',
          detail: {
            streaks: [[3, 75.0]],
            per_participant: true,
            participants: 2,
          },
        },
      ],
      warnings: [],
      un_priceable: false,
    }
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(
      perParticipantSample,
    )
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23', '2026-05-24', '2026-05-25']}
        participantCount={2}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    await waitFor(() =>
      expect(
        screen.getAllByTestId('price-sidebar-discount-explanation').length,
      ).toBeGreaterThan(0),
    )
    const desktop = screen.getByTestId('price-sidebar-desktop')
    const explanation = desktop.querySelector(
      '[data-testid="price-sidebar-discount-explanation"]',
    )
    expect(explanation?.textContent).toMatch(/3 consecutive days/)
    expect(explanation?.textContent).toMatch(/× 2 participants/)
  })

  it('collapses long name lists with a "+N others" suffix', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(SAMPLE)
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-25']}
        participantCount={5}
        participantNames={['Ada', 'Grace', 'Alan', 'Linus', 'Margaret']}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    const desktop = screen.getByTestId('price-sidebar-desktop')
    const names = desktop.querySelector('[data-testid="price-sidebar-names"]')
    // First two named + "+3 others" (plural).
    expect(names?.textContent).toMatch(/Ada, Grace/)
    expect(names?.textContent).toMatch(/\+ 3 others/)
  })
})

// landr-hpyn: a fixed-window course with zero upcoming windows rendered
// "No upcoming windows" next to a €450 Booking overview — the estimate
// endpoint returns the base price for selected_days=[]. The sidebar must
// neither fetch nor show a price until at least one day is selected.
describe('PriceSidebar empty selection (landr-hpyn)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  function renderSidebar(selectedDays: string[]) {
    return render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct({ service_time_shape: 'fixed_window' })}
        selectedDays={selectedDays}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
        debounceMs={0}
      />,
    )
  }

  it('does not fetch an estimate and shows the pick-prompt when nothing is selected', async () => {
    const spy = vi
      .spyOn(client, 'estimateBookingPrice')
      .mockResolvedValue(SAMPLE)
    renderSidebar([])
    const desktop = screen.getByTestId('price-sidebar-desktop')
    expect(desktop).toHaveTextContent('Pick your options to see the price.')
    // Mobile collapsed bar shows the em-dash placeholder, not a number.
    expect(screen.getByTestId('price-sidebar-mobile')).toHaveTextContent('—')
    // Let the (zero-ms) debounce and any microtasks flush, then verify
    // the estimate endpoint was never hit with the empty selection.
    await new Promise((r) => setTimeout(r, 20))
    expect(spy).not.toHaveBeenCalled()
    expect(
      screen.queryByTestId('price-sidebar-amount-due'),
    ).not.toBeInTheDocument()
  })

  it('clears the previously fetched price when the selection is emptied again', async () => {
    const spy = vi
      .spyOn(client, 'estimateBookingPrice')
      .mockResolvedValue(SAMPLE)
    const { rerender } = renderSidebar(['2026-07-04'])
    await waitFor(() => {
      expect(
        screen.getAllByTestId('price-sidebar-amount-due').length,
      ).toBeGreaterThan(0)
    })
    // Customer deselects the last day: the hook keeps its previous data
    // for stale-while-loading, but the sidebar must NOT keep showing it.
    rerender(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct({ service_time_shape: 'fixed_window' })}
        selectedDays={[]}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
        debounceMs={0}
      />,
    )
    expect(
      screen.queryByTestId('price-sidebar-amount-due'),
    ).not.toBeInTheDocument()
    expect(
      screen.getByTestId('price-sidebar-desktop'),
    ).toHaveTextContent('Pick your options to see the price.')
    expect(spy).toHaveBeenCalledTimes(1)
  })
})

// landr-zenj.1: a misconfigured operator price list (tier gap / no active
// rules / deleted-in-use scheme) makes the engine un-priceable rather than
// silently returning gross_total 0.00 as a real, bookable price. The
// sidebar must block the whole breakdown behind an explanatory message —
// never render any of the response's totals — and must report the flag up
// via onUnPriceableChange so BookingForm can block its Confirm CTA too.
describe('PriceSidebar un_priceable (landr-zenj.1)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const UN_PRICEABLE_SAMPLE: EstimateResponse = {
    ...SAMPLE,
    un_priceable: true,
    warnings: ['Pricing is not available for one or more selected days.'],
  }

  it('blocks the breakdown behind a message and never renders a total', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(
      UN_PRICEABLE_SAMPLE,
    )
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23', '2026-05-24', '2026-05-25']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    await waitFor(() => {
      expect(
        screen.getAllByTestId('price-sidebar-unpriceable').length,
      ).toBeGreaterThan(0)
    })
    const desktop = screen.getByTestId('price-sidebar-desktop')
    expect(desktop).toHaveTextContent(
      "Pricing for this selection isn't available right now",
    )
    expect(desktop).toHaveTextContent(
      'Pricing is not available for one or more selected days.',
    )
    // None of the (non-zero, but not-a-real-quote) SAMPLE totals leak
    // through — the whole breakdown is replaced by the message.
    expect(
      screen.queryByTestId('price-sidebar-amount-due'),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByTestId('price-sidebar-grand-total'),
    ).not.toBeInTheDocument()
    expect(desktop).not.toHaveTextContent('180')
    expect(desktop).not.toHaveTextContent('456')
  })

  it('reports un_priceable=true via onUnPriceableChange', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(
      UN_PRICEABLE_SAMPLE,
    )
    const onUnPriceableChange = vi.fn()
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23', '2026-05-24', '2026-05-25']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
        onUnPriceableChange={onUnPriceableChange}
      />,
    )
    await waitFor(() => {
      expect(onUnPriceableChange).toHaveBeenCalledWith(true)
    })
  })

  it('reports un_priceable=false for a normal priceable estimate', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(SAMPLE)
    const onUnPriceableChange = vi.fn()
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23', '2026-05-24', '2026-05-25']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
        onUnPriceableChange={onUnPriceableChange}
      />,
    )
    await waitFor(() => {
      expect(
        screen.getAllByTestId('price-sidebar-amount-due').length,
      ).toBeGreaterThan(0)
    })
    expect(onUnPriceableChange).toHaveBeenCalledWith(false)
    expect(onUnPriceableChange).not.toHaveBeenCalledWith(true)
  })
})

// landr-nva1a.4: Subtotal → savings rows → Amount due, sourced from the
// estimate's optional savings/subtotal_before_savings/amount_due fields.
// Absence (older API deploy) must fall back to exactly today's single
// total row — covered by the SAMPLE-based tests above, which carry none
// of these fields.
describe('PriceSidebar savings breakdown (landr-nva1a.4)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const SAVINGS_SAMPLE: EstimateResponse = {
    ...SAMPLE,
    line_items: SAMPLE.line_items.filter((li) => li.paid_to === 'operator'),
    hotel_total: '0.00',
    grand_total: '156.00',
    savings: [
      { kind: 'multi_day', label: 'Multi-day savings', amount: '15.00' },
      { kind: 'voucher', label: 'Voucher SUMMER10', amount: '9.00' },
    ],
    savings_total: '24.00',
    subtotal_before_savings: '180.00',
    amount_due: '156.00',
    multi_day_savings: { days: 3, amount: '15.00', consecutive: true },
  }

  it('renders Subtotal + savings rows above Amount due in the desktop well', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(SAVINGS_SAMPLE)
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23', '2026-05-24', '2026-05-25']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    await waitFor(() => {
      expect(
        screen.getAllByTestId('price-sidebar-amount-due').length,
      ).toBeGreaterThan(0)
    })
    const desktop = screen.getByTestId('price-sidebar-desktop')
    const subtotal = desktop.querySelector(
      '[data-testid="price-sidebar-subtotal"]',
    )
    expect(subtotal?.textContent).toMatch(/Subtotal/)
    expect(subtotal?.textContent).toMatch(/180/)
    const rows = desktop.querySelectorAll('[data-testid="price-sidebar-saving"]')
    expect(rows.length).toBe(2)
    expect(rows[0].textContent).toMatch(/Multi-day savings/)
    expect(rows[0].textContent).toMatch(/−€15/)
    expect(rows[1].textContent).toMatch(/Voucher SUMMER10/)
    const amountDue = desktop.querySelector(
      '[data-testid="price-sidebar-amount-due"]',
    )
    expect(amountDue?.textContent).toMatch(/Amount due/)
    expect(amountDue?.textContent).toMatch(/156/)
  })

  it('mobile collapsed bar shows amount_due, not operator_total, when savings apply', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(SAVINGS_SAMPLE)
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23', '2026-05-24', '2026-05-25']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    await waitFor(() => {
      expect(
        screen.getAllByTestId('price-sidebar-amount-due').length,
      ).toBeGreaterThan(0)
    })
    const mobile = screen.getByTestId('price-sidebar-mobile')
    expect(mobile.textContent).toMatch(/Amount due/)
    expect(mobile.textContent).toMatch(/156/)
    expect(mobile.textContent).not.toMatch(/180/)
  })

  it('falls back to operator_total with no Subtotal/savings rows when the API omits the new fields', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(SAMPLE)
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23', '2026-05-24', '2026-05-25']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
      />,
    )
    await waitFor(() => {
      expect(
        screen.getAllByTestId('price-sidebar-amount-due').length,
      ).toBeGreaterThan(0)
    })
    const desktop = screen.getByTestId('price-sidebar-desktop')
    expect(
      desktop.querySelector('[data-testid="price-sidebar-subtotal"]'),
    ).toBeNull()
    expect(
      desktop.querySelector('[data-testid="price-sidebar-saving"]'),
    ).toBeNull()
    const amountDue = desktop.querySelector(
      '[data-testid="price-sidebar-amount-due"]',
    )
    expect(amountDue?.textContent).toMatch(/180/)
  })
})

describe('PriceSidebar mobile drawer (landr-v94dz)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    document.body.style.overflow = ''
  })

  async function renderLoaded() {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(SAMPLE)
    render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
        debounceMs={0}
      />,
    )
    await waitFor(() =>
      expect(
        screen.getAllByTestId('price-sidebar-mobile-athotel').length,
      ).toBeGreaterThan(0),
    )
    return {
      bar: screen.getByTestId('price-sidebar-mobile'),
      toggle: screen.getByTestId('price-sidebar-mobile-toggle'),
    }
  }

  it('keeps the toggle first in the DOM and pins it to the bottom with flex-col-reverse', async () => {
    const { bar, toggle } = await renderLoaded()
    // flex-col-reverse paints the first child (the toggle) at the bottom of
    // the bottom-anchored bar, so a panel added after it grows the bar
    // upward and the toggle never moves.
    expect(bar).toHaveClass('flex', 'flex-col-reverse', 'fixed', 'bottom-0')
    expect(bar.firstElementChild).toBe(toggle)
    expect(
      screen.queryByTestId('price-sidebar-mobile-panel'),
    ).not.toBeInTheDocument()

    fireEvent.click(toggle)

    const panel = screen.getByTestId('price-sidebar-mobile-panel')
    // The toggle is the SAME node (not remounted, keeps focus) and still
    // first; the revealed breakdown follows it, so Tab / a screen reader's
    // next item lands in the breakdown.
    expect(screen.getByTestId('price-sidebar-mobile-toggle')).toBe(toggle)
    expect(bar.firstElementChild).toBe(toggle)
    expect(toggle.nextElementSibling).toBe(panel)
    expect(toggle).toHaveAttribute('aria-controls', panel.id)
    // The breakdown really is inside the panel.
    expect(
      panel.querySelector('[data-testid="price-sidebar-amount-due"]'),
    ).not.toBeNull()
  })

  it('flips the chevron and the visible label with aria-expanded', async () => {
    const { toggle } = await renderLoaded()
    const chevron = screen.getByTestId('price-sidebar-mobile-chevron')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(chevron).not.toHaveClass('rotate-180')
    expect(toggle).toHaveAccessibleName(/Tap to expand/)
    expect(toggle).not.toHaveAccessibleName(/Tap to collapse/)

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(chevron).toHaveClass('rotate-180')
    expect(toggle).toHaveAccessibleName(/Tap to collapse/)
    expect(toggle).not.toHaveAccessibleName(/Tap to expand/)

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(chevron).not.toHaveClass('rotate-180')
    expect(
      screen.queryByTestId('price-sidebar-mobile-panel'),
    ).not.toBeInTheDocument()
  })

  it('keeps both pill labels mounted so the pill width never changes', async () => {
    const { toggle } = await renderLoaded()
    const pill = screen.getByTestId('price-sidebar-mobile-pill')
    const labels = () =>
      Array.from(pill.querySelectorAll('span.grid > span')).map((el) => ({
        text: el.textContent,
        hidden: el.classList.contains('invisible'),
      }))
    expect(labels()).toEqual([
      { text: 'Tap to expand', hidden: false },
      { text: 'Tap to collapse', hidden: true },
    ])
    fireEvent.click(toggle)
    expect(labels()).toEqual([
      { text: 'Tap to expand', hidden: true },
      { text: 'Tap to collapse', hidden: false },
    ])
  })

  it('renders the panel on the brand-tinted surface and locks body scroll while open', async () => {
    const { bar, toggle } = await renderLoaded()
    expect(bar).not.toHaveClass('border-t-primary')
    fireEvent.click(toggle)
    const panel = screen.getByTestId('price-sidebar-mobile-panel')
    expect(panel).toHaveClass('bg-surface-tint')
    expect(panel).not.toHaveClass('bg-surface-card')
    // Muted text is re-pointed at the AA-safe token inside the tint only.
    expect(panel).toHaveClass(
      '[--muted-foreground:var(--surface-tint-muted-foreground)]',
    )
    expect(bar).toHaveClass('border-t-primary', 'bg-surface-tint')
    expect(document.body.style.overflow).toBe('hidden')
    fireEvent.click(toggle)
    expect(document.body.style.overflow).toBe('')
  })

  it('pads the body and the bar by the scrollbar width while locked, so the pill does not slide', async () => {
    const { bar, toggle } = await renderLoaded()
    const html = document.documentElement
    const innerWidth = window.innerWidth
    Object.defineProperty(html, 'clientWidth', {
      configurable: true,
      get: () => 1009,
    })
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1024,
    })
    try {
      fireEvent.click(toggle)
      expect(document.body.style.paddingRight).toBe('15px')
      expect(bar.style.paddingRight).toBe('15px')
      fireEvent.click(toggle)
      expect(document.body.style.paddingRight).toBe('')
      expect(bar.style.paddingRight).toBe('')
    } finally {
      // Drop the own-property shadow so Element.prototype's getter applies again.
      delete (html as unknown as Record<string, unknown>).clientWidth
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        writable: true,
        value: innerWidth,
      })
    }
  })

  it('adds no padding when the scrollbar takes no space (phones)', async () => {
    const { bar, toggle } = await renderLoaded()
    // jsdom has no layout: clientWidth is 0, which the lock treats as
    // "no scrollbar" instead of padding by the whole innerWidth.
    expect(document.documentElement.clientWidth).toBe(0)
    fireEvent.click(toggle)
    expect(document.body.style.paddingRight).toBe('')
    expect(bar.style.paddingRight).toBe('')
    expect(document.body.style.overflow).toBe('hidden')
  })

  // landr-tkgx8.3: inside an auto-height iframe, fixed bottom-0 is the bottom
  // of the whole widget — the bar goes in normal flow, opens downward, needs
  // no spacer, no scroll lock, and caps the drawer in px (vh = widget height).
  it('renders in normal flow when embedded', async () => {
    document.documentElement.setAttribute(EMBEDDED_ATTR, '')
    try {
      const { bar, toggle } = await renderLoaded()
      expect(bar).toHaveClass('embedded:static', 'embedded:flex-col')
      expect(bar.nextElementSibling).toHaveClass('embedded:hidden')
      fireEvent.click(toggle)
      expect(screen.getByTestId('price-sidebar-mobile-panel')).toHaveClass(
        'max-h-[60dvh]',
        'embedded:max-h-[480px]',
      )
      expect(document.body.style.overflow).toBe('')
    } finally {
      document.documentElement.removeAttribute(EMBEDDED_ATTR)
    }
  })
})

// landr-hzovu.5: money wording follows the payee, not "hotel".
describe('PriceSidebar — payee-aware pay-separately (landr-hzovu.5)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  const FLIGHT_ONLY: EstimateResponse = {
    line_items: [
      {
        product_id: 'svc',
        label: 'Tandem Flight',
        qty: 1,
        units: 1,
        unit_price: '120.00',
        line_total: '120.00',
        paid_to: 'operator',
      },
      {
        product_id: 'video',
        label: 'Video Package',
        qty: 1,
        units: 1,
        unit_price: '39.00',
        line_total: '39.00',
        paid_to: 'performer',
        payee_label: 'Tandem pilot',
        payment_note: null,
      },
    ],
    operator_total: '120.00',
    hotel_total: '0.00',
    performer_total: '39.00',
    grand_total: '159.00',
    currency: 'EUR',
    applied_rules: [],
    warnings: [],
    un_priceable: false,
  }

  function renderSidebar(rooms: { productId: string; quantity: number }[] = []) {
    return render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-25', '2026-05-26']}
        participantCount={1}
        accommodationRooms={rooms}
        offerPicks={[]}
      />,
    )
  }

  it('renders the performer group with the payee heading and caveat, and no hotel words', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(FLIGHT_ONLY)
    renderSidebar()
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-performer-section').length).toBeGreaterThan(0)
    })
    const desktop = screen.getByTestId('price-sidebar-desktop')
    const section = desktop.querySelector('[data-testid="price-sidebar-performer-section"]')
    expect(section).toHaveTextContent('Paid to your Tandem pilot · on the day')
    expect(section).toHaveTextContent('Video Package')
    expect(section).toHaveTextContent('39')
    expect(section).toHaveTextContent('Paid directly to your Tandem pilot. Not included in your booking total.')
    // The unit is just the quantity: no "1 night".
    expect(section).toHaveTextContent('1 ×')
    expect(section?.textContent).not.toMatch(/night/i)
    // Flight-only booking with a performer add-on: no hotel words anywhere.
    expect(desktop.textContent).not.toMatch(/hotel|check-in|night/i)
    expect(screen.queryAllByTestId('price-sidebar-hotel-section')).toHaveLength(0)
    expect(screen.queryAllByTestId('price-sidebar-hotel-span')).toHaveLength(0)
    // Amount due stays the operator-paid total.
    expect(desktop.querySelector('[data-testid="price-sidebar-amount-due"]')?.textContent).toMatch(/120/)
  })

  it('replaces the caveat with the operator payment note when set', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue({
      ...FLIGHT_ONLY,
      line_items: FLIGHT_ONLY.line_items.map((li) =>
        li.paid_to === 'performer' ? { ...li, payment_note: 'Cash or card, paid after landing.' } : li,
      ),
    })
    renderSidebar()
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-performer-caveat').length).toBeGreaterThan(0)
    })
    const caveat = screen.getByTestId('price-sidebar-desktop').querySelector(
      '[data-testid="price-sidebar-performer-caveat"]',
    )
    expect(caveat?.textContent).toBe('Cash or card, paid after landing.')
  })

  it('falls back to "guide" when the line carries no payee label', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue({
      ...FLIGHT_ONLY,
      line_items: FLIGHT_ONLY.line_items.map((li) =>
        li.paid_to === 'performer' ? { ...li, payee_label: undefined } : li,
      ),
    })
    renderSidebar()
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-performer-section').length).toBeGreaterThan(0)
    })
    expect(screen.getByTestId('price-sidebar-desktop')).toHaveTextContent('Paid to your guide · on the day')
  })

  it('shows hotel and performer groups side by side, each with its own copy', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue({
      ...FLIGHT_ONLY,
      line_items: [
        ...FLIGHT_ONLY.line_items,
        {
          product_id: 'room',
          label: 'Single Room',
          qty: 1,
          units: 2,
          unit_price: '49.00',
          line_total: '98.00',
          paid_to: 'hotel',
        },
      ],
      hotel_total: '98.00',
    })
    renderSidebar([{ productId: 'room', quantity: 1 }])
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-performer-section').length).toBeGreaterThan(0)
    })
    const desktop = screen.getByTestId('price-sidebar-desktop')
    const hotel = desktop.querySelector('[data-testid="price-sidebar-hotel-section"]')
    expect(hotel).toHaveTextContent('At-hotel total · pay at check-in')
    expect(hotel).toHaveTextContent('1 × 2 nights')
    expect(hotel).not.toHaveTextContent('Video Package')
    expect(desktop.querySelector('[data-testid="price-sidebar-hotel-span"]')).not.toBeNull()
    expect(desktop.querySelector('[data-testid="price-sidebar-performer-section"]')).toHaveTextContent(
      'Paid to your Tandem pilot',
    )
  })

  it('omits the hotel stay line for a hotel-paid add-on when no room is picked', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue({
      ...FLIGHT_ONLY,
      line_items: [
        FLIGHT_ONLY.line_items[0],
        {
          product_id: 'bf',
          label: 'Breakfast',
          qty: 2,
          units: 1,
          unit_price: '10.00',
          line_total: '20.00',
          paid_to: 'hotel',
        },
      ],
      hotel_total: '20.00',
      performer_total: '0.00',
    })
    renderSidebar()
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-hotel-section').length).toBeGreaterThan(0)
    })
    expect(screen.queryAllByTestId('price-sidebar-hotel-span')).toHaveLength(0)
  })

  it('renders the performer group in German', async () => {
    vi.stubGlobal('navigator', { ...navigator, language: 'de-DE' })
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(FLIGHT_ONLY)
    renderSidebar()
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-performer-section').length).toBeGreaterThan(0)
    })
    const desktop = screen.getByTestId('price-sidebar-desktop')
    const section = desktop.querySelector('[data-testid="price-sidebar-performer-section"]')
    expect(section).toHaveTextContent('Zahlung an Tandem pilot · am Tag selbst')
    expect(section).toHaveTextContent('Wird direkt vor Ort an Tandem pilot bezahlt')
    expect(desktop.textContent).not.toMatch(/Hotel|Nacht|Nächte/)
  })

  it('names the payee in the mobile bar suffix, not "at hotel"', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(FLIGHT_ONLY)
    renderSidebar()
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-mobile-performer').length).toBeGreaterThan(0)
    })
    const suffix = screen.getByTestId('price-sidebar-mobile-performer')
    expect(suffix.textContent).toMatch(/\+ .*39.* to your Tandem pilot/)
    expect(screen.queryAllByTestId('price-sidebar-mobile-athotel')).toHaveLength(0)
  })
})

// Voucher preview: the code rides the estimate request, the saving shows as a
// voucher row, and the verdict is lifted for DetailsStep / BookingForm.
describe('PriceSidebar voucher preview', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const operatorOnly = SAMPLE.line_items.filter((li) => li.paid_to === 'operator')
  const APPLIED: EstimateResponse = {
    ...SAMPLE,
    line_items: operatorOnly,
    hotel_total: '0.00',
    grand_total: '162.00',
    savings: [{ kind: 'voucher', label: 'Voucher EARLYBIRD', amount: '18.00' }],
    savings_total: '18.00',
    subtotal_before_savings: '180.00',
    amount_due: '162.00',
    voucher_status: 'applied',
  }
  const REJECTED: EstimateResponse = {
    ...SAMPLE,
    line_items: operatorOnly,
    hotel_total: '0.00',
    grand_total: '180.00',
    voucher_status: 'not_applicable',
  }

  function renderSidebar(
    voucherCode: string | undefined,
    onVoucherStatusChange?: (s: string | null) => void,
  ) {
    return render(
      <PriceSidebar
        operatorToken="para42"
        product={makeProduct()}
        selectedDays={['2026-05-23']}
        participantCount={1}
        accommodationRooms={[]}
        offerPicks={[]}
        voucherCode={voucherCode}
        onVoucherStatusChange={onVoucherStatusChange}
      />,
    )
  }

  it('sends the trimmed code with the estimate and shows the voucher saving', async () => {
    const spy = vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(APPLIED)
    const onStatus = vi.fn()
    renderSidebar(' EARLYBIRD ', onStatus)
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-saving').length).toBeGreaterThan(0)
    })
    expect(spy.mock.calls[0]![2]).toMatchObject({ voucher_code: 'EARLYBIRD' })
    const desktop = screen.getByTestId('price-sidebar-desktop')
    expect(desktop.querySelector('[data-testid="price-sidebar-saving"]')).toHaveTextContent(
      /Voucher EARLYBIRD.*−€18/,
    )
    expect(desktop.querySelector('[data-testid="price-sidebar-voucher-rejected"]')).toBeNull()
    await waitFor(() => expect(onStatus).toHaveBeenLastCalledWith('applied'))
  })

  it('shows the not-applicable hint and lifts the status for a rejected code', async () => {
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(REJECTED)
    const onStatus = vi.fn()
    renderSidebar('NOPE', onStatus)
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-voucher-rejected').length).toBeGreaterThan(0)
    })
    expect(screen.getAllByTestId('price-sidebar-voucher-rejected')[0]).toHaveTextContent(
      "This code can't be applied to this booking.",
    )
    await waitFor(() => expect(onStatus).toHaveBeenLastCalledWith('not_applicable'))
  })

  it('sends no voucher_code and reports no status when the field is empty', async () => {
    const spy = vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(REJECTED)
    const onStatus = vi.fn()
    renderSidebar('   ', onStatus)
    await waitFor(() => {
      expect(screen.getAllByTestId('price-sidebar-amount-due').length).toBeGreaterThan(0)
    })
    expect(spy.mock.calls[0]![2]).not.toHaveProperty('voucher_code')
    expect(screen.queryAllByTestId('price-sidebar-voucher-rejected')).toHaveLength(0)
    await waitFor(() => expect(onStatus).toHaveBeenLastCalledWith(null))
  })
})

// Credit voucher: the estimate says how much of the operator total it pays.
describe('PriceSidebar credit voucher', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const TERMS = {
    payment_methods: ['online'] as ('online' | 'bank_transfer' | 'on_site')[],
    deposit_percent: 30,
    deposit_refundable: false,
  }
  const PLAN = { amount_now: '54.00', rest_amount: '26.00', is_deposit: true, currency: 'EUR' }
  const ON_SITE_TERMS = { payment_methods: ['on_site'] as 'on_site'[] }

  /** 180.00 operator total, no hotel lines. */
  const BASE: EstimateResponse = {
    ...SAMPLE,
    line_items: SAMPLE.line_items.filter((li) => li.paid_to === 'operator'),
    hotel_total: '0.00',
    grand_total: '180.00',
  }
  const credit = (applied: string, toPay: string, remaining = '0.00') => ({
    available: applied,
    amount_applied: applied,
    remaining_after: remaining,
    amount_to_pay: toPay,
    currency: 'EUR',
  })
  const PART: EstimateResponse = {
    ...BASE,
    charge_plan: PLAN,
    voucher_status: 'applied',
    voucher_credit: credit('100.00', '80.00'),
  }
  const PART_NO_PLAN: EstimateResponse = { ...PART, charge_plan: null }
  /** 40.00 left, less than the 54.00 deposit: all of it is asked now. */
  const UNDER_DEPOSIT: EstimateResponse = {
    ...PART,
    charge_plan: { amount_now: '40.00', rest_amount: '0.00', is_deposit: false, currency: 'EUR' },
    voucher_credit: credit('140.00', '40.00'),
  }
  const FULL: EstimateResponse = {
    ...PART,
    charge_plan: { ...PLAN, amount_now: '0.00', rest_amount: '0.00' },
    voucher_credit: credit('180.00', '0.00', '320.00'),
  }

  type Props = React.ComponentProps<typeof PriceSidebar>
  function renderSidebar(voucherCode: string, over: Partial<Props> = {}) {
    const onTotal = vi.fn()
    const props: Props = {
      operatorToken: 'op',
      product: makeProduct(),
      selectedDays: ['2031-05-23'],
      participantCount: 1,
      accommodationRooms: [],
      offerPicks: [],
      paymentTerms: TERMS,
      debounceMs: 0,
      onCalculatedTotalChange: onTotal,
      ...over,
    }
    const view = render(<PriceSidebar {...props} voucherCode={voucherCode} />)
    return {
      onTotal,
      rerenderWith: (code: string) =>
        view.rerender(<PriceSidebar {...props} voucherCode={code} />),
    }
  }
  const answer = (data: EstimateResponse) =>
    vi.spyOn(client, 'estimateBookingPrice').mockResolvedValue(data)
  const text = (testId: string) =>
    (screen.getByTestId(testId).textContent ?? '').replace(/\s+/g, ' ')
  // The DOM can show the estimate before the effect that reports it has run, so
  // every onTotal assertion below waits (landr-0pxen).
  const loaded = () =>
    waitFor(() => expect(screen.getByTestId('price-sidebar-voucher-credit')).toBeInTheDocument())

  it('labels the full price "Total" and shows the voucher row and "To pay"', async () => {
    answer(PART_NO_PLAN)
    const { onTotal } = renderSidebar('VCH-TEST', { paymentTerms: ON_SITE_TERMS })
    await loaded()
    expect(text('price-sidebar-amount-due')).toBe('Total€180.00')
    expect(text('price-sidebar-voucher-amount')).toBe('−€100.00')
    expect(text('price-sidebar-voucher-to-pay')).toBe('To pay€80.00')
    expect(screen.getByTestId('price-sidebar-desktop')).toHaveTextContent('Your price')
    expect(screen.getByTestId('price-sidebar-desktop')).not.toHaveTextContent('You pay now')
    expect(screen.getByTestId('price-sidebar-desktop')).not.toHaveTextContent('Amount due')
    expect(text('price-sidebar-mobile-toggle')).toMatch(/^To pay€80\.00Voucher −€100\.00/)
    await waitFor(() => expect(onTotal).toHaveBeenLastCalledWith({
      amount: '80.00', currency: 'EUR', chargePlan: null, voucherDeposit: 'none',
    }))
  })

  it('with a deposit plan the bar reads "Pay now" and "To pay", without a minus row', async () => {
    answer(PART)
    const { onTotal } = renderSidebar('VCH-TEST')
    await loaded()
    expect(text('price-sidebar-mobile-toggle')).toMatch(/^Pay now€54\.00To pay €80\.00/)
    expect(text('price-sidebar-mobile-toggle')).not.toContain('Voucher')
    expect(text('price-sidebar-mobile-toggle')).not.toContain('180.00')
    expect(text('price-sidebar-charge-plan')).toContain('€26.00')
    await waitFor(() => expect(onTotal).toHaveBeenLastCalledWith({
      amount: '80.00', currency: 'EUR', chargePlan: PLAN, voucherDeposit: 'exact',
    }))
  })

  it('states no percentage when the voucher leaves less than the deposit', async () => {
    answer(UNDER_DEPOSIT)
    const { onTotal } = renderSidebar('VCH-TEST', {
      paymentTerms: { ...TERMS, balance_due_days_before_arrival: 14 },
    })
    await loaded()
    expect(text('price-sidebar-payment-terms')).toBe('The deposit is non-refundable.')
    expect(screen.queryByTestId('price-sidebar-charge-plan')).toBeNull()
    expect(text('price-sidebar-mobile-toggle')).toMatch(/^To pay€40\.00/)
    await waitFor(() => expect(onTotal).toHaveBeenLastCalledWith(
      expect.objectContaining({ amount: '40.00', voucherDeposit: 'none' }),
    ))
  })

  it('shows "To pay 0.00" under "Your price" and no payment note when covered', async () => {
    answer(FULL)
    const { onTotal } = renderSidebar('VCH-TEST', { payDirectly: true })
    await loaded()
    expect(text('price-sidebar-amount-due')).toBe('Total€180.00')
    expect(text('price-sidebar-voucher-to-pay')).toBe('To pay€0.00')
    expect(screen.getByTestId('price-sidebar-desktop')).toHaveTextContent('Your price')
    expect(screen.getByTestId('price-sidebar-desktop')).not.toHaveTextContent('You pay now')
    expect(text('price-sidebar-mobile-toggle')).toMatch(/^To pay€0\.00Voucher −€180\.00/)
    expect(screen.queryByTestId('price-sidebar-payment-terms')).toBeNull()
    expect(screen.queryByTestId('price-sidebar-charge-plan')).toBeNull()
    expect(screen.queryByTestId('price-sidebar-pay-directly')).toBeNull()
    await waitFor(() => expect(onTotal).toHaveBeenLastCalledWith({
      amount: '0.00', currency: 'EUR', chargePlan: null, voucherDeposit: 'covered',
    }))
  })

  it('drops the voucher rows and its capped plan as soon as the code is cleared', async () => {
    const spy = answer(FULL)
    const { onTotal, rerenderWith } = renderSidebar('VCH-TEST')
    await loaded()
    // The re-estimate never answers: the last data stays on screen.
    spy.mockReturnValue(new Promise(() => {}))
    rerenderWith('')
    expect(screen.queryByTestId('price-sidebar-voucher-credit')).toBeNull()
    expect(screen.queryByTestId('price-sidebar-charge-plan')).toBeNull()
    expect(text('price-sidebar-amount-due')).toBe('Amount due€180.00')
    expect(text('price-sidebar-mobile-toggle')).toMatch(/^Amount due€180\.00/)
    await waitFor(() => expect(onTotal).toHaveBeenLastCalledWith({ amount: '180.00', currency: 'EUR', chargePlan: null }))
  })

  it('never shows the credit of another code, also when its estimate fails', async () => {
    const spy = answer(FULL)
    const { onTotal, rerenderWith } = renderSidebar('VCH-AAA')
    await loaded()
    spy.mockRejectedValue(new Error('rate limited'))
    rerenderWith('VCH-BBB')
    expect(screen.queryByTestId('price-sidebar-voucher-credit')).toBeNull()
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2))
    expect(screen.queryByTestId('price-sidebar-voucher-credit')).toBeNull()
    expect(screen.queryByTestId('price-sidebar-charge-plan')).toBeNull()
    await waitFor(() => expect(onTotal).toHaveBeenLastCalledWith({ amount: '180.00', currency: 'EUR', chargePlan: null }))
  })

  describe('cart with an added product', () => {
    const added = inheritLine(
      makeProduct({ product_id: 'extra', service_time_shape: 'days_range' }),
      ['2031-05-23'],
      'k1',
    )
    const line = (total: string): EstimateResponse => ({
      ...BASE,
      line_items: [{ ...BASE.line_items[0]!, product_id: 'extra', line_total: total }],
      operator_total: total,
      grand_total: total,
      amount_due: undefined,
    })
    /** Main 180.00 plus an added 80.00: 260.00, deposit 78.00. */
    function renderCart(voucher: string, over: Partial<Props> = {}) {
      vi.spyOn(client, 'estimateBookingPrice').mockImplementation(async (_t, productId) =>
        productId === 'extra'
          ? line('80.00')
          : { ...PART, voucher_credit: { ...credit(voucher, '0.00'), available: voucher } },
      )
      return renderSidebar('VCH-TEST', { extraLines: [added], ...over })
    }

    it('keeps the deposit statement while a deposit remains', async () => {
      const { onTotal } = renderCart('100.00', {
        paymentTerms: { ...TERMS, deposit_refundable: true },
      })
      await waitFor(() =>
        expect(text('price-sidebar-voucher-to-pay')).toBe('To pay€160.00'),
      )
      expect(text('price-sidebar-payment-terms')).toBe('30% deposit today, the rest on site.')
      expect(screen.getByTestId('price-sidebar-desktop')).toHaveTextContent('Your price')
      expect(screen.queryByTestId('price-sidebar-charge-plan')).toBeNull()
      await waitFor(() => expect(onTotal).toHaveBeenLastCalledWith({
        amount: '160.00', currency: 'EUR', chargePlan: null, voucherDeposit: 'exact',
      }))
    })

    it('states no percentage when the voucher leaves less than the deposit', async () => {
      const { onTotal } = renderCart('230.00', {
        paymentTerms: { ...TERMS, balance_due_days_before_arrival: 14 },
      })
      await waitFor(() => expect(text('price-sidebar-voucher-to-pay')).toBe('To pay€30.00'))
      expect(text('price-sidebar-payment-terms')).toBe('The deposit is non-refundable.')
      await waitFor(() => expect(onTotal).toHaveBeenLastCalledWith(
        expect.objectContaining({ amount: '30.00', voucherDeposit: 'none' }),
      ))
    })
  })

  it('renders as before without voucher_credit', async () => {
    answer({ ...BASE, voucher_status: 'applied' })
    const { onTotal } = renderSidebar('EARLYBIRD')
    await waitFor(() => {
      expect(screen.getByTestId('price-sidebar-amount-due')).toBeInTheDocument()
    })
    expect(screen.queryByTestId('price-sidebar-voucher-credit')).toBeNull()
    expect(screen.queryByTestId('price-sidebar-mobile-voucher')).toBeNull()
    expect(text('price-sidebar-amount-due')).toBe('Amount due€180.00')
    expect(screen.getByTestId('price-sidebar-desktop')).toHaveTextContent('You pay now')
    expect(screen.getByTestId('price-sidebar-payment-terms')).toBeInTheDocument()
    await waitFor(() => expect(onTotal).toHaveBeenLastCalledWith({ amount: '180.00', currency: 'EUR', chargePlan: null }))
  })
})
