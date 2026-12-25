import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Product } from '@/api/types'
import type { ProductFlowResponse } from '@/api/flowTypes'
import { field } from '@/test/customerDetailsFixtures'
import { BookingForm, type BookingSelection } from './BookingForm'
import { HttpError, getAvailability, getOffers, submitBooking } from '@/api/client'
import { mockEvaluateOffers } from '@/api/mocks'
import { breakfastPick, makeOffer, makePick } from './offerTestFixtures'
import type { BookerDetails, ParticipantDetails } from './detailsTypes'

vi.mock('@/api/client', async (importOriginal) => {
  // Keep the real HttpError class (BookingForm uses `err instanceof HttpError`)
  // while replacing only the network function.
  const actual = await importOriginal<typeof import('@/api/client')>()
  return {
    ...actual,
    submitBooking: vi.fn(),
    getAvailability: vi.fn(),
    getOffers: vi.fn(async (b: Parameters<typeof actual.getOffers>[0]) =>
      (await import('@/api/mocks')).mockEvaluateOffers(b),
    ),
  }
})

function makeServiceProduct(
  shape: 'days_range' | 'time_slot' = 'days_range',
): Product {
  return {
    product_id: 'service-1',
    slug: 'guided-day',
    name: 'Guided day',
    name_localized: null,
    short_description: null,
    short_description_localized: null,
    description: null,
    product_kind: 'service',
    service_time_shape: shape,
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
    hotel_offering: 'optional',
    hotel_location_id: null,
    price_per_unit: null,
    currency: 'EUR',
  }
}

const DAYS_SELECTION: BookingSelection = {
  kind: 'days',
  selectedDays: ['2024-11-23', '2024-11-24', '2024-11-25'],
}

const ADA_BOOKER: BookerDetails = {
  first_name: 'Ada',
  last_name: 'Lovelace',
  email: 'ada@example.com',
  phone: '+34 600 000 000',
  billing: { address_line1: 'Calle Mayor 1', address_line2: '', postal_code: '28013', city: 'Madrid', region: '', country: 'ES', company: '', tax_id: '', name: '' },
}

function bookerAsParticipant(b: BookerDetails): ParticipantDetails {
  return {
    first_name: b.first_name,
    last_name: b.last_name,
    email: b.email,
    phone: b.phone,
    // landr-mg0a: empty role code exercises the BookingForm fallback
    // ('participant') so legacy review-only tests don't need to know
    // about the operator's role catalogue.
    service_role_code: '',
  }
}

