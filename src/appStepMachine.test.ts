import { describe, expect, it } from 'vitest'

import type { Product, ProductGroup } from '@/api/types'
import type { BookingSelection } from '@/components/booking/BookingForm'
import { evalOffer } from '@/components/booking/offerFixtures'
import { newPick } from '@/components/booking/offerCart'
import type {
  BookerDetails,
  CompanionDetails,
  ParticipantDetails,
} from '@/components/booking/detailsTypes'
import {
  billingAddressStep,
  breadcrumbProgress,
  buildBreadcrumb,
  customFormsWithoutResponse,
  formResponsesFromDraft,
  deriveAccommodationMode,
  detailsFromDraft,
  draftFromStep,
  draftForProductSwitch,
  partyClampForSwitch,
  stepForAlternativeSwitch,
  stepForAlternativeBack,
  frameBackStep,
  mergeCapturedDraft,
  participantsBeforeSelection,
  mergeDraftPatch,
  productEntryStep,
  sidebarInputsForStep,
  enterReviewOrCustomForm,
  stepAfterAccommodation,
  stepAfterBillingAddress,
  stepAfterLanguages,
  stepBefore,
  stepBeforeLanguages,
  stepBeforeReview,
  type BookingDraft,
  type Step,
} from './appStepMachine'
import { languageStepNeeded } from '@/components/booking/participantLanguages'

/** A room-type pick (an offer taken under a room line) for draft/step fixtures. */
function roomPick(productId: string, quantity: number) {
  return { ...newPick(evalOffer(`of-${productId}`, { product_id: productId }), 'r-room-1', `a-${productId}`, []), quantity }
}

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    product_id: 'p-1',
    slug: 'p-1',
    name: 'Test Product',
    name_localized: null,
    short_description: null,
    short_description_localized: null,
    description: null,
    product_kind: 'service',
    service_time_shape: 'time_slot',
    is_contiguous: false,
    duration_minutes: 30,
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
    ...overrides,
  }
}

const SLOT_SELECTION: BookingSelection = {
  kind: 'slot',
  slot: {
    availability_id: 'a-1',
    date: '2026-05-20',
    start_time: '09:00',
    end_time: '10:00',
    capacity: 4,
    capacity_reserved: 0,
    available_seats: 4,
    status: 'open',
  },
}

const ADA: BookerDetails = {
  first_name: 'Ada',
  last_name: 'Lovelace',
  email: 'ada@example.com',
  phone: '+34 600000000',
  billing: { address_line1: 'Calle Mayor 1', address_line2: '', postal_code: '28013', city: 'Madrid', region: '', country: 'ES', company: '', tax_id: '', name: '' },
}

function makeParticipants(n: number): ParticipantDetails[] {
  const rows: ParticipantDetails[] = [
    {
      first_name: ADA.first_name,
      last_name: ADA.last_name,
      email: ADA.email,
      phone: ADA.phone,
      // landr-mg0a: empty role code is fine here — step-machine routing
      // is orthogonal to participant role selection.
      service_role_code: '',
    },
  ]
  for (let i = 1; i < n; i += 1) {
    rows.push({
      first_name: `P${i + 1}`,
      last_name: 'Doe',
      email: '',
      phone: '',
      service_role_code: '',
    })
  }
  return rows
}

// landr-87n9.3: non-guiding companions helper for the step-machine tests.
function makeCompanions(n: number): CompanionDetails[] {
  const rows: CompanionDetails[] = []
  for (let i = 0; i < n; i += 1) {
    rows.push({ first_name: `C${i + 1}`, last_name: '', email: '', phone: '', companion_kind: 'guest' as const })
  }
  return rows
}

describe('stepAfterAccommodation (landr-4r80 + landr-8c03)', () => {
  it('routes straight to billing-address with the auto-selected pickup when listProducts marked a single location (landr-zy2wm.2)', () => {
    const product = makeProduct({
      needs_pickup: true,
      auto_pickup_location_id: 'loc-only',
    })
    const next = stepAfterAccommodation(
      product, SLOT_SELECTION, ADA, makeParticipants(1), [], [], null,
    )
    expect(next.name).toBe('billing-address')
    if (next.name !== 'billing-address') throw new Error('narrowing')
    expect(next.pickupLocationId).toBe('loc-only')
  })

  it('routes to billing-address with pickup_location_id pre-set when a hotel was booked, skipping pick-pickup', () => {
    const product = makeProduct({
      needs_pickup: true,
      hotel_offering: 'optional',
    })
    const next = stepAfterAccommodation(
      product,
      SLOT_SELECTION,
      ADA,
      makeParticipants(1),
      [],
      [{ productId: 'room-1', quantity: 2 }],
      'loc-hotel-mirador',
    )
    expect(next.name).toBe('billing-address')
    if (next.name !== 'billing-address') throw new Error('narrowing')
    expect(next.pickupLocationId).toBe('loc-hotel-mirador')
    expect(next.accommodationRooms).toEqual([
      { productId: 'room-1', quantity: 2 },
    ])
    expect(next.booker).toEqual(ADA)
    expect(next.participants).toHaveLength(1)
  })

  it('routes to pick-pickup when no hotel was booked and the product needs a pickup', () => {
    const product = makeProduct({
      needs_pickup: true,
      hotel_offering: 'optional',
    })
    const next = stepAfterAccommodation(
      product,
      SLOT_SELECTION,
      ADA,
      makeParticipants(3),
      [],
      [],
      null,
    )
    expect(next.name).toBe('pick-pickup')
    if (next.name !== 'pick-pickup') throw new Error('narrowing')
    expect(next.participants).toHaveLength(3)
    expect(next.booker).toEqual(ADA)
  })

  it('routes to billing-address with pickup_location_id=null when no hotel and no pickup needed', () => {
    const product = makeProduct({
      needs_pickup: false,
      hotel_offering: 'none',
    })
    const next = stepAfterAccommodation(
      product,
      SLOT_SELECTION,
      ADA,
      makeParticipants(2),
      [],
      [],
      null,
    )
    expect(next.name).toBe('billing-address')
    if (next.name !== 'billing-address') throw new Error('narrowing')
    expect(next.pickupLocationId).toBeNull()
    expect(next.participants).toHaveLength(2)
  })

  it('hotel-booked wins over needs_pickup=false (still locks pickup to the hotel)', () => {
    const product = makeProduct({
      needs_pickup: false,
      hotel_offering: 'optional',
    })
    const next = stepAfterAccommodation(
      product,
      SLOT_SELECTION,
      ADA,
      makeParticipants(4),
      [],
      [{ productId: 'room-1', quantity: 1 }],
      'loc-hotel-x',
    )
    expect(next.name).toBe('billing-address')
    if (next.name !== 'billing-address') throw new Error('narrowing')
    expect(next.pickupLocationId).toBe('loc-hotel-x')
    expect(next.participants).toHaveLength(4)
  })

  it('threads booker + participants through every branch (landr-8c03)', () => {
    const cases = [
      { hotelLocationId: 'h-1', needs_pickup: true, expected: 'billing-address' },
      { hotelLocationId: null, needs_pickup: true, expected: 'pick-pickup' },
      { hotelLocationId: null, needs_pickup: false, expected: 'billing-address' },
    ] as const
    for (const c of cases) {
      const product = makeProduct({
        needs_pickup: c.needs_pickup,
        hotel_offering: 'optional',
      })
      const next = stepAfterAccommodation(
        product,
        SLOT_SELECTION,
        ADA,
        makeParticipants(5),
        [],
        [],
        c.hotelLocationId,
      )
      expect(next.name).toBe(c.expected)
      if (next.name === 'billing-address' || next.name === 'pick-pickup') {
        expect(next.participants).toHaveLength(5)
        expect(next.booker).toEqual(ADA)
      }
    }
  })
})

