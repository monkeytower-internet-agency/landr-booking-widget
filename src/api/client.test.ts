import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import * as client from './client'
import type { StaffSubmitBody, SubmitBookingBody } from './types'
import { MOCK_PREVIEW_TOKEN, mockLocations } from './mocks'

describe('listPickupLocationsForOperator (landr-lmudr.12)', () => {
  it('lists exactly the role=pickup places for the demo operator', async () => {
    const pickups = await client.listPickupLocationsForOperator('para42')
    const expectedIds = mockLocations
      .filter((loc) => loc.place_roles?.includes('pickup'))
      .map((loc) => loc.location_id)
      .sort()
    expect(pickups.map((loc) => loc.location_id).sort()).toEqual(expectedIds)
    // The demo dataset's non-pickup place (Staff Storage Yard) is excluded.
    expect(pickups.some((loc) => loc.name === 'Staff Storage Yard')).toBe(false)
    // A hotel that is ALSO a pickup point still appears here — orthogonal
    // to getHotelsForOperator's own role_type.code === 'hotel' filter.
    expect(pickups.some((loc) => loc.role_type?.code === 'hotel')).toBe(true)
  })

  it('still lists every hotel regardless of pickup role (getHotelsForOperator unaffected)', async () => {
    const hotels = await client.getHotelsForOperator('para42')
    const expectedIds = mockLocations
      .filter((loc) => loc.role_type?.code === 'hotel')
      .map((loc) => loc.location_id)
      .sort()
    expect(hotels.map((loc) => loc.location_id).sort()).toEqual(expectedIds)
  })
})

describe('listProducts with mocks', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns all products when no group is specified', async () => {
    const products = await client.listProducts('para42')
    expect(products.length).toBeGreaterThan(0)
  })

  it('respects group filter in mock mode', async () => {
    const allProducts = await client.listProducts('para42')
    const coursesProducts = await client.listProducts('para42', { group: 'courses' })
    expect(coursesProducts.length).toBeLessThanOrEqual(allProducts.length)
  })
})

describe('getOperatorSettings with mocks (landr-e10.9)', () => {
  it('returns the operator slug and the safe default (false) for unknown operators', async () => {
    const settings = await client.getOperatorSettings('para42')
    expect(settings.slug).toBe('para42')
    expect(settings.expose_seats_to_customer).toBe(false)
  })
})

describe('getOperatorServiceRoles with mocks (landr-mg0a)', () => {
  it('returns the auto-seeded participant role by default', async () => {
    const roles = await client.getOperatorServiceRoles('para42')
    expect(roles).toHaveLength(1)
    expect(roles[0]?.code).toBe('participant')
    expect(roles[0]?.label).toBe('Participant')
    // id must be a non-empty string the BookingForm can pass through.
    expect(typeof roles[0]?.id).toBe('string')
    expect(roles[0]?.id.length).toBeGreaterThan(0)
  })
})

