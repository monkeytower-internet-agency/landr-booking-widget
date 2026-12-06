/**
 * landr-aoak.2 [S3]: staff-mode behaviour on the BookingForm review step.
 * Covers the price-override field (presence + value flowing through the submit
 * adapter), the force flag from a forced selection, and the completion
 * postMessage to the parent. The normal-customer review path is covered by
 * BookingForm.test.tsx and is untouched here.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Product } from '@/api/types'
import { BookingForm, type BookingSelection } from './BookingForm'
import type { StaffSubmitBody } from './staffSubmitAdapter'
import { HttpError, submitBooking, submitStaffBooking } from '@/api/client'
import type { BookerDetails, ParticipantDetails } from './detailsTypes'
import { StaffModeProvider } from '@/lib/staffMode.tsx'
import {
  ALL_STAFF_POWERS,
  resolveParentTargetOrigin,
  parseStaffSession,
  staffInitFromMessage,
  type StaffSession,
} from '@/lib/staffMode'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, submitBooking: vi.fn(), submitStaffBooking: vi.fn() }
})

const OPERATOR_ID = 'a1b2c3d4-0001-0001-0001-000000000002'

const STAFF: StaffSession = {
  active: true,
  token: 'staff.signed.token',
  powers: ALL_STAFF_POWERS,
  operatorId: OPERATOR_ID,
}

function makeServiceProduct(): Product {
  return {
    product_id: 'service-1',
    slug: 'guided-day',
    name: 'Guided day',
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
  }
}

const ADA_BOOKER: BookerDetails = {
  first_name: 'Ada',
  last_name: 'Lovelace',
  email: 'ada@example.com',
  phone: '+34 600 000 000',
  billing: { address_line1: 'Calle Mayor 1', address_line2: '', postal_code: '28013', city: 'Madrid', region: '', country: 'ES', company: '', tax_id: '', name: '' },
}

const ADA_PARTICIPANT: ParticipantDetails = {
  first_name: 'Ada',
  last_name: 'Lovelace',
  email: 'ada@example.com',
  phone: '+34 600 000 000',
  service_role_code: '',
}

function renderForm(
  selection: BookingSelection,
  staffActive: boolean,
  onConfirmed = vi.fn(),
  staffSession: StaffSession = STAFF,
) {
  return render(
    <StaffModeProvider value={staffActive ? staffSession : undefined}>
      <BookingForm
        widgetToken="op-x"
        product={makeServiceProduct()}
        selection={selection}
        booker={ADA_BOOKER}
        participants={[ADA_PARTICIPANT]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={onConfirmed}
      />
    </StaffModeProvider>,
  )
}

// landr-v78ap: the fixed-price section is collapsed by default.
function openFixedPrice() {
  fireEvent.click(screen.getByTestId('override-toggle'))
}

const DAYS: BookingSelection = {
  kind: 'days',
  selectedDays: ['2026-02-01', '2026-02-02'],
}

const FORCED_DAYS: BookingSelection = {
  kind: 'days',
  selectedDays: ['2026-02-01', '2026-02-02'],
  forcedDays: ['2026-02-02'],
}

// landr-t869m.5: the same forced selection but explicit about WHICH gate it
// bypassed, so the review-forced banner names the real reason instead of
// always claiming "capacity will be exceeded".
const FORCED_DAYS_LEAD_TIME_ONLY: BookingSelection = {
  kind: 'days',
  selectedDays: ['2026-02-01', '2026-02-02'],
  forcedDays: ['2026-02-02'],
  forcedReasons: ['lead_time'],
}

const FORCED_DAYS_CAPACITY_ONLY: BookingSelection = {
  kind: 'days',
  selectedDays: ['2026-02-01', '2026-02-02'],
  forcedDays: ['2026-02-02'],
  forcedReasons: ['capacity'],
}

const FORCED_DAYS_BOTH: BookingSelection = {
  kind: 'days',
  selectedDays: ['2026-02-01', '2026-02-02'],
  forcedDays: ['2026-02-02'],
  forcedReasons: ['capacity', 'lead_time'],
}

describe('BookingForm — staff mode', () => {
  beforeEach(() => {
    vi.mocked(submitBooking).mockReset()
    vi.mocked(submitStaffBooking).mockReset()
    vi.mocked(submitBooking).mockResolvedValue({
      booking_id: 'bk-public-1',
      semantic_state: 'awaiting_payment',
    })
    // landr-aoak.4: a staff submit lands on the staff RPC (semantic_state
    // 'pending', stage 'awaiting_payment', approval 'staff_authorized').
    vi.mocked(submitStaffBooking).mockResolvedValue({
      booking_id: 'bk-staff-1',
      semantic_state: 'pending',
      stage_code: 'awaiting_payment',
      approval_outcome: 'staff_authorized',
    })
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('does NOT show the price-override field for a normal customer', () => {
    renderForm(DAYS, false)
    expect(screen.queryByTestId('staff-price-override')).not.toBeInTheDocument()
  })

  it('routes the staff submit to the STAFF endpoint with the operator id + override (string), NOT the public path', async () => {
    renderForm(DAYS, true)
    expect(screen.getByTestId('staff-price-override')).toBeInTheDocument()
    openFixedPrice()

    fireEvent.change(screen.getByTestId('override-amount'), {
      target: { value: '199.95' },
    })
    fireEvent.change(screen.getByTestId('override-reason'), {
      target: { value: 'loyalty discount' },
    })

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() => expect(submitStaffBooking).toHaveBeenCalledTimes(1))
    // The public endpoint must NOT be hit for a staff submit.
    expect(submitBooking).not.toHaveBeenCalled()

    const [operatorId, body] = vi.mocked(submitStaffBooking).mock.calls[0]! as [
      string,
      StaffSubmitBody,
    ]
    expect(operatorId).toBe(OPERATOR_ID)
    expect(body.staff_session).toBe('staff.signed.token')
    // aoak.1 contract: no widget_token, channel forced to agent_dashboard,
    // override sent as a 2-decimal STRING.
    expect(body).not.toHaveProperty('widget_token')
    expect(body.booking_channel).toBe('agent_dashboard')
    expect(body.override_gross_total).toBe('199.95')
    expect(body.override_reason).toBe('loyalty discount')
    // landr-uuntm.3: the billing address rides the staff path too (the staff
    // endpoint accepts customer_billing from landr-uuntm.2 on).
    expect(body.customer_billing).toMatchObject({
      address_line1: 'Calle Mayor 1',
      postal_code: '28013',
      city: 'Madrid',
      country: 'ES',
      company: null,
    })
  })

  // landr-h0opd.3: the calculated total is the override input's placeholder.
  it('shows the calculated total as the override placeholder and a "Calculated" line', () => {
    render(
      <StaffModeProvider value={STAFF}>
        <BookingForm
          widgetToken="op-x"
          product={makeServiceProduct()}
          selection={DAYS}
          booker={ADA_BOOKER}
          participants={[ADA_PARTICIPANT]}
          pickupLocationId={null}
          onBack={vi.fn()}
          onConfirmed={vi.fn()}
          calculatedTotal={{ amount: '250', currency: 'EUR' }}
        />
      </StaffModeProvider>,
    )
    openFixedPrice()
    expect(screen.getByTestId('override-amount')).toHaveAttribute(
      'placeholder',
      '250.00 EUR',
    )
    expect(screen.getByTestId('override-calculated-total')).toHaveTextContent(
      'Calculated: 250.00 EUR',
    )
  })

  it('keeps the generic placeholder and no "Calculated" line without an estimate', () => {
    renderForm(DAYS, true)
    openFixedPrice()
    expect(screen.getByTestId('override-amount')).toHaveAttribute('placeholder', 'e.g. 250.00')
    expect(screen.queryByTestId('override-calculated-total')).not.toBeInTheDocument()
  })

  it('drops the override when the operator clears the input — submit uses the calculated total', async () => {
    renderForm(DAYS, true)
    openFixedPrice()
    fireEvent.change(screen.getByTestId('override-amount'), {
      target: { value: '199.95' },
    })
    fireEvent.change(screen.getByTestId('override-reason'), {
      target: { value: 'loyalty discount' },
    })
    // Operator changes their mind: empty = calculated.
    fireEvent.change(screen.getByTestId('override-amount'), {
      target: { value: '' },
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() => expect(submitStaffBooking).toHaveBeenCalledTimes(1))
    const [, body] = vi.mocked(submitStaffBooking).mock.calls[0]! as [
      string,
      StaffSubmitBody,
    ]
    expect(body).not.toHaveProperty('override_gross_total')
    expect(body).not.toHaveProperty('override_reason')
  })

  it('disables Book and outlines the reason input while a fixed price has no reason', async () => {
    renderForm(DAYS, true)
    openFixedPrice()
    fireEvent.change(screen.getByTestId('override-amount'), {
      target: { value: '50' },
    })
    const book = screen.getByRole('button', { name: /Confirm booking/i })
    expect(book).toBeDisabled()
    expect(screen.getByTestId('override-reason')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByTestId('override-amount')).not.toHaveAttribute('aria-invalid')
    expect(screen.getByText('Give a reason for the fixed price')).toBeInTheDocument()
    expect(screen.queryByTestId('review-error')).not.toBeInTheDocument()
    await act(async () => {
      fireEvent.click(book)
    })
    expect(submitStaffBooking).not.toHaveBeenCalled()
    expect(submitBooking).not.toHaveBeenCalled()

    fireEvent.change(screen.getByTestId('override-reason'), {
      target: { value: 'regular customer' },
    })
    expect(screen.getByTestId('override-reason')).not.toHaveAttribute('aria-invalid')
    expect(screen.getByRole('button', { name: /Confirm booking/i })).toBeEnabled()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() => expect(submitStaffBooking).toHaveBeenCalledTimes(1))
    const [, body] = vi.mocked(submitStaffBooking).mock.calls[0]! as [
      string,
      StaffSubmitBody,
    ]
    expect(body.override_gross_total).toBe('50.00')
    expect(body.override_reason).toBe('regular customer')
  })

  it('disables Book and outlines the amount input when the fixed price is negative', () => {
    renderForm(DAYS, true)
    openFixedPrice()
    fireEvent.change(screen.getByTestId('override-reason'), {
      target: { value: 'typo check' },
    })
    fireEvent.change(screen.getByTestId('override-amount'), {
      target: { value: '-5' },
    })
    expect(screen.getByRole('button', { name: /Confirm booking/i })).toBeDisabled()
    expect(screen.getByTestId('override-amount')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByText('Enter a valid price')).toBeInTheDocument()
    expect(screen.queryByTestId('review-error')).not.toBeInTheDocument()
  })

  // landr-v78ap: collapsible fixed price + "Book & build offer".
  describe('fixed-price disclosure + Book & build offer (landr-v78ap)', () => {
    it('is collapsed by default: toggle visible, inputs absent', () => {
      renderForm(DAYS, true)
      expect(screen.getByTestId('override-toggle')).toHaveTextContent('Set a fixed price instead')
      expect(screen.queryByTestId('override-amount')).not.toBeInTheDocument()
      expect(screen.queryByTestId('override-reason')).not.toBeInTheDocument()
    })

    it('expands to the inputs and collapsing clears amount + reason', async () => {
      renderForm(DAYS, true)
      openFixedPrice()
      expect(screen.getByText('Fixed price (operator)')).toBeInTheDocument()
      fireEvent.change(screen.getByTestId('override-amount'), { target: { value: '80' } })
      fireEvent.change(screen.getByTestId('override-reason'), { target: { value: 'friend' } })
      fireEvent.click(screen.getByTestId('override-collapse'))
      expect(screen.queryByTestId('override-amount')).not.toBeInTheDocument()
      openFixedPrice()
      expect(screen.getByTestId('override-amount')).toHaveValue(null)
      expect(screen.getByTestId('override-reason')).toHaveValue('')
      // and a submit after collapse carries no override
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      })
      await waitFor(() => expect(submitStaffBooking).toHaveBeenCalledTimes(1))
      const [, body] = vi.mocked(submitStaffBooking).mock.calls[0]! as [string, StaffSubmitBody]
      expect(body).not.toHaveProperty('override_gross_total')
      expect(body).not.toHaveProperty('override_reason')
    })

    it('does NOT render "Book & build offer" for a customer', () => {
      renderForm(DAYS, false)
      expect(screen.queryByTestId('review-build-offer-btn')).not.toBeInTheDocument()
      expect(screen.queryByTestId('override-toggle')).not.toBeInTheDocument()
    })

    // landr-xpbt2: all three finishing controls share the one confirm box.
    it('puts fixed price, Confirm and Book & build offer in one "Last step" box for staff', () => {
      renderForm(DAYS, true)
      const box = screen
        .getByTestId('review-confirm-btn')
        .closest('[data-next-action]') as HTMLElement
      expect(box).toHaveAttribute('data-next-action', 'active')
      expect(box).toContainElement(screen.getByTestId('override-toggle'))
      expect(box).toContainElement(screen.getByTestId('review-build-offer-btn'))
      expect(screen.getByTestId('next-action-cue')).toHaveTextContent(
        'Last step: confirm, optionally change the price',
      )
    })

    it('labels the customer confirm box as the last step', () => {
      renderForm(DAYS, false)
      expect(screen.getByTestId('next-action-cue')).toHaveTextContent(
        'Last step: confirm your booking',
      )
    })

    it('renders "Book & build offer" for staff, enabled with no amount', () => {
      renderForm(DAYS, true)
      const btn = screen.getByRole('button', { name: /Book & build offer/i })
      expect(btn).toBeEnabled()
      expect(screen.queryByTestId('review-build-offer-hint')).not.toBeInTheDocument()
    })

    it('disables "Book & build offer" with a hint while an amount is entered, re-enables when cleared', () => {
      renderForm(DAYS, true)
      openFixedPrice()
      fireEvent.change(screen.getByTestId('override-amount'), { target: { value: '80' } })
      expect(screen.getByTestId('review-build-offer-btn')).toBeDisabled()
      expect(screen.getByTestId('review-build-offer-hint')).toHaveTextContent(
        'Clear the fixed price to build an offer instead',
      )
      fireEvent.change(screen.getByTestId('override-amount'), { target: { value: '' } })
      expect(screen.getByTestId('review-build-offer-btn')).toBeEnabled()
    })

    describe('parent postMessage', () => {
      let postMessage: ReturnType<typeof vi.fn>
      let parentSpy: ReturnType<typeof vi.spyOn>
      beforeEach(() => {
        postMessage = vi.fn()
        parentSpy = vi
          .spyOn(window, 'parent', 'get')
          .mockReturnValue({ postMessage } as unknown as Window)
      })
      afterEach(() => parentSpy.mockRestore())

      it('"Book & build offer" submits with no override and posts open_tab:"offer"', async () => {
        const onConfirmed = vi.fn()
        renderForm(DAYS, true, onConfirmed)
        await act(async () => {
          fireEvent.click(screen.getByTestId('review-build-offer-btn'))
        })
        await waitFor(() => expect(submitStaffBooking).toHaveBeenCalledTimes(1))
        const [, body] = vi.mocked(submitStaffBooking).mock.calls[0]! as [string, StaffSubmitBody]
        expect(body).not.toHaveProperty('override_gross_total')
        expect(body).not.toHaveProperty('override_reason')
        await waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1))
        expect(postMessage.mock.calls[0]![0]).toEqual({
          type: 'landr:booking-created',
          booking_id: 'bk-staff-1',
          open_tab: 'offer',
        })
        expect(onConfirmed).toHaveBeenCalled()
      })

      it('Try again after a failed "Book & build offer" replays buildOffer', async () => {
        const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        const onConfirmed = vi.fn()
        vi.mocked(submitStaffBooking).mockRejectedValueOnce(new TypeError('Failed to fetch'))
        renderForm(DAYS, true, onConfirmed)
        await act(async () => {
          fireEvent.click(screen.getByTestId('review-build-offer-btn'))
        })
        await act(async () => {
          fireEvent.click(await screen.findByTestId('review-retry'))
        })
        await waitFor(() => expect(submitStaffBooking).toHaveBeenCalledTimes(2))
        await waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1))
        expect(postMessage.mock.calls[0]![0]).toMatchObject({ open_tab: 'offer' })
        consoleSpy.mockRestore()
      })

      it('the primary submit posts NO open_tab key', async () => {
        renderForm(DAYS, true)
        await act(async () => {
          fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
        })
        await waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1))
        const msg = postMessage.mock.calls[0]![0] as Record<string, unknown>
        expect(msg).toEqual({ type: 'landr:booking-created', booking_id: 'bk-staff-1' })
        expect(msg).not.toHaveProperty('open_tab')
      })
    })
  })

  // landr-xtkae.2: the staff submit spreads the public body, so a synthesised
  // fixed-time slot reaches the staff endpoint with slot_start_time (HH:MM)
  // and no product_availability_id; a force-booked full time raises
  // ignore_capacity.
  it.each([
    ['a normal timed pick', undefined, false],
    ['a force-booked full time', { forced: true, forcedReasons: ['capacity' as const] }, true],
  ])('staff submit carries slot_start_time as HH:MM for %s', async (_label, force, ignore) => {
    renderForm(
      {
        kind: 'slot',
        slot: {
          availability_id: null,
          date: '2026-02-03',
          start_time: '11:00:00',
          end_time: null,
          capacity: 2,
          capacity_reserved: 2,
          available_seats: 0,
          status: 'open',
        },
        ...(force ?? {}),
      },
      true,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() => expect(submitStaffBooking).toHaveBeenCalledTimes(1))
    const [, body] = vi.mocked(submitStaffBooking).mock.calls[0]! as [string, StaffSubmitBody]
    expect(body.products[0]).toMatchObject({
      selected_days: ['2026-02-03'],
      slot_start_time: '11:00',
    })
    expect(body.products[0]).not.toHaveProperty('product_availability_id')
    expect(body.ignore_capacity === true).toBe(ignore)
  })

  it('review step states a past start for staff, and omits it otherwise', () => {
    renderForm(
      {
        kind: 'days',
        selectedDays: ['2026-02-03', '2026-02-04'],
        pastStart: { iso: '2026-02-03', daysAgo: 5 },
      },
      true,
    )
    expect(screen.getByTestId('review-past-start')).toHaveTextContent(/5 days ago/)
  })

  it('no past-start note without a pastStart', () => {
    renderForm({ kind: 'days', selectedDays: ['2026-02-03'] }, true)
    expect(screen.queryByTestId('review-past-start')).not.toBeInTheDocument()
  })

  it('raises ignore_capacity on the STAFF endpoint for a forced selection', async () => {
    renderForm(FORCED_DAYS, true)
    expect(screen.getByTestId('review-forced')).toBeInTheDocument()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() => expect(submitStaffBooking).toHaveBeenCalledTimes(1))
    const [, body] = vi.mocked(submitStaffBooking).mock.calls[0]! as [
      string,
      StaffSubmitBody,
    ]
    expect(body.ignore_capacity).toBe(true)
  })

  // landr-t869m.5: the review-forced banner used to always say "Capacity
  // will be exceeded for this booking" regardless of why the pick was
  // actually forced — false the moment a lead-time override folded into the
  // same forced/forcedDays flag. It must now name the real reason(s).
  describe('review-forced banner names the actual override reason (landr-t869m.5)', () => {
    it('capacity-only: renders the EXACT pre-existing copy, unchanged', () => {
      renderForm(FORCED_DAYS_CAPACITY_ONLY, true)
      const banner = screen.getByTestId('review-forced')
      expect(banner).toHaveTextContent(
        '1 day booked past capacity. Capacity will be exceeded for this booking.',
      )
    })

    it('an omitted forcedReasons (pre-t869m.5 caller) also falls open to the capacity copy', () => {
      renderForm(FORCED_DAYS, true)
      const banner = screen.getByTestId('review-forced')
      expect(banner).toHaveTextContent(
        '1 day booked past capacity. Capacity will be exceeded for this booking.',
      )
    })

    it('lead-time-only: names lead time, does NOT claim capacity will be exceeded', () => {
      renderForm(FORCED_DAYS_LEAD_TIME_ONLY, true)
      const banner = screen.getByTestId('review-forced')
      expect(banner).toHaveTextContent('inside the lead-time window')
      expect(banner).not.toHaveTextContent('Capacity will be exceeded')
      expect(banner).not.toHaveTextContent('past capacity')
    })

    it('capacity + lead time together: names BOTH reasons', () => {
      renderForm(FORCED_DAYS_BOTH, true)
      const banner = screen.getByTestId('review-forced')
      expect(banner).toHaveTextContent('past capacity')
      expect(banner).toHaveTextContent('inside the lead-time window')
      expect(banner).toHaveTextContent('Capacity will be exceeded')
    })
  })

  it('posts landr:booking-created to the parent on a successful staff submit', async () => {
    const postSpy = vi.fn()
    // Make window.parent a distinct object so the guard (parent !== window) holds.
    const parentStub = { postMessage: postSpy } as unknown as Window
    const parentSpy = vi
      .spyOn(window, 'parent', 'get')
      .mockReturnValue(parentStub)

    renderForm(DAYS, true)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() => expect(submitStaffBooking).toHaveBeenCalledTimes(1))

    expect(postSpy).toHaveBeenCalledTimes(1)
    const [payload, targetOrigin] = postSpy.mock.calls[0]!
    // booking_id comes straight off the staff RPC response (mapped via
    // SubmitBookingResponse) — proves the response → completion wiring.
    expect(payload).toEqual({
      type: 'landr:booking-created',
      booking_id: 'bk-staff-1',
    })
    expect(targetOrigin).not.toBe('*')
    parentSpy.mockRestore()
  })

  describe('a staff submit refused by the plan cap', () => {
    function stubParent() {
      const postSpy = vi.fn()
      const parentSpy = vi
        .spyOn(window, 'parent', 'get')
        .mockReturnValue({ postMessage: postSpy } as unknown as Window)
      return { postSpy, parentSpy }
    }
    function refusal(status: number, detail: unknown) {
      return new HttpError(status, 'Conflict', JSON.stringify({ detail }))
    }

    it('409 personal_cap_reached posts landr:booking-refused once to the allow-listed origin and shows the cap message', async () => {
      const { postSpy, parentSpy } = stubParent()
      vi.mocked(submitStaffBooking).mockRejectedValue(
        refusal(409, { error: 'personal_cap_reached', message: 'limit reached' }),
      )
      renderForm(DAYS, true)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      })
      await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1))
      const [payload, targetOrigin] = postSpy.mock.calls[0]!
      expect(payload).toEqual({
        type: 'landr:booking-refused',
        status: 409,
        error: 'personal_cap_reached',
      })
      expect(targetOrigin).toBe(resolveParentTargetOrigin())
      expect(targetOrigin).not.toBe('*')
      expect(screen.getByTestId('review-error')).toHaveTextContent(/limit of priced bookings/i)
      parentSpy.mockRestore()
    })

    it.each([
      ['another 409', 409, { error: 'daily_cap_reached', message: 'full' }],
      ['a 400', 400, { error: 'rpc_error', message: 'nope' }],
      ['a 500', 500, undefined],
    ])('%s posts no refusal message', async (_label, status, detail) => {
      const { postSpy, parentSpy } = stubParent()
      vi.mocked(submitStaffBooking).mockRejectedValue(refusal(status, detail))
      renderForm(DAYS, true)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      })
      await waitFor(() => expect(screen.getByTestId('review-error')).toBeInTheDocument())
      expect(postSpy).not.toHaveBeenCalled()
      expect(screen.getByTestId('review-error')).not.toHaveTextContent(/limit of priced bookings/i)
      parentSpy.mockRestore()
    })
  })

  it('without an operator id, a staff submit is blocked (no silent downgrade to the public path)', async () => {
    renderForm(DAYS, true, vi.fn(), { ...STAFF, operatorId: null })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    expect(submitStaffBooking).not.toHaveBeenCalled()
    expect(submitBooking).not.toHaveBeenCalled()
    expect(screen.getByTestId('review-error')).toHaveTextContent(/operator/i)
  })

  it('does NOT post to the parent in the normal (non-staff) flow', async () => {
    const postSpy = vi.fn()
    const parentStub = { postMessage: postSpy } as unknown as Window
    const parentSpy = vi
      .spyOn(window, 'parent', 'get')
      .mockReturnValue(parentStub)

    renderForm(DAYS, false)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() => expect(submitBooking).toHaveBeenCalledTimes(1))
    expect(postSpy).not.toHaveBeenCalled()
    parentSpy.mockRestore()
  })

  describe('custom forms left for the customer', () => {
    const FORMS = [{ form_key: 'intake', name: 'Intake Form' }]
    function renderWithForms(staffActive: boolean) {
      return render(
        <StaffModeProvider value={staffActive ? STAFF : undefined}>
          <BookingForm
            widgetToken="op-x"
            product={makeServiceProduct()}
            selection={DAYS}
            booker={ADA_BOOKER}
            participants={[ADA_PARTICIPANT]}
            pickupLocationId={null}
            customerCompletesForms={FORMS}
            onBack={vi.fn()}
            onConfirmed={vi.fn()}
          />
        </StaffModeProvider>,
      )
    }

    it('lists the forms on the review; the staff submit always sends customer_completes_forms', async () => {
      renderWithForms(true)
      expect(screen.getByTestId('review-customer-completes')).toHaveTextContent(
        'Customer completes: Intake Form',
      )
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      })
      await waitFor(() => expect(submitStaffBooking).toHaveBeenCalledTimes(1))
      const body = vi.mocked(submitStaffBooking).mock.calls[0]![1] as StaffSubmitBody
      expect(body.customer_completes_forms).toBe(true)
    })

    it('without a staff session shows nothing and the public body has no flag', async () => {
      renderWithForms(false)
      expect(screen.queryByTestId('review-customer-completes')).toBeNull()
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      })
      await waitFor(() => expect(submitBooking).toHaveBeenCalledTimes(1))
      expect(submitStaffBooking).not.toHaveBeenCalled()
      expect(vi.mocked(submitBooking).mock.calls[0]![0]).not.toHaveProperty(
        'customer_completes_forms',
      )
    })

    it('shows a rejected staff form answer (422 form_responses_invalid) as a readable error', async () => {
      vi.mocked(submitStaffBooking).mockRejectedValue(
        new HttpError(
          422,
          'Unprocessable Entity',
          JSON.stringify({
            detail: {
              error: 'form_responses_invalid',
              errors: [
                { field_key: 'weight', code: 'required', message: 'Weight is required' },
              ],
            },
          }),
        ),
      )
      renderWithForms(true)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      })
      const err = await screen.findByTestId('review-error')
      expect(err).toHaveTextContent(/Some answers in the form need fixing/)
      // landr-kcxx5.10: no flow (so no label) is at hand here: the server's
      // message is shown verbatim, never the raw field key.
      expect(err).toHaveTextContent('Weight is required')
      expect(err).not.toHaveTextContent('weight is required.')
    })
  })
})

// landr-9fdho: agent sessions carry zero powers — built via the REAL parse
// paths (token claim, init message), not a hand-made session literal.
describe('BookingForm — agent session shows no staff-only controls', () => {
  const agentToken = `${btoa(JSON.stringify({ operator_id: 'op-1', mode: 'agent' }))}.sig`
  const sessions: Array<[string, StaffSession]> = [
    ['URL token', parseStaffSession(`?staff_session=${agentToken}`)],
    [
      'init message',
      staffInitFromMessage({
        type: 'landr:staff-init',
        token: agentToken,
        mode: 'agent',
        powers: ['force_book', 'price_override', 'skip_customer_email'],
      }),
    ],
  ]

  it.each(sessions)('%s: powers are empty', (_n, session) => {
    expect(session.mode).toBe('agent')
    expect(session.powers).toEqual([])
  })

  it.each(sessions)('%s: no override / offer / forced controls render', (_n, session) => {
    renderForm(FORCED_DAYS, true, vi.fn(), session)
    expect(screen.queryByTestId('staff-price-override')).not.toBeInTheDocument()
    expect(screen.queryByTestId('review-build-offer-btn')).not.toBeInTheDocument()
    expect(screen.queryByTestId('review-overlap-warning')).not.toBeInTheDocument()
  })
})