describe('stepBeforeReview (landr-87n9.1 — back-nav mirrors the forward machine)', () => {
  const baseArgs = (overrides: Record<string, unknown> = {}) => ({
    product: makeProduct({ needs_pickup: true, hotel_offering: 'optional' }),
    selection: SLOT_SELECTION,
    booker: ADA,
    participants: makeParticipants(2),
    companions: makeCompanions(0),
    pickupLocationId: null as string | null,
    accommodationRooms: [{ productId: 'room-1', quantity: 1 }],
    addons: [],
    ...overrides,
  })

  it('REGRESSION: a booked hotel + needs_pickup product → Back returns to pick-accommodation (NOT pick-pickup, which was skipped forward)', () => {
    const prev = stepBeforeReview(
      baseArgs({
        // hotel was booked → forward path made the hotel the pickup and
        // SKIPPED pick-pickup. pickupLocationId is the hotel's location id.
        hotelLocationId: 'loc-hotel-mirador',
        pickupLocationId: 'loc-hotel-mirador',
      }),
    )
    expect(prev.name).toBe('pick-accommodation')
    if (prev.name !== 'pick-accommodation') throw new Error('narrowing')
    // rooms + hotel restored for the re-mount.
    expect(prev.hotelLocationId).toBe('loc-hotel-mirador')
    expect(prev.accommodationRooms).toEqual([
      { productId: 'room-1', quantity: 1 },
    ])
    expect(prev.participants).toHaveLength(2)
  })

  it('shared-double (hotel set, no rooms) → Back also returns to pick-accommodation', () => {
    const prev = stepBeforeReview(
      baseArgs({
        hotelLocationId: 'loc-shared',
        pickupLocationId: 'loc-shared',
        accommodationRooms: [],
        isSharedDouble: true,
        accommodationMode: 'shared-double',
      }),
    )
    expect(prev.name).toBe('pick-accommodation')
    if (prev.name !== 'pick-accommodation') throw new Error('narrowing')
    expect(prev.isSharedDouble).toBe(true)
    expect(prev.accommodationMode).toBe('shared-double')
  })

  it('guiding-only opt-out on a hotel-offering product → Back returns to pick-accommodation (the customer passed through it)', () => {
    const prev = stepBeforeReview(
      baseArgs({
        product: makeProduct({ needs_pickup: true, hotel_offering: 'optional' }),
        hotelLocationId: null,
        pickupLocationId: 'loc-free-pickup',
        accommodationRooms: [],
        includeHotel: false,
        accommodationMode: 'guiding-only',
      }),
    )
    expect(prev.name).toBe('pick-accommodation')
  })

  it('no hotel offering + needs_pickup → Back returns to pick-pickup with the prior choice restored', () => {
    const prev = stepBeforeReview(
      baseArgs({
        product: makeProduct({ needs_pickup: true, hotel_offering: 'none' }),
        hotelLocationId: null,
        pickupLocationId: 'loc-hauptplatz',
        accommodationRooms: [],
      }),
    )
    expect(prev.name).toBe('pick-pickup')
    if (prev.name !== 'pick-pickup') throw new Error('narrowing')
    expect(prev.pickupLocationId).toBe('loc-hauptplatz')
  })

  it('no hotel, no pickup → Back returns to details', () => {
    const prev = stepBeforeReview(
      baseArgs({
        product: makeProduct({ needs_pickup: false, hotel_offering: 'none' }),
        hotelLocationId: null,
        accommodationRooms: [],
      }),
    )
    expect(prev.name).toBe('details')
  })

  it('back-target mirrors stepAfterAccommodation: whatever forward skipped, Back skips too', () => {
    // For each forward case, the step Back lands on must be a step the
    // forward machine would actually have rendered.
    const cases = [
      { hotelLocationId: 'h-1', needs_pickup: true, hotel_offering: 'optional', back: 'pick-accommodation' },
      { hotelLocationId: null, needs_pickup: true, hotel_offering: 'optional', back: 'pick-accommodation' },
      { hotelLocationId: null, needs_pickup: true, hotel_offering: 'none', back: 'pick-pickup' },
      { hotelLocationId: null, needs_pickup: false, hotel_offering: 'none', back: 'details' },
    ] as const
    for (const c of cases) {
      const prev = stepBeforeReview(
        baseArgs({
          product: makeProduct({
            needs_pickup: c.needs_pickup,
            hotel_offering: c.hotel_offering,
          }),
          hotelLocationId: c.hotelLocationId,
          accommodationRooms: c.hotelLocationId ? [{ productId: 'r', quantity: 1 }] : [],
        }),
      )
      expect(prev.name).toBe(c.back)
    }
  })
})

describe('sidebarInputsForStep (landr-8c03 — participant names threaded through)', () => {
  it('returns empty participantNames before DetailsStep has confirmed', () => {
    const product = makeProduct()
    const inputs = sidebarInputsForStep({
      name: 'details',
      product,
      selection: SLOT_SELECTION,
    })
    expect(inputs?.participantNames).toEqual([])
    expect(inputs?.participantCount).toBe(1)
  })

  it('surfaces participant first names downstream of DetailsStep', () => {
    const product = makeProduct()
    const inputs = sidebarInputsForStep({
      name: 'pick-accommodation',
      product,
      selection: SLOT_SELECTION,
      booker: ADA,
      companions: [],
      participants: [
        {
          first_name: 'Ada',
          last_name: 'L',
          email: '',
          phone: '',
          service_role_code: '',
        },
        {
          first_name: 'Grace',
          last_name: 'H',
          email: '',
          phone: '',
          service_role_code: '',
        },
        {
          first_name: '',
          last_name: '',
          email: '',
          phone: '',
          service_role_code: '',
        },
      ],
    })
    // Empty names filtered out.
    expect(inputs?.participantNames).toEqual(['Ada', 'Grace'])
    expect(inputs?.participantCount).toBe(3)
  })
})

describe('deriveAccommodationMode (landr-ffyg.2)', () => {
  it('returns shared-double when the flag is set (regardless of hotel)', () => {
    expect(deriveAccommodationMode('hotel-1', true)).toBe('shared-double')
    expect(deriveAccommodationMode(null, true)).toBe('shared-double')
  })

  it('returns guiding-only when no hotel and not shared', () => {
    expect(deriveAccommodationMode(null, false)).toBe('guiding-only')
    expect(deriveAccommodationMode(null, undefined)).toBe('guiding-only')
  })

  it('returns package when a hotel is set and not shared', () => {
    expect(deriveAccommodationMode('hotel-1', false)).toBe('package')
    expect(deriveAccommodationMode('hotel-1', undefined)).toBe('package')
  })
})