describe('BookingForm — review-only screen (landr-8c03)', () => {
  it('renders the "Review your booking" header and the booker + participants summary', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    expect(screen.getByText(/review your booking/i)).toBeInTheDocument()
    const booker = screen.getByTestId('review-booker')
    expect(booker).toHaveTextContent('Ada Lovelace')
    expect(booker).toHaveTextContent('ada@example.com')
    expect(booker).toHaveTextContent('+34 600 000 000')
    const participants = screen.getByTestId('review-participants')
    expect(participants).toHaveTextContent(/Participants \(1\)/)
    expect(participants).toHaveTextContent(/1\. Ada Lovelace/)
  })

  it('renders every participant in the summary list', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[
          bookerAsParticipant(ADA_BOOKER),
          {
            first_name: 'Grace',
            last_name: 'Hopper',
            email: 'grace@example.com',
            phone: '',
            service_role_code: '',
          },
          {
            first_name: 'Alan',
            last_name: 'Turing',
            email: '',
            phone: '',
            service_role_code: '',
          },
        ]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    const list = screen.getByTestId('review-participants')
    expect(list).toHaveTextContent(/Participants \(3\)/)
    expect(list).toHaveTextContent(/Ada Lovelace/)
    expect(list).toHaveTextContent(/Grace Hopper/)
    expect(list).toHaveTextContent(/Alan Turing/)
  })

  it('renders no form inputs except the note for us (data flows in via props)', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        customerComment="Window seat please."
        onCustomerCommentChange={vi.fn()}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    // landr-rw8i2: the review is a read-only summary; the billing address is
    // entered on the Address step before it. The note is the only field.
    const outside = [...document.querySelectorAll('input, select, textarea')].filter(
      (el) => !el.closest('[data-testid="customer-comment-section"]'),
    )
    expect(outside).toHaveLength(0)
    expect(document.querySelector('[data-testid="booker-billing-group"]')).toBeNull()
    expect(screen.getByTestId('customer-comment')).toBeInTheDocument()
  })

  it('puts the note for us last, directly above Confirm booking (landr-rw8i2)', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        customerComment="Window seat please."
        onCustomerCommentChange={vi.fn()}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    const note = screen.getByTestId('customer-comment-reveal')
    const confirmBox = screen.getByTestId('review-confirm-btn').closest('[data-next-action]')
    // The note's box is the sibling immediately before the Confirm box.
    expect(note.nextElementSibling).toBe(confirmBox)
    // And every summary card sits above the note.
    for (const id of ['review-booker', 'review-billing', 'review-participants']) {
      expect(
        screen.getByTestId(id).compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    }
  })

  it('renders the hotel block when accommodationRooms is non-empty (landr-iu3s)', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        accommodationRooms={[{ productId: 'room-1', quantity: 1 }]}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    const stay = screen.getByTestId('hotel-stay-block')
    // landr-8yaz: the block now reads "Hotel: Fri … Nov → Tue … Nov, 4 nights"
    // (weekday-prefixed date range via formatDayRange + nights count).
    // Assert on stable substrings: weekday abbreviations + arrow + nights.
    expect(stay.textContent).toMatch(/Hotel:/)
    expect(stay.textContent).toMatch(/Fri/)
    expect(stay.textContent).toMatch(/Tue/)
    expect(stay.textContent).toMatch(/→/)
    expect(stay.textContent).toMatch(/4 nights/)
  })

  it('labels shared-double rooms as additional accommodation for companions (landr-zeg4u.5)', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId="hotel-a"
        accommodationRooms={[{ productId: 'room-1', quantity: 1 }]}
        companions={[{ first_name: 'Mia', last_name: 'L', email: '', phone: '', companion_kind: 'guest' }]}
        roomAssignment={{ 1: { roomProductId: 'room-1', unitIndex: 0 } }}
        isSharedDouble
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    const stay = screen.getByTestId('hotel-stay-block')
    expect(stay).toHaveTextContent(
      /Additional accommodation \(for your companions\)/,
    )
    expect(stay).toHaveTextContent(/4 nights/)
    expect(screen.getByTestId('shared-double-own-bed-note')).toHaveTextContent(
      /your own bed is the shared double room booked by the host/i,
    )
  })

  // landr-zeg4u.6: the extra rooms can also hold other guiding participants
  // (only the booker's bed is the host's double) — name who they are for.
  it.each<[string, Record<number, { roomProductId: string; unitIndex: number }>, string]>([
    ['co-pilots only', { 1: { roomProductId: 'room-1', unitIndex: 0 } }, 'Additional accommodation (for your co-pilots):'],
    [
      'co-pilots and companions',
      {
        1: { roomProductId: 'room-1', unitIndex: 0 },
        2: { roomProductId: 'room-1', unitIndex: 0 },
      },
      'Additional accommodation (for your companions and co-pilots):',
    ],
    ['companions only', { 2: { roomProductId: 'room-1', unitIndex: 0 } }, 'Additional accommodation (for your companions):'],
    ['nobody assigned', {}, 'Additional accommodation:'],
  ])('shared-double heading names who the rooms are for: %s (landr-zeg4u.6)', (_label, assignment, heading) => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[
          bookerAsParticipant(ADA_BOOKER),
          { ...bookerAsParticipant(ADA_BOOKER), first_name: 'Anna' },
        ]}
        companions={[{ first_name: 'Mia', last_name: 'L', email: '', phone: '', companion_kind: 'guest' }]}
        pickupLocationId="hotel-a"
        accommodationRooms={[{ productId: 'room-1', quantity: 1 }]}
        roomAssignment={assignment}
        isSharedDouble
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    expect(screen.getByTestId('hotel-stay-block').textContent).toContain(heading)
  })

  it('keeps the plain hotel heading when not sharing a double (landr-zeg4u.5)', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        accommodationRooms={[{ productId: 'room-1', quantity: 1 }]}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    expect(screen.getByTestId('hotel-stay-block')).not.toHaveTextContent(
      /Additional accommodation/,
    )
    expect(screen.queryByTestId('shared-double-own-bed-note')).toBeNull()
  })

  it('omits the hotel block when accommodationRooms is empty or absent', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        accommodationRooms={[]}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    expect(screen.queryByTestId('hotel-stay-block')).toBeNull()
  })

  it('shows the timezone for time_slot products (landr-iu3s)', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('time_slot')}
        selection={{
          kind: 'slot',
          slot: {
            slot_id: 's1',
            date: '2024-11-23',
            start_time: '09:00:00',
            end_time: '11:00:00',
            capacity: 10,
            capacity_reserved: 0,
          } as never,
        }}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    const desc = screen.getByText(/Guided day/)
    expect(desc.textContent).toMatch(/·.*·/) // name · date · tz
  })

  it("shows the operator's zone, not the guest's browser zone, beside the start time (landr-jysci.5)", () => {
    render(
      <BookingForm
        widgetToken="para42"
        operatorTimezone="America/Costa_Rica"
        product={makeServiceProduct('time_slot')}
        selection={{
          kind: 'slot',
          slot: {
            slot_id: 's1',
            date: '2024-11-23',
            start_time: '05:45:00',
            end_time: '08:45:00',
            capacity: 10,
            capacity_reserved: 0,
          } as never,
        }}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    expect(screen.getByText(/Guided day/).textContent).toMatch(/· America\/Costa Rica$/)
  })

  it('shows the timezone for a single_date product with fixed start times (landr-xtkae.2)', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={{
          ...makeServiceProduct('time_slot'),
          service_time_shape: 'single_date',
          daily_start_times: ['09:00', '11:00'],
        }}
        selection={{
          kind: 'slot',
          slot: {
            availability_id: null,
            date: '2024-11-23',
            start_time: '11:00:00',
            end_time: null,
            capacity: 2,
            capacity_reserved: 0,
            available_seats: 2,
            status: 'open',
          },
        }}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    const desc = screen.getByText(/Guided day/)
    // name · date · 11:00 · timezone
    expect(desc.textContent?.match(/·/g)?.length).toBe(3)
  })

  it('hides the timezone for non-time_slot products', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    const desc = screen.getByText(/Guided day/)
    expect(desc.textContent?.match(/·/g)?.length).toBe(1)
  })

  // landr-wv0m: companion_kind label in the review step's "Others joining"
  // section. 'separate_guiding' must render distinctly from 'guest'.
  it('labels a separate_guiding companion as "joining the activity" in the review screen', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        companions={[
          {
            first_name: 'Sophie',
            last_name: 'Müller',
            email: '',
            phone: '',
            companion_kind: 'separate_guiding',
          },
          {
            first_name: 'Tim',
            last_name: 'Müller',
            email: '',
            phone: '',
            companion_kind: 'guest',
          },
        ]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    const companions = screen.getByTestId('review-companions')
    expect(companions).toHaveTextContent('Sophie Müller')
    expect(companions).toHaveTextContent('Tim Müller')
    // Self-paying participant gets the "joining the activity" label.
    const sophieLabel = screen.getByTestId('companion-kind-label-0')
    expect(sophieLabel).toHaveTextContent(/joining the activity/i)
    // Non-participating guest gets the "not doing the activity" label.
    const timLabel = screen.getByTestId('companion-kind-label-1')
    expect(timLabel).toHaveTextContent(/not doing the activity/i)
  })

  // landr-gb2f.4 / gb2f.5: per-room breakfast display in the review.
  describe('per-room breakfast section (landr-gb2f.4)', () => {
    it('shows the room breakfast section when roomPicks has qty > 0', () => {
      render(
        <BookingForm
          widgetToken="para42"
          product={makeServiceProduct('days_range')}
          selection={DAYS_SELECTION}
          booker={ADA_BOOKER}
          participants={[
            bookerAsParticipant(ADA_BOOKER),
            {
              first_name: 'Grace',
              last_name: 'Hopper',
              email: '',
              phone: '',
              service_role_code: '',
            },
          ]}
          pickupLocationId={null}
          accommodationRooms={[{ productId: 'single-room', quantity: 2 }]}
          roomPicks={[breakfastPick('single-room', 1, 'bf-1')]}
          roomProductNames={{ 'single-room': 'Single Room' }}
          roomAssignment={{
            0: { roomProductId: 'single-room', unitIndex: 0 },
            1: { roomProductId: 'single-room', unitIndex: 1 },
          }}
          onBack={vi.fn()}
          onConfirmed={vi.fn()}
        />,
      )
      const section = screen.getByTestId('review-per-room-breakfast')
      expect(section).toBeInTheDocument()
      // Unit 0 gets breakfast (qty=1, first unit).
      const status0 = screen.getByTestId('room-breakfast-status-0')
      expect(status0).toHaveTextContent('with breakfast')
      // Unit 1 has no breakfast.
      const status1 = screen.getByTestId('room-breakfast-status-1')
      expect(status1).toHaveTextContent('without breakfast')
      // Room names are shown.
      expect(section).toHaveTextContent('Single Room 1')
      expect(section).toHaveTextContent('Single Room 2')
      // Occupant names are shown.
      expect(section).toHaveTextContent('Ada')
      expect(section).toHaveTextContent('Grace')
    })

    // landr — a room whose breakfast is INCLUDED in the room itself ("…with
    // Breakfast", no breakfast add-on) must show "breakfast included", never
    // the contradictory "no breakfast" the add-on opt-in display produced.
    it('shows "breakfast included" (never "no breakfast") for an included-breakfast room', () => {
      render(
        <BookingForm
          widgetToken="para42"
          product={makeServiceProduct('days_range')}
          selection={DAYS_SELECTION}
          booker={ADA_BOOKER}
          participants={[
            bookerAsParticipant(ADA_BOOKER),
            {
              first_name: 'Grace',
              last_name: 'Hopper',
              email: '',
              phone: '',
              service_role_code: '',
            },
          ]}
          pickupLocationId={null}
          accommodationRooms={[{ productId: 'premium-double', quantity: 1 }]}
          // No breakfast add-on — breakfast is included in the room itself.
          roomPicks={[]}
          roomProductNames={{
            'premium-double': 'Premium Double Room with Breakfast',
          }}
          roomAssignment={{
            0: { roomProductId: 'premium-double', unitIndex: 0 },
            1: { roomProductId: 'premium-double', unitIndex: 0 },
          }}
          // Per-occupant map present but no breakfast assigned (the bug repro).
          breakfastMap={{ 0: false, 1: false }}
          onBack={vi.fn()}
          onConfirmed={vi.fn()}
        />,
      )
      const section = screen.getByTestId('review-per-room-breakfast')
      expect(section).toBeInTheDocument()
      // The contradiction must be gone.
      expect(section).not.toHaveTextContent(/no breakfast/i)
      expect(section).not.toHaveTextContent(/without breakfast/i)
      // Breakfast is shown as included.
      expect(
        screen.getByTestId('room-breakfast-status-0'),
      ).toHaveTextContent('breakfast included')
    })

    it('hides the per-room breakfast section when roomPicks is absent', () => {
      render(
        <BookingForm
          widgetToken="para42"
          product={makeServiceProduct('days_range')}
          selection={DAYS_SELECTION}
          booker={ADA_BOOKER}
          participants={[bookerAsParticipant(ADA_BOOKER)]}
          pickupLocationId={null}
          accommodationRooms={[{ productId: 'single-room', quantity: 1 }]}
          onBack={vi.fn()}
          onConfirmed={vi.fn()}
        />,
      )
      expect(screen.queryByTestId('review-per-room-breakfast')).toBeNull()
    })

    it('hides the per-room breakfast section when all add-on quantities are 0', () => {
      render(
        <BookingForm
          widgetToken="para42"
          product={makeServiceProduct('days_range')}
          selection={DAYS_SELECTION}
          booker={ADA_BOOKER}
          participants={[bookerAsParticipant(ADA_BOOKER)]}
          pickupLocationId={null}
          accommodationRooms={[{ productId: 'single-room', quantity: 1 }]}
          roomPicks={[breakfastPick('single-room', 0, 'bf-1')]}
          roomProductNames={{ 'single-room': 'Single Room' }}
          onBack={vi.fn()}
          onConfirmed={vi.fn()}
        />,
      )
      expect(screen.queryByTestId('review-per-room-breakfast')).toBeNull()
    })

    it('shows a single room without a number suffix when qty=1', () => {
      render(
        <BookingForm
          widgetToken="para42"
          product={makeServiceProduct('days_range')}
          selection={DAYS_SELECTION}
          booker={ADA_BOOKER}
          participants={[bookerAsParticipant(ADA_BOOKER)]}
          pickupLocationId={null}
          accommodationRooms={[{ productId: 'double-room', quantity: 1 }]}
          roomPicks={[breakfastPick('double-room', 1, 'bf-1')]}
          roomProductNames={{ 'double-room': 'Double Room' }}
          onBack={vi.fn()}
          onConfirmed={vi.fn()}
        />,
      )
      const section = screen.getByTestId('review-per-room-breakfast')
      // Single unit → no "1" suffix.
      expect(section).toHaveTextContent('Double Room')
      expect(section).not.toHaveTextContent('Double Room 1')
      const status0 = screen.getByTestId('room-breakfast-status-0')
      expect(status0).toHaveTextContent('with breakfast')
    })

    // landr-rxjo: disambiguated names in the review breakfast rows.
    it('shows a unique first name without last-initial disambiguation', () => {
      render(
        <BookingForm
          widgetToken="para42"
          product={makeServiceProduct('days_range')}
          selection={DAYS_SELECTION}
          booker={ADA_BOOKER}
          participants={[bookerAsParticipant(ADA_BOOKER)]}
          pickupLocationId={null}
          accommodationRooms={[{ productId: 'single-room', quantity: 1 }]}
          roomPicks={[breakfastPick('single-room', 1, 'bf-1')]}
          roomProductNames={{ 'single-room': 'Single Room' }}
          roomAssignment={{ 0: { roomProductId: 'single-room', unitIndex: 0 } }}
          onBack={vi.fn()}
          onConfirmed={vi.fn()}
        />,
      )
      const section = screen.getByTestId('review-per-room-breakfast')
      // Unique first name → just "Ada" (not "Ada L.").
      expect(section).toHaveTextContent('Ada')
      expect(section).not.toHaveTextContent('Ada L.')
    })

    it('disambiguates two participants with the same first name using last initial (landr-rxjo)', () => {
      render(
        <BookingForm
          widgetToken="para42"
          product={makeServiceProduct('days_range')}
          selection={DAYS_SELECTION}
          booker={ADA_BOOKER}
          participants={[
            { first_name: 'John', last_name: 'Smith', email: '', phone: '', service_role_code: '' },
            { first_name: 'John', last_name: 'Müller', email: '', phone: '', service_role_code: '' },
          ]}
          pickupLocationId={null}
          accommodationRooms={[{ productId: 'single-room', quantity: 2 }]}
          roomPicks={[breakfastPick('single-room', 1, 'bf-1')]}
          roomProductNames={{ 'single-room': 'Single Room' }}
          roomAssignment={{
            0: { roomProductId: 'single-room', unitIndex: 0 },
            1: { roomProductId: 'single-room', unitIndex: 1 },
          }}
          onBack={vi.fn()}
          onConfirmed={vi.fn()}
        />,
      )
      const section = screen.getByTestId('review-per-room-breakfast')
      // Two Johns → each gets a disambiguating last initial.
      expect(section).toHaveTextContent('John S.')
      expect(section).toHaveTextContent('John M.')
      // Plain "John" must NOT appear as a standalone name.
      expect(section).not.toHaveTextContent(/\bJohn\b(?!\s[A-Z]\.)/u)
    })
  })
})

