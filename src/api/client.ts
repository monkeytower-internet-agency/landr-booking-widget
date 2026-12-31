import type { components } from '@/types/api.gen'
import type {
  ChargePlan,
  ApprovalReplyRequestBody,
  ApprovalReplyResult,
  ApprovalRequestContext,
  AvailabilitySlot,
  BookingPeriod,
  BookingLookupResult,
  ContactPagePrefill,
  CustomerStageLabel,
  EstimateRequestBody,
  EstimateResponse,
  FixedDateWindow,
  Hotel,
  InvitePrefill,
  Location,
  MeetingPoint,
  OperatorSettings,
  PassMemberProofResponse,
  PassTiersResponse,
  PriceAdjustment,
  Product,
  AddonDayStock,
  OfferEvaluateRequest,
  OfferEvaluateResponse,
  LinkedAlternative,
  ProductAlternative,
  ProductHint,
  ProductGroup,
  SavingLine,
  ServiceRole,
  StaffSubmitBody,
  SubmitBookingBody,
  SubmitBookingResponse,
  VerificationFileKind,
  VerificationState,
} from './types'
import type { ProductFlowResponse } from './flowTypes'
import type {
  CustomerDetails,
  CustomerDetailsPutBody,
  DetailsFieldError,
} from './customerDetailsTypes'
import type { AddressForm } from '@/lib/addressForm'
import { parsePausedBody, setPaused } from './pauseStore'
import { isDemoMode } from '@/lib/demo'

// Read env flags lazily (per-call) so tests can vi.stubEnv after the
// module is imported — contract tests in particular need to flip
// VITE_USE_MOCKS off mid-suite to exercise the real fetch path (landr-piyv).
// Demo mode (marketing use-case pages) answers from `./demo` instead — it
// outranks the dev-mock switch so the demo never depends on build env.
const mocksEnabled = (): boolean => !isDemoMode() && import.meta.env.VITE_USE_MOCKS === '1'
const apiBase = (): string =>
  (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '')

// The fixtures and the demo backend are only needed by a dev build and the
// marketing demo embeds, so neither is part of a customer's first download.
const mocks = () => import('./mocks')

/**
 * Error thrown by `http()` when the response is non-2xx. Carries the
 * raw status, the response body text, and (when the body is FastAPI's
 * JSON envelope) a parsed `detail` array — typically a list of Pydantic
 * validation errors of shape {loc, msg, type}. Callers (e.g. the
 * BookingForm submit handler) format the detail array for the user so
 * the underlying contract mismatch is visible instead of the opaque
 * native fetch "Failed to fetch" string. Filed under landr-piyv.
 */
export class HttpError extends Error {
  status: number
  statusText: string
  body: string
  detail?: unknown
  constructor(status: number, statusText: string, body: string) {
    let detail: unknown
    let message = `${status} ${statusText}`
    try {
      const parsed: unknown = JSON.parse(body)
      if (parsed && typeof parsed === 'object' && 'detail' in parsed) {
        detail = (parsed as { detail: unknown }).detail
      }
    } catch {
      // body wasn't JSON — leave detail undefined and fall back to text
    }
    if (body) message += `: ${body}`
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.statusText = statusText
    this.body = body
    this.detail = detail
  }
}

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  // Demo mode: no request leaves the browser except the read-only template
  // lookup inside demoRequest — never a booking, payment or mail endpoint.
  if (isDemoMode()) return (await import('./demo')).demoRequest<T>(path, init)
  if (!apiBase()) throw new Error('VITE_API_BASE_URL is not configured')
  const res = await fetch(`${apiBase()}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    // Off-season pause: no booking flow may start; the app shows a
    // "back in season" screen (PausedGate) instead of a generic error.
    if (res.status === 409) {
      const paused = parsePausedBody(body)
      if (paused) setPaused(paused)
    }
    throw new HttpError(res.status, res.statusText, body)
  }
  return (await res.json()) as T
}

export async function listProducts(
  operatorToken: string,
  options?: { group?: string; includeHotelRooms?: boolean; previewToken?: string },
): Promise<Product[]> {
  let raw: Product[]
  if (mocksEnabled()) {
    raw = (await mocks()).mockProducts(options?.group, options?.previewToken)
  } else {
    const qs = new URLSearchParams()
    if (options?.group) {
      qs.append('group', options.group)
    }
    // landr-7zc5.3: when a preview_token is present, append it so the API
    // returns drafts alongside published products for this operator. The
    // API silently falls back to published-only when the token is absent,
    // wrong, or cross-operator (no error surfaced to the customer).
    if (options?.previewToken) {
      qs.append('preview_token', options.previewToken)
    }
    const path = `/api/public/operators/${encodeURIComponent(operatorToken)}/products`
    raw = await http<Product[]>(qs.toString() ? `${path}?${qs}` : path)
  }
  // Hotel rooms (landr-vyaz) are surfaced only inside AccommodationStep,
  // never in the main catalogue. Callers that need rooms use
  // getHotelRoomsForHotel which opts in via includeHotelRooms.
  if (options?.includeHotelRooms) return raw
  return applySinglePickupLocation(
    operatorToken,
    raw.filter((p) => p.product_kind !== 'hotel_room'),
  )
}

/**
 * landr-zy2wm.2: when the operator has exactly ONE pickup location, the
 * pickup step is pointless — auto-select it. Done here (the single product
 * source) so the skip decision waits for the location load before any step
 * renders (no flash) and applies to forward AND back navigation alike: the
 * flow plan drops the pickup module (needs_pickup is left as sent), and `auto_pickup_location_id` is
 * submitted as the pickup. Zero / >=2 locations, or a load error, leave the
 * products untouched (the picker shows as before).
 */
async function applySinglePickupLocation(
  operatorToken: string,
  products: Product[],
): Promise<Product[]> {
  if (!products.some((p) => p.needs_pickup)) return products
  let locations: Location[]
  try {
    locations = await listPickupLocationsForOperator(operatorToken)
  } catch {
    return products
  }
  if (locations.length !== 1) return products
  const only = locations[0].location_id
  return products.map((p) =>
    p.needs_pickup ? { ...p, auto_pickup_location_id: only } : p,
  )
}

/**
 * Product groups (categories) for the operator (landr-d8rg, epic contract E).
 * Returns active + non-deleted groups ordered by sort_order. product_count
 * reflects bookable products in each group subtree. Mirrors the pattern of
 * listProducts: mock switch, identical error handling via http().
 */
export async function listProductGroups(
  operatorToken: string,
  options?: { previewToken?: string },
): Promise<ProductGroup[]> {
  if (mocksEnabled()) return (await mocks()).mockProductGroups(operatorToken, options?.previewToken)
  const qs = new URLSearchParams()
  if (options?.previewToken) {
    qs.append('preview_token', options.previewToken)
  }
  const path = `/api/public/operators/${encodeURIComponent(operatorToken)}/product-groups`
  return http<ProductGroup[]>(qs.toString() ? `${path}?${qs}` : path)
}

/**
 * landr-gm2px: landr-api's `public_get_product_availability` RPC returns ZERO
 * rows (not an error) when `p_to - p_from > 90`. 90 is therefore the widest
 * span (to minus from, in days) one request may cover.
 */
export const AVAILABILITY_RPC_MAX_SPAN_DAYS = 90

const MS_PER_DAY = 86_400_000

const isoToUtcMs = (iso: string): number => {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

const utcMsToIso = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

/**
 * landr-gm2px: split the inclusive ISO range `[fromIso, toIso]` into
 * consecutive, non-overlapping, gap-free windows whose `to - from` is at most
 * `maxSpanDays` (so each covers up to 91 calendar days, the last one shorter).
 * Pure UTC date arithmetic — immune to DST. A range that already fits (or is
 * empty/inverted) comes back as a single window, unchanged, so short calls
 * (e.g. a one-day check) stay one request.
 */
export function splitAvailabilityWindows(
  fromIso: string,
  toIso: string,
  maxSpanDays: number = AVAILABILITY_RPC_MAX_SPAN_DAYS,
): Array<{ from: string; to: string }> {
  const end = isoToUtcMs(toIso)
  let start = isoToUtcMs(fromIso)
  if (!(end - start > maxSpanDays * MS_PER_DAY)) {
    return [{ from: fromIso, to: toIso }]
  }
  const windows: Array<{ from: string; to: string }> = []
  while (start <= end) {
    const chunkEnd = Math.min(start + maxSpanDays * MS_PER_DAY, end)
    windows.push({ from: utcMsToIso(start), to: utcMsToIso(chunkEnd) })
    start = chunkEnd + MS_PER_DAY
  }
  return windows
}

async function fetchAvailabilityWindow(
  productId: string,
  fromIso: string,
  toIso: string,
  inviteToken?: string,
): Promise<AvailabilitySlot[]> {
  const qs = new URLSearchParams({ from: fromIso, to: toIso })
  if (inviteToken) qs.set('invite', inviteToken)
  return http<AvailabilitySlot[]>(
    `/api/public/products/${encodeURIComponent(productId)}/availability?${qs}`,
  )
}

/**
 * Availability for `[fromIso, toIso]` (inclusive). The RPC behind it serves at
 * most 90 days per request (see `AVAILABILITY_RPC_MAX_SPAN_DAYS`), so wider
 * ranges are split into consecutive windows fetched in parallel, concatenated
 * in date order and de-duplicated by `date + start_time` (landr-gm2px). If any
 * window fails the whole call rejects — a silently partial calendar would show
 * bookable days as unavailable. Every picker goes through this one helper.
 */
export async function getAvailability(
  productId: string,
  fromIso: string,
  toIso: string,
  /**
   * landr-f987a.4: invite token — with a live seat hold the API counts the
   * held seat as available on the host's days. Invalid/expired → plain
   * availability, so it is always safe to send.
   */
  inviteToken?: string,
): Promise<AvailabilitySlot[]> {
  if (mocksEnabled()) return (await mocks()).mockAvailability(productId)
  const windows = splitAvailabilityWindows(fromIso, toIso)
  const chunks = await Promise.all(
    windows.map((w) => fetchAvailabilityWindow(productId, w.from, w.to, inviteToken)),
  )
  if (chunks.length === 1) return chunks[0]
  const seen = new Set<string>()
  const merged: AvailabilitySlot[] = []
  for (const slot of chunks.flat()) {
    const key = `${slot.date}|${slot.start_time ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(slot)
  }
  return merged
}