describe('stepAfterAccommodation — shared-double bypass (landr-ffyg.2)', () => {
  it('shared-double (hotel set, NO rooms) routes straight to billing-address with the hotel as pickup, skipping pick-pickup', () => {
    // needs_pickup=true would normally route to pick-pickup, but the hotel
    // is set so the landr-4r80 routing wins and the customer NEVER reaches
    // the free pickup picker — exactly the shared-double requirement.
    const product = makeProduct({
      needs_pickup: true,
      hotel_offering: 'optional',
    })
    const next = stepAfterAccommodation(
      product,
      SLOT_SELECTION,
      ADA,
      makeParticipants(1),
      [], // companions
      [], // NO room lines for a shared-double booking
      'loc-shared-hotel',
      [],
      true, // includeHotel
      true, // isSharedDouble
      'shared-double',
    )
    expect(next.name).toBe('billing-address')
    if (next.name !== 'billing-address') throw new Error('narrowing')
    expect(next.pickupLocationId).toBe('loc-shared-hotel')
    expect(next.accommodationRooms).toEqual([])
    expect(next.isSharedDouble).toBe(true)
    expect(next.accommodationMode).toBe('shared-double')
  })

  it('threads accommodationMode through the guiding-only branch (no hotel, no pickup)', () => {
    const product = makeProduct({
      needs_pickup: false,
      hotel_offering: 'optional',
    })
    const next = stepAfterAccommodation(
      product,
      SLOT_SELECTION,
      ADA,
      makeParticipants(2),
      [], // companions
      [],
      null,
      [],
      false,
      false,
      'guiding-only',
    )
    expect(next.name).toBe('billing-address')
    if (next.name !== 'billing-address') throw new Error('narrowing')
    expect(next.pickupLocationId).toBeNull()
    expect(next.isSharedDouble).toBe(false)
    expect(next.accommodationMode).toBe('guiding-only')
  })
})

// landr-d8rg.4: new steps pick-category and product-detail.

function makeGroup(overrides: Partial<ProductGroup> = {}): ProductGroup {
  return {
    id: 'g-1',
    slug: 'tandemfluege',
    name: 'Tandemflüge',
    name_localized: null,
    description: null,
    description_localized: null,
    image_url: null,
    sort_order: 10,
    parent_id: null,
    product_count: 2,
    ...overrides,
  }
}

describe('sidebarInputsForStep — new steps (landr-d8rg.4)', () => {
  it('returns null for pick-category (no product chosen yet, no price)', () => {
    const groups = [makeGroup(), makeGroup({ id: 'g-2', slug: 'kurse', product_count: 1 })]
    const inputs = sidebarInputsForStep({ name: 'pick-category', groups })
    expect(inputs).toBeNull()
  })

  it('returns null for product-detail (no date/selection committed yet — landr-hpyn)', () => {
    const product = makeProduct()
    const inputs = sidebarInputsForStep({ name: 'product-detail', product })
    expect(inputs).toBeNull()
  })

  it('returns null for product-detail even when groups context is present', () => {
    const product = makeProduct()
    const groups = [makeGroup()]
    const inputs = sidebarInputsForStep({ name: 'product-detail', product, groups })
    expect(inputs).toBeNull()
  })
})

describe('Step type completeness (landr-d8rg.4 — pick-category and product-detail exist in the Step union)', () => {
  it('pick-category step carries the groups array', () => {
    const groups = [makeGroup()]
    const step = { name: 'pick-category' as const, groups }
    expect(step.name).toBe('pick-category')
    expect(step.groups).toHaveLength(1)
    expect(step.groups[0]!.slug).toBe('tandemfluege')
  })

  it('product-detail step carries the product (groups is optional)', () => {
    const product = makeProduct()
    const step = { name: 'product-detail' as const, product }
    expect(step.name).toBe('product-detail')
    expect(step.product.slug).toBe('p-1')
    // groups is optional — no groups field here
    expect('groups' in step).toBe(false)
  })

  it('product-detail step can optionally carry groups for back-nav context', () => {
    const product = makeProduct()
    const groups = [makeGroup()]
    const step = { name: 'product-detail' as const, product, groups }
    expect(step.groups).toHaveLength(1)
  })
})