describe('BookingForm — submit payload (landr-8c03 + landr-cip6 + landr-vyaz)', () => {
  // landr-kcxx5.10: the resolved product flow App hands BookingForm (labels for 422 form errors).
const INTAKE_FLOW: ProductFlowResponse = {
  steps: [
    {
      kind: 'custom_form',
      position: 0,
      form: {
        key: 'intake',
        version: 1,
        name: 'Intake',
        name_localized: null,
        fields: [
          field('weight_kg', { label: 'Weight', field_type: 'number' }),
          field('diet', { label: 'Diet', field_type: 'select' }),
        ],
      },
    },
  ],
}

afterEach(() => {
  vi.unstubAllGlobals()
})

beforeEach(() => {
    vi.mocked(submitBooking).mockReset()
    // landr-rmcsu.7: the seat pre-check now runs for any group > 1; reset so a
    // queued availability answer never leaks into a later test.
    vi.mocked(getAvailability).mockReset()
    // Offers answer from the demo evaluator unless a test pins its own verdict.
    vi.mocked(getOffers).mockReset().mockImplementation(async (b) => mockEvaluateOffers(b))
  })

  it('builds the submit body from booker + participants + line items and calls onConfirmed', async () => {
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockResolvedValue({
      booking_id: 'b-1',
      semantic_state: 'pending',
    })
    const onConfirmed = vi.fn()

    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[
          bookerAsParticipant(ADA_BOOKER),
          {
            first_name: 'Grace',
            last_name: 'Hopper',
            email: 'grace@example.com',
            phone: '',
            service_role_code: '',
          },
        ]}
        pickupLocationId="loc-pickup-1"
        accommodationRooms={[{ productId: 'room-1', quantity: 1 }]}
        roomPicks={[breakfastPick('room-1', 2, 'breakfast-1')]}
        offerPicks={[
          makePick(
            makeOffer({ id: 'offer-video', product_id: 'video-1', name: 'Video package' }),
            'main',
            'o1',
          ),
        ]}
        onBack={vi.fn()}
        onConfirmed={onConfirmed}
      />,
    )

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })

    await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(1))
    const body = submitMock.mock.calls[0]![0]
    expect(body.customer_first_name).toBe('Ada')
    expect(body.customer_last_name).toBe('Lovelace')
    expect(body.customer_email).toBe('ada@example.com')
    expect(body.customer_phone).toBe('+34600000000')
    expect(body.products).toEqual([
      expect.objectContaining({ product_id: 'service-1', quantity: 1 }),
      expect.objectContaining({ product_id: 'room-1', quantity: 1, line_id: 'r-room-1' }),
      expect.objectContaining({
        product_id: 'breakfast-1',
        quantity: 2,
        line_id: 'a1',
        parent_line_id: 'r-room-1',
        offer_id: 'offer-breakfast-1',
      }),
      expect.objectContaining({
        product_id: 'video-1',
        quantity: 1,
        line_id: 'o1',
        parent_line_id: 'main',
        offer_id: 'offer-video',
      }),
    ])
    expect(body.products[0]).toMatchObject({ line_id: 'main' })
    expect(body.participants).toEqual([
      expect.objectContaining({
        first_name: 'Ada',
        last_name: 'Lovelace',
        email: 'ada@example.com',
        service_role_code: 'participant',
        pickup_location_id: 'loc-pickup-1',
      }),
      expect.objectContaining({
        first_name: 'Grace',
        last_name: 'Hopper',
        email: 'grace@example.com',
        pickup_location_id: 'loc-pickup-1',
      }),
    ])
    await waitFor(() =>
      expect(onConfirmed).toHaveBeenCalledWith(
        expect.objectContaining({ booking_id: 'b-1', semantic_state: 'pending' }),
        'ada@example.com',
      ),
    )
  })

  it('coerces empty participant email to null in the submit payload', async () => {
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockResolvedValue({
      booking_id: 'b-2',
      semantic_state: 'pending',
    })
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[
          bookerAsParticipant(ADA_BOOKER),
          {
            first_name: 'Grace',
            last_name: 'Hopper',
            email: '',
            phone: '',
            service_role_code: '',
          },
        ]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(1))
    const body = submitMock.mock.calls[0]![0]
    expect(body.participants[1]!.email).toBeNull()
    expect(body.participants[1]!.last_name).toBe('Hopper')
  })

  // landr-fn4i / landr-5krc: the optional member-perk code, lifted from
  // DetailsStep via App.tsx's top-level state, must ride as `member_perk_otp`
  // on submit when present — and be OMITTED entirely (not even an empty
  // string) when absent, so a booking with no code entered is byte-identical
  // to the pre-fn4i submit body.
  it('forwards a non-empty memberPerkOtp as member_perk_otp on submit', async () => {
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockResolvedValue({
      booking_id: 'b-fn4i-1',
      semantic_state: 'pending',
    })
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        memberPerkOtp="123456"
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(1))
    const body = submitMock.mock.calls[0]![0]
    expect(body.member_perk_otp).toBe('123456')
  })

  it('omits member_perk_otp entirely when no code was entered (undefined, empty, or whitespace-only)', async () => {
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockResolvedValue({
      booking_id: 'b-fn4i-2',
      semantic_state: 'pending',
    })
    for (const memberPerkOtp of [undefined, '', '   ']) {
      submitMock.mockClear()
      render(
        <BookingForm
          widgetToken="para42"
          product={makeServiceProduct('days_range')}
          selection={DAYS_SELECTION}
          booker={ADA_BOOKER}
          participants={[bookerAsParticipant(ADA_BOOKER)]}
          pickupLocationId={null}
          memberPerkOtp={memberPerkOtp}
          onBack={vi.fn()}
          onConfirmed={vi.fn()}
        />,
      )
      await act(async () => {
        fireEvent.click(
          screen.getAllByRole('button', { name: /Confirm booking/i }).at(-1)!,
        )
      })
      await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(1))
      const body = submitMock.mock.calls[0]![0]
      expect(body).not.toHaveProperty('member_perk_otp')
    }
  })

  it('trims surrounding whitespace off a member-perk code before submit', async () => {
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockResolvedValue({
      booking_id: 'b-fn4i-3',
      semantic_state: 'pending',
    })
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        memberPerkOtp="  654321  "
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(1))
    const body = submitMock.mock.calls[0]![0]
    expect(body.member_perk_otp).toBe('654321')
  })

  // Voucher code + campaign link code: sent as voucher_code / campaign_code,
  // omitted when absent, and a code the estimate rejected blocks submit.
  describe('voucher and campaign codes', () => {
    const renderForm = (extra: Partial<React.ComponentProps<typeof BookingForm>> = {}) =>
      render(
        <BookingForm
          widgetToken="para42"
          product={makeServiceProduct('days_range')}
          selection={DAYS_SELECTION}
          booker={ADA_BOOKER}
          participants={[bookerAsParticipant(ADA_BOOKER)]}
          pickupLocationId={null}
          onBack={vi.fn()}
          onConfirmed={vi.fn()}
          {...extra}
        />,
      )

    it('carries the trimmed voucher_code and campaign_code in the body', async () => {
      const submitMock = vi.mocked(submitBooking)
      submitMock.mockResolvedValue({ booking_id: 'b-v-1', semantic_state: 'pending' })
      renderForm({ voucherCode: ' EARLYBIRD ', voucherStatus: 'applied', campaignCode: 'agent-42' })
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      })
      await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(1))
      const body = submitMock.mock.calls[0]![0]
      expect(body.voucher_code).toBe('EARLYBIRD')
      expect(body.campaign_code).toBe('agent-42')
      expect(body).not.toHaveProperty('campaign_id')
    })

    it('carries the referral link token as agent_token', async () => {
      const submitMock = vi.mocked(submitBooking)
      submitMock.mockResolvedValue({ booking_id: 'b-v-3', semantic_state: 'pending' })
      renderForm({ agentToken: ' agent-link-token ' })
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      })
      await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(1))
      const body = submitMock.mock.calls[0]![0]
      expect(body.agent_token).toBe('agent-link-token')
      expect(body).not.toHaveProperty('booking_channel', 'agent_qr_self_serve')
    })

    it('omits both keys when no code is present', async () => {
      const submitMock = vi.mocked(submitBooking)
      submitMock.mockResolvedValue({ booking_id: 'b-v-2', semantic_state: 'pending' })
      renderForm({ voucherCode: '  ' })
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      })
      await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(1))
      const body = submitMock.mock.calls[0]![0]
      expect(body).not.toHaveProperty('voucher_code')
      expect(body).not.toHaveProperty('campaign_code')
      expect(body).not.toHaveProperty('agent_token')
    })

    it('blocks submit while the estimate says the code does not apply', async () => {
      const submitMock = vi.mocked(submitBooking)
      submitMock.mockClear()
      renderForm({ voucherCode: 'NOPE', voucherStatus: 'not_applicable' })
      const confirm = screen.getByRole('button', { name: /Confirm booking/i })
      expect(confirm).toBeDisabled()
      expect(screen.getByText('Fix or clear the voucher code to continue.')).toBeInTheDocument()
      await act(async () => {
        fireEvent.click(confirm)
      })
      expect(submitMock).not.toHaveBeenCalled()
    })

    it('does not block once the field is cleared, even if a stale verdict lingers', async () => {
      const submitMock = vi.mocked(submitBooking)
      submitMock.mockResolvedValue({ booking_id: 'b-v-3', semantic_state: 'pending' })
      renderForm({ voucherCode: '', voucherStatus: 'not_applicable' })
      expect(screen.getByRole('button', { name: /Confirm booking/i })).toBeEnabled()
    })
  })

  // landr-de6ej: the optional comment, read off App.tsx's persistent draft,
  // must ride as `customer_comment` when present — and be OMITTED entirely
  // (not even an empty string) when absent, mirroring memberPerkOtp's
  // byte-identical-when-absent contract above.
  it('forwards a non-empty customerComment as customer_comment on submit', async () => {
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockResolvedValue({
      booking_id: 'b-de6ej-1',
      semantic_state: 'pending',
    })
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        customerComment="Please make sure the room has a bathtub."
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(1))
    const body = submitMock.mock.calls[0]![0]
    expect(body.customer_comment).toBe('Please make sure the room has a bathtub.')
  })

  it('omits customer_comment entirely when none was entered (undefined, empty, or whitespace-only)', async () => {
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockResolvedValue({
      booking_id: 'b-de6ej-2',
      semantic_state: 'pending',
    })
    for (const customerComment of [undefined, '', '   ']) {
      submitMock.mockClear()
      render(
        <BookingForm
          widgetToken="para42"
          product={makeServiceProduct('days_range')}
          selection={DAYS_SELECTION}
          booker={ADA_BOOKER}
          participants={[bookerAsParticipant(ADA_BOOKER)]}
          pickupLocationId={null}
          customerComment={customerComment}
          onBack={vi.fn()}
          onConfirmed={vi.fn()}
        />,
      )
      await act(async () => {
        fireEvent.click(
          screen.getAllByRole('button', { name: /Confirm booking/i }).at(-1)!,
        )
      })
      await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(1))
      const body = submitMock.mock.calls[0]![0]
      expect(body).not.toHaveProperty('customer_comment')
    }
  })

  it('trims surrounding whitespace off a comment before submit', async () => {
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockResolvedValue({
      booking_id: 'b-de6ej-3',
      semantic_state: 'pending',
    })
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        customerComment="  Allergic to nuts  "
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(1))
    const body = submitMock.mock.calls[0]![0]
    expect(body.customer_comment).toBe('Allergic to nuts')
  })

  // landr-n6ii3: the comment is now editable on the review screen too, not
  // just echoed read-only — App.tsx wires onCustomerCommentChange straight
  // through to bookingDraft.customerComment.
  it('renders the comment field pre-filled and editable, reporting edits via onCustomerCommentChange', async () => {
    const onCustomerCommentChange = vi.fn()
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        customerComment="Please make sure the room has a bathtub."
        onCustomerCommentChange={onCustomerCommentChange}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    const field = screen.getByTestId('customer-comment')
    expect(field).toHaveValue('Please make sure the room has a bathtub.')
    fireEvent.change(field, { target: { value: 'Actually, no bathtub needed' } })
    expect(onCustomerCommentChange).toHaveBeenCalledWith(
      'Actually, no bathtub needed',
    )
  })

  it('forwards per-participant phone on submit (landr-zaan)', async () => {
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockResolvedValue({
      booking_id: 'b-zaan',
      semantic_state: 'pending',
    })
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[
          bookerAsParticipant(ADA_BOOKER),
          {
            first_name: 'Grace',
            last_name: 'Hopper',
            email: 'grace@example.com',
            phone: '+34 600 111 222',
            service_role_code: '',
          },
          {
            first_name: 'Linus',
            last_name: 'Torvalds',
            email: '',
            phone: '',
            service_role_code: '',
          },
        ]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(1))
    const body = submitMock.mock.calls[0]![0]
    // Booker's phone always rides on the body's customer_phone AND on
    // participants[0].phone (booker is auto-mirrored into participants[0]).
    expect(body.customer_phone).toBe('+34600000000')
    expect(body.participants[0]!.phone).toBe('+34600000000')
    // Participant 2 supplied a phone → forwarded verbatim.
    expect(body.participants[1]!.phone).toBe('+34600111222')
    // Participant 3 left phone blank → normalised to null so the RPC's
    // COALESCE-update never wipes a phone already on file.
    expect(body.participants[2]!.phone).toBeNull()
  })

  const renderFailingForm = () =>
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )

  it('a rejected fetch says the outcome is unknown, announces it, and offers retry', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockRejectedValue(new TypeError('Failed to fetch'))
    renderFailingForm()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    const box = await screen.findByTestId('review-error-box')
    expect(box).toHaveAttribute('role', 'alert')
    const text = screen.getByTestId('review-error').textContent ?? ''
    expect(text).toMatch(/could not confirm whether your booking went through/i)
    expect(text).toMatch(/check your email/i)
    expect(text).not.toMatch(/Failed to fetch/i)
    expect(box).toHaveFocus()
    expect(consoleSpy).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /Confirm booking/i })).not.toBeDisabled()
    await act(async () => {
      fireEvent.click(screen.getByTestId('review-retry'))
    })
    await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(2))
    consoleSpy.mockRestore()
  })

  it('a 500 says the booking was not made, hides the raw body, and offers retry', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockRejectedValue(
      new HttpError(500, 'Internal Server Error', '{"detail":"kaboom"}'),
    )
    renderFailingForm()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    const box = await screen.findByTestId('review-error-box')
    expect(box).toHaveAttribute('role', 'alert')
    const text = screen.getByTestId('review-error').textContent ?? ''
    expect(text).toMatch(/was not made/i)
    expect(text).toMatch(/entries are kept/i)
    expect(text).not.toMatch(/500|Internal Server Error|detail|kaboom|\{/)
    expect(screen.getByTestId('review-retry')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Confirm booking/i })).not.toBeDisabled()
    consoleSpy.mockRestore()
  })

  it('an unmapped 4xx object message is hidden and replaced by the translated copy', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(submitBooking).mockRejectedValue(
      new HttpError(400, 'Bad Request', JSON.stringify({ detail: { message: 'Raw backend sentence xyz' } })),
    )
    renderFailingForm()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    const text = (await screen.findByTestId('review-error')).textContent ?? ''
    expect(text).toMatch(/was not made/i)
    expect(text).not.toMatch(/xyz/)
    consoleSpy.mockRestore()
  })

  it('maps a 422 capacity_exceeded to localized text with a Change dates action (landr-f987a.1)', async () => {
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockRejectedValue(
      new HttpError(
        422,
        'Unprocessable Entity',
        JSON.stringify({
          detail: { error: 'capacity_exceeded', message: 'Not enough capacity on 2026-10-18' },
        }),
      ),
    )
    const onChangeDates = vi.fn()
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onChangeDates={onChangeDates}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() =>
      expect(screen.getByTestId('review-error')).toHaveTextContent(/doesn't have enough space left/i),
    )
    const text = screen.getByTestId('review-error').textContent ?? ''
    expect(text).not.toMatch(/422|detail|\{/)
    fireEvent.click(screen.getByTestId('review-change-dates'))
    expect(onChangeDates).toHaveBeenCalled()
  })

  const TIMED_SLOT_SELECTION: BookingSelection = {
    kind: 'slot',
    slot: {
      availability_id: null,
      date: '2026-10-18',
      start_time: '11:00:00',
      end_time: null,
      capacity: 2,
      capacity_reserved: 0,
      available_seats: 2,
      status: 'open',
    },
  }

  it('maps a 422 slot_start_time_invalid to a friendly pick-another-time message with a retry action (landr-xtkae.2)', async () => {
    vi.mocked(submitBooking).mockRejectedValue(
      new HttpError(
        422,
        'Unprocessable Entity',
        JSON.stringify({
          detail: {
            error: 'slot_start_time_invalid',
            reason: 'not_offered',
            message: 'slot_start_time 11:00 is not offered',
          },
        }),
      ),
    )
    const onChangeDates = vi.fn()
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('time_slot')}
        selection={TIMED_SLOT_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onChangeDates={onChangeDates}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() =>
      expect(screen.getByTestId('review-error')).toHaveTextContent(
        /start time is no longer available.*pick another time/i,
      ),
    )
    const text = screen.getByTestId('review-error').textContent ?? ''
    expect(text).not.toMatch(/422|detail|\{|slot_start_time/)
    fireEvent.click(screen.getByTestId('review-change-dates'))
    expect(onChangeDates).toHaveBeenCalled()
  })

  it('names the start time when a per-slot capacity_exceeded comes back (landr-xtkae.2)', async () => {
    vi.mocked(submitBooking).mockRejectedValue(
      new HttpError(
        422,
        'Unprocessable Entity',
        JSON.stringify({
          detail: {
            error: 'capacity_exceeded',
            message: 'Not enough capacity',
            days: [{ date: '2026-10-18', seats_short: 1 }],
          },
        }),
      ),
    )
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('time_slot')}
        selection={TIMED_SLOT_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() =>
      expect(screen.getByTestId('review-error')).toHaveTextContent(/11:00/),
    )
    expect(screen.getByTestId('review-change-dates')).toBeInTheDocument()
  })

  it('maps a 422 fixed_date_window_ambiguous to a pick-a-course message with an action (landr-my6fc.11)', async () => {
    vi.mocked(submitBooking).mockRejectedValue(
      new HttpError(
        422,
        'Unprocessable Entity',
        JSON.stringify({
          detail: {
            error: 'fixed_date_window_ambiguous',
            message: 'More than one course date starts on this day',
            lines: [{ line_index: 0, product_id: 'p', date: '2024-11-23', candidates: [] }],
          },
        }),
      ),
    )
    const onChangeDates = vi.fn()
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onChangeDates={onChangeDates}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() =>
      expect(screen.getByTestId('review-error')).toHaveTextContent(/pick the course you want/i),
    )
    expect(screen.getByTestId('review-error').textContent ?? '').not.toMatch(/422|detail|\{/)
    fireEvent.click(screen.getByTestId('review-pick-course'))
    expect(onChangeDates).toHaveBeenCalled()
  })

  it('maps a 422 fixed_date_window_invalid to a pick-a-course message with an action (landr-my6fc.11)', async () => {
    vi.mocked(submitBooking).mockRejectedValue(
      new HttpError(
        422,
        'Unprocessable Entity',
        JSON.stringify({
          detail: {
            error: 'fixed_date_window_invalid',
            message: 'Course no longer available 11111111-1111-1111-1111-111111111111',
            lines: [{ line_index: 0, product_id: 'p', date: '2024-11-23', candidates: [] }],
          },
        }),
      ),
    )
    const onChangeDates = vi.fn()
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onChangeDates={onChangeDates}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() =>
      expect(screen.getByTestId('review-error')).toHaveTextContent(/pick the course you want/i),
    )
    expect(screen.getByTestId('review-error').textContent ?? '').not.toMatch(/422|detail|\{/)
    fireEvent.click(screen.getByTestId('review-pick-course'))
    expect(onChangeDates).toHaveBeenCalled()
  })

  it('blocks submit when host + invitee no longer fit a day (landr-f987a.4)', async () => {
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockClear()
    vi.mocked(getAvailability).mockResolvedValueOnce([
      { date: '2024-11-23', available_seats: 5 },
      { date: '2024-11-24', available_seats: 1 },
      { date: '2024-11-25', available_seats: 5 },
    ] as never)
    const onChangeDates = vi.fn()
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        companions={[
          {
            first_name: 'Matt',
            last_name: '',
            email: '',
            phone: '',
            companion_kind: 'separate_guiding',
          },
        ]}
        inviteToken={undefined}
        pickupLocationId={null}
        onBack={vi.fn()}
        onChangeDates={onChangeDates}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() =>
      expect(screen.getByTestId('review-error')).toHaveTextContent(
        /Only 1 seat left on .*24.* — you need 2\./,
      ),
    )
    expect(submitMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('review-change-dates'))
    expect(onChangeDates).toHaveBeenCalled()
  })

  it('names EVERY short day, not only the first (landr-rmcsu.5)', async () => {
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockClear()
    vi.mocked(getAvailability).mockResolvedValueOnce([
      { date: '2024-11-23', available_seats: 1 },
      { date: '2024-11-24', available_seats: 1 },
      { date: '2024-11-25', available_seats: 0 },
    ] as never)
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        companions={[
          {
            first_name: 'Matt',
            last_name: '',
            email: '',
            phone: '',
            companion_kind: 'separate_guiding',
          },
        ]}
        inviteToken={undefined}
        pickupLocationId={null}
        onBack={vi.fn()}
        onChangeDates={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() =>
      expect(screen.getByTestId('review-error')).toHaveTextContent(
        /23.*, .*24.*,? and .*25.* have fewer than 2 seats left\./,
      ),
    )
    expect(submitMock).not.toHaveBeenCalled()
  })

  // landr-rmcsu.7: the pre-check is not only for invitees — a participants-only
  // group of 3 used to fall through to the API's capacity_exceeded 422, which
  // names ONE day.
  describe('seat pre-check for a group without invitees (landr-rmcsu.7)', () => {
    const THREE = [
      bookerAsParticipant(ADA_BOOKER),
      { ...bookerAsParticipant(ADA_BOOKER), first_name: 'Ben' },
      { ...bookerAsParticipant(ADA_BOOKER), first_name: 'Cleo' },
    ]
    const renderGroup = (over: Partial<React.ComponentProps<typeof BookingForm>> = {}) =>
      render(
        <BookingForm
          widgetToken="para42"
          product={makeServiceProduct('days_range')}
          selection={DAYS_SELECTION}
          booker={ADA_BOOKER}
          participants={THREE}
          pickupLocationId={null}
          onBack={vi.fn()}
          onChangeDates={vi.fn()}
          onConfirmed={vi.fn()}
          {...over}
        />,
      )
    const confirm = async () =>
      act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      })

    it('blocks submit and names every short day', async () => {
      const submitMock = vi.mocked(submitBooking)
      submitMock.mockClear()
      vi.mocked(getAvailability).mockResolvedValueOnce([
        { date: '2024-11-23', available_seats: 2 },
        { date: '2024-11-24', available_seats: 2 },
        { date: '2024-11-25', available_seats: 5 },
      ] as never)
      renderGroup()
      await confirm()
      await waitFor(() =>
        expect(screen.getByTestId('review-error')).toHaveTextContent(
          /23.* and .*24.* have fewer than 3 seats left\./,
        ),
      )
      expect(submitMock).not.toHaveBeenCalled()
      expect(screen.getByTestId('review-change-dates')).toBeInTheDocument()
    })

    it('submits when every day takes the group', async () => {
      const submitMock = vi.mocked(submitBooking)
      submitMock.mockClear()
      submitMock.mockResolvedValue({ booking_id: 'b', status: 'confirmed' } as never)
      vi.mocked(getAvailability).mockResolvedValueOnce([
        { date: '2024-11-23', available_seats: 3 },
        { date: '2024-11-24', available_seats: 9 },
        { date: '2024-11-25', available_seats: 5 },
      ] as never)
      renderGroup()
      await confirm()
      await waitFor(() => expect(submitMock).toHaveBeenCalled())
    })

    it('never blocks on a failed availability read (best effort)', async () => {
      const submitMock = vi.mocked(submitBooking)
      submitMock.mockClear()
      submitMock.mockResolvedValue({ booking_id: 'b', status: 'confirmed' } as never)
      vi.mocked(getAvailability).mockRejectedValueOnce(new Error('offline'))
      renderGroup()
      await confirm()
      await waitFor(() => expect(submitMock).toHaveBeenCalled())
      expect(screen.queryByTestId('review-error')).not.toBeInTheDocument()
    })

    it('does not pre-check a single person', async () => {
      const submitMock = vi.mocked(submitBooking)
      submitMock.mockClear()
      submitMock.mockResolvedValue({ booking_id: 'b', status: 'confirmed' } as never)
      renderGroup({ participants: [bookerAsParticipant(ADA_BOOKER)] })
      await confirm()
      await waitFor(() => expect(submitMock).toHaveBeenCalled())
      expect(vi.mocked(getAvailability)).not.toHaveBeenCalled()
    })

    it('leaves a fixed course window to its own picker', async () => {
      const submitMock = vi.mocked(submitBooking)
      submitMock.mockClear()
      submitMock.mockResolvedValue({ booking_id: 'b', status: 'confirmed' } as never)
      renderGroup({
        selection: { ...DAYS_SELECTION, fixedDateWindowId: 'win-1' } as BookingSelection,
      })
      await confirm()
      await waitFor(() => expect(submitMock).toHaveBeenCalled())
      expect(vi.mocked(getAvailability)).not.toHaveBeenCalled()
    })
  })

  it('does not count invitees when invite_hold_hours is 0 (landr-f987a.6)', async () => {
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockClear()
    submitMock.mockResolvedValue({ booking_id: 'b', status: 'confirmed' } as never)
    vi.mocked(getAvailability).mockClear()
    vi.mocked(getAvailability).mockResolvedValueOnce([
      { date: '2024-11-23', available_seats: 5 },
      { date: '2024-11-24', available_seats: 1 },
      { date: '2024-11-25', available_seats: 5 },
    ] as never)
    const onChangeDates = vi.fn()
    render(
      <BookingForm
        widgetToken="para42"
        product={{ ...makeServiceProduct('days_range'), invite_hold_hours: 0 }}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        companions={[
          {
            first_name: 'Matt',
            last_name: '',
            email: '',
            phone: '',
            companion_kind: 'separate_guiding',
          },
        ]}
        inviteToken={undefined}
        pickupLocationId={null}
        onBack={vi.fn()}
        onChangeDates={onChangeDates}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() => expect(submitMock).toHaveBeenCalled())
    expect(screen.queryByTestId('review-error')).not.toBeInTheDocument()
    expect(vi.mocked(getAvailability)).not.toHaveBeenCalled()
  })

  // landr-zenj.1: the submit endpoint hard-rejects an un-priceable booking
  // with 422 {"error":"un_priceable",...} — reachable if the estimate the
  // customer looked at goes stale before Confirm. Must read the same
  // customer-facing copy PriceSidebar shows pre-emptively, not a raw dump
  // of the detail object (which carries no useful info for a customer).
  it('maps a 422 un_priceable submit error to the shared customer-facing message', async () => {
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockRejectedValue(
      new HttpError(
        422,
        'Unprocessable Entity',
        JSON.stringify({
          detail: {
            error: 'un_priceable',
            product_ids: ['service-1'],
            warnings: ['Pricing is not available for this selection.'],
            message: 'This booking cannot be priced with the operator’s current price list.',
          },
        }),
      ),
    )
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() =>
      expect(screen.getByTestId('review-error')).toHaveTextContent(
        "Pricing for this selection isn't available right now",
      ),
    )
    // Not the generic 422-detail dump — no raw product_ids/JSON noise.
    expect(screen.getByTestId('review-error')).not.toHaveTextContent(
      'product_ids',
    )
  })

  // landr-k9pji.11: operator-setup gap — a product whose flow is missing the
  // customer_declarations custom_form module (or whose ensureProductFlow
  // fetch raced/failed) 422s declarations_required / form_responses_required
  // with a message that tells the customer to go back and confirm
  // declarations they were never shown. Must map to the clear, non-blaming
  // setup-error message instead of the raw server text or the generic
  // 422-detail dump (previously: an opaque/silent failure).
  it.each(['declarations_required', 'form_responses_required'])(
    'maps a 422 %s submit error to the operator-setup message',
    async (errorCode) => {
      const submitMock = vi.mocked(submitBooking)
      submitMock.mockRejectedValue(
        new HttpError(
          422,
          'Unprocessable Entity',
          JSON.stringify({
            detail: {
              error: errorCode,
              missing: ['license_valid'],
              message: 'All eligibility declarations must be confirmed before booking.',
            },
          }),
        ),
      )
      render(
        <BookingForm
          widgetToken="para42"
          product={makeServiceProduct('days_range')}
          selection={DAYS_SELECTION}
          booker={ADA_BOOKER}
          participants={[bookerAsParticipant(ADA_BOOKER)]}
          pickupLocationId={null}
          onBack={vi.fn()}
          onConfirmed={vi.fn()}
        />,
      )
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      })
      await waitFor(() =>
        expect(screen.getByTestId('review-error')).toHaveTextContent(
          "setup issue on the operator's side",
        ),
      )
      // Not the raw server message (which tells the customer to "go back and
      // confirm declarations" they were never shown a step for) and not the
      // generic 422-detail dump.
      expect(screen.getByTestId('review-error')).not.toHaveTextContent(
        'All eligibility declarations must be confirmed',
      )
      expect(screen.getByTestId('review-error')).not.toHaveTextContent(
        'license_valid',
      )
    },
  )

  // landr-9d82r.4: a per-person form answer rejected by the API (422
  // form_responses_invalid, person: {kind, index}) names the right person.
  // landr-kcxx5.10: known codes read in the customer's language, with the field
  // label taken from the product flow App already resolved.
  it.each([
    ['en-US', true, 'Ben: Weight is required.', 'Cleo: Diet contains an invalid option.'],
    ['de-DE', true, 'Ben: Weight ist ein Pflichtfeld.', 'Cleo: Diet enthält eine ungültige Auswahl.'],
    // no resolvable label: the server's message verbatim, never the raw key
    ['de-DE', false, 'Ben: Weight is required.', 'Cleo: Diet is not an option.'],
  ])('maps a per-person form_responses_invalid 422 onto the right person (%s, flow: %s)', async (language, withFlow, ben, cleo) => {
    vi.stubGlobal('navigator', { ...navigator, language })
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockRejectedValue(
      new HttpError(
        422,
        'Unprocessable Entity',
        JSON.stringify({
          detail: {
            error: 'form_responses_invalid',
            errors: [
              {
                form_key: 'intake',
                field_key: 'weight_kg',
                code: 'required',
                message: 'Weight is required.',
                person: { kind: 'participant', index: 1 },
              },
              {
                form_key: 'intake',
                field_key: 'diet',
                code: 'option',
                message: 'Diet is not an option.',
                person: { kind: 'companion', index: 0 },
              },
            ],
          },
        }),
      ),
    )
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[
          bookerAsParticipant(ADA_BOOKER),
          { ...bookerAsParticipant(ADA_BOOKER), first_name: 'Ben', last_name: 'Pilot' },
        ]}
        companions={[
          { first_name: 'Cleo', last_name: '', email: '', phone: '', companion_kind: 'guest' },
        ]}
        pickupLocationId={null}
        productFlow={withFlow ? INTAKE_FLOW : null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByTestId('review-confirm-btn'))
    })
    await waitFor(() =>
      expect(screen.getByTestId('review-error')).toHaveTextContent(ben),
    )
    expect(screen.getByTestId('review-error')).toHaveTextContent(cleo)
  })

  // landr-9d82r.4: person answers are clamped to the CURRENT headcount.
  it('sends person answers aligned to the current participants/companions', async () => {
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockClear()
    submitMock.mockResolvedValue({ booking_id: 'b1' } as never)
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        formResponses={[
          {
            form_key: 'intake',
            answers: {},
            participant_answers: [{ w: '70' }, { w: 'stale' }],
            companion_answers: [{ d: 'stale' }],
          },
        ]}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() => expect(submitMock).toHaveBeenCalled())
    const body = submitMock.mock.calls[0]![0]
    expect(body.form_responses).toEqual([
      { form_key: 'intake', answers: {}, participant_answers: [{ w: '70' }] },
    ])
  })

  // landr-t869m.1/.2: the submit endpoint hard-rejects a booking that falls
  // inside the product's preparation window with 422
  // {"error":"lead_time_not_met",...}. The server already builds the
  // customer-facing sentence (including the earliest-bookable-date promise
  // when one exists) — the widget must reuse it verbatim, not fall through
  // to the generic 422-detail dump.
  it('maps a 422 lead_time_not_met submit error to the server-built message', async () => {
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockRejectedValue(
      new HttpError(
        422,
        'Unprocessable Entity',
        JSON.stringify({
          detail: {
            error: 'lead_time_not_met',
            violations: [
              {
                product_id: 'service-1',
                requested_date: '2026-06-10',
                earliest_bookable_date: '2026-06-12',
                lead_time_minutes: 2880,
              },
            ],
            earliest_bookable_date: '2026-06-12',
            message:
              'This activity needs more notice than the selected date(s) allow. The earliest bookable date is 2026-06-12.',
          },
        }),
      ),
    )
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() =>
      expect(screen.getByTestId('review-error')).toHaveTextContent(
        'The earliest bookable date is 2026-06-12',
      ),
    )
    expect(screen.getByTestId('review-error')).not.toHaveTextContent(
      'lead_time_minutes',
    )
  })

  // landr-t869m.1/.2: the timed-lookahead case — no qualifying slot within
  // the 365-day horizon, so the server OMITS earliest_bookable_date rather
  // than inventing one. The widget must render the message as-is (no date
  // promise), never crash on the missing field.
  it('maps a 422 accommodation_lead_time_not_met error with no earliest date to the server message, without a date promise', async () => {
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockRejectedValue(
      new HttpError(
        422,
        'Unprocessable Entity',
        JSON.stringify({
          detail: {
            error: 'accommodation_lead_time_not_met',
            violations: [
              {
                product_id: 'service-1',
                requested_date: '2026-06-10',
                required_checkin_date: '2026-06-09',
                lead_time_minutes: 0,
              },
            ],
            message:
              'It is too late to book the accommodation for the selected date(s).',
          },
        }),
      ),
    )
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() =>
      expect(screen.getByTestId('review-error')).toHaveTextContent(
        'It is too late to book the accommodation for the selected date(s).',
      ),
    )
    // No date promise fabricated when the server omitted one.
    expect(screen.getByTestId('review-error')).not.toHaveTextContent(
      'earliest bookable date',
    )
  })

  // landr-f7ae: a stale picked availability slot (operator regenerated the
  // schedule template mid-checkout) makes public_submit_booking's RPC
  // RAISE EXCEPTION with the raw product/operator/availability UUIDs
  // interpolated into the message text, which booking_submit.py's generic
  // `except Exception as exc: raise RpcSubmit(str(exc))` forwards verbatim
  // as a plain-string 400 `detail`. The widget must never render that
  // string straight into the customer-facing banner.
  it('sanitizes a raw backend 400 detail containing internal UUIDs instead of rendering them', async () => {
    const submitMock = vi.mocked(submitBooking)
    const consoleErrorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {})
    const availabilityId = '3fa2c1d0-9b4e-4a7f-8c2a-1e6f0d5b7c88'
    const productId = 'a1b2c3d4-e5f6-4789-9abc-def012345678'
    const operatorId = 'f0e1d2c3-b4a5-4678-9def-0123456789ab'
    submitMock.mockRejectedValue(
      new HttpError(
        400,
        'Bad Request',
        JSON.stringify({
          detail: `submission rejected: availability slot ${availabilityId} does not belong to product ${productId} / operator ${operatorId}`,
        }),
      ),
    )
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() =>
      expect(screen.getByTestId('review-error')).toHaveTextContent(
        'one of your selections just changed',
      ),
    )
    const bannerText = screen.getByTestId('review-error').textContent ?? ''
    // The customer-visible banner must never contain any of the raw
    // internal UUIDs, or any UUID-shaped token at all.
    expect(bannerText).not.toContain(availabilityId)
    expect(bannerText).not.toContain(productId)
    expect(bannerText).not.toContain(operatorId)
    expect(bannerText).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    )
    // The raw diagnostic is still available to developers via the console.
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('sanitized'),
      expect.stringContaining(availabilityId),
    )
    consoleErrorSpy.mockRestore()
  })
})