/**
 * Operator-level rendering/behaviour flags (landr-e10.9). The widget
 * calls this once on App mount using the opaque widget_token (landr-il9f).
 * The response still carries the operator slug (resolved server-side) for
 * internal logic that is keyed on slug (e.g. Para42 declarations check).
 */
export async function getOperatorSettings(
  operatorToken: string,
): Promise<OperatorSettings> {
  if (mocksEnabled()) return (await mocks()).mockOperatorSettings(operatorToken)
  return http<OperatorSettings>(
    `/api/public/operators/${encodeURIComponent(operatorToken)}/settings`,
  )
}

/**
 * Operator's active service_roles for the participant role dropdown
 * (landr-mg0a). The widget fetches this once on App mount alongside
 * getOperatorSettings. Returns the list ordered by (sort_order, label).
 * Defaults to whatever the API seeds for new operators (a single
 * 'participant' row); operators that have configured multiple roles
 * (e.g. 'pilot' + 'passenger' for paragliding tandems) surface the
 * full list and DetailsStep shows a dropdown per participant.
 */
export async function getOperatorServiceRoles(
  operatorToken: string,
): Promise<ServiceRole[]> {
  if (mocksEnabled()) return (await mocks()).mockOperatorServiceRoles(operatorToken)
  return http<ServiceRole[]>(
    `/api/public/operators/${encodeURIComponent(operatorToken)}/service-roles`,
  )
}

/**
 * Response from POST /api/public/operators/{token}/subscription-perk/otp.
 * ALWAYS `{ ok: true }` — see requestSubscriptionPerkOtp for why.
 */
export interface RequestSubscriptionPerkOtpResponse {
  ok: boolean
}

/**
 * landr-fn4i (widget half of landr-5krc): fire the one-time subscription-perk
 * code email. Call this when the checkout email field is completed/blurred
 * (DetailsStep does this on the booker email's onBlur).
 *
 * CRITICAL: the endpoint ALWAYS responds 202 `{ok: true}` — member,
 * non-member, malformed address, or rate-limited caller all get the
 * IDENTICAL response, BY DESIGN, so the widget can never be used to probe
 * membership status. Callers MUST NOT branch UI on the response body (the
 * `ok` field carries no information — it's here only so the return type
 * isn't `void`); a network/host error is equally uninformative and should be
 * swallowed, not surfaced to the customer. A 404 means the widget_token
 * itself is wrong, which every other call on the page would also be failing
 * on — not something this call needs to handle specially.
 *
 * No mock-mode branch needed beyond the standard `{ok: true}` — there is no
 * meaningful "mock" for an endpoint whose whole point is to reveal nothing.
 */
export async function requestSubscriptionPerkOtp(
  operatorToken: string,
  email: string,
): Promise<RequestSubscriptionPerkOtpResponse> {
  if (mocksEnabled()) return { ok: true }
  return http<RequestSubscriptionPerkOtpResponse>(
    `/api/public/operators/${encodeURIComponent(operatorToken)}/subscription-perk/otp`,
    {
      method: 'POST',
      body: JSON.stringify({ email }),
    },
  )
}

/**
 * the tiers of a pass product. The member amount only comes
 * back when `email` + `memberProof` (from requestPassMemberProof) check out.
 */
export async function getPassTiers(
  operatorToken: string,
  productId: string,
  member?: { email: string; memberProof: string },
): Promise<PassTiersResponse> {
  const qs = member
    ? `?${new URLSearchParams({ email: member.email, member_proof: member.memberProof })}`
    : ''
  return http<PassTiersResponse>(
    `/api/public/operators/${encodeURIComponent(operatorToken)}/products/${encodeURIComponent(productId)}/pass-tiers${qs}`,
  )
}

/**
 * exchange the member OTP (emailed by requestSubscriptionPerkOtp)
 * for a short-lived proof. Every failure is the same 403 (no membership oracle).
 */
export async function requestPassMemberProof(
  operatorToken: string,
  email: string,
  otp: string,
): Promise<PassMemberProofResponse> {
  return http<PassMemberProofResponse>(
    `/api/public/operators/${encodeURIComponent(operatorToken)}/passes/member-proof`,
    { method: 'POST', body: JSON.stringify({ email, otp }) },
  )
}

/**
 * Stub pointing at the GET /api/public/operators/{token}/locations endpoint (landr-e10.8).
 * Falls back to mock data until the backend lands.
 */
export async function listLocations(operatorToken: string): Promise<Location[]> {
  if (mocksEnabled()) return (await mocks()).mockLocations
  return http<Location[]>(
    `/api/public/operators/${encodeURIComponent(operatorToken)}/locations`,
  )
}

/**
 * Operator's hotels (locations.role_type.code === 'hotel'). Used by the
 * widget AccommodationStep (landr-vyaz). Filtered client-side because
 * the public locations RPC already returns role_type and the catalogue
 * is tiny — a second RPC would cost a migration for no benefit.
 */
export async function getHotelsForOperator(
  operatorToken: string,
): Promise<Hotel[]> {
  const locations = await listLocations(operatorToken)
  return locations.filter((loc) => loc.role_type?.code === 'hotel')
}

/**
 * Places usable for pickup: `place_roles` (landr-api `resources.place_roles`)
 * contains 'pickup' (landr-lmudr.12). Used by PickupLocationPicker. Same
 * client-side-filter pattern as `getHotelsForOperator` above, off the same
 * shared `listLocations` call — the public locations RPC already returns
 * place_roles and the catalogue is tiny, so a second RPC buys nothing.
 *
 * Replaces the previous behaviour of listing every location unfiltered
 * (the widget never actually excluded hotels from the pickup step before
 * this). A place can carry BOTH 'pickup' and be role_type.code === 'hotel'
 * (Para42's Hotel Mirador) — it appears in both this list and
 * `getHotelsForOperator`'s, independently.
 */
export async function listPickupLocationsForOperator(
  operatorToken: string,
): Promise<Location[]> {
  const locations = await listLocations(operatorToken)
  return locations.filter((loc) => (loc.place_roles ?? []).includes('pickup'))
}

/**
 * Hotel rooms (kind=hotel_room, hotel_location_id=hotelId) for a given
 * hotel under an operator (landr-vyaz). Filtered client-side off the
 * existing public_get_operator_products RPC — same rationale as
 * getHotelsForOperator.
 */