describe('breadcrumb navigation (landr)', () => {
  // landr-71kz.10: declarations retired → breadcrumb options are { remoteFlow,
  // customFormAnswers, productLabel }. NO_DECL is now an empty options bag
  // (legacy plan, no custom forms); a remote flow with a custom_form module
  // injects a custom-form crumb.
  const NO_DECL = {}
  const CUSTOM_FORM_FLOW = {
    remoteFlow: {
      steps: [{ kind: 'custom_form', position: 0, form: { key: 'waiver' } }],
    },
  }

  function fillForm(overrides: Partial<Extract<Step, { name: 'fill-form' }>> = {}): Step {
    return {
      name: 'fill-form',
      product: makeProduct(),
      selection: SLOT_SELECTION,
      booker: ADA,
      participants: makeParticipants(2),
      companions: makeCompanions(0),
      pickupLocationId: null,
      accommodationRooms: [],
      addons: [],
      ...overrides,
    }
  }

  it('builds [Overview, Dates, Participants, Address, Review] for a plain product', () => {
    const crumbs = buildBreadcrumb(fillForm(), NO_DECL)
    expect(crumbs.map((c) => c.name)).toEqual([
      'product-detail',
      'pick-selection',
      'details',
      'billing-address',
      'fill-form',
    ])
    expect(crumbs.map((c) => c.label)).toEqual([
      'Overview',
      'Dates',
      'Participants',
      'Address',
      'Review',
    ])
    // The current (last) crumb is non-clickable; the rest carry targets.
    expect(crumbs.at(-1)!.current).toBe(true)
    expect(crumbs.at(-1)!.target).toBeNull()
    expect(crumbs.slice(0, -1).every((c) => c.target !== null)).toBe(true)
  })

  it('reports "step n of m" from the trail so far plus the steps ahead', () => {
    const dates: Step = { name: 'pick-selection', product: makeProduct() }
    const trail = buildBreadcrumb(dates, NO_DECL)
    // Overview, Dates now; Participants, Address, Review ahead.
    expect(breadcrumbProgress(dates, NO_DECL, trail.length)).toEqual({ step: 2, total: 5 })
    const review = fillForm()
    const last = buildBreadcrumb(review, NO_DECL)
    expect(breadcrumbProgress(review, NO_DECL, last.length)).toEqual({ step: 5, total: 5 })
    expect(breadcrumbProgress({ name: 'pick-product' }, NO_DECL, 0)).toBeNull()
  })

  // landr-6eita.1: ?start=dates — Dates is the first funnel step.
  it('starts the trail at Dates (no Overview crumb) with startAtDates', () => {
    const crumbs = buildBreadcrumb(fillForm(), {
      ...NO_DECL,
      productLabel: 'Tandem Flight',
      startAtDates: true,
    })
    expect(crumbs.map((c) => c.name)).toEqual([
      'pick-selection',
      'details',
      'billing-address',
      'fill-form',
    ])
    expect(crumbs.map((c) => c.label)).not.toContain('Tandem Flight')
  })

  it('renders no trail on the Dates step itself with startAtDates', () => {
    const dates: Step = { name: 'pick-selection', product: makeProduct() }
    expect(stepBefore(dates, { startAtDates: true })).toBeNull()
    // A single crumb → StepBackButton shows no breadcrumb.
    expect(buildBreadcrumb(dates, { startAtDates: true })).toHaveLength(1)
    // Default: Dates walks back to the product's Overview.
    expect(stepBefore(dates, NO_DECL)?.name).toBe('product-detail')
  })

  it('uses the product label for the Overview crumb when provided', () => {
    const crumbs = buildBreadcrumb(fillForm(), {
      ...NO_DECL,
      productLabel: 'Tandem Flight',
    })
    expect(crumbs[0]!.label).toBe('Tandem Flight')
  })

  it('includes Accommodation (and skips Pickup) when a hotel was booked', () => {
    const step = fillForm({
      product: makeProduct({ hotel_offering: 'optional', needs_pickup: true }),
      hotelLocationId: 'hotel-1',
      pickupLocationId: 'hotel-1',
      accommodationRooms: [{ productId: 'room-1', quantity: 1 }],
    })
    const crumbs = buildBreadcrumb(step, NO_DECL)
    expect(crumbs.map((c) => c.name)).toEqual([
      'product-detail',
      'pick-selection',
      'details',
      'pick-accommodation',
      'billing-address',
      'fill-form',
    ])
    // The pickup picker was skipped on the way forward → not a crumb.
    expect(crumbs.some((c) => c.name === 'pick-pickup')).toBe(false)
  })

  it('includes Pickup when no hotel and the product needs a pickup', () => {
    const step = fillForm({
      product: makeProduct({ hotel_offering: 'none', needs_pickup: true }),
      pickupLocationId: 'loc-9',
    })
    const crumbs = buildBreadcrumb(step, NO_DECL)
    expect(crumbs.map((c) => c.name)).toEqual([
      'product-detail',
      'pick-selection',
      'details',
      'pick-pickup',
      'billing-address',
      'fill-form',
    ])
  })

  it('includes a custom-form crumb when the remote flow configures one (landr-71kz.10)', () => {
    const crumbs = buildBreadcrumb(fillForm(), CUSTOM_FORM_FLOW)
    expect(crumbs.map((c) => c.name)).toEqual([
      'product-detail',
      'pick-selection',
      'details',
      'custom-form',
      'billing-address',
      'fill-form',
    ])
    // The custom-form crumb sits before the Address crumb and carries its
    // formKey.
    const cfCrumb = crumbs.at(-3)!
    expect(cfCrumb.target!.name).toBe('custom-form')
    expect(
      cfCrumb.target!.name === 'custom-form' ? cfCrumb.target!.formKey : null,
    ).toBe('waiver')
  })

  // landr-rw8i2: the billing address is its own step right before Review.
  it('orders the full trail … Language › Details › Address › Review', () => {
    const crumbs = buildBreadcrumb(fillForm(), { ...CUSTOM_FORM_FLOW, languageStep: true })
    expect(crumbs.map((c) => c.label)).toEqual([
      'Overview',
      'Dates',
      'Participants',
      'Language',
      'Details',
      'Address',
      'Review',
    ])
  })

  it('ends the trail on the Address step with Address as the active crumb', () => {
    const step = billingAddressStep(fillForm() as Parameters<typeof billingAddressStep>[0])
    const crumbs = buildBreadcrumb(step, NO_DECL)
    expect(crumbs.map((c) => c.label)).toEqual([
      'Overview',
      'Dates',
      'Participants',
      'Address',
    ])
    expect(crumbs.at(-1)!.current).toBe(true)
  })

  it('Back from Review is the Address step; Back from Address is the step Review used to follow', () => {
    const review = fillForm()
    const address = stepBefore(review, NO_DECL)
    expect(address?.name).toBe('billing-address')
    // The address step carries the whole provenance bag + the booker's billing.
    expect(address && 'booker' in address ? address.booker : null).toEqual(ADA)
    const beforeAddress = stepBefore(address!, NO_DECL)
    expect(beforeAddress?.name).toBe('details')
    // With a custom form configured, Address walks back to it.
    expect(stepBefore(address!, CUSTOM_FORM_FLOW)?.name).toBe('custom-form')
  })

  it('moves forward Address → Review with the state intact', () => {
    const args = fillForm() as Parameters<typeof billingAddressStep>[0]
    const address = billingAddressStep(args)
    expect(address.name).toBe('billing-address')
    const next = stepAfterBillingAddress(address as Parameters<typeof billingAddressStep>[0])
    expect(next.name).toBe('fill-form')
    expect(next && 'booker' in next ? next.booker : null).toEqual(ADA)
  })

  it('returns no crumbs for non-funnel steps (catalog/confirmation)', () => {
    expect(buildBreadcrumb({ name: 'pick-product' }, NO_DECL)).toEqual([])
    expect(
      buildBreadcrumb(
        { name: 'product-detail', product: makeProduct() },
        NO_DECL,
      ),
    ).toEqual([])
  })

  it('restores the committed dates when going back from details to pick-selection', () => {
    const detailsStep: Step = {
      name: 'details',
      product: makeProduct(),
      selection: SLOT_SELECTION,
      booker: ADA,
      participants: makeParticipants(1),
      companions: makeCompanions(0),
    }
    const prev = stepBefore(detailsStep, NO_DECL)
    expect(prev?.name).toBe('pick-selection')
    expect(prev && 'selection' in prev ? prev.selection : null).toEqual(
      SLOT_SELECTION,
    )
  })

  it('the breadcrumb pick-selection target carries the selection for date restore', () => {
    const crumbs = buildBreadcrumb(fillForm(), NO_DECL)
    const datesCrumb = crumbs.find((c) => c.name === 'pick-selection')!
    const target = datesCrumb.target!
    expect(target.name).toBe('pick-selection')
    expect(target.name === 'pick-selection' ? target.selection : null).toEqual(
      SLOT_SELECTION,
    )
  })
})