// landr-zenj.1: App.tsx lifts PriceSidebar's live un_priceable flag (see
// PriceSidebar's onUnPriceableChange doc) into this `unPriceable` prop so
// the widget can't let a customer attempt a submit the API would 422
// anyway just because the estimate happens to render in a sibling panel.
describe('BookingForm — un_priceable CTA gating (landr-zenj.1)', () => {
  it('disables the Confirm CTA and shows the shared message when unPriceable=true', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        unPriceable
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    expect(screen.getByRole('button', { name: /Confirm booking/i })).toBeDisabled()
    expect(screen.getByTestId('review-unpriceable')).toHaveTextContent(
      "Pricing for this selection isn't available right now",
    )
  })

  it('renders no un_priceable notice and a live CTA by default', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    expect(screen.queryByTestId('review-unpriceable')).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Confirm booking/i }),
    ).not.toBeDisabled()
  })
})

// landr-a4fy: per-occupant has_breakfast in the submit payload.
describe('BookingForm — per-occupant breakfast (landr-a4fy)', () => {
  beforeEach(() => {
    vi.mocked(submitBooking).mockReset()
    // landr-rmcsu.7: the seat pre-check now runs for any group > 1; reset so a
    // queued availability answer never leaks into a later test.
    vi.mocked(getAvailability).mockReset()
  })

  it('sends has_breakfast=true on participants whose breakfastMap entry is true', async () => {
    vi.mocked(submitBooking).mockResolvedValue({
      booking_id: 'b-a4fy-1',
      semantic_state: 'pending',
    })
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[
          bookerAsParticipant(ADA_BOOKER),
          {
            first_name: 'Grace',
            last_name: 'Hopper',
            email: 'grace@example.com',
            phone: '',
            service_role_code: '',
          },
        ]}
        pickupLocationId={null}
        accommodationRooms={[{ productId: 'single-room', quantity: 2 }]}
        roomPicks={[breakfastPick('single-room', 1, 'bf-1')]}
        roomProductNames={{ 'single-room': 'Single Room' }}
        roomAssignment={{
          0: { roomProductId: 'single-room', unitIndex: 0 },
          1: { roomProductId: 'single-room', unitIndex: 1 },
        }}
        // Ada (participant 0) has breakfast; Grace (participant 1) does not.
        breakfastMap={{ 0: true, 1: false }}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() => expect(vi.mocked(submitBooking)).toHaveBeenCalledTimes(1))
    const body = vi.mocked(submitBooking).mock.calls[0]![0]
    // Ada has breakfast.
    expect(body.participants[0]).toMatchObject({ has_breakfast: true })
    // Grace does not — has_breakfast should be absent (not sent).
    expect((body.participants[1] as unknown as Record<string, unknown>).has_breakfast).toBeUndefined()
  })

  it('omits has_breakfast when breakfastMap is empty (backward-compatible)', async () => {
    vi.mocked(submitBooking).mockResolvedValue({
      booking_id: 'b-a4fy-2',
      semantic_state: 'pending',
    })
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() => expect(vi.mocked(submitBooking)).toHaveBeenCalledTimes(1))
    const body = vi.mocked(submitBooking).mock.calls[0]![0]
    expect((body.participants[0] as unknown as Record<string, unknown>).has_breakfast).toBeUndefined()
  })

  it('uses breakfastMap for review-screen per-room breakfast when provided', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[
          bookerAsParticipant(ADA_BOOKER),
          {
            first_name: 'Grace',
            last_name: 'Hopper',
            email: '',
            phone: '',
            service_role_code: '',
          },
        ]}
        pickupLocationId={null}
        accommodationRooms={[{ productId: 'single-room', quantity: 2 }]}
        roomPicks={[breakfastPick('single-room', 1, 'bf-1')]}
        roomProductNames={{ 'single-room': 'Single Room' }}
        roomAssignment={{
          0: { roomProductId: 'single-room', unitIndex: 0 },
          1: { roomProductId: 'single-room', unitIndex: 1 },
        }}
        // Invert the heuristic: Grace (unit 1) has breakfast, Ada (unit 0) does not.
        breakfastMap={{ 0: false, 1: true }}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    const section = screen.getByTestId('review-per-room-breakfast')
    expect(section).toBeInTheDocument()
    // breakfastMap drives the display — NOT the index-order heuristic.
    // Ada (unit 0) has no breakfast → room-level "· no breakfast".
    const status0 = screen.getByTestId('room-breakfast-status-0')
    expect(status0).toHaveTextContent('· no breakfast')
    // Grace (unit 1) has breakfast → room-level "· breakfast included".
    const status1 = screen.getByTestId('room-breakfast-status-1')
    expect(status1).toHaveTextContent('· breakfast included')
  })
})