export async function getHotelRoomsForHotel(
  operatorToken: string,
  hotelLocationId: string,
): Promise<Product[]> {
  if (mocksEnabled()) return (await mocks()).mockHotelRooms(hotelLocationId)
  // opt-in: bypass the default hotel_room filter on listProducts so
  // the AccommodationStep can see the rooms it owns.
  const products = await listProducts(operatorToken, { includeHotelRooms: true })
  return products.filter(
    (p) =>
      p.product_kind === 'hotel_room' &&
      p.hotel_location_id === hotelLocationId,
  )
}

/**
 * Returns upcoming, non-deleted, active windows for a fixed_date_range product.
 * Backed by public_get_product_fixed_date_windows RPC (landr-m05.28), via the
 * FastAPI public edge — GET /api/public/products/{id}/fixed-date-windows
 * (landr-cxhpm). Previously called kong.dev.landr.de directly, which Chrome's
 * Private Network Access check blocks from this widget's public origin to
 * that Tailscale-private dev host; every other public widget call already
 * goes through this same FastAPI edge (see http() below).
 */
export async function getFixedDateWindows(
  productId: string,
): Promise<FixedDateWindow[]> {
  if (mocksEnabled()) return (await mocks()).mockFixedDateWindows()
  return closedWindowsAsFull(
    await http<FixedDateWindow[]>(
      `/api/public/products/${encodeURIComponent(productId)}/fixed-date-windows`,
    ),
  )
}

/**
 * A window the operator closed by hand (`booking_closed`) has no seats to
 * offer: every seat rule in the widget derives from capacity - capacity_reserved,
 * so a closed window is normalised to "full" here, once, at the API boundary.
 * `booking_closed` stays on the row so the picker can leave out the
 * waiting-list link. The field is optional: a missing one means false.
 */
export function closedWindowsAsFull(windows: FixedDateWindow[]): FixedDateWindow[] {
  return windows.map((w) =>
    w.booking_closed === true ? { ...w, capacity_reserved: Math.max(w.capacity_reserved, w.capacity) } : w,
  )
}

/**
 * landr-f210e.5: the cross-sell hints of a product (light read, no stock
 * check). A separate request after the step has rendered; callers treat a
 * failure as "no cards".
 */
export async function getProductSuggestions(
  operatorToken: string,
  productId: string,
): Promise<ProductHint[]> {
  if (mocksEnabled()) return []
  return http<ProductHint[]>(
    `/api/public/operators/${encodeURIComponent(operatorToken)}/products/${encodeURIComponent(productId)}/suggestions`,
  )
}

/**
 * Linked alternatives of a product with their available dates (day shapes) or
 * course windows (fixed_window) inside `[fromIso, toIso]` - one call per
 * visible month. `party` filters to days/windows seating that many people.
 */
export async function getProductAlternatives(
  productId: string,
  fromIso: string,
  toIso: string,
  party = 1,
): Promise<ProductAlternative[]> {
  if (mocksEnabled()) return []
  const qs = new URLSearchParams({
    from: fromIso,
    to: toIso,
    party: String(Math.max(1, party)),
  })
  return http<ProductAlternative[]>(
    `/api/public/products/${encodeURIComponent(productId)}/alternatives?${qs}`,
  )
}

/**
 * landr-08ckd: stays of LINKED accounts with their free nights in
 * [from, to] (GET /api/public/products/{id}/linked-alternatives). Empty for
 * every account without the feature, so callers need no gate of their own.
 */
export async function getLinkedAlternatives(
  productId: string,
  fromIso: string,
  toIso: string,
  party = 1,
): Promise<LinkedAlternative[]> {
  if (mocksEnabled() || isDemoMode()) return []
  const qs = new URLSearchParams({
    from: fromIso,
    to: toIso,
    party: String(Math.max(1, party)),
  })
  return http<LinkedAlternative[]>(
    `/api/public/products/${encodeURIComponent(productId)}/linked-alternatives?${qs}`,
  )
}

/**
 * Staff-mode variant of getFixedDateWindows (landr-r2o8). The public RPC
 * above (public_get_product_fixed_date_windows, landr-drh) WHERE-clauses out
 * any window where capacity_reserved >= capacity in EVERY mode, including
 * staff — so FixedDateWindowPicker's force-book branch (landr-aoak.2 [S3])
 * had no full/overbooked window to ever render for fixed-date-window
 * products: the public RPC hid it before the branch could run.
 *
 * Backed by GET /api/staff/operators/{operator_id}/products/{product_id}/
 * fixed-date-window-availability?staff_session=<token> — a staff_session-
 * gated FastAPI route (landr-r2o8 api half) that requires the force_book
 * power and returns the SAME shape MINUS the capacity filter. Called ONLY
 * when FixedDateWindowPicker has resolved canForce (staff.active AND the
 * force_book power AND a decoded operatorId) — every other caller (normal
 * customer mode, catalogue chips) keeps using getFixedDateWindows unchanged,
 * so the byte-identical-with-no-session invariant holds.
 */
export async function getStaffFixedDateWindows(
  operatorId: string,
  productId: string,
  staffSessionToken: string,
): Promise<FixedDateWindow[]> {
  if (mocksEnabled()) return (await mocks()).mockFixedDateWindows()
  const qs = new URLSearchParams({ staff_session: staffSessionToken })
  return closedWindowsAsFull(
    await http<FixedDateWindow[]>(
      `/api/staff/operators/${encodeURIComponent(operatorId)}/products/${encodeURIComponent(productId)}/fixed-date-window-availability?${qs}`,
    ),
  )
}

/**
 * landr-my6fc.7: a customer booking that overlaps the dates being booked.
 * Mirrors landr-api BookingOverlap (landr-api#941).
 */
export interface BookingOverlap {
  booking_id: string
  reference: string
  product_name?: string | null
  start: string
  end: string
  status: string
}

/**
 * landr-my6fc.7: STAFF MODE ONLY. Does this contact already hold a booking
 * overlapping [start, end] (inclusive; cancelled excluded)? Backed by
 * GET /api/staff/operators/{operator_id}/contacts/booking-overlaps/staff-session
 * with the signed staff_session as a query param (same as
 * getStaffFixedDateWindows). Never call this outside staff mode — public
 * customers must not be able to probe other bookings (privacy).
 */
export async function getStaffBookingOverlaps(
  operatorId: string,
  staffSessionToken: string,
  email: string,
  start: string,
  end: string,
): Promise<BookingOverlap[]> {
  if (mocksEnabled()) return []
  const qs = new URLSearchParams({
    staff_session: staffSessionToken,
    email,
    start,
    end,
  })
  return http<BookingOverlap[]>(
    `/api/staff/operators/${encodeURIComponent(operatorId)}/contacts/booking-overlaps/staff-session?${qs}`,
  )
}

/** landr-api `_ADDON_STOCK_MAX_DAYS` / `_ADDON_STOCK_MAX_PARTICIPANTS`
 * (app/routers/public_operators.py). */
export const ADDON_STOCK_MAX_DAYS = 62
export const ADDON_STOCK_MAX_PARTICIPANTS = 200

/** Whether a stock verdict may be asked for (non-empty, within the API caps). */
export function stockQueryAllowed(
  stock?: { selectedDays: string[]; participants: number },
): stock is { selectedDays: string[]; participants: number } {
  if (!stock) return false
  const days = new Set(stock.selectedDays).size
  return (
    days > 0 &&
    days <= ADDON_STOCK_MAX_DAYS &&
    stock.participants > 0 &&
    stock.participants <= ADDON_STOCK_MAX_PARTICIPANTS
  )
}

/** The evaluate call gives up after this long (the booking never waits on it). */
export const OFFER_EVALUATE_TIMEOUT_MS = 8000

/**
 * Which offers each cart line shows this party, and may each line be booked:
 * POST /api/public/offers/evaluate. The widget token and the guests travel in
 * the body only (never in a URL). Aborts after OFFER_EVALUATE_TIMEOUT_MS or
 * when `signal` fires.
 */
export async function getOffers(
  body: OfferEvaluateRequest,
  options?: { signal?: AbortSignal },
): Promise<OfferEvaluateResponse> {
  if (mocksEnabled()) return (await mocks()).mockEvaluateOffers(body)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), OFFER_EVALUATE_TIMEOUT_MS)
  const outer = options?.signal
  const onAbort = () => ctrl.abort()
  if (outer) {
    if (outer.aborted) ctrl.abort()
    else outer.addEventListener('abort', onAbort, { once: true })
  }
  try {
    return await http<OfferEvaluateResponse>('/api/public/offers/evaluate', {
      method: 'POST',
      body: JSON.stringify(body),
      signal: ctrl.signal,
    })
  } finally {
    clearTimeout(timer)
    outer?.removeEventListener('abort', onAbort)
  }
}