// landr-nmed: the persistent-draft helpers that survive a breadcrumb JUMP to
// an early step (and re-seed the funnel on the way forward).
describe('booking-draft preservation (landr-nmed)', () => {
  function fillForm(
    overrides: Partial<Extract<Step, { name: 'fill-form' }>> = {},
  ): Extract<Step, { name: 'fill-form' }> {
    return {
      name: 'fill-form',
      product: makeProduct({ hotel_offering: 'optional', needs_pickup: true }),
      selection: SLOT_SELECTION,
      booker: ADA,
      participants: makeParticipants(2),
      companions: makeCompanions(1),
      pickupLocationId: 'hotel-1',
      accommodationRooms: [{ productId: 'room-1', quantity: 1 }],
      addons: [roomPick('addon-1', 2)],
      hotelLocationId: 'hotel-1',
      isSharedDouble: false,
      accommodationMode: 'package',
      roomAssignment: { 0: { roomProductId: 'room-1', unitIndex: 0 } },
      // landr-z59y: which occupants hold a breakfast chip (occupant 0 does).
      breakfastMap: { 0: true },
      customerDeclarations: { license_valid: true },
      customerLanguages: ['en'],
      ...overrides,
    }
  }

  describe('draftFromStep', () => {
    it('captures every downstream slice the customer has entered at a deep step', () => {
      const draft = draftFromStep(fillForm())
      expect(draft).toBeDefined()
      expect(draft!.booker).toEqual(ADA)
      expect(draft!.participants).toHaveLength(2)
      expect(draft!.companions).toHaveLength(1)
      expect(draft!.hotelLocationId).toBe('hotel-1')
      expect(draft!.accommodationRooms).toEqual([
        { productId: 'room-1', quantity: 1 },
      ])
      expect(draft!.addons).toEqual([roomPick('addon-1', 2)])
      expect(draft!.roomAssignment).toEqual({
        0: { roomProductId: 'room-1', unitIndex: 0 },
      })
      // landr-z59y: the breakfast-chip holders survive a breadcrumb JUMP, so
      // a customer who placed breakfast on a specific person keeps it on the
      // way forward (re-clamped against the restored rooms in AccommodationStep).
      expect(draft!.breakfastMap).toEqual({ 0: true })
      expect(draft!.customerDeclarations).toEqual({ license_valid: true })
      expect(draft!.customerLanguages).toEqual(['en'])
    })

    it('captures booker + participants from a mid-funnel details step', () => {
      const draft = draftFromStep({
        name: 'details',
        product: makeProduct(),
        selection: SLOT_SELECTION,
        booker: ADA,
        participants: makeParticipants(1),
        companions: makeCompanions(0),
      })
      expect(draft).toBeDefined()
      expect(draft!.booker).toEqual(ADA)
      expect(draft!.participants).toHaveLength(1)
    })

    it('returns undefined for early steps that carry no entered data', () => {
      expect(draftFromStep({ name: 'pick-product' })).toBeUndefined()
      expect(
        draftFromStep({ name: 'product-detail', product: makeProduct() }),
      ).toBeUndefined()
      expect(
        draftFromStep({
          name: 'pick-selection',
          product: makeProduct(),
          selection: SLOT_SELECTION,
        }),
      ).toBeUndefined()
    })

    function customFormStep(
      overrides: Partial<Extract<Step, { name: 'custom-form' }>> = {},
    ): Extract<Step, { name: 'custom-form' }> {
      return {
        name: 'custom-form',
        product: makeProduct(),
        selection: SLOT_SELECTION,
        booker: ADA,
        participants: makeParticipants(1),
        companions: makeCompanions(0),
        pickupLocationId: null,
        accommodationRooms: [],
        addons: [],
        formKey: 'formA',
        ...overrides,
      }
    }

    // landr-iyyf: captures ONLY the single form's keyed slot — it has no
    // visibility into any OTHER form's answers, which is exactly why the
    // CALLER (mergeCapturedDraft) must deep-merge rather than replace.
    it('captures a single custom-form step keyed by its own formKey', () => {
      const draft = draftFromStep(
        customFormStep({ initialAnswers: { name: 'Ada' } }),
      )
      expect(draft).toBeDefined()
      expect(draft!.customFormAnswers).toEqual({ formA: { name: 'Ada' } })
    })

    it('omits customFormAnswers when the custom-form step has no initialAnswers yet', () => {
      const draft = draftFromStep(customFormStep())
      // booker/participants still make this a defined draft, but no
      // customFormAnswers slot was captured (nothing to restore yet).
      expect(draft).toBeDefined()
      expect(draft!.customFormAnswers).toBeUndefined()
    })
  })

  // landr-iyyf: regression coverage for the breadcrumb-jump data-loss bug —
  // draftFromStep can only ever see the ONE form the customer was just on, so
  // the caller merging its capture into the persistent draft MUST deep-merge
  // customFormAnswers, not replace the whole map.
  describe('mergeCapturedDraft (landr-iyyf)', () => {
    it('preserves other forms already in the draft when the captured slice names only one form', () => {
      const prev: BookingDraft = {
        booker: ADA,
        customFormAnswers: {
          formA: { name: 'Ada' },
          formB: { agree: true },
        },
      }
      // Simulates leaving a reconstructed formB step (initialAnswers restored
      // on a prior back-nav) — draftFromStep would only ever emit formB's slot.
      const captured: BookingDraft = {
        booker: ADA,
        customFormAnswers: { formB: { agree: true } },
      }
      const merged = mergeCapturedDraft(prev, captured)
      expect(merged.customFormAnswers).toEqual({
        formA: { name: 'Ada' },
        formB: { agree: true },
      })
    })

    it('overwrites only the captured form, keeping siblings untouched', () => {
      const prev: BookingDraft = {
        customFormAnswers: { formA: { name: 'old' }, formB: { agree: true } },
      }
      const captured: BookingDraft = {
        customFormAnswers: { formA: { name: 'new' } },
      }
      const merged = mergeCapturedDraft(prev, captured)
      expect(merged.customFormAnswers).toEqual({
        formA: { name: 'new' },
        formB: { agree: true },
      })
    })

    it('passes prior customFormAnswers through untouched when captured has none', () => {
      const prev: BookingDraft = {
        customFormAnswers: { formA: { name: 'Ada' } },
      }
      const captured: BookingDraft = { booker: ADA }
      const merged = mergeCapturedDraft(prev, captured)
      expect(merged.customFormAnswers).toEqual({ formA: { name: 'Ada' } })
      expect(merged.booker).toEqual(ADA)
    })

    it('stays undefined when neither side has ever captured a custom form', () => {
      const merged = mergeCapturedDraft({ booker: ADA }, { participants: [] })
      expect(merged.customFormAnswers).toBeUndefined()
    })

    it('merges every other captured slice as a plain overwrite (non-form fields)', () => {
      const prev: BookingDraft = { booker: ADA, pickupLocationId: 'old' }
      const captured: BookingDraft = { pickupLocationId: 'new' }
      const merged = mergeCapturedDraft(prev, captured)
      expect(merged.booker).toEqual(ADA)
      expect(merged.pickupLocationId).toBe('new')
    })
  })

  // landr-0l5q: mergeDraft's underlying spread does NOT skip `undefined`
  // values, and `afterAccommodation`'s tail parameters (roomAssignment,
  // occupantAgeMap, roomProductNames, breakfastMap) all
  // default to `undefined`. A caller that omits one — the short-circuit call
  // sites in afterDetails for a product with no hotel/add-ons — must not wipe
  // an already-good slice of the persistent draft.
  describe('mergeDraftPatch (landr-0l5q)', () => {
    it('does not clobber a slice the patch omits (present-but-undefined key)', () => {
      const prev: BookingDraft = {
        booker: ADA,
        roomAssignment: { '1': { roomProductId: 'double', unitIndex: 0 } },
      }
      // Simulates the afterAccommodation short-circuit: roomAssignment
      // reaches the patch object as an explicit `undefined` because the
      // caller passed only 9 of 16 positional args.
      const patch: BookingDraft = {
        booker: ADA,
        participants: [],
        companions: [],
        accommodationRooms: [],
        hotelLocationId: null,
        addons: [],
        roomAssignment: undefined,
      }
      const merged = mergeDraftPatch(prev, patch)
      expect(merged.roomAssignment).toEqual({
        '1': { roomProductId: 'double', unitIndex: 0 },
      })
    })

    it('still applies every explicitly-provided (non-undefined) key as a plain overwrite', () => {
      const prev: BookingDraft = { booker: ADA, addons: [] }
      const patch: BookingDraft = { addons: [roomPick('p1', 2)] }
      const merged = mergeDraftPatch(prev, patch)
      expect(merged.addons).toEqual([roomPick('p1', 2)])
      expect(merged.booker).toEqual(ADA)
    })

    it('treats an explicit `null` as a real value, not a skip (distinct from `undefined`)', () => {
      const prev: BookingDraft = { hotelLocationId: 'hotel-1' }
      const patch: BookingDraft = { hotelLocationId: null }
      const merged = mergeDraftPatch(prev, patch)
      expect(merged.hotelLocationId).toBeNull()
    })
  })

  describe('detailsFromDraft', () => {
    it('re-seeds the details step with booker + participants + companions from the draft', () => {
      const draft = draftFromStep(fillForm())!
      const next = detailsFromDraft(makeProduct(), SLOT_SELECTION, draft)
      expect(next.name).toBe('details')
      expect(next.booker).toEqual(ADA)
      expect(next.participants).toHaveLength(2)
      expect(next.companions).toHaveLength(1)
      // The (possibly edited) selection is the one passed in, not the draft's.
      expect(next.selection).toEqual(SLOT_SELECTION)
    })

    it('yields an empty details step on the initial forward visit (no draft)', () => {
      const next = detailsFromDraft(makeProduct(), SLOT_SELECTION, undefined)
      expect(next.name).toBe('details')
      expect(next.booker).toBeUndefined()
      expect(next.participants).toBeUndefined()
      expect(next.companions).toBeUndefined()
    })
  })
})