// landr-7zc5.3: preview mode — preview_token forwarded on fetch + submit.
describe('preview mode (landr-7zc5.3)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('absent preview_token → published-only products (no draft badge source)', async () => {
    const products = await client.listProducts('para42')
    // No draft products in the list (is_publicly_listed=false absent from results).
    for (const p of products) {
      expect(p.is_publicly_listed).not.toBe(false)
    }
  })

  it('present preview_token → draft products included in the list', async () => {
    const products = await client.listProducts('para42', { previewToken: MOCK_PREVIEW_TOKEN })
    const drafts = products.filter((p) => p.is_publicly_listed === false)
    expect(drafts.length).toBeGreaterThan(0)
  })

  it('preview_token forwarded to fetch: appends ?preview_token to the products URL', async () => {
    vi.stubEnv('VITE_USE_MOCKS', '0')
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.com')
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify([]), { status: 200 }))
    await client.listProducts('tok-abc', { previewToken: 'prev-xyz' })
    const calledUrl = fetchSpy.mock.calls[0]?.[0] as string
    expect(calledUrl).toContain('preview_token=prev-xyz')
    expect(calledUrl).toContain('/api/public/operators/tok-abc/products')
  })

  it('absent preview_token → fetch URL has NO preview_token param', async () => {
    vi.stubEnv('VITE_USE_MOCKS', '0')
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.com')
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify([]), { status: 200 }))
    await client.listProducts('tok-abc')
    const calledUrl = fetchSpy.mock.calls[0]?.[0] as string
    expect(calledUrl).not.toContain('preview_token')
  })

  it('preview_token forwarded on submit: body includes preview_token field', async () => {
    vi.stubEnv('VITE_USE_MOCKS', '0')
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.com')
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ booking_id: 'b-1', semantic_state: 'pending' }), { status: 200 }))
    const baseBody: SubmitBookingBody = {
      widget_token: 'tok-abc',
      customer_first_name: 'Ada',
      customer_email: 'ada@example.com',
      cancellation_deadline: '2026-06-01T00:00:00Z',
      products: [{ product_id: 'p-1', quantity: 1, selected_days: ['2026-06-10'] }],
      participants: [{ first_name: 'Ada', service_role_code: 'participant' }],
    }
    await client.submitBooking(baseBody, { previewToken: 'prev-xyz' })
    const sentBody = JSON.parse(fetchSpy.mock.calls[0]?.[1]?.body as string) as Record<string, unknown>
    expect(sentBody.preview_token).toBe('prev-xyz')
  })

  it('absent preview_token on submit → body has no preview_token field', async () => {
    vi.stubEnv('VITE_USE_MOCKS', '0')
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.com')
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ booking_id: 'b-1', semantic_state: 'pending' }), { status: 200 }))
    const baseBody: SubmitBookingBody = {
      widget_token: 'tok-abc',
      customer_first_name: 'Ada',
      customer_email: 'ada@example.com',
      cancellation_deadline: '2026-06-01T00:00:00Z',
      products: [{ product_id: 'p-1', quantity: 1, selected_days: ['2026-06-10'] }],
      participants: [{ first_name: 'Ada', service_role_code: 'participant' }],
    }
    await client.submitBooking(baseBody)
    const sentBody = JSON.parse(fetchSpy.mock.calls[0]?.[1]?.body as string) as Record<string, unknown>
    expect(sentBody).not.toHaveProperty('preview_token')
  })
})