/**
 * landr-a27k9.6: the per-DAY stock of a parent's day-pickable (companion)
 * add-ons in one call -- each day judged on its own, unlike the all-days verdict,
 * which reports the lowest remaining across all the days it is sent.
 */
export async function getProductAddonsDayStock(
  productId: string,
  days: readonly string[],
  participants: number,
): Promise<AddonDayStock[]> {
  if (mocksEnabled()) return []
  const qs = new URLSearchParams()
  for (const day of new Set(days)) qs.append('days', day)
  qs.set('participants', String(participants))
  return http<AddonDayStock[]>(
    `/api/public/products/${encodeURIComponent(productId)}/addons/stock?${qs.toString()}`,
  )
}

export async function submitBooking(
  body: SubmitBookingBody,
  options?: { previewToken?: string },
): Promise<SubmitBookingResponse> {
  if (mocksEnabled()) return (await mocks()).mockSubmit()
  // landr-7zc5.3: include preview_token in the POST body when present so
  // the API can accept draft-product bookings during operator preview.
  // The API ignores this field when absent or when the token doesn't match
  // the operator (inactive/deleted/foreign products are still rejected).
  const payload = options?.previewToken
    ? { ...body, preview_token: options.previewToken }
    : body
  return http<SubmitBookingResponse>('/api/public/bookings', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

/**
 * Upload one verification file (licence / insurance) for a booking.
 * Raw-body PUT with the scoped token the submit returned; the API checks the
 * real file type and the 10 MB limit. Returns the new verification progress.
 */
export async function uploadVerificationFile(
  token: string,
  kind: VerificationFileKind,
  file: Blob,
): Promise<VerificationState> {
  if (!apiBase()) throw new Error('VITE_API_BASE_URL is not configured')
  const res = await fetch(
    `${apiBase()}/api/public/bookings/${encodeURIComponent(token)}/verification/files/${kind}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    },
  )
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new HttpError(res.status, res.statusText, body)
  }
  return (await res.json()) as VerificationState
}

/** The verification progress of a booking, by its scoped token. */
export async function getVerificationState(token: string): Promise<VerificationState> {
  return http<VerificationState>(
    `/api/public/bookings/${encodeURIComponent(token)}/verification`,
  )
}

/**
 * landr-otml0.3: resolve a `?invite=<token>` link to its strict prefill
 * (landr-otml0.1 on the API — `extra="forbid"`, no booking ids). 404 on
 * every miss (bad token, wrong shape, cancelled host booking) — the caller
 * (App.tsx) falls back to the plain wizard + a toast rather than treating
 * this as fatal. No mock fallback: this surface is only reached by following
 * a real invite link and never lands in the demo/mocks flow (same reasoning
 * as cancelBooking / getApprovalRequest).
 */
export async function getInvitePrefill(token: string): Promise<InvitePrefill> {
  return http<InvitePrefill>(`/api/public/invites/${encodeURIComponent(token)}`)
}

/**
 * landr-nun2y: resolve a `/s/<code>` short link to the widget query string
 * (no leading `?`). Opaque 404 on a miss. No mock fallback.
 */
export async function resolveShortLink(code: string): Promise<{ query: string }> {
  return http<{ query: string }>(
    `/api/public/short-links/${encodeURIComponent(code)}`,
  )
}

/**
 * landr-frqgv.3 (epic landr-frqgv D1): resolve a `?c=<token>` link from a
 * customer's own contact page (`my.landr.de/c/{token}`, the "re-book" CTA)
 * to their own name/email/phone/language. 404 on every miss (bad/expired/
 * revoked token) — the caller (App.tsx) ignores this silently and falls
 * back to the plain, un-prefilled wizard; there is no notice banner like
 * the invite flow's, since a missing prefill here is a no-op, not a
 * degraded booking. No mock fallback — same reasoning as
 * getInvitePrefill: only reached by following a real contact-page link.
 */
export async function getContactPagePrefill(
  token: string,
): Promise<ContactPagePrefill> {
  return http<ContactPagePrefill>(
    `/api/public/contact-page/${encodeURIComponent(token)}/prefill`,
  )
}

/**
 * landr-otml0.4: confirmation-screen "send their booking link" by email.
 * `POST /api/public/bookings/{id}/invites/{companion_id}/send`, authorised
 * by the `X-Share-Secret` header (the one-time `share_secret` from the
 * submit response — landr-otml0.1). Rate-limited server-side (10/h/booking,
 * 30/h/IP); an unknown booking/companion or a wrong secret both come back as
 * an opaque 404 (HttpError). No mock fallback — this only fires from the
 * real confirmation screen, same reasoning as getInvitePrefill /
 * lookupBookingReference.
 */
export async function sendBookingInvite(
  bookingId: string,
  companionId: string,
  shareSecret: string,
  email: string,
): Promise<{ status: string; invite_url: string }> {
  return http<{ status: string; invite_url: string }>(
    `/api/public/bookings/${encodeURIComponent(bookingId)}/invites/${encodeURIComponent(companionId)}/send`,
    {
      method: 'POST',
      headers: { 'X-Share-Secret': shareSecret },
      body: JSON.stringify({ channel: 'email', email }),
    },
  )
}

/**
 * landr-otml0.3: masked lookup for the shared-double reference field
 * (AccommodationStep). Anonymous, rate-limited server-side (20/h/IP,
 * 2000/h/operator — surfaces as a plain HttpError the field's catch block
 * treats like a 404: "couldn't find that reference"). 404 for an unknown,
 * cancelled, or soft-deleted reference, or one scoped to a different
 * operator. No mock fallback (manual-entry, real-API-only surface).
 */
export async function lookupBookingReference(
  operatorToken: string,
  ref: string,
): Promise<BookingLookupResult> {
  return http<BookingLookupResult>(
    `/api/public/operators/${encodeURIComponent(operatorToken)}/bookings/lookup?ref=${encodeURIComponent(ref)}`,
  )
}

/**
 * Staff-authorized booking submit (landr-aoak.4, reconciling the drift the
 * aoak.3 dashboard worker found). In STAFF/agent mode the booking does NOT go
 * to the public endpoint — it goes to a SEPARATE, operator-scoped route the
 * api worker (landr-aoak.1 [S2]) added:
 *
 *   POST /api/staff/operators/{operator_id}/bookings/submit
 *
 * which takes NO widget_token and treats the signed `staff_session` in the body
 * as the credential. ONLY this route honours the operator powers (force-book,
 * price override, skip-approval, skip-customer-email); the public route
 * silently ignores them. Posting a staff submit to /api/public/bookings was the
 * bug — the powers were dropped server-side and the booking ran the normal
 * capacity + approval engine.
 *
 * The response is the staff RPC's jsonb (booking_id + semantic_state:'pending' +
 * stage_code:'awaiting_payment' + approval_outcome:'staff_authorized' + the
 * extra forced/price_overridden flags), which is a superset of
 * SubmitBookingResponse — so the widget's confirmation page + the
 * `landr:booking-created` postMessage read `booking_id` etc. unchanged.
 *
 * Mocks: in mock mode there is no staff RPC; we return the same (await mocks()).mockSubmit()
 * shape so the embedded demo flow still resolves (parity with submitBooking).
 */
export async function submitStaffBooking(
  operatorId: string,
  body: StaffSubmitBody,
): Promise<SubmitBookingResponse> {
  if (mocksEnabled()) return (await mocks()).mockSubmit()
  return http<SubmitBookingResponse>(
    `/api/staff/operators/${encodeURIComponent(operatorId)}/bookings/submit`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  )
}

/**
 * landr-5aih0.7 — customer self-cancel. Both calls are addressed by the
 * SIGNED booking token from the email's cancel link (`/cancel/{token}`),
 * never the bare booking UUID.
 *
 * `method`: `stripe_auto` (back to the card automatically), `manual` (the
 * operator refunds some or all of it by hand), `none` (nothing was paid).
 */
export type CancelRefundMethod = 'stripe_auto' | 'manual' | 'none'

/** bookings.cancellation_refund_status — what actually happened. */
export type CancelRefundStatus =
  | 'refunded'
  /** On its way: PayPal has not confirmed it yet. */
  | 'refund_pending'
  | 'manual_refund_needed'
  | 'not_applicable'

export interface CancelPreviewRefund {
  /** Two-decimal string, e.g. "75.00". */
  amount: string
  currency: string
  method: CancelRefundMethod
  /**
   * Two-decimal string: the non-refundable deposit the operator keeps
   * ("0.00" when the deposit is refundable). Absent on an older API.
   */
  retained_amount?: string
  /**
   * Value going back on the guest's credit voucher ("0.00" when none);
   * `amount` and `method` cover money only. Absent on an older API.
   */
  voucher_amount?: string
  /** The voucher's last valid day (YYYY-MM-DD), null without one. */
  voucher_valid_until?: string | null
  /** True when that day is past. */
  voucher_expired?: boolean
  /** True when a voucher paid a part of the booking. Absent on an older API. */
  voucher_paid?: boolean
}

export interface CancelPreviewOperator {
  name: string
  phone: string | null
  email: string | null
}

/** GET /api/public/bookings/{token}/cancel-preview. Read-only. */
export interface CancelPreview {
  booking_id: string
  booking_reference: string
  allowed: boolean
  already_cancelled: boolean
  /** ISO-8601 UTC; render it in `timezone` (the operator's IANA zone). */
  deadline: string | null
  timezone: string
  refund: CancelPreviewRefund
  operator: CancelPreviewOperator
  policy_text: string | null
  /** de | en | es — the language the booking's emails are sent in. */
  locale: string
  refund_status: CancelRefundStatus | null
  /**
   * The operator's du / Sie choice for the German and Turkish texts (the page
   * loads no operator settings). Absent on an older API = informal.
   */
  address_form?: AddressForm
}

/**
 * POST /api/public/bookings/{token}/cancel. Same shape on the first cancel
 * and on the idempotent repeat (`message` says which). A 409 with
 * `detail.error === 'cancellation_deadline_passed'` means the free
 * cancellation window closed in the meantime.
 */
export interface CancelBookingResponse {
  ok: boolean
  booking_id: string
  message: string
  refund_status: CancelRefundStatus | null
}

/**
 * Load the cancel page's facts (deadline, refund, operator contact) —
 * READ ONLY, so an email-link prefetcher GETting the page is harmless.
 * No mock fallback: this surface is only reached from an email link.
 */
export async function getCancelPreview(token: string): Promise<CancelPreview> {
  return http<CancelPreview>(
    `/api/public/bookings/${encodeURIComponent(token)}/cancel-preview`,
  )
}

/**
 * Cancel the booking behind `token`. Called ONLY from the confirm button
 * on the /cancel/{token} page, never on mount (email prefetchers GET
 * links — landr-sgnd). No mock fallback, same reasoning as above.
 */
export async function cancelBooking(
  token: string,
): Promise<CancelBookingResponse> {
  return http<CancelBookingResponse>(
    `/api/public/bookings/${encodeURIComponent(token)}/cancel`,
    { method: 'POST' },
  )
}

/** True for the POST's 409 "free cancellation window closed" answer. */
export function isCancellationDeadlinePassed(err: unknown): boolean {
  if (!(err instanceof HttpError) || err.status !== 409) return false
  const detail = err.detail as { error?: unknown } | undefined
  return detail?.error === 'cancellation_deadline_passed'
}

/**
 * landr-k9pji.15: true for POST /api/public/payments/initiate's 409
 * `detail.error === 'payment_mode_not_online'` — the operator switched
 * `payment_mode` away from 'online' (Settings -> Payments) after this
 * `/pay/{token}` or `/offer/{token}` link was sent (the token stays valid
 * for 30 days). OfferPage uses this to show pay-on-site / bank-transfer
 * instructions instead of the generic "payment failed to start" error.
 */
export function isPaymentModeNotOnline(err: unknown): boolean {
  if (!(err instanceof HttpError) || err.status !== 409) return false
  const detail = err.detail as { error?: unknown } | undefined
  return detail?.error === 'payment_mode_not_online'
}

/**
 * The same 409 when the booking has ways to pay of its own and none of them
 * works right now (`detail.payment_methods` is []).
 */
export function isNoWayToPay(err: unknown): boolean {
  if (!isPaymentModeNotOnline(err)) return false
  const detail = (err as HttpError).detail as { payment_methods?: unknown } | undefined
  return Array.isArray(detail?.payment_methods) && detail.payment_methods.length === 0
}

/**
 * landr-k9pji.15: for the same 409 `isPaymentModeNotOnline` matches, pulls
 * the operator's CURRENT mode out of `detail.reason`
 * (`"payment_mode=<mode>"`, set by `public_payments.initiate_payment` —
 * always 'bank_transfer' or 'on_site' here since the 409 fires precisely
 * when mode is NOT 'online') so OfferPage can show mode-specific
 * instructions instead of one generic message. Returns null if the reason
 * is missing or unrecognised (an older/newer API build) — callers fall back
 * to generic copy rather than guessing.
 */
export function paymentModeNotOnlineMode(err: unknown): 'bank_transfer' | 'on_site' | null {
  if (!isPaymentModeNotOnline(err)) return null
  const detail = (err as HttpError).detail as { reason?: unknown } | undefined
  const reason = typeof detail?.reason === 'string' ? detail.reason : ''
  const mode = reason.startsWith('payment_mode=') ? reason.slice('payment_mode='.length) : ''
  return mode === 'bank_transfer' || mode === 'on_site' ? mode : null
}

/**
 * Live booking-price estimator for the PriceSidebar (landr-qez0).
 * Backed by POST /api/public/operators/{slug}/products/{id}/estimate
 * (landr-xbqh) — reuses the canonical compute_booking_price engine so
 * the sidebar preview matches the gross_total persisted by
 * submit_booking bit-for-bit. No DB write. Returns the multi-line
 * breakdown (per-product line items, operator/hotel split, applied
 * pricing rules). The widget calls this debounced 300ms whenever
 * selected_days / participants_count / addon_lines changes.
 */
export async function estimateBookingPrice(
  operatorToken: string,
  productId: string,
  body: EstimateRequestBody,
): Promise<EstimateResponse> {
  if (mocksEnabled()) return (await mocks()).mockEstimate(productId, body)
  return http<EstimateResponse>(
    `/api/public/operators/${encodeURIComponent(operatorToken)}/products/${encodeURIComponent(productId)}/estimate`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  )
}

/**
 * landr-71kz.4: fetch the product's operator-configured booking flow.
 * GET /api/public/operators/{token}/products/{productId}/flow
 * Returns {steps: [...]} or {steps: null} (legacy/no-flow path); an API that
 * still names the list `modules` (before landr-rqzoa.1) is mapped to `steps`.
 * A network/404 error is NOT thrown — the caller receives null, which
 * the buildFlowPlan() legacy fallback handles. NEVER throws (widget has no
 * error boundary — bd memory landr-9ut4).
 */
export async function getProductFlow(
  operatorToken: string,
  productId: string,
): Promise<ProductFlowResponse | null> {
  if (mocksEnabled()) return { steps: null }
  try {
    const flow = await http<ProductFlowResponse>(
      `/api/public/operators/${encodeURIComponent(operatorToken)}/products/${encodeURIComponent(productId)}/flow`,
    )
    // landr-rqzoa.1: an API deployed before the rename sends only `modules`.
    return flow && flow.steps === undefined && flow.modules !== undefined
      ? { ...flow, steps: flow.modules }
      : flow
  } catch {
    // Network error / 404 / malformed response → null → legacy plan.
    return null
  }
}

/**
 * Request body for POST /api/public/operators/{token}/group-inquiry
 * (landr-ehye). Sent when a customer at the participant max requests a
 * larger group or flight-school booking.
 */
export interface GroupInquiryRequest {
  name: string
  email: string
  // landr-amg6: phone is a new optional field; the API (landr-vlxm) accepts it
  // as a nullable string. party_size + message are now optional too — only
  // name + email are required server-side.
  phone: string | null
  party_size: number | null
  message: string | null
  product_slug: string | null
}

/**
 * Minimal acknowledgement from the group-inquiry endpoint. The API
 * always returns {ok: true} on success; error shapes use HttpError.
 */
export interface GroupInquiryResponse {
  ok: boolean
}

/**
 * Submit a larger-group / flight-school inquiry (landr-ehye). The widget
 * shows this inline form when the customer reaches the participant max.
 * In mock mode we resolve immediately so the embedded demo flow still
 * renders the success state without a live API.
 */
export async function submitGroupInquiry(
  operatorToken: string,
  body: GroupInquiryRequest,
): Promise<GroupInquiryResponse> {
  if (mocksEnabled()) return { ok: true }
  return http<GroupInquiryResponse>(
    `/api/public/operators/${encodeURIComponent(operatorToken)}/group-inquiry`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  )
}

// ─── Offer page (landr-uvfg Track B) ─────────────────────────────────────────

/**
 * A single price-breakdown line from the offer.
 */
export interface OfferProductLine {
  product_id: string
  name: string
  name_localized: Record<string, string> | null
  date_range_start: string | null
  date_range_end: string | null
  selected_days: string[] | null
  quantity: number
  /**
   * The product's kind ('service', 'stay', …) and whether it is an add-on-only
   * line. Absent from an older API response, so both are optional: the offer
   * page words its party by the main line's kind and reads a missing kind as a
   * service.
   */
  product_kind?: string | null
  is_addon_only?: boolean | null
}

/**
 * A participant listed on the offer.
 */
export interface OfferParticipant {
  first_name: string
  last_name: string | null
  service_role_label: string | null
  /** landr-5aih0.1 — the participant's pickup location (meeting point) block. */
  pickup_location?: MeetingPoint | null
}

/**
 * Totals block from the offer.
 */
export interface OfferTotals {
  gross_total: number
  tax_total: number
  net_total: number
  balance_due: number
  currency: string

  /**
   * landr-gkj0 — the operator/hotel money split.
   *
   * `gross_total` / `tax_total` / `net_total` above are BOOKING-WIDE: they
   * include pay-at-hotel lines the operator never collects. `balance_due` is
   * operator-only (landr-api migration 20260606100000), so a page that
   * charges `balance_due` must render the `operator_*` figures beside it or
   * the rows do not add up — a 706.00 booking with a 180.00 guiding line and
   * 526.00 of hotel rooms used to show "Subtotal 659.81 / Tax 46.19 /
   * Amount due 180.00".
   *
   * `null`/absent for bookings whose lines carry no persisted price
   * breakdown (legacy rows). Fall back to the booking-wide figures then —
   * never render a 0.00 breakdown.
   */
  operator_gross_total?: number | null
  operator_tax_total?: number | null
  operator_net_total?: number | null
  hotel_gross_total?: number | null
  hotel_tax_total?: number | null
  hotel_net_total?: number | null
  has_hotel_lines?: boolean
  /** landr-hzovu.4: lines paid directly to the pilot / guide (neither operator nor hotel money). */
  performer_gross_total?: number | null
  performer_tax_total?: number | null
  performer_net_total?: number | null
}

/**
 * Customer details from the offer.
 */
export interface OfferCustomer {
  first_name: string
  last_name: string | null
  email: string | null
}

/**
 * Full offer data returned by GET /api/public/bookings/{token}.
 * Shape mirrors the public_get_booking_by_token RPC
 * (migration 20260512221007).
 */
/**
 * landr-t63w0: how this booking can be paid — the operator's ticked rails.
 * `bank` is present only when bank_transfer is ticked and an IBAN is on file.
 */
export interface OfferPayment {
  methods: Array<'online' | 'bank_transfer' | 'on_site'>
  /** CARD can be paid online (the name deployed widgets already read). */
  online_available: boolean
  /** PayPal can be paid online. Absent on an older API => the page as before. */
  paypal_available?: boolean
  /**
   * The booking's own ways to pay, when its products decide them. Null / absent
   * = the operator setting; [] = ask the guest to contact the operator.
   */
  ways_to_pay?: Array<'card' | 'paypal' | 'bank_transfer' | 'on_site'> | null
  /** What a card payment started now would charge (deposit, or the rest). */
  amount_now?: string | null
  bank: {
    iban: string
    bic?: string | null
    account_holder?: string
    reference?: string
  } | null
}

/**
 * landr-b48i5 / landr-1zkp7: one priced line of the booking, same order as
 * `product_lines`. `participants` / `per_person_price` are set ONLY when the
 * line was priced per head AND the per-person figure divides to whole cents;
 * otherwise both are null and the UI shows the line total alone.
 */
export interface OfferLineItem {
  product_id: string
  label: string
  qty: number
  units: number
  line_total: number
  unit_price: number
  /** 'performer' (landr-hzovu.11): paid directly to the pilot / guide, not part of the amount charged online. */
  paid_to: 'operator' | 'hotel' | 'performer'
  /** Performer lines only: bare noun for the payee ("Tandem pilot"). Absent on an older API. */
  payee_label?: string | null
  /** Performer lines only: operator override replacing the standard caveat. */
  payment_note?: string | null
  participants: number | null
  per_person_price: number | null
}

/**
 * landr-8f1sh.1/.4: one position of an applied custom offer (public payload).
 * Money is plain numbers. `label` is the server's seeded text and embeds the
 * REGULAR per-day price ("Name · 2 consecutive days · €90.00/day × 1
 * participant") — OfferPage strips that tail and re-renders the price from
 * the numeric fields (see offerPositions.ts). When `show_savings` is false
 * the API already redacts `original_*` to the offer prices.
 */
export interface OfferPosition {
  label: string
  units: number
  participants: number
  original_unit_price: number
  unit_price: number
  original_total: number
  total: number
  excluded?: boolean
}

/** Overall offer discount; null/absent when the operator hides it. */
export interface OfferDiscount {
  amount: number
  per_day: number
  pct: number
}

/** Adjustments below the positions: free spots and the >N group discount. */
/**
 * landr-bo0wd.7: the tax the operator picked for the offer. `pct` is a
 * percentage number (7 = 7 %); `label` the tax's name ("IVA") or null.
 */
export interface OfferTax {
  pct: number
  label?: string | null
}

export interface OfferAdjustments {
  free_spot_count?: number
  group_threshold?: number | null
  group_discount_pct?: number | null
  group_discount_amount?: number
}

export interface PublicBookingOffer {
  booking_id: string
  customer_semantic_state: string
  cancellation_deadline: string | null
  totals: OfferTotals
  customer: OfferCustomer
  product_lines: OfferProductLine[]
  participants: OfferParticipant[]
  /**
   * The operator's display name, for the browser tab title on /pay. Optional
   * for rolling deploy — absent on an older API leaves the bare title.
   */
  operator_name?: string | null
  /**
   * landr-t63w0: payment rails for /pay. Optional for rolling deploy — absent
   * (older API, or resolve failure) keeps the card-only page.
   */
  payment?: OfferPayment | null
  /**
   * landr-21f4f: the booking's pay-now / rest split and the date the rest is
   * due (ISO), when the operator takes a deposit. Optional for rolling deploy.
   */
  charge_plan?: ChargePlan | null
  balance_due_date?: string | null
  /**
   * landr-821d6.3/.7: the booking's current lifecycle stage, customer-facing
   * wording. Optional for rolling deploy — absent on an older API means no
   * status line renders (today's behaviour).
   */
  stage?: CustomerStageLabel
  /**
   * landr-b48i5 / landr-1zkp7: per-line price breakdown for /pay. Optional
   * for rolling deploy — absent (older API) or empty (booking without a
   * persisted per-line breakdown) keeps today's rendering.
   */
  line_items?: OfferLineItem[] | null
  /**
   * landr-8f1sh.1/.4: custom offer v2. Present only when an offer is applied
   * to the booking; absent/null/empty keeps today's rendering.
   */
  offer_positions?: OfferPosition[] | null
  offer_discount?: OfferDiscount | null
  show_savings?: boolean | null
  offer_adjustments?: OfferAdjustments | null
  /**
   * landr-bo0wd.7: whether the offer's typed prices include tax (false = net
   * entry, the tax is added on top) and the tax the operator picked. Absent on
   * an older API; `offer_tax` is also null for offers saved before the choice
   * was stored — the page then falls back to inferring both from the totals.
   */
  offer_prices_include_tax?: boolean | null
  offer_tax?: OfferTax | null
  /**
   * landr-8f1sh.4: arrival / activity / departure periods, same shape as
   * `BookingSummary.periods`. The public booking payload does not carry them
   * yet — when absent OfferPage derives the same rows from `product_lines`.
   */
  periods?: BookingPeriod[] | null
  /**
   * landr-bo0wd.1/.5: custom offer v3 flow flags. Present only when an offer
   * is applied; absent on an older API (or a booking without an offer) keeps
   * today's single "Accept & Pay" page.
   * - `offer_requires_acceptance` false: the offer was sent as the agreed
   *   booking, so the page has no Accept button.
   * - `offer_accepted_at`: ISO time of the customer's yes (or of the send of
   *   an acceptance-free offer).
   * - `offer_hotel_pending`: the hotel step is ahead or in progress. The API
   *   then sends `payment` with `online_available: false` and no bank
   *   details, and the page offers Accept only.
   */
  offer_requires_acceptance?: boolean | null
  offer_accepted_at?: string | null
  offer_hotel_pending?: boolean | null
  /**
   * landr-xcyh1.3 (landr-api #1053): the hotel declined the sent offer and the
   * operator is updating it. `payment` then has `online_available: false` and
   * no bank details, and the page offers nothing to click.
   */
  offer_hotel_declined?: boolean | null
  /**
   * landr-jsu3n.5/.6 (landr-api #1068): true only when a hotel yes exists. The
   * one signal for the "Hotel confirmed" banner; `offer_hotel_pending` false
   * alone also covers a hotel that was never asked.
   */
  offer_hotel_confirmed?: boolean | null
  /**
   * landr-1l6hl.4 (landr-api #1111): the offer-aware savings block of /pay.
   * `line_items` stay LIST-priced, so the page reads list price →
   * `savings` rows (special price / offer discount / group discount / free
   * spots, or a legacy `price_adjustment`) → `amount_due`. All optional for
   * rolling deploy; absent (older API, or a booking without a persisted
   * price breakdown) keeps today's net/tax/amount-due rendering. The
   * operator's reason for a special price is staff-only and not in here.
   * `price_source`: 'special_price' | 'custom_offer' | 'imported_price' |
   * 'price_override' | null. When it is set, `totals.operator_*` already
   * equal the amount due (re-based onto the offer price).
   */
  savings?: SavingLine[] | null
  savings_total?: string | null
  subtotal_before_savings?: string | null
  amount_due?: string | null
  price_adjustment?: PriceAdjustment | null
  price_source?: string | null
}

/**
 * Response of POST /api/public/bookings/{token}/accept-offer (landr-bo0wd.1).
 * `payment_allowed` false while the hotel step is pending: show the "waiting
 * for the hotel" state, the payment link arrives by email later.
 */
export interface AcceptOfferResponse {
  accepted: boolean
  already_accepted: boolean
  offer_accepted_at: string | null
  advanced: boolean
  stage_code: string | null
  offer_hotel_pending: boolean
  payment_allowed: boolean
  /** landr-xcyh1.3: this yes released the held confirmation + payment link. */
  confirmation_sent?: boolean
  /** landr-xcyh1.3: the hotel declined; the yes is recorded, nothing is released. */
  offer_hotel_declined?: boolean
  /** landr-jsu3n.5: a hotel yes exists. */
  offer_hotel_confirmed?: boolean
}

/**
 * Record the customer's acceptance of the offer (landr-bo0wd.5). Idempotent
 * on the server. 409 detail.error: booking_closed, offer_not_applied,
 * offer_not_sent, offer_changed_since_sent (see `acceptOfferErrorCode`).
 */
export async function acceptOffer(token: string): Promise<AcceptOfferResponse> {
  return http<AcceptOfferResponse>(
    `/api/public/bookings/${encodeURIComponent(token)}/accept-offer`,
    { method: 'POST' },
  )
}

/** The `detail.error` code of a 409 from accept-offer / initiate, else null. */
export function conflictErrorCode(err: unknown): string | null {
  if (!(err instanceof HttpError) || err.status !== 409) return null
  const detail = err.detail as { error?: unknown } | undefined
  return typeof detail?.error === 'string' ? detail.error : null
}

/**
 * Fetch offer details for a booking token (landr-uvfg.4b).
 * Backed by GET /api/public/bookings/{token} — the same token minted by
 * POST /api/staff/…/send-offer. No mock fallback: this surface is only
 * reached from the custom-offer email link.
 */
export async function getBookingByToken(
  token: string,
): Promise<PublicBookingOffer> {
  return http<PublicBookingOffer>(
    `/api/public/bookings/${encodeURIComponent(token)}`,
  )
}

/**
 * landr-kcxx5.4: the forms a customer still owes for this booking (READ ONLY,
 * so an email-link prefetcher GETting /details/{token} is harmless). 401 bad
 * token, 404 unknown booking, 429 rate limited. No mock fallback.
 */
export async function getBookingDetails(
  token: string,
): Promise<CustomerDetails> {
  const details = await http<CustomerDetails>(
    `/api/public/bookings/${encodeURIComponent(token)}/details`,
  )
  // landr-rqzoa.1: an API deployed before the rename names each product's list `modules`.
  return {
    ...details,
    forms: (details.forms ?? []).map((f) => ({ ...f, steps: f.steps ?? f.modules ?? [] })),
  }
}

/**
 * Save the customer's answers (landr-kcxx5.4). Called ONLY from the Submit
 * click, never on mount. 422 `form_responses_invalid` (see
 * `detailsFieldErrors`), 409 `customer_details_already_complete` /
 * `booking_closed` (see `conflictErrorCode`).
 */
export async function putBookingDetails(
  token: string,
  body: CustomerDetailsPutBody,
): Promise<{ completed: boolean }> {
  return http<{ completed: boolean }>(
    `/api/public/bookings/${encodeURIComponent(token)}/details`,
    { method: 'PUT', body: JSON.stringify(body) },
  )
}

/** True for accept-offer's 422 "the customer still owes their details". */
export function isCustomerDetailsRequired(err: unknown): boolean {
  if (!(err instanceof HttpError) || err.status !== 422) return false
  const detail = err.detail as { error?: unknown } | undefined
  return detail?.error === 'customer_details_required'
}

/** The per-field errors of the PUT's 422 `form_responses_invalid`, else null. */
export function detailsFieldErrors(err: unknown): DetailsFieldError[] | null {
  if (!(err instanceof HttpError) || err.status !== 422) return null
  const detail = err.detail as { error?: unknown; errors?: unknown } | undefined
  if (detail?.error !== 'form_responses_invalid') return null
  return Array.isArray(detail.errors) ? (detail.errors as DetailsFieldError[]) : []
}

/**
 * Request body for POST /api/public/payments/initiate.
 */
export type PaymentWay = 'card' | 'paypal'

export interface InitiatePaymentRequest {
  booking_token: string
  /** Left out = card, or PayPal when the operator takes no card. */
  way?: PaymentWay
  return_url: string
  cancel_url: string
}

/**
 * Response from POST /api/public/payments/initiate, as CONSUMED by the
 * widget — `amount` is a real number here. See InitiatePaymentWireResponse
 * below for what actually arrives on the wire; `initiatePayment()` coerces
 * between the two so no caller (OfferPage) has to think about the string
 * vs. number distinction.
 */
export interface InitiatePaymentResponse {
  checkout_url: string
  payment_id: string | null
  stripe_payment_intent_id: string | null
  /**
   * landr-k9pji.5 (API, landr-k9pji.4 PR #848): the amount THIS checkout
   * session actually charges — the operator's deposit_percent share of
   * `totals.balance_due` when a deposit is configured, else equal to
   * balance_due (full amount). OfferPage compares this against
   * `totals.balance_due` to decide whether to render a "Deposit (N %)"
   * line (N computed client-side as `amount / balance_due`). Optional so
   * the widget tolerates an older API deploy; absent means "no deposit
   * info available" — OfferPage falls back to today's (no deposit line)
   * behaviour.
   */
  amount?: number
  /**
   * landr-5h28p.3: the deposit's plan from the same response: the rest after
   * this payment, which rule moved the amount, the currency and the date the
   * rest is due when it is collected before arrival. Absent on an older API.
   */
  rest_amount?: string | null
  adjusted?: 'none' | 'minimum' | 'rounding' | 'both' | null
  currency?: string | null
  balance_due_date?: string | null
  /** What the booking owed when this checkout was started. */
  balance_due?: number
}

/**
 * landr-k9pji.15 review fix — the RAW wire shape of POST
 * /api/public/payments/initiate, sourced from the GENERATED contract
 * instead of hand-guessed. Before this, `InitiatePaymentWireResponse` was a
 * hand-written interface the widget had to guess from reading landr-api's
 * router source — exactly the class of drift landr-k9pji.4's review
 * flagged. The endpoint now has its own Pydantic response model
 * (`InitiatePaymentOut`, landr-api `app/routers/public_payments.py`), so
 * `openapi.json` types it precisely and this widget's `api.gen.ts` (`npm run
 * gen:api-types`) picks it up automatically on the next regen — no more
 * hand-maintained guess to drift. Money fields (`amount`, `balance_due`)
 * stay JSON STRINGS on the wire (FastAPI's default `Decimal` encoder,
 * unchanged from before this model existed) — `initiatePayment()` below
 * still does the one string→number coercion so every other caller keeps
 * working with a real number.
 */
type InitiatePaymentWireResponse = components['schemas']['InitiatePaymentOut']

/**
 * Kick off a Stripe Checkout session for the offer (landr-uvfg.4b).
 * Backed by the existing POST /api/public/payments/initiate.
 * On success, the caller should redirect to `checkout_url`.
 * No mock fallback: the offer link is email-deep-link only.
 */
export async function initiatePayment(
  body: InitiatePaymentRequest,
): Promise<InitiatePaymentResponse> {
  const raw = await http<InitiatePaymentWireResponse>(
    '/api/public/payments/initiate',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  )
  // landr-k9pji.5 review fix — the one place the string→number coercion
  // happens, so every other file keeps working with a real number. A
  // non-numeric/absent value coerces to `undefined` (never NaN) so
  // OfferPage's `resp.amount != null` deposit check stays false-safe.
  const amount = raw.amount != null ? Number(raw.amount) : undefined
  const balanceDue = raw.balance_due != null ? Number(raw.balance_due) : undefined
  return {
    checkout_url: raw.checkout_url,
    payment_id: raw.payment_id,
    stripe_payment_intent_id: raw.stripe_payment_intent_id,
    amount: amount != null && Number.isFinite(amount) ? amount : undefined,
    rest_amount: raw.rest_amount ?? null,
    adjusted: (raw.adjusted as InitiatePaymentResponse['adjusted']) ?? null,
    currency: raw.currency ?? null,
    balance_due_date: raw.balance_due_date ?? null,
    balance_due: balanceDue != null && Number.isFinite(balanceDue) ? balanceDue : undefined,
  }
}

/** What became of one PayPal payment (amounts are decimal strings). */
export type CapturePaymentResponse = components['schemas']['CapturePaymentOut']

/**
 * The guest is back from PayPal: take the money they agreed to and say where
 * the payment is. Safe to repeat. POST /api/public/payments/paypal/capture.
 * Without `paymentId` the API takes the booking's newest PayPal payment (the
 * on-site link has to name it).
 */
export async function capturePayPalPayment(
  token: string,
  paymentId?: string,
): Promise<CapturePaymentResponse> {
  return http<CapturePaymentResponse>('/api/public/payments/paypal/capture', {
    method: 'POST',
    body: JSON.stringify({ booking_token: token, ...(paymentId ? { payment_id: paymentId } : {}) }),
  })
}

/** The page behind the on-site QR code. */
export type OnSitePaymentPage = components['schemas']['OnSitePaymentPageOut']

/**
 * GET /api/public/payments/on-site/{token}: the only read the on-site token
 * allows. `cardSession` comes from the address Stripe sends the guest back to.
 */
export async function getOnSitePaymentPage(
  token: string,
  cardSession?: string | null,
): Promise<OnSitePaymentPage> {
  const query = cardSession ? `?card_session=${encodeURIComponent(cardSession)}` : ''
  return http<OnSitePaymentPage>(
    `/api/public/payments/on-site/${encodeURIComponent(token)}${query}`,
  )
}

/** The `detail.error` code of any failed call (403, 409, 503, ...), else null. */
export function paymentErrorCode(err: unknown): string | null {
  if (!(err instanceof HttpError)) return null
  const detail = err.detail as { error?: unknown } | undefined
  return typeof detail?.error === 'string' ? detail.error : null
}

/**
 * Request body for POST /api/public/subscriptions/checkout (landr-1kk.5).
 *
 * Kept structurally in step with the generated
 * `components['schemas']['SubscriptionCheckoutIn']`, asserted at COMPILE time by
 * `src/api/subscriptionCheckoutTypes.contract.test.ts` (the house pattern —
 * see approvalReplyTypes.contract.test.ts), so a landr-api change to the
 * endpoint breaks `npm run typecheck` rather than failing at runtime.
 * Hand-written (rather than
 * aliasing the generated type) for the same reason every other request type in
 * this file is: openapi-typescript marks a field optional whenever the Pydantic
 * model gives it a default, which would push `?? ''` into every call site.
 */
export interface SubscriptionCheckoutRequest {
  widget_token: string
  product_id: string
  email: string
  first_name?: string | null
  last_name?: string | null
  return_url: string
  cancel_url: string
}

/**
 * Response from POST /api/public/subscriptions/checkout.
 *
 * The endpoint's response_model is an open `dict`, so the generated schema is
 * only `{ [k: string]: unknown }` — these are the two keys landr-api
 * documents and returns (`app/routers/public_subscriptions.py`).
 * `checkout_session_id` is returned for landr-1kk.5's post-redirect poll, which
 * is out of scope here; keep it typed so adopting it later is additive.
 */
export interface SubscriptionCheckoutResponse {
  checkout_url: string
  checkout_session_id: string
}

/**
 * Kick off a Stripe Checkout session for an operator's MEMBERSHIP product
 * (product_kind='subscription') — landr-1kk.5.
 *
 * Mirrors `initiatePayment` deliberately: same `http()` transport, same
 * caller-redirects-to-`checkout_url` contract. The API side also reuses the
 * same open-redirect allowlist (`validate_redirect_url`), so `return_url` /
 * `cancel_url` must be on the operator's configured origins or the call 400s.
 *
 * No mock fallback: this hits a third party's live Stripe account, so a
 * fabricated success would be actively misleading in mock mode.
 */
export async function initiateSubscriptionCheckout(
  body: SubscriptionCheckoutRequest,
): Promise<SubscriptionCheckoutResponse> {
  return http<SubscriptionCheckoutResponse>(
    '/api/public/subscriptions/checkout',
    { method: 'POST', body: JSON.stringify(body) },
  )
}

// ─── Hotel room-request reply loop (landr-em0r.9) ────────────────────────────

/**
 * Fetch the read-only context for a hotel reply link (landr-em0r.9).
 * Backed by `GET /api/public/approval-requests/{token}` — this call is
 * REQUIRED to be side-effect-free on the API side (SECURITY DEFINER RPC,
 * STABLE): it mints nothing and records nothing. This is the ONLY call
 * ApprovalReplyPage makes on mount — email pre-fetchers (Outlook Safe
 * Links, Gmail) GET every link in an email, and a GET here must be
 * indistinguishable from "nobody ever opened this" (epic section 4, layer
 * 2). The `confirm_nonce` in the response is required by
 * submitApprovalReply below and exists nowhere else a scanner could guess
 * or replay it from (layer 3).
 *
 * No mock fallback — copy of the cancelBooking rationale (below): this
 * surface is only reached by following an email link and never lands in
 * the demo/mocks flow. If VITE_USE_MOCKS=1 we still hit the real API —
 * there is no useful mock for "resolve a token that doesn't exist in mocks".
 */
export async function getApprovalRequest(
  token: string,
): Promise<ApprovalRequestContext> {
  return http<ApprovalRequestContext>(
    `/api/public/approval-requests/${encodeURIComponent(token)}`,
  )
}

/**
 * Submit (or correct) the hotel's answer (landr-em0r.9). Backed by
 * `POST /api/public/approval-requests/{token}/response`. Called EXACTLY
 * once per human click of the confirm button — never from an effect, never
 * on mount (see getApprovalRequest above). `confirm_nonce` must come from
 * the most recent getApprovalRequest response; the API replies 422
 * `invalid_confirm_nonce` when it's stale (ApprovalReplyPage silently
 * re-GETs and retries once — a receptionist leaving the page open >15 min
 * is the common case, epic section 7) or `comment_required_for_changes`
 * when a `confirmed_with_changes` decision arrives without one (the widget
 * also disables the button client-side for this, belt and braces).
 *
 * No mock fallback — same reasoning as cancelBooking: this surface is only
 * reached by following an email link and never lands in the demo/mocks flow.
 */
export async function submitApprovalReply(
  token: string,
  body: ApprovalReplyRequestBody,
): Promise<ApprovalReplyResult> {
  return http<ApprovalReplyResult>(
    `/api/public/approval-requests/${encodeURIComponent(token)}/response`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  )
}