// ─── landr-r6e5x.4: the per-participant guide-language step ──────────────────
//
// It is its own step, not a custom-form field, because the API validates
// `participants[].language` on EVERY public submit. Collecting it inside a
// custom form dead-ended every product without one — most of them.

describe('language step routing (landr-r6e5x.4)', () => {
  const preReviewArgs = (overrides: Record<string, unknown> = {}) => ({
    product: makeProduct({ needs_pickup: false, hotel_offering: 'none' }),
    selection: SLOT_SELECTION,
    booker: ADA,
    participants: makeParticipants(2),
    companions: makeCompanions(1),
    pickupLocationId: null as string | null,
    accommodationRooms: [],
    addons: [],
    ...overrides,
  })

  const declarationsFlow = {
    steps: [
      { kind: 'custom_form', position: 0, form: { key: 'customer_declarations' } },
    ],
  }

  it('is the FIRST pre-review step, ahead of the custom-form chain', () => {
    const next = enterReviewOrCustomForm(
      preReviewArgs(),
      declarationsFlow,
      undefined,
      true,
    )
    expect(next.name).toBe('assign-languages')
  })

  it('runs for a product with NO custom form at all — the regression it exists for', () => {
    const next = enterReviewOrCustomForm(preReviewArgs(), null, undefined, true)
    expect(next.name).toBe('assign-languages')
  })

  it('is skipped entirely when the operator offers no language', () => {
    // Not reachable today (the column is NOT NULL with a four-language
    // default) but the gate is honoured rather than assumed.
    const next = enterReviewOrCustomForm(preReviewArgs(), null, undefined, false)
    expect(next.name).toBe('billing-address')
  })

  it('hands off to the custom-form chain, then to review', () => {
    const afterLang = stepAfterLanguages(preReviewArgs(), declarationsFlow)
    expect(afterLang.name).toBe('custom-form')
    if (afterLang.name !== 'custom-form') throw new Error('narrowing')
    expect(afterLang.formKey).toBe('customer_declarations')

    const noForms = stepAfterLanguages(preReviewArgs(), null)
    expect(noForms.name).toBe('billing-address')
  })

  it('carries the whole provenance bag through, so back-nav restores upstream state', () => {
    const next = enterReviewOrCustomForm(
      preReviewArgs({
        hotelLocationId: 'loc-hotel',
        accommodationRooms: [{ productId: 'room-1', quantity: 2 }],
      }),
      null,
      undefined,
      true,
    )
    if (next.name !== 'assign-languages') throw new Error('narrowing')
    expect(next.hotelLocationId).toBe('loc-hotel')
    expect(next.accommodationRooms).toEqual([{ productId: 'room-1', quantity: 2 }])
    expect(next.companions).toHaveLength(1)
  })

  it('Back from review lands on the language step when there is no custom form', () => {
    const prev = stepBeforeReview(preReviewArgs({ languageStep: true }))
    expect(prev.name).toBe('assign-languages')
  })

  it('Back from the custom-form chain HEAD lands on the language step', () => {
    const prev = stepBeforeReview(
      preReviewArgs({ languageStep: true, remoteFlow: declarationsFlow }),
      'customer_declarations',
    )
    expect(prev.name).toBe('assign-languages')
  })

  it('Back from review still lands on the LAST custom form, not the language step', () => {
    const prev = stepBeforeReview(
      preReviewArgs({ languageStep: true, remoteFlow: declarationsFlow }),
    )
    expect(prev.name).toBe('custom-form')
  })

  it('Back OUT of the language step walks the non-custom middles', () => {
    // The chain sits after it, so the language step never walks back into it.
    const prev = stepBeforeLanguages(
      preReviewArgs({
        product: makeProduct({ needs_pickup: true, hotel_offering: 'none' }),
        remoteFlow: declarationsFlow,
        languageStep: true,
      }),
    )
    expect(prev.name).toBe('pick-pickup')
  })

  it('appears in the breadcrumb between the middles and the review crumb', () => {
    const step = enterReviewOrCustomForm(
      preReviewArgs(),
      null,
      undefined,
      true,
    )
    const trail = buildBreadcrumb(step, { languageStep: true }).map((c) => c.label)
    expect(trail).toContain('Language')
    expect(trail.indexOf('Language')).toBeGreaterThan(trail.indexOf('Participants'))
  })

  // landr-h0opd.3: the step only runs when there is a real choice.
  it('skips the language step for a product offering exactly ONE language', () => {
    const languageStep = languageStepNeeded(['de'])
    expect(languageStep).toBe(false)
    const next = enterReviewOrCustomForm(preReviewArgs(), null, undefined, languageStep)
    expect(next.name).toBe('billing-address')
    // ...and no Language crumb on the review trail, nor as review's back-target.
    const trail = buildBreadcrumb(next, { languageStep }).map((c) => c.label)
    expect(trail).not.toContain('Language')
    expect(stepBeforeReview(preReviewArgs({ languageStep })).name).not.toBe(
      'assign-languages',
    )
  })

  it('keeps the language step for a product offering TWO languages', () => {
    const languageStep = languageStepNeeded(['de', 'en'])
    expect(languageStep).toBe(true)
    const next = enterReviewOrCustomForm(preReviewArgs(), null, undefined, languageStep)
    expect(next.name).toBe('assign-languages')
  })

  it('skips the language step for an any-language product (empty list)', () => {
    expect(languageStepNeeded([])).toBe(false)
  })

  it('shares the committed price context with review, so the sidebar does not blank', () => {
    const step = enterReviewOrCustomForm(preReviewArgs(), null, undefined, true)
    const inputs = sidebarInputsForStep(step)
    expect(inputs).not.toBeNull()
    expect(inputs!.participantCount).toBe(2)
  })
})

describe('productEntryStep (landr-6eita.1)', () => {
  it('opens a product on its product-detail step by default', () => {
    const product = makeProduct()
    expect(productEntryStep(product, false)).toEqual({
      name: 'product-detail',
      product,
    })
  })

  it('opens straight on the date picker with start=dates', () => {
    const product = makeProduct()
    expect(productEntryStep(product, true)).toEqual({
      name: 'pick-selection',
      product,
    })
  })
})

// ─── landr-rmcsu.6: participants before / after the dates step ──────────────