// landr-rjvd: per-occupant breakfast display in the review screen.
describe('BookingForm — per-occupant breakfast review (landr-rjvd)', () => {
  it('shows per-occupant breakfast flags when breakfastMap is provided and one of two has it', () => {
    // Double room with 2 occupants: Ada has breakfast, Grace does not.
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[
          bookerAsParticipant(ADA_BOOKER),
          {
            first_name: 'Grace',
            last_name: 'Hopper',
            email: '',
            phone: '',
            service_role_code: '',
          },
        ]}
        pickupLocationId={null}
        accommodationRooms={[{ productId: 'double-room', quantity: 1 }]}
        roomPicks={[breakfastPick('double-room', 1, 'bf-1')]}
        roomProductNames={{ 'double-room': 'Double Room' }}
        roomAssignment={{
          0: { roomProductId: 'double-room', unitIndex: 0 },
          1: { roomProductId: 'double-room', unitIndex: 0 },
        }}
        // Ada (0) has breakfast; Grace (1) does not.
        breakfastMap={{ 0: true, 1: false }}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    const section = screen.getByTestId('review-per-room-breakfast')
    expect(section).toBeInTheDocument()
    // Room-level status: only one of two has it → "breakfast for some guests only".
    const status0 = screen.getByTestId('room-breakfast-status-0')
    expect(status0).toHaveTextContent('· breakfast for some guests only')
    expect(status0).not.toHaveTextContent('breakfast included')
    // Per-occupant: Ada gets breakfast, Grace does not.
    const adaOccupant = screen.getByTestId('room-occupant-breakfast-0-0')
    expect(adaOccupant).toHaveTextContent('Ada')
    expect(adaOccupant).toHaveTextContent('· with breakfast')
    const graceOccupant = screen.getByTestId('room-occupant-breakfast-0-1')
    expect(graceOccupant).toHaveTextContent('Grace')
    expect(graceOccupant).toHaveTextContent('· no breakfast')
  })

  it('landr-f4dm: keeps occupantNames index-aligned when an occupant has an empty first name', () => {
    // Regression: the first occupant (member 0) has an empty first_name, so
    // its disambiguated label is '' (falsy). Before the fix, a conditional
    // `if (name) occupantNames.push(name)` would SKIP pushing for member 0
    // while occupantIndices still got 0 — shifting 'Grace' (member 1) into
    // member 0's slot and misattributing her breakfast flag.
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[
          {
            first_name: '',
            last_name: 'Lovelace',
            email: 'ada@example.com',
            phone: '+34 600 000 000',
            service_role_code: '',
          },
          {
            first_name: 'Grace',
            last_name: 'Hopper',
            email: '',
            phone: '',
            service_role_code: '',
          },
        ]}
        pickupLocationId={null}
        accommodationRooms={[{ productId: 'double-room', quantity: 1 }]}
        roomPicks={[breakfastPick('double-room', 1, 'bf-1')]}
        roomProductNames={{ 'double-room': 'Double Room' }}
        roomAssignment={{
          0: { roomProductId: 'double-room', unitIndex: 0 },
          1: { roomProductId: 'double-room', unitIndex: 0 },
        }}
        // Member 0 (empty name) has NO breakfast; member 1 (Grace) DOES.
        breakfastMap={{ 0: false, 1: true }}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    // Member 0's slot must show the '?' fallback label with NO breakfast —
    // Grace's name/flag must land in member 1's slot, not member 0's.
    const slot0 = screen.getByTestId('room-occupant-breakfast-0-0')
    expect(slot0).toHaveTextContent('?')
    expect(slot0).toHaveTextContent('· no breakfast')
    const slot1 = screen.getByTestId('room-occupant-breakfast-0-1')
    expect(slot1).toHaveTextContent('Grace')
    expect(slot1).toHaveTextContent('· with breakfast')
  })

  it('shows "breakfast included" and all occupants "with breakfast" when all have it', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[
          bookerAsParticipant(ADA_BOOKER),
          {
            first_name: 'Grace',
            last_name: 'Hopper',
            email: '',
            phone: '',
            service_role_code: '',
          },
        ]}
        pickupLocationId={null}
        accommodationRooms={[{ productId: 'double-room', quantity: 1 }]}
        roomPicks={[breakfastPick('double-room', 2, 'bf-1')]}
        roomProductNames={{ 'double-room': 'Double Room' }}
        roomAssignment={{
          0: { roomProductId: 'double-room', unitIndex: 0 },
          1: { roomProductId: 'double-room', unitIndex: 0 },
        }}
        breakfastMap={{ 0: true, 1: true }}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    const section = screen.getByTestId('review-per-room-breakfast')
    expect(section).toBeInTheDocument()
    // Room-level: all have breakfast → "breakfast included".
    const status0 = screen.getByTestId('room-breakfast-status-0')
    expect(status0).toHaveTextContent('· breakfast included')
    // Per-occupant: both with breakfast.
    const adaOccupant = screen.getByTestId('room-occupant-breakfast-0-0')
    expect(adaOccupant).toHaveTextContent('· with breakfast')
    const graceOccupant = screen.getByTestId('room-occupant-breakfast-0-1')
    expect(graceOccupant).toHaveTextContent('· with breakfast')
  })

  it('shows "no breakfast" and per-occupant "no breakfast" when none have it', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[
          bookerAsParticipant(ADA_BOOKER),
          {
            first_name: 'Grace',
            last_name: 'Hopper',
            email: '',
            phone: '',
            service_role_code: '',
          },
        ]}
        pickupLocationId={null}
        accommodationRooms={[{ productId: 'double-room', quantity: 1 }]}
        roomPicks={[breakfastPick('double-room', 1, 'bf-1')]}
        roomProductNames={{ 'double-room': 'Double Room' }}
        roomAssignment={{
          0: { roomProductId: 'double-room', unitIndex: 0 },
          1: { roomProductId: 'double-room', unitIndex: 0 },
        }}
        breakfastMap={{ 0: false, 1: false }}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    const section = screen.getByTestId('review-per-room-breakfast')
    expect(section).toBeInTheDocument()
    // Room-level: none have breakfast → "· no breakfast".
    const status0 = screen.getByTestId('room-breakfast-status-0')
    expect(status0).toHaveTextContent('· no breakfast')
    // Per-occupant: both without breakfast.
    const adaOccupant = screen.getByTestId('room-occupant-breakfast-0-0')
    expect(adaOccupant).toHaveTextContent('· no breakfast')
    const graceOccupant = screen.getByTestId('room-occupant-breakfast-0-1')
    expect(graceOccupant).toHaveTextContent('· no breakfast')
  })

  it('falls back to legacy per-unit rendering without crashing when breakfastMap is empty', () => {
    // No breakfastMap prop — should fall back to index-order heuristic, no per-occupant flags.
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[
          bookerAsParticipant(ADA_BOOKER),
          {
            first_name: 'Grace',
            last_name: 'Hopper',
            email: '',
            phone: '',
            service_role_code: '',
          },
        ]}
        pickupLocationId={null}
        accommodationRooms={[{ productId: 'double-room', quantity: 1 }]}
        roomPicks={[breakfastPick('double-room', 1, 'bf-1')]}
        roomProductNames={{ 'double-room': 'Double Room' }}
        roomAssignment={{
          0: { roomProductId: 'double-room', unitIndex: 0 },
          1: { roomProductId: 'double-room', unitIndex: 0 },
        }}
        // No breakfastMap → legacy path.
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    const section = screen.getByTestId('review-per-room-breakfast')
    expect(section).toBeInTheDocument()
    // Legacy: room-level only, no per-occupant items.
    const status0 = screen.getByTestId('room-breakfast-status-0')
    expect(status0).toHaveTextContent('with breakfast')
    // No per-occupant rows rendered in legacy path.
    expect(screen.queryByTestId('room-occupant-breakfast-0-0')).toBeNull()
  })
})