// landr-aoak.4: staff-authorized submit goes to the SEPARATE operator-scoped
// endpoint, NOT /api/public/bookings.
describe('submitStaffBooking (landr-aoak.4)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const OPERATOR_ID = 'a1b2c3d4-0001-0001-0001-000000000002'

  function staffBody(): StaffSubmitBody {
    return {
      staff_session: 'signed.staff.token',
      customer_first_name: 'Ada',
      customer_email: 'ada@example.com',
      cancellation_deadline: '2026-06-01T00:00:00Z',
      booking_channel: 'agent_dashboard',
      products: [{ product_id: 'p-1', quantity: 1, selected_days: ['2026-06-10'] }],
      participants: [
        { first_name: 'Ada', service_role_code: 'participant', phone: '+34600000001' },
      ],
      ignore_capacity: true,
      override_gross_total: '199.95',
      override_reason: 'loyalty comp',
    }
  }

  it('POSTs the staff endpoint at the operator-scoped path with the session body', async () => {
    vi.stubEnv('VITE_USE_MOCKS', '0')
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.com')
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(
        JSON.stringify({
          booking_id: 'bk-staff-1',
          semantic_state: 'pending',
          stage_code: 'awaiting_payment',
          approval_outcome: 'staff_authorized',
          forced: true,
          price_overridden: true,
        }),
        { status: 201 },
      ))

    const res = await client.submitStaffBooking(OPERATOR_ID, staffBody())

    // URL: the operator-scoped staff path — NOT /api/public/bookings.
    const calledUrl = fetchSpy.mock.calls[0]?.[0] as string
    expect(calledUrl).toBe(
      `https://api.example.com/api/staff/operators/${OPERATOR_ID}/bookings/submit`,
    )
    expect(calledUrl).not.toContain('/api/public/bookings')

    const init = fetchSpy.mock.calls[0]?.[1]
    expect(init?.method).toBe('POST')
    const sent = JSON.parse(init?.body as string) as Record<string, unknown>
    // Credential is the staff_session; NO widget_token.
    expect(sent.staff_session).toBe('signed.staff.token')
    expect(sent).not.toHaveProperty('widget_token')
    // Power fields + string override survive on the wire.
    expect(sent.ignore_capacity).toBe(true)
    expect(sent.override_gross_total).toBe('199.95')
    expect(sent.override_reason).toBe('loyalty comp')
    expect(sent.booking_channel).toBe('agent_dashboard')

    // Response maps to booking_id for the completion postMessage.
    expect(res.booking_id).toBe('bk-staff-1')
    expect(res.semantic_state).toBe('pending')
    expect(res.approval_outcome).toBe('staff_authorized')
  })

  it('encodes the operator id into the path', async () => {
    vi.stubEnv('VITE_USE_MOCKS', '0')
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.com')
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ booking_id: 'b', semantic_state: 'pending' }), {
        status: 201,
      }))
    await client.submitStaffBooking('op/with space', staffBody())
    const calledUrl = fetchSpy.mock.calls[0]?.[0] as string
    expect(calledUrl).toContain('/api/staff/operators/op%2Fwith%20space/bookings/submit')
  })

  it('returns the mock submit shape in mock mode (no real fetch)', async () => {
    vi.stubEnv('VITE_USE_MOCKS', '1')
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const res = await client.submitStaffBooking(OPERATOR_ID, staffBody())
    expect(res.booking_id).toBeTruthy()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

// landr-k9pji.5 review fix — `initiatePayment` has no mock-mode branch (the
// offer/pay link is email-deep-link only, see its own doc comment), so
// these hit the real fetch path, mocked at the Response level like
// submitStaffBooking's 'encodes the operator id' test above.
describe('initiatePayment — wire "amount" is a STRING, not a number (landr-k9pji.5)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const REQUEST = {
    booking_token: 'tok-1',
    return_url: 'https://widget.dev.landr.de/pay/tok-1?paid=1',
    cancel_url: 'https://widget.dev.landr.de/pay/tok-1?paid=cancelled',
  }

  it('coerces the wire amount string to a real number', async () => {
    vi.stubEnv('VITE_USE_MOCKS', '0')
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.com')
    // app/routers/public_payments.py sends `"amount": str(charge_amount)` —
    // a JSON string like "336.00", confirmed against origin/dev. Every
    // other money field the endpoint returns (deposit_percent, balance_due)
    // is stringified the same way, but the widget doesn't read those today.
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(
        JSON.stringify({
          checkout_url: 'https://checkout.stripe.com/pay/cs_test_abc',
          payment_id: 'pay-1',
          stripe_payment_intent_id: 'pi_1',
          amount: '336.00',
        }),
        { status: 200 },
      ))

    const resp = await client.initiatePayment(REQUEST)

    expect(resp.amount).toBe(336)
    expect(typeof resp.amount).toBe('number')
  })

  it('leaves amount undefined (never NaN) when the wire field is absent — older API deploy', async () => {
    vi.stubEnv('VITE_USE_MOCKS', '0')
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.com')
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(
        JSON.stringify({
          checkout_url: 'https://checkout.stripe.com/pay/cs_test_abc',
          payment_id: 'pay-1',
          stripe_payment_intent_id: 'pi_1',
        }),
        { status: 200 },
      ))

    const resp = await client.initiatePayment(REQUEST)

    expect(resp.amount).toBeUndefined()
  })

  it('leaves amount undefined (never NaN) when the wire field is non-numeric junk', async () => {
    vi.stubEnv('VITE_USE_MOCKS', '0')
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.com')
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(
        JSON.stringify({
          checkout_url: 'https://checkout.stripe.com/pay/cs_test_abc',
          payment_id: 'pay-1',
          stripe_payment_intent_id: 'pi_1',
          amount: 'not-a-number',
        }),
        { status: 200 },
      ))

    const resp = await client.initiatePayment(REQUEST)

    expect(resp.amount).toBeUndefined()
  })
})