describe('participants position in the step machine (landr-rmcsu.6)', () => {
  // The operator stored participants ahead of the dates step.
  const PARTICIPANTS_FIRST = {
    steps: [
      { kind: 'participants', position: 1 },
      { kind: 'selection', position: 2 },
    ],
  }
  // Declared after accommodation — realised as today's order, because every
  // middle needs the party.
  const PARTICIPANTS_AFTER_ACCOMMODATION = {
    steps: [
      { kind: 'selection', position: 1 },
      { kind: 'accommodation', position: 2 },
      { kind: 'participants', position: 3 },
    ],
  }
  const party = makeParticipants(2)
  const draft: BookingDraft = { booker: ADA, participants: party, companions: [] }

  it('participantsBeforeSelection follows the stored order', () => {
    const product = makeProduct()
    expect(participantsBeforeSelection(product, null)).toBe(false)
    expect(participantsBeforeSelection(product, PARTICIPANTS_FIRST)).toBe(true)
    expect(
      participantsBeforeSelection(
        makeProduct({ hotel_offering: 'optional' }),
        PARTICIPANTS_AFTER_ACCOMMODATION,
      ),
    ).toBe(false)
  })

  it('details (no dates yet) walks back to the product page, or nowhere with start=dates', () => {
    const product = makeProduct()
    const details: Step = { name: 'details', product }
    expect(stepBefore(details, { remoteFlow: PARTICIPANTS_FIRST })).toEqual({
      name: 'product-detail',
      product,
    })
    expect(
      stepBefore(details, { remoteFlow: PARTICIPANTS_FIRST, startAtDates: true }),
    ).toBeNull()
  })

  it('the dates step walks back to the participants, rebuilt from the draft with the selection carried', () => {
    const product = makeProduct()
    const prev = stepBefore(
      { name: 'pick-selection', product, selection: SLOT_SELECTION },
      { remoteFlow: PARTICIPANTS_FIRST, draft },
    )
    expect(prev).toEqual({
      name: 'details',
      product,
      selection: SLOT_SELECTION,
      booker: ADA,
      participants: party,
      companions: [],
    })
  })

  it('the first middle walks back to the dates step (the second frame step)', () => {
    const product = makeProduct({ hotel_offering: 'optional' })
    const accommodation: Step = {
      name: 'pick-accommodation',
      product,
      selection: SLOT_SELECTION,
      booker: ADA,
      participants: party,
      companions: [],
    }
    expect(stepBefore(accommodation, { remoteFlow: PARTICIPANTS_FIRST })).toEqual({
      name: 'pick-selection',
      product,
      selection: SLOT_SELECTION,
    })
    // Declared after accommodation → realised as today's order.
    expect(
      stepBefore(accommodation, { remoteFlow: PARTICIPANTS_AFTER_ACCOMMODATION })!.name,
    ).toBe('details')
  })

  it('pickup and review fall back to the dates step when nothing else is live', () => {
    const product = makeProduct({ needs_pickup: true })
    const pickup: Step = {
      name: 'pick-pickup',
      product,
      selection: SLOT_SELECTION,
      booker: ADA,
      participants: party,
      companions: [],
      accommodationRooms: [],
      addons: [],
    }
    expect(stepBefore(pickup, { remoteFlow: PARTICIPANTS_FIRST })!.name).toBe(
      'pick-selection',
    )
    const review = stepBeforeReview({
      product: makeProduct(),
      selection: SLOT_SELECTION,
      booker: ADA,
      participants: party,
      companions: [],
      pickupLocationId: null,
      accommodationRooms: [],
      addons: [],
      remoteFlow: PARTICIPANTS_FIRST,
    })
    expect(review).toEqual({
      name: 'pick-selection',
      product: makeProduct(),
      selection: SLOT_SELECTION,
    })
    expect(
      stepBeforeLanguages({
        product: makeProduct(),
        selection: SLOT_SELECTION,
        booker: ADA,
        participants: party,
        companions: [],
        pickupLocationId: null,
        accommodationRooms: [],
        addons: [],
        remoteFlow: PARTICIPANTS_FIRST,
      }).name,
    ).toBe('pick-selection')
  })

  it('frameBackStep: details on today\'s order, dates when participants ran first', () => {
    const args = {
      product: makeProduct(),
      selection: SLOT_SELECTION,
      booker: ADA,
      participants: party,
      companions: [],
    }
    expect(frameBackStep(args).name).toBe('details')
    expect(frameBackStep({ ...args, remoteFlow: PARTICIPANTS_FIRST }).name).toBe(
      'pick-selection',
    )
  })

  it('the breadcrumb follows the plan order', () => {
    const product = makeProduct()
    const review: Step = {
      name: 'pick-accommodation',
      product,
      selection: SLOT_SELECTION,
      booker: ADA,
      participants: party,
      companions: [],
    }
    expect(
      buildBreadcrumb(review, { remoteFlow: PARTICIPANTS_FIRST, draft }).map((c) => c.name),
    ).toEqual(['product-detail', 'details', 'pick-selection', 'pick-accommodation'])
    // Legacy (no flow) unchanged.
    expect(buildBreadcrumb(review, { draft }).map((c) => c.name)).toEqual([
      'product-detail',
      'pick-selection',
      'details',
      'pick-accommodation',
    ])
  })

  it('the sidebar shows no dates before the dates step, and the committed party on it', () => {
    const product = makeProduct()
    expect(sidebarInputsForStep({ name: 'details', product })!.selectedDays).toEqual([])
    const onDates = sidebarInputsForStep({ name: 'pick-selection', product }, party)!
    expect(onDates.participantCount).toBe(2)
    expect(onDates.participantNames).toEqual(['Ada', 'P2'])
    // Today's order: count-only default.
    expect(sidebarInputsForStep({ name: 'pick-selection', product })!.participantCount).toBe(1)
  })

  it('detailsFromDraft accepts a missing selection', () => {
    const step = detailsFromDraft(makeProduct(), undefined, draft)
    expect(step.selection).toBeUndefined()
    expect(step.participants).toEqual(party)
  })
})

describe('customFormsWithoutResponse (staff review: forms the customer completes)', () => {
  const flow = (...keys: string[]) => ({
    steps: keys.map((key, position) => ({
      kind: 'custom_form' as const,
      position,
      form: { key, version: 1, name: `Form ${key}`, name_localized: null, fields: [] },
    })),
  })
  const product = makeProduct({ product_kind: 'service', service_time_shape: 'single_date' })

  it('lists every plan form without a response, in plan order, with names', () => {
    expect(customFormsWithoutResponse(product, flow('a', 'b'), [])).toEqual([
      { form_key: 'a', name: 'Form a' },
      { form_key: 'b', name: 'Form b' },
    ])
  })

  it('drops forms that have a response', () => {
    expect(
      customFormsWithoutResponse(product, flow('a', 'b'), [{ form_key: 'a' }]),
    ).toEqual([{ form_key: 'b', name: 'Form b' }])
  })

  it('is undefined with no flow or when every form was answered', () => {
    expect(customFormsWithoutResponse(product, null, [])).toBeUndefined()
    expect(
      customFormsWithoutResponse(product, flow('a'), [{ form_key: 'a' }]),
    ).toBeUndefined()
  })

  it('follows the current product: a different product flow yields its own forms', () => {
    expect(customFormsWithoutResponse(product, flow('x'), [{ form_key: 'a' }])).toEqual([
      { form_key: 'x', name: 'Form x' },
    ])
  })
})

describe('formResponsesFromDraft (landr-kcxx5.8)', () => {
  it('returns the persisted entries, keeping per-person answers', () => {
    const entries = formResponsesFromDraft({
      customFormResponses: {
        a: { form_key: 'a', answers: { x: '1' } },
        b: {
          form_key: 'b',
          answers: {},
          participant_answers: [{ y: ['q'] }],
        },
      },
    })
    expect(entries.map((e) => e.form_key)).toEqual(['a', 'b'])
    expect(entries[1]!.participant_answers).toEqual([{ y: ['q'] }])
  })

  it('is empty without a slot and skips malformed entries instead of throwing', () => {
    expect(formResponsesFromDraft(undefined)).toEqual([])
    expect(formResponsesFromDraft({})).toEqual([])
    const bad = {
      customFormResponses: {
        a: null,
        b: { form_key: 3, answers: {} },
        c: { form_key: 'c' },
        d: { form_key: 'd', answers: [] },
        e: { form_key: 'e', answers: { k: 'v' } },
      },
    } as unknown as Parameters<typeof formResponsesFromDraft>[0]
    expect(formResponsesFromDraft(bad).map((e) => e.form_key)).toEqual(['e'])
    expect(
      formResponsesFromDraft({
        customFormResponses: [] as never,
      }),
    ).toEqual([])
  })
})