// landr-jiagg.2: review for a booker who books for someone else.
describe('BookingForm — booker not taking part review (landr-jiagg.2)', () => {
  const MAX: ParticipantDetails = {
    id: 'pm-max',
    first_name: 'Max',
    last_name: 'Lovelace',
    email: '',
    phone: '+34 600 111 222',
    service_role_code: 'participant',
  }

  it('booker card says "Not taking part · pays the invoice"; participants list the roster only', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={{ ...ADA_BOOKER, joins: false }}
        participants={[MAX]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    const booker = screen.getByTestId('review-booker')
    expect(booker).toHaveTextContent('Ada Lovelace')
    expect(screen.getByTestId('review-booker-not-joining')).toHaveTextContent(
      'Not taking part · pays the invoice',
    )
    const participants = screen.getByTestId('review-participants')
    expect(participants).toHaveTextContent(/Participants \(1\)/)
    expect(participants).toHaveTextContent(/1\. Max Lovelace/)
    expect(participants).not.toHaveTextContent('Ada')
  })

  it('no sub-line when the booker takes part', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={{ ...ADA_BOOKER, joins: true }}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    expect(screen.queryByTestId('review-booker-not-joining')).not.toBeInTheDocument()
  })
})

describe('BookingForm — own-accommodation companion (landr-qw2v8.2)', () => {
  beforeEach(() => {
    vi.mocked(submitBooking).mockReset()
    vi.mocked(getAvailability).mockReset()
  })

  const OWN: React.ComponentProps<typeof BookingForm>['companions'] = [
    {
      first_name: 'Sophie',
      last_name: 'Müller',
      email: 'sophie@example.com',
      phone: '',
      companion_kind: 'separate_guiding',
      own_accommodation: true,
    },
    {
      first_name: 'Tim',
      last_name: 'Müller',
      email: '',
      phone: '',
      companion_kind: 'guest',
    },
  ]

  it('review names the person as "own accommodation — no room booked"', () => {
    render(
      <BookingForm
        widgetToken="para42"
        product={makeServiceProduct('days_range')}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        companions={OWN}
        pickupLocationId={null}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    expect(screen.getByTestId('companion-own-accommodation-label-0')).toHaveTextContent(
      'own accommodation — no room booked',
    )
    expect(
      screen.queryByTestId('companion-own-accommodation-label-1'),
    ).not.toBeInTheDocument()
  })

  it('submits own_accommodation=true with no room, even next to a stale assignment entry', async () => {
    const submitMock = vi.mocked(submitBooking)
    submitMock.mockResolvedValue({ booking_id: 'b', status: 'confirmed' } as never)
    render(
      <BookingForm
        widgetToken="para42"
        product={{ ...makeServiceProduct('days_range'), invite_hold_hours: 0 }}
        selection={DAYS_SELECTION}
        booker={ADA_BOOKER}
        participants={[bookerAsParticipant(ADA_BOOKER)]}
        companions={OWN}
        pickupLocationId="hotel-a"
        accommodationRooms={[{ productId: 'room-1', quantity: 1 }]}
        // index 1 = Sophie (stale entry from before she was flagged), 2 = Tim.
        roomAssignment={{
          0: { roomProductId: 'room-1', unitIndex: 0 },
          1: { roomProductId: 'room-1', unitIndex: 0 },
          2: { roomProductId: 'room-1', unitIndex: 0 },
        }}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />,
    )
    vi.mocked(getAvailability).mockResolvedValue([] as never)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
    })
    await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(1))
    const companions = submitMock.mock.calls[0]![0].companions!
    expect(companions[0]).toMatchObject({
      first_name: 'Sophie',
      companion_kind: 'separate_guiding',
      own_accommodation: true,
      room_product_id: null,
      room_unit_index: null,
    })
    // Everyone else is unchanged: no flag, normal room.
    expect(companions[1]).toMatchObject({
      first_name: 'Tim',
      room_product_id: 'room-1',
      room_unit_index: 0,
    })
    expect(companions[1]).not.toHaveProperty('own_accommodation')
  })
})