describe('stockQueryAllowed (landr-lmudr.10 review fix G)', () => {
  const days = (n: number) =>
    Array.from({ length: n }, (_, i) => `2031-01-${String((i % 28) + 1).padStart(2, '0')}-${i}`)

  it('asks for a stock verdict within the API caps only', () => {
    expect(client.stockQueryAllowed({ selectedDays: ['2031-03-10'], participants: 3 })).toBe(true)
    expect(client.stockQueryAllowed({ selectedDays: days(62), participants: 200 })).toBe(true)
    // Above the caps the API would 422 and dead-end the step — leave it off.
    expect(client.stockQueryAllowed({ selectedDays: days(63), participants: 1 })).toBe(false)
    expect(client.stockQueryAllowed({ selectedDays: ['2031-03-10'], participants: 201 })).toBe(false)
    expect(client.stockQueryAllowed({ selectedDays: [], participants: 1 })).toBe(false)
    expect(client.stockQueryAllowed({ selectedDays: ['2031-03-10'], participants: 0 })).toBe(false)
    expect(client.stockQueryAllowed(undefined)).toBe(false)
  })

  it('counts distinct days against the cap', () => {
    const repeated = Array.from({ length: 100 }, () => '2031-03-10')
    expect(client.stockQueryAllowed({ selectedDays: repeated, participants: 1 })).toBe(true)
  })
})

describe('listProducts single pickup location skip (landr-zy2wm.2)', () => {
  const original = [...mockLocations]
  beforeEach(() => {
    vi.stubEnv('VITE_USE_MOCKS', '1')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    mockLocations.splice(0, mockLocations.length, ...original)
  })
  function keepPickups(n: number) {
    const pickups = original.filter((l) => l.place_roles?.includes('pickup'))
    const others = original.filter((l) => !l.place_roles?.includes('pickup'))
    mockLocations.splice(0, mockLocations.length, ...others, ...pickups.slice(0, n))
    return pickups.slice(0, n)
  }

  it('with exactly one pickup location: needs_pickup products skip the step and carry the id', async () => {
    const [only] = keepPickups(1)
    const products = await client.listProducts('para42')
    const flagged = products.filter((p) => p.auto_pickup_location_id)
    expect(flagged.length).toBeGreaterThan(0)
    for (const p of flagged) {
      expect(p.needs_pickup).toBe(true)
      expect(p.auto_pickup_location_id).toBe(only.location_id)
    }
    expect(flagged.every((p) => p.needs_pickup)).toBe(true)
  })

  it('with two or more pickup locations: unchanged', async () => {
    keepPickups(2)
    const products = await client.listProducts('para42')
    expect(products.some((p) => p.needs_pickup)).toBe(true)
    expect(products.every((p) => !p.auto_pickup_location_id)).toBe(true)
  })

  it('with zero pickup locations: unchanged', async () => {
    keepPickups(0)
    const products = await client.listProducts('para42')
    expect(products.some((p) => p.needs_pickup)).toBe(true)
    expect(products.every((p) => !p.auto_pickup_location_id)).toBe(true)
  })
})

describe('closedWindowsAsFull', () => {
  it('turns a booking_closed window into a full one and keeps the flag', async () => {
    const { closedWindowsAsFull } = await import('./client')
    const base = { id: 'w', start_date: '2027-05-03', end_date: '2027-05-08', capacity: 2, capacity_reserved: 0 }
    const [closed, open, legacy] = closedWindowsAsFull([
      { ...base, booking_closed: true },
      { ...base, id: 'o', booking_closed: false },
      { ...base, id: 'l' },
    ])
    expect(closed.capacity_reserved).toBe(2)
    expect(closed.booking_closed).toBe(true)
    expect(open.capacity_reserved).toBe(0)
    expect(legacy.capacity_reserved).toBe(0)
  })
})