describe('stepForAlternativeSwitch', () => {
  const slotProduct = makeProduct({ product_id: 'slot', service_time_shape: 'time_slot' })
  const timedProduct = makeProduct({
    product_id: 'timed',
    service_time_shape: 'single_date',
    daily_start_times: ['09:00', '11:00'],
  })
  const singleProduct = makeProduct({ product_id: 'single', service_time_shape: 'single_date' })
  const rangeProduct = makeProduct({ product_id: 'range', service_time_shape: 'days_range' })
  const courseProduct = makeProduct({ product_id: 'course', service_time_shape: 'fixed_window' })
  const days = ['2026-06-02', '2026-06-03']

  it.each([
    ['time_slot', slotProduct],
    ['single_date with fixed start times', timedProduct],
  ])('%s target: day and start time ride as a carry, the date step stays', (_n, target) => {
    expect(
      stepForAlternativeSwitch({ target, days, startTime: '11:00:00' }),
    ).toEqual({
      name: 'pick-selection',
      product: target,
      carry: { date: '2026-06-02', startTime: '11:00:00' },
    })
  })

  it('a time-slot target without a source start time carries the day only', () => {
    expect(stepForAlternativeSwitch({ target: slotProduct, days: ['2026-06-02'] })).toEqual({
      name: 'pick-selection',
      product: slotProduct,
      carry: { date: '2026-06-02' },
    })
  })

  it('single_date target keeps the first day only', () => {
    const step = stepForAlternativeSwitch({ target: singleProduct, days })
    expect(step).toMatchObject({
      selection: { kind: 'days', selectedDays: ['2026-06-02'] },
    })
  })

  it('days_range target keeps every day', () => {
    const step = stepForAlternativeSwitch({ target: rangeProduct, days })
    expect(step).toMatchObject({ selection: { kind: 'days', selectedDays: days } })
  })

  it('fixed_window target lands on the tapped course window', () => {
    expect(
      stepForAlternativeSwitch({ target: courseProduct, days: ['2026-11-12'], windowId: 'w1' }),
    ).toEqual({
      name: 'pick-selection',
      product: courseProduct,
      selection: { kind: 'days', selectedDays: ['2026-11-12'], fixedDateWindowId: 'w1' },
    })
  })

  it('no day picked yet: a plain date step on every shape', () => {
    for (const target of [slotProduct, singleProduct, rangeProduct]) {
      const step = stepForAlternativeSwitch({ target, days: [] })
      expect(step).toMatchObject({ name: 'pick-selection', product: target })
      expect(step).not.toHaveProperty('selection')
      expect((step as { carry?: unknown }).carry).toBeUndefined()
    }
  })
})

describe('draftForProductSwitch', () => {
  it('keeps who and how many, drops what belonged to the old product', () => {
    const draft: BookingDraft = {
      partySize: 3,
      booker: ADA,
      customerComment: 'hi',
      addons: [roomPick('a', 1)],
      hotelLocationId: 'h-1',
      pickupLocationId: 'l-1',
      customFormAnswers: { f: { k: 'v' } },
      includeHotel: true,
    }
    expect(draftForProductSwitch(draft)).toEqual({
      partySize: 3,
      booker: ADA,
      customerComment: 'hi',
    })
  })
})

describe('draftForProductSwitch party clamp (landr-w1q0y.15)', () => {
  const person = (n: number) =>
    ({ first_name: `P${n}`, last_name: 'X' }) as unknown as NonNullable<
      BookingDraft['participants']
    >[number]
  const draft: BookingDraft = {
    partySize: 5,
    booker: ADA,
    participants: [person(1), person(2), person(3), person(4), person(5)],
    companions: [
      { companion_kind: 'separate_guiding' } as never,
      { companion_kind: 'non_guiding' } as never,
    ],
  }

  it('cuts party size, roster and invitees to the target cap', () => {
    const out = draftForProductSwitch(draft, { max_party_size: 2 })
    expect(out.partySize).toBe(2)
    expect(out.participants).toHaveLength(2)
    expect(out.companions).toEqual([{ companion_kind: 'non_guiding' }])
    expect(partyClampForSwitch(draft, { max_party_size: 2 })).toBe(2)
  })

  it('leaves a party that fits untouched', () => {
    expect(partyClampForSwitch(draft, { max_party_size: 9 })).toBeNull()
    const out = draftForProductSwitch(draft, { max_party_size: 9 })
    expect(out.partySize).toBe(5)
    expect(out.participants).toHaveLength(5)
  })

  it('falls back to the default cap of 6 when the target sets none', () => {
    expect(partyClampForSwitch({ partySize: 9 }, { max_party_size: null })).toBe(6)
  })
})

describe('stepForAlternativeSwitch + detailsFromDraft carry', () => {
  it('detailsFromDraft hands a carried day/time on to the dates step', () => {
    const target = { product_id: 'p' } as never
    const step = detailsFromDraft(target, undefined, {}, { date: '2026-11-01', startTime: '11:00' })
    expect(step.carry).toEqual({ date: '2026-11-01', startTime: '11:00' })
    expect(detailsFromDraft(target, undefined, {})).not.toHaveProperty('carry')
  })
})

describe('stepForAlternativeBack (landr-p2du5)', () => {
  const range = makeProduct({ product_id: 'range', service_time_shape: 'days_range' })
  const course = makeProduct({ product_id: 'course', service_time_shape: 'fixed_window' })
  const slot = makeProduct({ product_id: 'slot', service_time_shape: 'time_slot' })
  const days = ['2026-11-14', '2026-11-15']
  const base = { toProductId: 'other', draft: { partySize: 3 } }

  it('days_range origin: every live day re-selected on its date step', () => {
    expect(
      stepForAlternativeBack({ ...base, from: { name: 'pick-selection', product: range }, days }),
    ).toEqual({
      name: 'pick-selection',
      product: range,
      selection: { kind: 'days', selectedDays: days },
    })
  })

  it('course origin: the live window wins, else the committed one', () => {
    expect(
      stepForAlternativeBack({
        ...base,
        from: { name: 'pick-selection', product: course },
        days,
        windowId: 'w-live',
      }),
    ).toMatchObject({ selection: { fixedDateWindowId: 'w-live' } })
    expect(
      stepForAlternativeBack({
        ...base,
        from: {
          name: 'pick-selection',
          product: course,
          selection: { kind: 'days', selectedDays: days, fixedDateWindowId: 'w-old' },
        },
        days,
      }),
    ).toMatchObject({ selection: { fixedDateWindowId: 'w-old' } })
  })

  it('time-slot origin: day and start time ride back as a carry', () => {
    expect(
      stepForAlternativeBack({
        ...base,
        from: { name: 'pick-selection', product: slot },
        days: ['2026-11-14'],
        startTime: '10:00:00',
      }),
    ).toEqual({
      name: 'pick-selection',
      product: slot,
      carry: { date: '2026-11-14', startTime: '10:00:00' },
    })
  })

  it('fully-booked origin: returns to the notice unchanged', () => {
    const from = { name: 'fully-booked' as const, product: range }
    expect(stepForAlternativeBack({ ...base, from, days: [] })).toBe(from)
  })
})