describe('BookingForm — credit voucher', () => {
  const terms = {
    payment_methods: ['online'] as ('online' | 'bank_transfer' | 'on_site')[],
    deposit_percent: 30,
    deposit_refundable: false,
  }
  const form = (voucherDeposit?: 'covered' | 'none' | 'exact' | 'adjusted', refundable = false) => (
    <BookingForm
      widgetToken="op-x"
      product={makeServiceProduct('days_range')}
      selection={DAYS_SELECTION}
      booker={ADA_BOOKER}
      participants={[bookerAsParticipant(ADA_BOOKER)]}
      pickupLocationId={null}
      onBack={vi.fn()}
      onConfirmed={vi.fn()}
      paymentTerms={{ ...terms, deposit_refundable: refundable }}
      calculatedTotal={{ amount: '40.00', currency: 'EUR', voucherDeposit }}
    />
  )
  const note = () => screen.queryByTestId('review-payment-terms')?.textContent ?? null

  it('shows no payment terms when the voucher covers the total', () => {
    render(form('covered'))
    expect(note()).toBeNull()
  })

  it('states no percentage when no deposit remains', () => {
    render(form('none'))
    expect(note()).toBe('The deposit is non-refundable.')
  })

  it('states the percentage when the deposit remains', () => {
    render(form('exact'))
    expect(note()).toBe('30% deposit today (non-refundable).')
  })

  it('says the rest is paid on site when nothing else would', () => {
    render(form('exact', true))
    expect(note()).toBe('30% deposit today, the rest on site.')
  })

  it('names no percentage for an adjusted deposit', () => {
    render(form('adjusted', true))
    expect(note()).toBe('A deposit is due today, the rest on site.')
  })

  it('keeps today\'s terms without a voucher', () => {
    render(form())
    expect(note()).toBe('30% deposit today (non-refundable).')
  })
})
