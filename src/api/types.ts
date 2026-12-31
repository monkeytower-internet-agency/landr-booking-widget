/**
 * Wire types — keep aligned with FastAPI `app/routers/public_bookings.py`
 * and the DB RPCs in `supabase/migrations/20260512190528_public_rpcs.sql`
 * (last refactored by `20260519210000_product_kinds_refactor.sql`, landr-glx).
 */

import type { Enums } from '@/types/database.gen'
import type { components } from '@/types/api.gen'
import type { FormResponseEntry } from '@/api/flowTypes'

/**
 * What the operator sells. Drives the booking flow shape and the dashboard
 * ProductForm. Mirrors public.product_kind. For everything that is not a
 * 'service' or 'hotel_room' the widget renders a "sold in Shop — coming
 * soon" stub. hotel_room products are not exposed in the main catalogue
 * — they're listed only inside the AccommodationStep after the customer
 * picked a service product with hotel_offering != 'none' (landr-vyaz).
 *
 * landr-52ik.5 — native Postgres enum; derived from the generated schema
 * (database.gen.ts, a compile-time-only anchor — this widget never talks to
 * Supabase directly) instead of hand-declared, so drift between the DB enum
 * and this wire type is caught by tsc.
 */
/** One child age band of an occupancy_pricing rule (ages inclusive, 0-17). */
export interface OccupancyChildBand {
  min_age: number
  max_age: number
  /** Decimal string, e.g. "12.00". 0 = free. */
  per_night: string
}

/**
 * landr-hfvyc.1 public payload: base price covers `included_adults` per unit;
 * each extra adult and each child (by age band) adds a per-night charge.
 */
export interface OccupancyPricing {
  included_adults: number
  /** Decimal string, e.g. "25.00". */
  extra_adult_per_night: string
  child_bands: OccupancyChildBand[]
}

export type ProductKind = Enums<'product_kind'> | 'stay'

/**
 * A standalone stay's booking rules (`Product.stay`, present only when
 * product_kind = 'stay'): min / max nights, the one-off cleaning fee in
 * cents, check-in / check-out ("HH:MM", operator-local) and how many guests
 * one unit sleeps. The nightly rate is the product's `price_from`.
 *
 * `'stay'` is added to ProductKind by hand until database.gen.ts is
 * regenerated against a schema that carries the new enum value.
 */
export type StayConfig = components['schemas']['StayConfig']
/** The stay half of an estimate (window, nights, cleaning fee, broken rules). */
export type StayEstimate = components['schemas']['StayEstimate']
/** What an add-on's price multiplies by. */
export type AddonPriceUnit = 'booking' | 'night' | 'stay' | 'guest' | 'guest_night'

/**
 * How a service product offers hotel accommodation alongside the booking
 * (landr-nzak). 'none' = no accommodation step; 'optional' = step shown
 * with a Yes/No toggle; 'mandatory' = step shown and at least one room
 * required. Only meaningful when product_kind = 'service'; a DB CHECK
 * forces 'none' for all other kinds.
 */
export type HotelOffering = 'none' | 'optional' | 'mandatory'

/**
 * Only meaningful when product_kind = 'service'. Mirrors
 * public.service_time_shape. The widget branches on this to pick the right
 * picker component:
 *   - 'time_slot'    → AvailabilityPicker
 *   - 'days_range'   → MultiDayPicker (pass is_contiguous prop)
 *   - 'fixed_window' → FixedDateWindowPicker
 *   - 'single_date'  → SingleDatePicker
 */
export type ServiceTimeShape =
  | 'single_date'
  | 'days_range'
  | 'fixed_window'
  | 'time_slot'

/** One bookable fixed-window course of an alternative product. */
export interface AlternativeWindow {
  id: string
  start_date: string
  end_date: string
  available_seats: number
  label?: string | null
}

/**
 * One linked alternative of a product, from
 * `GET /api/public/products/{id}/alternatives`. Day-shaped alternatives carry
 * `available_dates` (ISO days with enough seats for the requested party);
 * `fixed_window` ones carry `windows`. The other field is null.
 */
/**
 * landr-f210e.5: one cross-sell hint from
 * GET /api/public/operators/{token}/products/{product_id}/suggestions.
 * A light read: no stock is checked until the guest taps the card.
 */
export interface ProductHint {
  product_id: string
  slug?: string | null
  name: string
  name_localized?: Record<string, string> | null
  product_kind?: ProductKind | null
  thumb_url?: string | null
  /** Number or decimal string. */
  price_from?: number | string | null
  currency?: string | null
  /** 'product' = linked to this product; 'every_product' = an every-booking suggestion. */
  source: string
}

export interface ProductAlternative {
  product_id: string
  slug: string
  name: string
  name_localized?: Record<string, unknown> | null
  service_time_shape: ServiceTimeShape
  thumb_url?: string | null
  /** Decimal string, e.g. "89.00". */
  price_from?: string | null
  currency?: string | null
  available_dates?: string[] | null
  windows?: AlternativeWindow[] | null
  /** Stay alternatives only; when the API sends them the row shows a max-guests chip. */
  product_kind?: ProductKind | null
  capacity_per_unit?: number | null
  max_party_size?: number | null
}

/**
 * landr-08ckd: a stay of a LINKED account (another Landr account of the same
 * hosts) the stay picker suggests when the guest's nights are taken here.
 * Public facts only; the guest continues on that account's own widget.
 */
export interface LinkedAlternative {
  product_id: string
  slug: string
  name: string
  name_localized?: Record<string, unknown> | null
  thumb_url?: string | null
  /** Decimal string, e.g. "89.00". */
  price_from?: string | null
  currency?: string | null
  product_kind: string
  capacity_per_unit?: number | null
  max_party_size?: number | null
  min_nights: number
  max_nights?: number | null
  /** Second tier: shown only when no first-tier suggestion fits the range. */
  fallback: boolean
  /** The target account's own widget token. */
  widget_token: string
  /** ISO nights in the requested window the target can still sell. */
  free_nights: string[]
}

export interface FixedDateWindow {
  id: string
  /** landr-my6fc.9: optional operator-given course name (e.g. "Bus 1"). */
  label?: string | null
  start_date: string
  end_date: string
  capacity: number
  capacity_reserved: number
  /**
   * landr-t869m.4/.5: server-computed lead-time flags on
   * `public_get_product_fixed_date_windows`, mirroring
   * `AvailabilitySlot.activity_bookable`/`accommodation_bookable` above —
   * same FAIL-OPEN contract, same tri-state accommodation semantics.
   * Windows are NEVER filtered out server-side; the widget combines these
   * two flags per `isDayBookable()` in bookability.ts (do not re-derive the
   * rule here).
   */
  activity_bookable?: boolean
  accommodation_bookable?: boolean | null
  /**
   * The operator closed this date by hand. Optional: absent = false. The seats
   * then read as taken (see closedWindowsAsFull in client.ts) and the picker
   * shows "Fully booked" without the waiting-list link.
   */
  booking_closed?: boolean
}

/**
 * One rendition pair for a product image (landr-d8rg, epic contract D).
 * thumb_url is a public URL to the WebP thumbnail (≤800 px wide, ≤250 KB);
 * hero_url is the full-width hero rendition (≤1600 px, ≤250 KB). Both
 * stored in the 'product-images' bucket under
 * {operator_id}/products/{product_id}/{uuid}-{thumb|hero}.webp.
 * alt is operator-supplied alt text; null means use the product name.
 */
export interface ProductImage {
  thumb_url: string
  hero_url: string
  alt: string | null
}

/**
 * Product group (category) returned by
 * GET /api/public/operators/{token}/product-groups (landr-d8rg, epic contract E).
 * Active + non-deleted only. product_count is the count of bookable products
 * in the group subtree (including children via parent_id). image_url is the
 * public URL of the group's cover image (null when none has been uploaded).
 * Localized fields follow the same localized-jsonb convention as Product.
 *
 * landr-y3oj.3 codegen note: NOT sourced from the generated
 * `components['schemas']['OperatorProductGroup']` (src/types/api.gen.ts).
 * Field names line up 1:1, but openapi-typescript widens the two
 * `_localized` jsonb columns to `Record<string, unknown>` (no value-type
 * info survives the jsonb round-trip) and marks image_url/parent_id/etc.
 * optional purely because the Pydantic fields carry defaults — even
 * though `OperatorProductGroup` has no `extra=allow` and always
 * serializes every field. Kept hand-written for the stricter
 * `Record<string, string>` + required-field guarantees; adopting the
 * generated type as-is would force casts at every call site for no
 * behavioural gain. Codegen gap, not a widget bug.
 */
export interface ProductGroup {
  id: string
  slug: string
  name: string
  name_localized: Record<string, string> | null
  description: string | null
  description_localized: Record<string, string> | null
  image_url: string | null
  sort_order: number
  parent_id: string | null
  product_count: number
  /**
   * landr-872c: server-computed count of currently-bookable products in the
   * group's descendant subtree — same subtree as product_count, narrowed to
   * the SAME bookability predicate Product.bookable already reports (see
   * public_get_operator_product_groups). Always <= product_count. Governs
   * PER-CATEGORY visibility: product_count > 0 && bookable_count === 0 means
   * the category is FULLY SOLD OUT and must render as a disabled/"Fully
   * booked" tile+section rather than being hidden — see
   * isCategoryFullySoldOut() in bookability.ts and the contract table in
   * ExpandedCatalog.tsx.
   *
   * OPTIONAL for back-compat with an API that predates the field. FAIL OPEN
   * like Product.bookable/isBookable(): an ABSENT bookable_count must never
   * be treated as "fully sold out" — isCategoryFullySoldOut() only fires on
   * an explicit 0, so an older API can never accidentally grey out a whole
   * catalogue.
   */
  bookable_count?: number
}

/**
 * landr-y3oj.3 codegen note: NOT sourced from the generated
 * `components['schemas']['OperatorProduct']` (src/types/api.gen.ts, from
 * `GET /operators/{token}/products` in app/routers/public_operators.py).
 * `OperatorProduct` is deliberately declared with only 6 fields
 * (product_id/slug/name/images/thumb_url/price_from) plus
 * `model_config = {"extra": "allow"}` so the router's RPC-passthrough
 * columns don't force a response-model bump on every migration — the
 * *actual* wire payload carries all the fields below (product_kind,
 * service_time_shape, hotel_offering, …), but the OpenAPI schema doesn't
 * declare them. Adopting `OperatorProduct` here would silently drop
 * ~25 fields' worth of type coverage. Codegen gap (by design on the API
 * side), not something to paper over.
 */
export interface Product {
  product_id: string
  /** This product's own ways to pay; null / absent = the operator setting. */
  payment_methods?: components['schemas']['OperatorProduct']['payment_methods']
  slug: string
  name: string
  name_localized: Record<string, string> | null
  short_description: string | null
  short_description_localized: Record<string, string> | null
  description: string | null
  /** Per-locale long description; absent on older APIs (landr-5wwuq.2). */
  description_localized?: Record<string, string> | null
  /**
   * What the operator sells (landr-glx). The booking flow renders a shop-stub
   * for any kind other than 'service'.
   */
  product_kind: ProductKind
  /**
   * Only set when product_kind = 'service'; null for non-service kinds.
   * DB CHECK: (product_kind='service') = (service_time_shape IS NOT NULL).
   */
  service_time_shape: ServiceTimeShape | null
  /**
   * Only meaningful when service_time_shape = 'days_range'. When true the
   * picker enforces consecutive-day selection (whole-week semantics).
   */
  is_contiguous: boolean
  duration_minutes: number | null
  fixed_start_date: string | null
  fixed_end_date: string | null
  product_group_id: string | null
  group_slug: string | null
  group_name: string | null
  sort_order: number
  sport_subcategory_codes: string[]
  location_ids: string[]
  /** Backend field: products.needs_pickup. Included once landr-e10.8 lands. */
  needs_pickup?: boolean
  /**
   * landr-zy2wm.2: max total participants (booker included) per booking.
   * Absent / null = no product cap (the widget falls back to 6
   * participants). Any set value is honoured as-is, including values above 6
   * (landr-rmcsu.5 lifted the old min(6, …) clamp); it is also the dates
   * step's "How many of you?" maximum. 1 = booker only, no
   * additional-participants UI.
   */
  max_party_size?: number | null
  /** Standalone stay rules — present only on a product_kind = 'stay' row. */
  stay?: StayConfig | null
  /**
   * landr-zy2wm.2: WIDGET-DERIVED, not on the wire. Set by listProducts when
   * the operator has exactly one pickup location: the flow plan then drops
   * the pickup step (needs_pickup stays as sent) and this carries the
   * auto-selected location id into the review/submit step.
   */
  auto_pickup_location_id?: string | null
  /**
   * Whether/how this product offers hotel accommodation (landr-vyaz).
   * Service products with 'optional' or 'mandatory' trigger the
   * AccommodationStep after pick-selection. Defaults to 'none' for
   * backwards compatibility with operators that have not adopted the
   * hotel-rooms feature yet.
   */
  hotel_offering?: HotelOffering
  /**
   * landr-xtkae.1/.2: the product's live fixed daily start times, "HH:MM"
   * ascending, or null/absent when the operator confirms the time themselves.
   * NON-NULL means the widget shows the day-then-time picker
   * (AvailabilityPicker) whatever `service_time_shape` is — route on this,
   * not on the shape. Optional only for the rolling-deploy window.
   */
  daily_start_times?: string[] | null
  /**
   * For product_kind='hotel_room' only: the locations.id row representing
   * the hotel that owns this room. Always non-null on hotel_room rows
   * (DB CHECK products_hotel_room_requires_hotel_location). Null on all
   * other kinds. The widget groups rooms by this id inside the
   * AccommodationStep.
   */
  hotel_location_id?: string | null
  /**
   * Display per-unit price extracted from the first active per_day_base
   * pricing rule on the product's default scheme (landr-vyaz). The widget
   * uses this for the per-night room price chip — the canonical total
   * is always computed server-side by the pricing engine at submit.
   * Null when the scheme uses tier/fixed pricing without a per-day base.
   */
  price_per_unit?: number | null
  /** ISO-4217 currency from the product's pricing scheme. */
  currency?: string | null
  /**
   * Capacity per booked unit of this product (landr-fi68). Meaningful
   * for kind='hotel_room' (max sleepers per room); NULL elsewhere by
   * convention. The widget AccommodationStep cross-references
   * sum(qty × capacity_per_unit) against participantCount to surface
   * an overbook warning (landr-qpab). NULL is treated as 1 by callers
   * — the lenient default until landr-knm0 backfills the seeds.
   */
  capacity_per_unit?: number | null
  /**
   * landr-hfvyc.1: guest-based stay pricing from the product's active scheme.
   * null / absent = the stay is priced per unit, guest mix is irrelevant.
   */
  occupancy_pricing?: OccupancyPricing | null
  /**
   * landr-7zc5.3: publish state. true = published (live), false = draft.
   * The live products RPC only returns rows where is_publicly_listed=true;
   * the preview path also returns false rows. Used by ProductList to render
   * the "Draft — preview" badge when the operator is reviewing unpublished
   * products. Absent on legacy API responses — treated as published.
   */
  is_publicly_listed?: boolean
  /**
   * landr-5mvw: structural flag. When true, breakfast is bundled into the
   * room rate and the breakfast add-on MUST NOT be offered as a separate
   * line item in the AccommodationStep. Replaces the name-heuristic
   * isPremiumIncludesBreakfast. Defaults to false for backwards
   * compatibility with API responses that predate this field.
   */
  includes_breakfast?: boolean
  /**
   * landr-7jgo: server-computed bookability. true = the product has at
   * least one FUTURE date a customer could pick with capacity remaining
   * (an open product_availability row OR a non-full fixed-date window);
   * false = sold out / no upcoming dates. The catalogue overview hides
   * non-bookable products by default; a deep-linked single product that
   * is non-bookable renders a "Fully booked" state (no picker, no CTA).
   *
   * Optional for back-compat with API responses that predate the flag —
   * `isBookable()` treats an ABSENT flag as bookable (fail-open) so an
   * older API never accidentally hides a whole catalogue. Non-service
   * (shop) kinds are always reported bookable by the API.
   */
  bookable?: boolean
  /** landr-f987a.10: hours an invitee's seat is held (0 = off). Optional only for older API deploys: absent = on. */
  invite_hold_hours?: components['schemas']['OperatorProduct']['invite_hold_hours']
  /**
   * landr-d8rg, epic contract D: public URL of the product's primary
   * thumbnail image (first entry of images[] sorted by sort_order).
   * null when the operator has not yet uploaded any imagery. The widget
   * uses this as the cheap preview source for catalogue cards; hero_url
   * is used on the product detail page.
   *
   * OPTIONAL (rolling deploy): the API ships these fields in
   * landr-d8rg.1; until that lands on the dev/prod API, product payloads
   * arrive WITHOUT them. Consumers must treat undefined as null/empty.
   * This also keeps the dozens of existing Product test factories valid
   * (CI type-checks test files via `tsc -b` — see PR #79 red run).
   */
  thumb_url?: string | null
  /**
   * landr-d8rg, epic contract D: sorted list of WebP rendition pairs
   * for this product (max 4, by sort_order ASC). Empty array when no
   * images have been uploaded. Used by the product detail gallery.
   * Optional during rolling deploy (see thumb_url note).
   */
  images?: ProductImage[]
  /**
   * landr-d8rg, epic contract D: cheapest derivable single-day/base rate
   * as a decimal string ("€" not included, e.g. "59.00"). Computed
   * server-side from the product's active pricing scheme (cheapest
   * per_day_base or fixed_total rule). null when the rate cannot be
   * derived (e.g. tier-only schemes with no base rate, or hotel_room
   * kinds where the rate varies by occupancy). The widget renders
   * "from €{price_from}" on catalogue cards; the field is hidden when
   * null. Optional during rolling deploy (see thumb_url note).
   */
  price_from?: string | null
  /**
   * landr-bwm91.3: the BASE rate (price_from before discounts counted) —
   * the first item of the product page's price notes. Optional: absent on
   * an older API, where the base item is simply omitted.
   */
  price_base?: string | null
  /**
   * landr-bwm91.4: the visible price adjustments of the default price list
   * (surcharges first, then discounts; hidden surcharges never appear).
   * Optional/empty = nothing to show. Labels are rendered client-side from
   * the structured fields so they follow the customer's locale.
   */
  price_notes?: components['schemas']['PriceNote'][]
  /**
   * landr-4a5j: the soonest upcoming product_fixed_date_windows row for
   * this product (start_date >= today, still bookable — active, not
   * soft-deleted, not full), as ISO date strings ("YYYY-MM-DD"). Both
   * null when the product has no such window (not a fixed-window product,
   * or every window is past/full/cancelled). Lets the expanded-catalog
   * first step render a short date teaser (e.g. "12.–19.09.") without an
   * N+1 getFixedDateWindows call per product. Optional for rolling deploy
   * — absent API responses treated as null.
   */
  next_window_start?: string | null
  next_window_end?: string | null
  /**
   * landr-821d6.1/.7: the operator-named product category this product
   * belongs to (replaces the raw product_kind as the customer-facing
   * "type" label — an operator can rename e.g. hotel_room to "Cabin").
   * category_name is always non-null server-side (every product has a
   * category, NOT NULL since .1's backfill); optional here only for
   * rolling deploy — absent API responses fall back to the built-in
   * humanised kind (see productFacts.ts).
   */
  category_id?: string
  category_name?: string
  category_name_localized?: Record<string, string> | null
  /**
   * landr-p68d2 (epic decision D1, API field landed in landr-p68d2.1): the
   * ISO 639-1 guide languages OFFERED FOR THIS PRODUCT — replaces the old
   * operator-level `OperatorSettings.offered_languages` as the source the
   * language-assignment board (and the mirrored `language` custom-form
   * field) draws from. When the set is restricted, every party member on a
   * booking of this product must be assigned to one of these
   * (landr-r6e5x.4's board, narrowed here to be per-product instead of
   * per-operator).
   *
   * TRI-STATE (landr-pv2r1 E1):
   *   - `[]` — service product offered in ANY language. Valid, not junk:
   *     never normalise it to the default set. The API treats participant
   *     languages as optional (E2), the widget skips the language step (E3)
   *     and shows no languages chip/fact (E4).
   *   - >=1 lower-case 2-letter codes — service product restricted to that
   *     set; the step runs and every member is assigned.
   *   - null — every non-service kind (hotel rooms, add-ons, subscriptions
   *     never collect a guide language). Optional here only for the rolling-deploy
   * window — a widget build ahead of the API, or pointed at a tier that
   * predates landr-p68d2.1, sees the field absent and falls back straight
   * to the platform default (see App.tsx's offeredLanguagesForProduct and
   * normaliseOfferedLanguages in participantLanguages.ts). NOT a
   * three-tier fallback through `OperatorSettings.offered_languages` —
   * landr-p68d2.1 confirmed `public_get_operator_settings` already strips
   * that field from the response (D5), so it is never present to fall
   * back to on a current API; see that field's own doc.
   *
   * landr-p68d2.1 also confirmed the submit-side language rule ignores
   * add-on service lines (is_addon_only / offered add-on products) — safe
   * to key this purely off the single main service product a booking ever
   * carries (D4), never an add-on.
   *
   * UNLIKE every other field on `Product`, this one IS explicitly declared
   * on the generated `components['schemas']['OperatorProduct']` (landr-api
   * added it as a real Pydantic field, not the extra=allow passthrough
   * every other Product field relies on — see that interface's own
   * codegen-gap note above). Sourced from the generated type instead of
   * hand-rolled, so a future shape change there is caught by tsc rather
   * than silently drifting.
   */
  guide_languages?: components['schemas']['OperatorProduct']['guide_languages']
  /**
   * landr-qwamg: the extra the guide charges for a language, keyed by ISO code
   * (only codes in `guide_languages`), in the product's currency. Absent or `{}`
   * = no surcharges (an older API never sends it).
   */
  guide_language_surcharges?: Record<string, GuideLanguageSurcharge>
  /**
   * landr-hdk4y.2: the second-guiding-language question (landr-hdk4y.1). Served
   * by the public products endpoint ONLY for an operator with the feature; every
   * other product reads `off` (or absent on an older API), so no widget UI for it
   * ever appears. See secondLanguage.ts for the rule these three feed.
   */
  second_language_mode?: 'off' | 'not_preferred' | 'always'
  /** The product's preferred guiding languages (a subset of `guide_languages`; [] = none). */
  preferred_guide_languages?: string[]
  /** Which languages are offered as second language: all the cart's, or the preferred ones only. */
  second_language_options?: 'all' | 'preferred'
  /**
   * landr-t869m.1: preparation-window DURATION in minutes (not days — a
   * tandem flight may need 30 minutes, a multi-day trip 7 days). 0 = no
   * configured lead time. The widget never re-derives the gating rule from
   * this — it exists here only so `deriveStayWindow`'s check-in offset
   * sibling fields below have somewhere to live and so the "hotel too late"
   * copy can quote a check-in date computed from
   * `accommodation_checkin_offset_days`. Day-level gating is read off
   * `AvailabilitySlot.activity_bookable`/`accommodation_bookable` instead
   * (server-computed, never re-derived client-side). Optional for
   * rolling-deploy / mock back-compat — absent means "not evaluated",
   * never "zero".
   */
  lead_time_minutes?: number
  /**
   * landr-t869m.1: how many days BEFORE the first selected activity day the
   * hotel stay starts. Default (when absent) is 1 — today's hardcoded
   * `deriveStayWindow` behaviour (check-in = first day − 1) — so a product
   * that hasn't been configured for this behaves byte-identically. 0 is the
   * kayak case: the trip starts in the afternoon, so the customer can
   * arrive the same day.
   */
  accommodation_checkin_offset_days?: number
  /**
   * landr-t869m.1: lead time (minutes) for the STAY itself, measured
   * against the derived check-in day (`activity day − accommodation_checkin_offset_days`).
   * Not used by the widget directly (the per-day `accommodation_bookable`
   * flag already reflects it) — kept here for completeness with the API
   * contract and so the "required check-in date" shown in the optional-hotel
   * copy can be derived client-side the same way the server derives it.
   */
  accommodation_lead_time_minutes?: number
  /**
   * landr-h0opd.1/.3: the operator switched on "customers may share their
   * booking reference to be grouped together" for this product. The
   * confirmation screen shows the share hint only when the booked product
   * has it true. Optional for the rolling-deploy window — absent (an older
   * API) is treated as false.
   */
  share_reference_enabled?: boolean | null
  /**
   * Registration with organizer verification: the customer
   * uploads a licence + insurance proof and signs a waiver; the booking waits
   * "pending" until the organizer confirms. Optional for the rolling-deploy
   * window — absent (an older API) is treated as false.
   */
  requires_verification?: boolean | null
  /** Max seats per day (null / absent = no cap). The calendar already shows a full day via available_seats. */
  daily_cap?: number | null
  /** The waiver the customer signs, keyed by language (de / en). */
  waiver_text_localized?: Record<string, string> | null
  /**
   * A recurring weekly event window (e.g. Thursday to Sunday) and its next
   * occurrences, rolled forward by the server. The calendar already offers only
   * those days (they are the only open ones); this is for labels and the demo.
   * Absent / null = no window. ISO weekdays 1..7.
   */
  event_window?: EventWindow | null
}

export interface EventWindow {
  start_weekday: number
  end_weekday: number
  cutoff_hours: number | null
  horizon_n: number
  occurrences: { start_date: string; end_date: string }[]
}

/**
 * landr-ens5 — the operator's configured 3-colour brand theme, saved by
 * the dashboard to operators.theme and surfaced by the settings RPC under
 * the `theme` key. Each value is a CSS colour string (hex, e.g. #1d4ed8).
 *
 *   brand      — text / headings (maps to --foreground + --brand)
 *   accent     — buttons / CTAs   (maps to --primary)
 *   background — the page canvas  (maps to --background)
 *
 * `dark` carries optional per-colour overrides for dark mode (`?theme=dark`
 * or `auto` in the embed URL); missing keys are derived by deriveDark.
 */
export interface WidgetTheme {
  brand: string
  accent: string
  background: string
  dark?: {
    brand?: string
    accent?: string
    background?: string
  }
}

/**
 * Operator-level rendering/behaviour flags surfaced by
 * GET /api/public/operators/{slug}/settings (landr-e10.9). The widget
 * fetches this once on mount and caches it in OperatorContext. Future
 * operator-level flags slot in here as additional fields.
 */
export interface OperatorSettings {
  slug: string
  // landr-p68d2 (epic decision D5): offered_languages REMOVED (was here,
  // landr-r6e5x.2's operator-level guide-language setting). The setting
  // moved to the PRODUCT (`Product.guide_languages`, landr-p68d2.1/.2) — an
  // operator running both a one-language trip and a four-language day no
  // longer has one setting to pick for both. Confirmed via landr-p68d2.1's
  // merged contract: `public_get_operator_settings` strips this key from
  // the response AND the generated `OperatorSettings`/`OperatorPatch`
  // schemas no longer declare it either (unlike guide_languages below,
  // there is no generated-schema justification left to keep a hand-written
  // stub around). Deleted outright rather than kept optional-and-unread.
  /**
   * When false (default): widget hides numeric remaining-seat counts on
   * availability cells. When true: widget shows "{N} seats" as an
   * urgency lever. Para42 (Martin) stays on false.
   */
  expose_seats_to_customer: boolean
  /**
   * landr-yp8x — operator branding surfaced for the embedded booking
   * widget. logo_url is the public URL of an image uploaded to the
   * operator-logos storage bucket (null when the operator hasn't
   * uploaded one yet). primary_color is a 7-char hex (#RRGGBB) used to
   * override the widget's --primary CSS variable; null = keep the
   * widget's default theme. name is the operator's display name (used
   * for the logo's alt text — NOT rendered as a text header; landr-nils
   * removed the name fallback so a missing logo shows nothing).
   *
   * landr-ens5 — primary_color is the LEGACY single-colour field. New
   * operators get the richer `theme` (brand/accent/background) below;
   * `theme` wins when present and primary_color is the fallback for
   * operators who only ever set the old single colour.
   */
  logo_url?: string | null
  primary_color?: string | null
  /**
   * landr-uuntm.3: operator's ISO-3166-1 alpha-2 country — last link of the
   * billing-country guess chain (lib/guessCountry.ts). Optional: the public
   * settings endpoint may not expose it yet; absent = no operator fallback.
   */
  country?: string | null
  /**
   * landr-8ht3m.9: operator's IANA timezone (e.g. 'Europe/Berlin'). Start
   * times are authored in it, so "today"/"now" for the time picker are read
   * there. Optional: absent = fall back to the browser clock.
   */
  timezone?: string | null
  /**
   * How many months ahead guests may book (null / absent = unlimited). The
   * API already refuses and hides later days; the widget stops its calendars
   * at the same limit.
   */
  booking_window_months?: number | null
  /**
   * landr-ens5 — the operator's 3-colour brand theme (brand/accent/
   * background, + optional dark overrides). When present it supersedes
   * primary_color and drives --background / --foreground / --brand /
   * --primary on the widget root. Null = no theme configured (fall back
   * to primary_color, then the built-in default).
   */
  theme?: WidgetTheme | null
  name?: string | null
  /**
   * landr-nils — operator-configurable copy rendered around the embed.
   * widget_headline + widget_description sit above the widget (header
   * block, in addition to or instead of the logo; the operator may put
   * legal info in the description). widget_footer sits below the widget
   * (no headline). All null by default. Plain text — the widget renders
   * them with line breaks preserved and never as HTML (XSS-safe).
   */
  widget_headline?: string | null
  widget_description?: string | null
  widget_footer?: string | null
  /**
   * landr-rjda — per-field "first-page-only" gates. When true the
   * corresponding text is shown only on the first step (pick-product or
   * pick-category); on all later steps it is hidden. Default false = current
   * behaviour (show on every step). Optional for rolling deploy — absent API
   * responses are treated as false.
   */
  widget_headline_first_page_only?: boolean
  widget_description_first_page_only?: boolean
  widget_footer_first_page_only?: boolean
  /**
   * landr-xtkae.10 — the operator's entitlement `branding.remove_powered_by`,
   * resolved by the API. Only an explicit `false` (Free) makes the widget show
   * its "powered by LANDR" line; `true` (paid tiers, custom packages) hides it.
   * Optional for rolling deploy — an older API sends no key, and an absent
   * value renders exactly as before (no line), so a paying operator never gets
   * a credit line during a deploy gap.
   */
  remove_powered_by?: boolean
  /**
   * The payment methods the operator accepts ('online' | 'bank_transfer' |
   * 'on_site'). When the list is present and has no 'online', the guest pays
   * the operator directly and the widget shows prices with "pay directly to
   * <operator>" (see lib/paymentMode.ts). Optional for rolling deploy: an
   * absent value changes nothing.
   */
  payment_methods?: ('online' | 'bank_transfer' | 'on_site')[] | null
  /**
   * Payment terms shown in the checkout summary before booking: the deposit
   * share (null = no deposit), whether a cancellation keeps it, and how many
   * days before arrival the rest is due (null = no due date). Optional for
   * rolling deploy: absent = nothing extra shown.
   */
  deposit_percent?: number | null
  deposit_refundable?: boolean
  balance_due_days_before_arrival?: number | null
  /**
   * Smart deposit (landr-5h28p): the minimum deposit and the round step of the
   * rest. The step is only exposed while the Power-up is on. Absent = off.
   */
  deposit_min_amount?: number | string | null
  deposit_round_step?: number | null
  /**
   * Whether the operator has a voucher a guest could redeem right now. Only an
   * explicit `false` hides the checkout's voucher-code field (a `?voucher=`
   * link still keeps it). Optional for rolling deploy — an older API sends no
   * key and the field shows as before.
   */
  has_active_vouchers?: boolean
  /**
   * landr-otml0.2 (API) D8: hides the header logo when explicitly false.
   * Defaults to true on the API (new column, default `true`); optional here
   * for rolling deploy — an absent/undefined value is also treated as "show
   * the logo" so an older API deploy renders byte-identically to today.
   */
  widget_show_logo?: boolean
  /**
   * landr-a5i49 — widget appearance from dashboard Settings → Embed:
   * 'light' | 'dark' | 'auto' (visitor's OS). Optional for rolling deploy:
   * absent = light. A `?theme=` embed param overrides it (lib/colorMode.ts).
   */
  widget_color_mode?: string | null
  /** landr-a5i49 — show visitors a sun/moon light/dark switcher. Absent = off. */
  widget_color_switcher?: boolean
  /** landr-goi5m — show visitors a globe language dropdown. Absent = off. */
  widget_language_switcher?: boolean
  /**
   * landr-wm0jv — how German and Turkish strings address guests: 'informal'
   * (du / sen) or 'formal' (Sie / siz). Absent (older API) = informal.
   */
  address_form?: 'informal' | 'formal'
  /**
   * Operator setting: offer "Add more to this booking" on the last step.
   * Optional for rolling deploy: absent/undefined means on (today's behaviour).
   */
  widget_cross_sell_enabled?: boolean
  /**
   * landr-f210e.5: Cross-selling on AND the staff-only hints key on. The
   * widget then shows hint cards after the step and hides the in-tree
   * cross-sell offers. Absent (older API) = off.
   */
  cross_sell_hints_enabled?: boolean
  /**
   * Product ids the cross-sell may offer; empty or absent = every eligible
   * product.
   */
  widget_cross_sell_product_ids?: string[]
  /**
   * landr-atwy — per-operator opt-in for the post-booking "Track this
   * booking in the LANDR app" account-link prompt. Default false: the
   * prompt (which creates a real LANDR auth account via signInWithOtp)
   * is hidden unless the operator turns it on. Optional for back-compat
   * with older API responses that predate the flag (treated as false).
   */
  offer_account_link?: boolean
  /**
   * landr-jb1k: operator-configured default visual variant for the widget
   * ('aurora' | 'summit' | 'alpine'). Null means "use the built-in default
   * (aurora)". Resolution precedence: explicit ?variant= URL param ALWAYS
   * wins; else this value (once settings resolve); else aurora.
   * Optional for rolling deploy — absent API responses treated as null.
   */
  widget_variant?: 'aurora' | 'summit' | 'alpine' | null
  /**
   * landr-jb1k: operator-configured category grid column count (1..4).
   * Null means "use improved auto-logic" (count-aware: exactly 3 visible
   * groups → 3 cols on lg; otherwise the built-in responsive default).
   * Optional for rolling deploy — absent API responses treated as null.
   */
  widget_category_columns?: number | null
  /**
   * landr-jb1k: operator-configured font key for category tile titles and
   * the CategoryStep entrance heading. Each non-system value triggers a
   * lazy @fontsource CSS import (GDPR-safe; no CDN; latin 400+700 only).
   * 'system' = no override (current behavior). Null / absent → system
   * default. Optional for rolling deploy.
   *
   * Values are kept in sync with TileFontKey in lib/tileFont.ts (separate
   * to avoid a circular import between types.ts and the fontsource module).
   */
  widget_tile_font?: 'system' | 'playfair' | 'montserrat' | 'bebas' | 'space-grotesk' | 'caveat' | null
  /**
   * landr-jb1k: operator-configured text-transform for category tile
   * titles and the CategoryStep entrance heading. Applied as a Tailwind
   * utility class from a static map (no dynamic class names):
   *   'uppercase'  → uppercase
   *   'lowercase'  → lowercase
   *   'capitalize' → capitalize
   * Null / absent → no transform (inherited / none).
   * Optional for rolling deploy.
   */
  widget_title_case?: 'uppercase' | 'lowercase' | 'capitalize' | null
  /**
   * landr-jb1k.4: operator-configured tile corner radius. Overrides the
   * variant token radius for category tiles only. Null / absent → variant
   * default (current behaviour). Values kept in sync with TileRadiusKey in
   * lib/tileStyle.ts. Optional for rolling deploy.
   */
  widget_tile_radius?: 'sharp' | 'rounded' | 'round' | null
  /**
   * landr-jb1k.4: operator-configured tile aspect ratio (1:1 / 4:3 / 16:9).
   * Overrides the variant token aspect for category tiles only. Null / absent
   * → variant default. Values kept in sync with TileAspectKey. Optional.
   */
  widget_tile_aspect?: 'square' | 'landscape' | 'wide' | null
  /**
   * landr-jb1k.4: operator-configured scrim tint behind text-over-image tile
   * titles (text-overlay / aurora layout only — the other variants have no
   * scrim). 'dark' = black gradient (current default), 'brand' = primary-tinted
   * gradient, 'light' = white gradient WITH dark title text (AA enforced).
   * Null / absent → current behaviour (dark). Values in sync with TileScrimKey.
   */
  widget_tile_scrim?: 'dark' | 'brand' | 'light' | null
  /**
   * landr-jb1k.4: operator-configured tile hover interaction. 'lift' = the
   * current card translate, 'zoom' = image scale-up, 'none' = no motion.
   * Null / absent → current behaviour (lift). Values in sync with TileHoverKey.
   */
  widget_tile_hover?: 'lift' | 'zoom' | 'none' | null
  /**
   * landr-4uyu: operator contact email surfaced on the Details step at the
   * participant max (5 additional). The widget renders a "Need a larger group
   * or a flight school booking? Get in touch:" line with a mailto: link to
   * this address. Null / absent → the contact copy still shows (graceful
   * degrade) but the broken mailto link is omitted. Optional for rolling
   * deploy — older API responses that predate the key are treated as null.
   * JSON key is exactly `contact_email` (set by public_get_operator_settings).
   */
  contact_email?: string | null
  /**
   * landr-qiizn: whether fully booked course dates stay listed (as "Fully
   * booked"). Optional, fail-open: absent = the API's own filtering applies.
   */
  widget_show_full_dates?: boolean
  /**
   * landr-qiizn: RESOLVED waiting-list address (already falls back to the
   * contact email server-side). Null / absent = no waiting-list link.
   */
  waitlist_email?: string | null
  /**
   * landr-urexy: ids of the products that switched their own waiting list on
   * (only while the operator's Waiting list Power-up is on). The widget shows
   * the waiting-list link for a fixed-date product only when its id is listed.
   */
  waitlist_product_ids?: string[]
  /**
   * landr-4a5j: operator-configured first-step catalog layout.
   * 'categories' (default/current behaviour — the first step shows category
   * tiles, customer drills in to see products) or 'expanded' (the first
   * step lists ALL products grouped under category headers, no drill-in).
   * Null means "use the platform default" ('categories'). Resolution
   * precedence: explicit ?catalog= URL param ALWAYS wins; else this value
   * (once settings resolve); else 'categories'. Optional for rolling
   * deploy — absent API responses treated as null.
   */
  widget_catalog_layout?: 'categories' | 'expanded' | null
  /**
   * landr-y1t4: does this operator have any ACTIVE subscription perk — i.e.
   * does a "member price" exist here at all? Computed server-side as an
   * EXISTS over subscription_perks (see the RPC in
   * 20260829090000_operator_settings_has_member_perks.sql), never an operator
   * toggle, so it cannot drift from the entitlement check the pricing engine
   * actually runs.
   *
   * Gates the member-perk code field on the Details step. Absent (older API,
   * mid-rolling-deploy) is treated as FALSE by every consumer: showing a
   * customer a code box for a membership programme their operator does not
   * run is the bug this flag exists to fix, and hiding it briefly costs a real
   * member only their discount, never a wrong price — the server still
   * verifies any submitted code exactly as before.
   *
   * NOT a membership-status oracle: it says a programme exists, not whether
   * the person filling in the form belongs to it. That question is answered
   * only by the emailed OTP (landr-5krc).
   */
  has_member_perks?: boolean
  /**
   * landr-821d6.2/.7: the languages this operator serves CUSTOMER-facing
   * content in (distinct from `offered_languages`, which is guide/staff
   * spoken languages). Drives browserLocale()'s whitelist via
   * configureCustomerLocale() (lib/locale.ts) — a visitor whose browser
   * locale isn't in this list sees `default_locale` instead. Optional /
   * null for rolling deploy or an operator who hasn't set it yet — treated
   * as "no whitelist" (today's unrestricted-browser-locale behaviour).
   */
  customer_languages?: string[] | null
  /** landr-821d6.2/.7: fallback locale when the browser locale isn't in customer_languages. */
  default_locale?: string | null
}

/**
 * landr-821d6.3/.7: a booking's current lifecycle-stage text, as attached
 * to customer-facing payloads (PublicBookingOffer.stage,
 * SubmitBookingResponse.stage).
 *
 * PRE-RESOLVED server-side (`public_get_booking_by_token` SQL /
 * `booking_submit.finalize` in landr-api — confirmed against the actual
 * merged migration, not just the original ticket text): `label` is
 * ALREADY the operator's customer-facing wording when they set one for
 * this stage, else the staff label — the API does the customer_label-vs-
 * staff-label choice, never the client. `label_localized` follows whichever
 * of the two pairs was chosen. There is NO separate `customer_label` field
 * on the wire (unlike name/name_localized elsewhere in this file) — the
 * client's only remaining job is localizing `label` via `pickLocalized`
 * (see `resolveCustomerStageLabel` in lib/locale.ts).
 */
export interface CustomerStageLabel {
  code: string
  label: string
  label_localized: Record<string, string> | null
}

/** Public location shape returned by GET /api/public/operators/{slug}/locations (landr-e10.8). */
export interface Location {
  location_id: string
  name: string
  name_localized: Record<string, string> | null
  parent_id: string | null
  role_type: { code: string; label: string } | null
  /**
   * landr-5aih0.1 — a pickup location IS the meeting point. Free-text
   * address (a hotel falls back to its Hotels-page address) and coordinates,
   * both null when the operator never set them. Optional so a response from
   * an API that predates them still type-checks. Never build map links from
   * these client-side: the API derives Google Maps / Waze URLs
   * (MeetingPoint below).
   */
  address?: string | null
  geo?: { lat: number; lng: number } | null
  /**
   * landr-lmudr.12 — how this place is used: a subset of
   * {pickup, dropoff, meeting_point, base} (landr-api `resources.place_roles`).
   * Optional so a response from an API that predates it still type-checks —
   * treated as "no roles" (never matches the pickup filter) when absent.
   * `listPickupLocationsForOperator` filters on 'pickup' being a member;
   * `getHotelsForOperator` is unaffected — it still filters on
   * `role_type.code === 'hotel'`, orthogonal to place_roles (a hotel can
   * carry 'pickup' too, e.g. Para42's Hotel Mirador).
   */
  place_roles?: string[] | null
  /**
   * landr-mi9s4 — place details, sent by the API only when the operator has
   * the place_details feature on (keys are ABSENT otherwise: treat all as
   * optional). `maps_link` is an operator-set http(s) URL.
   */
  description?: string | null
  description_localized?: Record<string, string> | null
  phone?: string | null
  maps_link?: string | null
}

/**
 * landr-5aih0.1 — a meeting-point block, derived server-side ONCE
 * (landr-api app/services/meeting_point.py). Every value is a string, ""
 * when unknown: `google_maps_url` uses the coordinates, else the address;
 * `waze_url` needs coordinates. Rendering is landr-5aih0.2.
 */
export interface MeetingPoint {
  id: string
  name: string
  address: string
  lat: string
  lng: string
  google_maps_url: string
  waze_url: string
  /** landr-mi9s4 — "" when unknown or the place_details feature is off. */
  description?: string
  phone?: string
}

/**
 * Narrowed Location alias for the AccommodationStep hotel picker
 * (landr-vyaz). A Hotel is just a Location whose role_type.code === 'hotel'.
 * Kept as a structural alias rather than a separate type so the filter
 * is a single client-side `.filter` on the public locations RPC.
 */
export type Hotel = Location

// ---- Offers (POST /api/public/offers/evaluate) -------------------------------
//
// An offer row says what a cart line may carry: who it is bound to
// (`binding`), whose days it uses (`schedule`), how it is paid
// (`collection`) and whether the guest may leave it out (`mode`). The widget
// reads the evaluator's verdict for its cart and party and never decides
// price, collection or mode itself: submit re-resolves every offer line.

export type OfferBinding = 'booking' | 'person' | 'free'
/**
 * Whose days an offer line is priced on: `first_day` / `last_day` anchor it to
 * ONE day of the parent (a stay's arrival / departure date, else the parent's
 * first / last day); `locked` follows all the parent's days.
 */
export type OfferSchedule = 'locked' | 'subset' | 'own' | 'first_day' | 'last_day'
export type OfferCollection = 'online' | 'on_site' | 'free'
export type OfferMode = 'optional' | 'mandatory' | 'info'

/** One pickable variant of an offer (offers.options[]). */
export interface OfferOption {
  key: string
  label: string
  label_localized?: Record<string, string>
  /** Surcharge per unit, in cents. */
  price_delta_cents: number
  stock?: number | null
}

/** The offer's price on its parent line's days for this party, at `quantity`. */
export interface OfferPricePreview {
  quantity: number
  unit_price_cents?: number | null
  total_cents?: number | null
  price_unit: AddonPriceUnit
  currency?: string | null
}

/** Stock of the offered product on the parent line's days, at its minimum quantity. */
export interface OfferStock {
  available: boolean
  unavailable_reason?: 'sold_out' | 'unit_taken' | null
  /** How many still fit; null = nothing limits it. */
  stock_remaining?: number | null
  stock_scope?: string | null
  pool_ids?: string[]
  stock_unit_label?: string | null
}

/** One offer row a cart line sees, with the offered product's display fields. */
export interface EvaluatedOffer {
  id: string
  parent_product_id?: string | null
  product_id: string
  rules: Record<string, unknown>
  binding: OfferBinding
  schedule: OfferSchedule
  collection: OfferCollection
  mode: OfferMode
  options?: OfferOption[]
  required_attributes?: string[]
  min_qty: number
  max_qty?: number | null
  sort_order: number
  name: string
  name_localized?: Record<string, string> | null
  short_description?: string | null
  short_description_localized?: Record<string, string> | null
  /** The offered product's long description (Markdown); absent on an older API. */
  description?: string | null
  description_localized?: Record<string, string> | null
  product_kind: string
  day_selection?: 'parent_all' | 'parent_subset' | null
  /** The offered product is already a child line of this line. */
  in_cart: boolean
  price_preview?: OfferPricePreview | null
  stock?: OfferStock | null
  /** The schedule the server prices by (a migrated day-picking row is `subset`). */
  effective_schedule?: OfferSchedule | null
  /**
   * The server attaches this offer's lines itself on every estimate and
   * submit (a mandatory per-person offer): the widget never sends them.
   * Absent on an older API: read as not attached (one line per guest is
   * sent; the server replaces copies of what it attaches).
   */
  server_attached?: boolean
  draft: boolean
}

/** The bound behind a `guest_attr(_all).<key>` reason ("No guests under 10"). */
export interface EligibilityReasonParams {
  op: string
  value?: unknown
}

/** The evaluator's verdict on one request line. */
export interface EvaluatedLine {
  line_id: string
  eligible: boolean
  eligibility_reason_key?: string | null
  eligibility_reason_params?: EligibilityReasonParams | null
  offers?: EvaluatedOffer[]
  draft: boolean
}

export type GuestAttributeWireValue = string | number | boolean

export interface OfferEvaluateLine {
  line_id: string
  product_id: string
  parent_line_id?: string | null
  arrival?: string | null
  departure?: string | null
  selected_days?: string[] | null
}

export interface OfferEvaluateGuest {
  id: string
  attributes: Record<string, GuestAttributeWireValue>
}

export interface OfferEvaluateRequest {
  widget_token: string
  lines: OfferEvaluateLine[]
  guests: OfferEvaluateGuest[]
}

export interface OfferEvaluateResponse {
  lines: EvaluatedLine[]
  required_attribute_keys?: string[]
  /**
   * landr-zcb24.17: the keys the cart's offers read that the operator collects
   * before arrival, not at booking. Never blocks booking; absent = [].
   */
  deferred_attribute_keys?: string[]
}

/**
 * The offer fields of a submit / estimate line. `line_id` / `parent_line_id`
 * hang the line in the cart tree (absent parent = the main line, id
 * `main`); `participant_id` names a guest by their `ref`. Never price,
 * collection, mode, schedule or binding: the API answers 422
 * `offer_override_rejected` to any of them.
 */
export interface OfferLineWire {
  line_id?: string
  parent_line_id?: string
  offer_id?: string
  participant_id?: string
  option_key?: string
}

/** The 422 `error` codes an offer line can be refused with. */
export type OfferErrorCode =
  | 'offer_not_eligible'
  | 'product_not_eligible'
  | 'attribute_missing'
  | 'offer_parent_unknown'
  | 'offer_participant_required'
  | 'offer_participant_duplicate'
  | 'offer_option_required'
  | 'offer_option_unknown'
  | 'offer_quantity_out_of_range'
  | 'companion_days_required'
  | 'companion_days_outside_parent'
  | 'offer_days_required'
  | 'bad_parent_line'

/**
 * landr-a27k9.6: one (day, companion add-on) stock verdict of the batch
 * per-day lookup (GET /products/{id}/addons/stock).
 */
export interface AddonDayStock {
  day: string
  addon_product_id: string
  available: boolean
  unavailable_reason?: 'sold_out' | 'unit_taken' | null
  /** How many still fit on THIS day; null = nothing limits it. */
  stock_remaining: number | null
}

export interface AvailabilitySlot {
  /**
   * landr-k9pji.1: NULL on a SYNTHESISED day — a `booking_mode='on_request'`
   * product's open whole-day row for a date with no real
   * product_availability row (the API makes one per future day, today ..
   * today+365). There is no row to point at, so key/select such a slot with
   * `slotKey()` and submit it WITHOUT `product_availability_id`.
   */
  availability_id: string | null
  date: string
  start_time: string | null
  end_time: string | null
  capacity: number
  capacity_reserved: number
  available_seats: number
  status: string
  /**
   * landr-t869m.1: server-computed — does this row still satisfy the
   * product's `lead_time_minutes` preparation window? Rows with a
   * `start_time` are checked against the exact slot datetime; rows without
   * one (single_date / days_range) use a whole-day compare. Read this flag
   * directly — do NOT re-derive the rule client-side (see bookability.ts).
   *
   * Optional/FAIL-OPEN, mirroring `Product.bookable` (landr-7jgo):
   * absent (an API response that predates the field, or an RPC that never
   * populates it — e.g. fixed-date-window products, which don't use this
   * endpoint at all) is treated as bookable so an older API can never
   * accidentally grey out a whole calendar. Only an explicit `false`
   * removes the day.
   */
  activity_bookable?: boolean
  /**
   * landr-t869m.1: server-computed — could a stay derived from THIS day
   * still be booked? NULL (not false, and not omitted) when the product's
   * `hotel_offering` is 'none' — meaning "not evaluated, there is no hotel
   * step for this product at all". `false` means the activity is still
   * bookable but the derived check-in day no longer satisfies the stay's
   * own lead time — see accommodationCalc.ts's `deriveStayWindow` and
   * AccommodationStep's "hotel too late" copy.
   *
   * Optional/FAIL-OPEN like `activity_bookable` above: absent (older API,
   * or an endpoint that never carries it) never blocks the accommodation
   * step by itself.
   */
  accommodation_bookable?: boolean | null
  /**
   * landr-f987a.2: where this row's seat numbers come from — the product's
   * own cap (`product`), a shared resource pool (`resources`, e.g. the
   * pilots free in that time slot since landr-v56gf) or nothing (`none`).
   * Optional: older API revisions omit it.
   */
  seat_limit_source?: 'product' | 'resources' | 'none'
  /**
   * Minimum number of guests for this departure. null/absent = no minimum,
   * or the operator has said that the departure runs anyway.
   */
  min_participants?: number | null
  /** Guests already booked on this departure. */
  booked?: number | null
  /** Boarding time "HH:MM" (wall clock at the operator). */
  boarding_time?: string | null
  /**
   * true = `start_time` is only about when the tour starts; the exact time is
   * set on the day of the tour. Until then `boarding_time` is null. A booking
   * is always made with `start_time`.
   */
  start_time_follows?: boolean | null
  /** The exact start "HH:MM", once it is set. */
  final_start_time?: string | null
}

export interface Participant {
  /**
   * The person's id inside this request body (unique per body): an offer
   * line's `participant_id` names it. `g1`, `g2`, ... in party order; never
   * the widget's internal member id.
   */
  ref?: string
  first_name: string
  last_name?: string | null
  email?: string | null
  /**
   * Optional per-participant phone (landr-zaan). The booker's phone is
   * always sent as `customer_phone` on the body; this field carries
   * phones for additional participants (2..N) collected by DetailsStep.
   * The RPC persists it to the participant's contacts.phone using the
   * same upsert pattern as customer_phone.
   */
  phone?: string | null
  service_role_code: string
  pickup_location_id?: string | null
  /**
   * landr-gb2f.2: participant → room assignment. The hotel_room product
   * this participant is assigned to (package mode only). null / omitted
   * when the participant is unassigned, or in guiding-only / shared-double
   * modes (no room units). Paired with room_unit_index to disambiguate
   * which physical unit of a qty>1 room product they occupy.
   *
   * WIRE CONTRACT (PINNED — landr-gb2f.3/.4 on the API build to the same
   * shape): room_product_id is one of the products[] hotel_room line item
   * product_ids; products[] line items are NOT changed by this assignment.
   */
  room_product_id?: string | null
  /**
   * landr-gb2f.2: 0-based index of the physical unit WITHIN room_product_id
   * (0..quantity-1). Disambiguates a qty>1 room: a qty=2 double room has
   * unit 0 and unit 1, each sleeping capacity_per_unit people. null /
   * omitted when unassigned.
   */
  room_unit_index?: number | null
  /**
   * landr-doam.1: per-occupant age band for the hotel (informational only —
   * no discount is calculated by the widget). 'adult' (default/absent) or
   * 'child'. null / omitted = adult. Collected in the room-assignment UI
   * once the participant is assigned to a room unit.
   *
   * WIRE CONTRACT (PINNED — landr-doam.2 on the API builds the same shape):
   * absent/null → adult; 'child' → occupant_age must also be present.
   */
  occupant_age_band?: 'adult' | 'child' | null
  /**
   * landr-doam.1: the child's age in years (0-17). Present only when
   * occupant_age_band === 'child'. null / omitted otherwise. Purely
   * informational for the hotel — the widget never uses it in pricing.
   */
  occupant_age?: number | null
  /**
   * Per-guest attribute values ({key: value}) the product asked for; the
   * server validates them against the operator's attribute catalogue. `age`
   * is the same value as occupant_age.
   */
  guest_attributes?: Record<string, number | string | boolean | string[]>
  /**
   * landr-a4fy: per-occupant breakfast flag. true when this participant
   * has breakfast included (tied to the breakfast add-on selection in
   * the room-assignment UI). false / omitted = no breakfast. Persisted
   * on booking_participants.has_breakfast for email/hotel-request display.
   *
   * WIRE CONTRACT (PINNED — landr-a4fy part (2) on the API builds the
   * same shape): absent/false → no breakfast; true → has breakfast.
   */
  has_breakfast?: boolean | null
  /**
   * landr-r6e5x.4 / epic decision D3: the offered guide language this person
   * was assigned to in the widget's language board (ISO 639-1, one of the
   * product's `guide_languages`). REQUIRED by the submit contract for a
   * language-restricted product — the API answers a missing or un-offered
   * value with a typed 422 (`participant_language_missing` /
   * `participant_language_invalid`, both carrying the party index).
   *
   * Persisted to `booking_participants.language` so the calendar shows the
   * right flag per person instead of inheriting the booking-level list.
   *
   * WIRE CONTRACT (PINNED — landr-r6e5x.2 on the API builds the same shape).
   * Optional in the TYPE only so staff-side paths that create participants
   * server-side (where it stays NULL) keep compiling.
   */
  language?: string | null
  /**
   * landr-hdk4y.2: the OTHER guiding languages this participant accepts when no
   * guide of their main `language` is available. `[]` = "only my main language";
   * absent = not asked (the API rejects an answer for a participant it does not
   * ask, and rejects a missing one for a participant it does; see
   * `accepted_languages_supported` on the submit body).
   */
  accepted_languages?: string[]
}

/**
 * landr-87n9.3: a NON-GUIDING companion — a partner/friend who joins the
 * party (and occupies a hotel bed) but does NOT take part in the guided
 * activity. Companions carry NO service_role, are NOT counted toward the
 * guiding-participants cap (6) NOR the per-participant guiding price, and
 * total headcount (participants + companions) CAN exceed 6.
 *
 * WIRE CONTRACT (PINNED — the API ticket landr-87n9.5 builds the SAME
 * shape): the submit body gains a top-level `companions: Companion[]`.
 * first_name is required; the rest are optional and normalised to null
 * when blank. room_product_id + room_unit_index mirror the guiding
 * Participant fields exactly — a companion is assigned to a hotel_room
 * unit the same way (whole-party assignment), so the assignment map
 * round-trips 1:1. Both are null/omitted when the companion is unassigned
 * (or in guiding-only / shared-double modes that have no room units).
 */
export interface Companion {
  /**
   * The person's id inside this request body (unique per body): an offer
   * line's `participant_id` names it. `g1`, `g2`, ... in party order; never
   * the widget's internal member id.
   */
  ref?: string
  first_name: string
  last_name?: string | null
  email?: string | null
  phone?: string | null
  room_product_id?: string | null
  room_unit_index?: number | null
  /**
   * landr-doam.1: per-occupant age band for the hotel (informational only).
   * Mirrors the Participant field exactly — 'adult' (default/absent) or
   * 'child'. null / omitted = adult. Populated from the room-assignment UI.
   *
   * WIRE CONTRACT (PINNED — landr-doam.2 on the API builds the same shape).
   */
  occupant_age_band?: 'adult' | 'child' | null
  /**
   * landr-doam.1: the child's age in years (0-17). Present only when
   * occupant_age_band === 'child'. null / omitted otherwise.
   */
  occupant_age?: number | null
  /**
   * Per-guest attribute values ({key: value}) the product asked for; the
   * server validates them against the operator's attribute catalogue. `age`
   * is the same value as occupant_age.
   */
  guest_attributes?: Record<string, number | string | boolean | string[]>
  /**
   * landr-a4fy: per-occupant breakfast flag for companions. Mirrors the
   * Participant field exactly — true when this companion has breakfast.
   * false / omitted = no breakfast.
   *
   * WIRE CONTRACT (PINNED — landr-a4fy part (2) on the API builds the
   * same shape): absent/false → no breakfast; true → has breakfast.
   */
  has_breakfast?: boolean | null
  /**
   * landr-doam.1 scope-add: companion participation kind. Determines whether
   * the companion is a non-participating guest (partner/child/friend) or a
   * fellow pilot/activity-person who books and pays for their own guiding
   * separately (a separate booking).
   *
   * - 'guest' (default/absent): not doing the activity. Age band applies.
   * - 'separate_guiding': IS joining the activity but books/pays guiding
   *   separately. Fills a bed in the room holder's room and appears on the
   *   hotel rooming list, but is NOT counted in this booking's participants,
   *   guiding price, or the 6-participant cap.
   *
   * WIRE CONTRACT (PINNED — landr-doam.2 on the API builds the same shape).
   * Absent/null treated as 'guest' by the API.
   */
  companion_kind?: 'guest' | 'separate_guiding' | null
  /**
   * landr-qw2v8.2: a 'separate_guiding' companion who arranges their own
   * accommodation (camper, own flat): NO room is booked for them on this
   * booking. Omitted when false. The API 422s `own_accommodation_invalid` when
   * it is sent for a 'guest' companion or together with a room_product_id, so
   * the widget never assigns such a companion to a room.
   */
  own_accommodation?: boolean
  /**
   * landr-r6e5x.4 / epic decision D3: the companion's assigned guide language
   * (ISO 639-1). Mirrors the Participant field exactly — the assignment board
   * makes no distinction between a guiding participant and a companion, and
   * neither does the API's validation.
   *
   * WIRE CONTRACT (PINNED — landr-r6e5x.2 builds the same shape).
   */
  language?: string | null
}

/**
 * Operator-scoped participant role surfaced by
 * GET /api/public/operators/{slug}/service-roles (landr-mg0a). The widget
 * fetches this list once on App mount and:
 *
 *   - Uses the first row's `code` as the default service_role_code for
 *     every participant on submit. Without a server-configured row the
 *     widget can't submit (the RPC validates the code), so a missing
 *     list bubbles up as a booking error. The API trigger seeded in
 *     migration 20260521080000 guarantees every operator has at least
 *     one row, so an empty list only happens for genuinely-missing
 *     operators.
 *
 *   - When the list has >1 entry the DetailsStep renders a dropdown per
 *     participant so customers can pick (e.g. 'pilot' vs 'passenger'
 *     for a tandem flight). With exactly one row the dropdown is
 *     hidden — the auto-default flow stays identical to the pre-mg0a
 *     hardcoded path.
 *
 * `label_localized` is reserved for a future i18n pass (the dashboard
 * already round-trips it); the current DetailsStep falls back to
 * `label` regardless.
 */
export interface ServiceRole {
  id: string
  code: string
  label: string
  label_localized: Record<string, string> | null
  sort_order: number
}

export interface ProductLine extends OfferLineWire {
  product_id: string
  quantity?: number
  date_range_start?: string | null
  date_range_end?: string | null
  selected_days?: string[] | null
  /**
   * landr-6stj: the exact product_availability row the customer picked in
   * AvailabilityPicker/FixedDateWindowPicker (AvailabilitySlot.availability_id).
   * Optional — only the primary service ProductLine for a 'slot' selection
   * sets this; server-side it stays NULL when omitted (no auto-resolution,
   * since a date can map to more than one time_slot). PINNED wire contract
   * — landr-ax1c on the API persists this verbatim when present.
   */
  product_availability_id?: string | null
  /**
   * landr-my6fc.7 / landr-api#943: the chosen fixed-date course window. Only the
   * primary line of a fixed_window product sets it (overlapping windows make the
   * date range alone ambiguous). Omitted for every other product.
   */
  fixed_date_window_id?: string | null
  /**
   * landr-xtkae.1: "HH:MM" start of the picked slot on a fixed-daily-times
   * product (the API's availability rows carry "HH:MM:SS" — trim before
   * sending). Required by the API for a synthesised slot; such a slot has no
   * `product_availability_id`.
   */
  slot_start_time?: string | null
  /**
   * the pass tier bought on a product_kind='pass' line. The API
   * validates it, computes the validity window from selected_days[0] (the start
   * date; ignored for a season tier) and prices the line from the tier.
   */
  pass_tier_id?: string | null
}

/** how long a pass tier is valid. */
export type PassValidityKind = 'day' | 'days' | 'week' | 'season'

/** One sellable tier of a pass product (GET .../pass-tiers). */
export interface PassTier {
  id: string
  label: string
  validity_kind: PassValidityKind
  validity_days: number | null
  season_start: string | null
  season_end: string | null
  /** Guest price in cents. */
  price_cents: number
  /** True when the tier has a cheaper member price. */
  has_member_price: boolean
  /** The member amount; only present for a verified member. */
  member_price_cents: number | null
  /** What the caller pays per pass: member price for a verified member, else guest. */
  unit_price_cents: number
}

export interface PassTiersResponse {
  product_id: string
  currency: string
  is_member: boolean
  tiers: PassTier[]
}

export interface PassMemberProofResponse {
  member_proof: string
  expires_in: number
}

/** A pass QR ticket on the submit response (one per guest). */
export interface PassTicket {
  participant_id: string
  first_name: string
  png_url: string
  pass_label: string
  valid_from: string
  valid_until: string
}

/**
 * landr-uuntm.3 / landr-uuntm.1 (BillingAddressIn): the invoice recipient's
 * billing address, stored on the booker's contact. The API requires
 * address_line1, postal_code, city and country for booking_channel
 * 'public_website' (422 otherwise). Hand-written until api.gen.ts syncs.
 */
export interface CustomerBilling {
  address_line1: string
  address_line2?: string | null
  postal_code: string
  city: string
  region?: string | null
  /** ISO-3166-1 alpha-2, upper-case. */
  country: string
  company?: string | null
  tax_id?: string | null
  /** landr-jsu3n.2: optional bill-to (invoice) name when not the booker. */
  name?: string | null
}

export interface SubmitBookingBody {
  widget_token: string
  /**
   * landr-hdk4y.2: declares that this widget can ask the second-guiding-language
   * question; the API enforces the required answer only when it is set. Sent
   * `true` on every submit.
   */
  accepted_languages_supported?: boolean
  customer_first_name: string
  customer_last_name?: string | null
  customer_email: string
  customer_phone?: string | null
  /** landr-uuntm.3: invoice recipient's billing address (see CustomerBilling). */
  customer_billing?: CustomerBilling | null
  customer_preferred_locale?: string | null
  cancellation_deadline: string
  voucher_code?: string | null
  /**
   * The campaign / referral CODE from the link's `?campaign=` param. The API
   * resolves it to the operator's own live campaign and ignores anything it
   * does not recognise; the customer never sees it. (A raw `campaign_id` is no
   * longer accepted on the public path.)
   */
  campaign_code?: string | null
  /**
   * The sales agent's referral token from the link's `?a=` param. The API
   * resolves it to a live agent of this operator and credits the booking to
   * them; an unknown, stale or foreign token is ignored.
   */
  agent_token?: string | null
  /** Product the guest switched away from via the alternatives panel (hint; API validates). */
  via_alternative_of?: string | null
  /**
   * landr-fn4i / landr-5krc: one-time subscription-perk code the customer
   * typed into the optional inline field DetailsStep shows after
   * requestSubscriptionPerkOtp fires (api/client.ts). The API spends it
   * server-side WHILE pricing this submit — wrong, expired, already-spent,
   * or simply absent all fall back to list price, never a 4xx. The widget
   * never learns whether a code "worked"; the priced total is the only
   * signal, and only after this submit resolves.
   */
  member_perk_otp?: string | null
  /**
   * stateless proof from POST .../passes/member-proof that the
   * booker is a member; selects the member price of a pass tier. Absent or
   * expired falls back to the guest price, never a 4xx.
   */
  pass_member_proof?: string | null
  /** The signed waiver of a verified registration. */
  verification?: VerificationWaiver
  booking_channel?: string
  products: ProductLine[]
  participants: Participant[]
  /**
   * landr-87n9.3: non-guiding companions (partners/friends who join the
   * party + occupy a hotel bed but do NOT take part in the activity).
   * Empty / omitted when nobody extra joins. Companions are NOT in
   * participants[] (no service_role, not in the guiding price); they only
   * count toward whole-party room assignment + occupancy. PINNED wire
   * contract — landr-87n9.5 on the API builds the same shape.
   */
  companions?: Companion[]
  /**
   * landr-sbhz.3: customer eligibility declarations. Dict of key→true
   * for each confirmed declaration. Only sent when the operator requires
   * pre-booking declarations (e.g. Para42). Omitted for operators that
   * have not adopted the feature.
   */
  customer_declarations?: Record<string, true> | null
  /**
   * landr-87n9.4: BCP-47 codes for all languages the customer selected from
   * the operator's offered list. Replaces the legacy single customer_language
   * field (kept optional on the API for back-compat but no longer sent by
   * the widget). Empty array / omitted when no offered language was picked
   * (must be accompanied by a non-empty customer_other_languages in that case).
   */
  customer_languages?: string[] | null
  /**
   * landr-87n9.4: free-text languages spoken not covered by the offered list
   * (e.g. "Zulu, Russian"). Null / omitted when the free-text was not filled.
   */
  customer_other_languages?: string | null
  /**
   * landr-de6ej: optional free-text comment the customer left on the last
   * step before submit. Trimmed, capped at 2000 chars. A non-empty value
   * forces the API's approval evaluator into requires_general_approval
   * regardless of every other rule — see PublicSubmitBookingIn.customer_comment
   * on the API. Omitted (not even an empty string) when the customer left
   * the field blank, so a booking with no comment stays byte-identical to
   * the pre-landr-de6ej submit body.
   */
  customer_comment?: string | null
  /**
   * landr-ffyg.1 / landr-ffyg.2: "second pilot in a shared double room"
   * marker. When true the booker shares another pilot's double room and
   * the submit MUST NOT include any hotel_room product line (the room is
   * covered by the first pilot's booking) AND MUST carry a
   * pickup_location_id on at least one participant (the shared hotel is
   * the collection point). The API persists this on
   * bookings.is_shared_double and 422s on either violation. Defaults
   * false (omitting it is a regular booking).
   */
  is_shared_double?: boolean
  /**
   * landr-7zc5.3: operator preview token — allows the API to accept
   * bookings against draft products during operator preview. Omitted in
   * all normal customer-facing submits; only present when the widget was
   * opened via a preview link (?preview_token=…). The API validates that
   * the token matches the operator and silently rejects inactive/deleted/
   * foreign products regardless.
   */
  preview_token?: string | null
  /**
   * landr-71kz.4: operator-defined custom form answers, collected by
   * CustomFormStep. Each entry carries a form_key + answers dict (hidden
   * fields already pruned by the widget; server prunes again). Optional —
   * omitted for legacy-flow operators so old submits stay byte-identical.
   * WIRE CONTRACT: matches PublicSubmitBookingIn.form_responses on the API
   * (landr-71kz.2). form_responses_not_supported (422) when sent for a
   * product with no flow; widget only sends it when a configured flow exists.
   */
  form_responses?: FormResponseEntry[]
  /**
   * landr-otml0.1 (API): the invite token from `?invite=<token>` (landr-otml0.3
   * on the widget). The API re-resolves the token server-side and, on success,
   * joins this booking into the host's booking_group and stamps
   * `linked_booking_id` back onto the host's companion row. Omitted for every
   * non-invite booking.
   */
  invite_token?: string | null
  /**
   * landr-otml0.1 (API): the 8-hex booking reference the customer typed and
   * confirmed via the masked lookup (shared-double mode only — see
   * AccommodationStep's reference field). Mutually exclusive with
   * invite_token in practice (an invite already links the group), but the
   * API accepts either independently. Omitted otherwise.
   */
  join_ref?: string | null
}

/**
 * landr-otml0.1 (API) — one member of the public `group` shape on the submit
 * response / briefing GET. Deliberately carries NO booking id (a raw booking
 * UUID is a bearer capability elsewhere in this API — cancel/.ics accept it
 * as their only credential) — `reference` is the member key.
 */
export interface GroupMember {
  reference: string
  display_name: string
  is_self: boolean
  is_host: boolean
}

/**
 * landr-otml0.1 (API) — the booking group this submission belongs to, once
 * it has at least two live members. `null` (not an empty object) whenever
 * the booking is ungrouped or every other member has cancelled/unlinked —
 * callers must branch on `if (group)` and nothing else.
 */
export interface GroupSummary {
  group_id: string
  label: string
  members: GroupMember[]
}

/**
 * landr-otml0.1 (API) — one companion's invite, returned on the submit
 * response for every `companion_kind='separate_guiding'` companion on this
 * booking. `invite_url` is the same stable link that will appear in every
 * later email/rooming-list surface (the token is minted once and never
 * rotates on view).
 */
export interface InviteSummary {
  companion_id: string
  name: string
  email: string | null
  phone: string | null
  /** E.164-ish digits only, for building a wa.me link client-side. */
  phone_digits: string | null
  invite_url: string
  /** Pre-built `https://wa.me/...` link — landr-otml0.1 D5: no API endpoint. */
  whatsapp_url: string | null
  /** The reference of the booking this companion has already linked, if any. */
  linked_booking_reference: string | null
  has_invite: boolean
  /**
   * landr-f987a.3: ISO tz-aware deadline; null unless the hold is LIVE.
   * seat_hold_hours: 0 = operator holds no seats, null = unknown.
   */
  seat_hold_expires_at?: string | null
  seat_hold_hours?: number | null
  /**
   * landr-f987a.10: false = the seats were NOT free when the host booked
   * (requested only). Type from the generated InvitePrefillOut; optional only
   * for older API deploys (absent → treat as true).
   */
  seats_were_free?: components['schemas']['InvitePrefillOut']['seats_were_free']
}

/**
 * landr-otml0.1 (API) — present ONLY when a `join_ref` was sent and the
 * server refused to join it (the booking itself still succeeds either way).
 */
export interface JoinError {
  error: 'unknown_reference' | 'same_booking' | 'join_failed'
  message?: string
}

/**
 * Body the STAFF submit endpoint accepts (landr-aoak.4, contract verified
 * against the merged `staff_bookings_submit.py` StaffSubmitBookingIn model).
 * The staff route — POST /api/staff/operators/{operator_id}/bookings/submit —
 * is SEPARATE from the public one: it carries NO `widget_token` (the signed
 * `staff_session` is the credential) and no `preview_token`. Everything else
 * mirrors SubmitBookingBody; the operator-only power fields are added on top.
 * Built by augmentStaffSubmit (src/components/booking/staffSubmitAdapter.ts);
 * POSTed by submitStaffBooking (src/api/client.ts).
 */
export type StaffSubmitBody = Omit<
  SubmitBookingBody,
  'widget_token' | 'preview_token'
> & {
  /** The server-signed staff session token (aoak.1 [S1]) — the credential. */
  staff_session: string
  /** Force past full / blocked days + fixed-date windows (force_book power). */
  ignore_capacity?: boolean
  /** Human reason for the force-book — written to the audit_log row. */
  force_book_reason?: string
  /** Effective gross override as a 2-decimal STRING, e.g. "199.95". */
  override_gross_total?: string
  /** Mandatory reason whenever override_gross_total is set. */
  override_reason?: string
  /** Booking channel (server forces 'agent_dashboard' regardless). */
  booking_channel?: string
  /**
   * true when at least one custom form was left for the customer
   * to complete via their booking link. Those forms carry NO `form_responses`
   * entry; the API stamps the booking's customer-details pending state. Omitted
   * (server default false) when the operator filled every form in.
   */
  customer_completes_forms?: boolean
}

/**
 * Parsed calendar event data returned alongside ical_url (landr-acew).
 * Mirrors the first VEVENT the ICS service emits — all-day semantics,
 * so dates are ISO-8601 date strings (no time component). The widget
 * uses these fields to build Google Calendar and Outlook deep-link URLs
 * without any additional API call.
 *
 * Optional because:
 *   - Older API deploys (pre-landr-acew) do not include the field.
 *   - Bookings whose products carry no date information (e.g. products
 *     awaiting schedule assignment) yield no VEVENT and therefore no
 *     calendar_event block.
 */
export interface BookingCalendarEvent {
  /** Event display title, e.g. "Tandem Classic — Para42". */
  title: string
  /** First day of the booking (ISO-8601, YYYY-MM-DD). */
  start_date: string
  /** Last day of the booking (ISO-8601, YYYY-MM-DD; inclusive). */
  end_date: string
  /** Plain-text event body shown inside the calendar entry. */
  description?: string | null
  /** Location string, typically the operator name or venue. */
  location?: string | null
  /**
   * set for a stay only. 'HH:MM' check-in / check-out wall
   * clock in `timezone` (IANA); `end_date` is then the check-out DAY. The
   * deep links become timed events; absent -> all-day, as before.
   */
  start_time?: string | null
  end_time?: string | null
  timezone?: string | null
}

export interface SubmitBookingResponse {
  /**
   * With what this booking can be paid now, when its products decide it. Null /
   * absent = read `payment_methods`. [] = ask the guest to contact the operator.
   */
  ways_to_pay?: components['schemas']['SubmitBookingResponse']['ways_to_pay']
  /** landr-5h28p.3: what is paid now and the rest (deposit bookings only). */
  charge_plan?: ChargePlan | null
  booking_id: string
  /** present when the cart held a pass — one QR ticket per guest. */
  pass_tickets?: PassTicket[]
  /**
   * Booking lifecycle state, e.g. 'pending'. This is the API's
   * `semantic_state` field — the previous `state` name never existed on
   * the wire (only the mock supplied it), so the success page rendered a
   * blank. Mirrors public_submit_booking's jsonb response.
   */
  semantic_state: string
  /** Pipeline stage code, e.g. 'awaiting_payment'. */
  stage_code?: string
  /** Human-readable next-steps hint, e.g. 'Awaiting operator approval'. */
  next_steps?: string
  /**
   * landr-821d6.3/.7: the booking's current lifecycle stage, customer-facing
   * wording (see CustomerStageLabel below stage_code's sibling `code` is
   * the same value as stage_code). Optional for rolling deploy.
   */
  stage?: CustomerStageLabel
  /** Approval-engine outcome, e.g. 'auto_approved'. */
  approval_outcome?: string
  /** 'agent' when the booking was credited to a sales agent via their link. */
  attribution?: 'agent' | null
  /**
   * landr-5oox.6/E1b: true when a Stripe payment link was generated and
   * sent for this (auto-approved) booking. Optional so the widget tolerates
   * API deploys before E1b lands the field; absent/false both render as
   * "no payment-link line" on the confirmation screen.
   */
  payment_link_sent?: boolean
  /**
   * staff submit only. True when the booking still waits for the
   * customer to fill in custom-form answers (customer_completes_forms). Absent
   * on the public submit and on older API deploys.
   */
  customer_details_pending?: boolean
  /**
   * landr-k9pji.5 (API, landr-k9pji.4 PR #848): how this operator expects to
   * be paid — 'on_site' | 'bank_transfer' | 'online'. Drives Confirmation's
   * payment copy (see PAYMENT_MODE_COPY there). Optional so the widget
   * tolerates an older API deploy that predates the field; Confirmation
   * falls back to today's payment_link_sent-based copy when absent.
   */
  payment_mode?: 'online' | 'bank_transfer' | 'on_site' | null
  /** Set when a credit voucher paid part or all of the booking. */
  voucher_credit?: SubmitVoucherCredit | null
  /** What is left to pay after the voucher part. Decimal string. */
  amount_to_pay?: string | null
  /**
   * The operator's accepted payment methods, the list `payment_mode` is
   * derived from. Optional so the widget tolerates an older API deploy.
   */
  payment_methods?: ('online' | 'bank_transfer' | 'on_site')[] | null
  /**
   * True when the request arrived over the operator's monthly cap on priced
   * bookings and is HELD: received, not confirmed, not an error. The operator
   * decides within the window below. False/absent for every other booking.
   */
  held_over_cap?: boolean | null
  /**
   * ISO timestamp of the enforced deadline for a held request: the earlier of
   * seven days after the request and the end of the first booked day. Present
   * only when `held_over_cap` is true. Always render from this field; never
   * hard-code the window.
   */
  hold_expires_at?: string | null
  /**
   * landr-k9pji.15 (API, landr-k9pji.4 PR #848 review): the operator's raw
   * deposit_percent setting (1..100), or null/absent when no deposit is
   * configured (the future online payment, if any, will ask for the full
   * amount). Lets Confirmation's payment_mode note distinguish "for your
   * deposit" from a plain "a payment link is on its way" instead of always
   * assuming a deposit for every 'online' operator. Optional so the widget
   * tolerates an older API deploy that predates the field.
   */
  deposit_percent?: number | null
  /**
   * Payment terms: false = a cancellation keeps the deposit. Absent on an
   * older API deploy (read as refundable).
   */
  deposit_refundable?: boolean | null
  /**
   * ISO date by which the rest is due (N days before arrival), or null when
   * the operator set no due date or the whole amount is due now.
   */
  balance_due_date?: string | null
  token?: string
  /**
   * Absolute URL to the per-booking iCal/.ics download (landr-3vr5).
   * Exposed by the API so the success page can render an
   * "Add to calendar" button without knowing the API base URL.
   * Optional because older API deploys (pre-landr-3vr5) omit the field.
   */
  ical_url?: string
  /**
   * Parsed calendar event data for building Google Calendar and Outlook
   * deep-link URLs client-side (landr-acew). Present when ical_url is
   * also present and the booking carries at least one dated product.
   * Absent on older API deploys or date-less products.
   */
  calendar_event?: BookingCalendarEvent | null
  /**
   * landr-y31z: outcome of the post-booking confirmation email send.
   * 'sent'     → Gmail delivery confirmed.
   * 'captured' → dev-fallback path (sent_via='dev_fallback'); email saved
   *              but not dispatched externally — treat as success for display.
   * 'failed'   → outbound_emails row exists but send failed (no Gmail
   *              configured, or SMTP error); booking IS saved.
   * 'pending'  → non-auto-approved booking (awaiting operator action), or
   *              enqueue failed before any row was created.
   * Absent on API responses that predate landr-2js5 — treat as 'pending'.
   */
  confirmation_email_status?: 'sent' | 'captured' | 'failed' | 'pending'
  /**
   * landr-nva1a.1/.4: what was booked — the same builder that feeds the
   * confirmation email context, so the success screen and the email agree
   * verbatim. Optional/absent on an older API deploy: Confirmation MUST
   * render exactly today's content (graceful degrade) when this is missing.
   */
  summary?: BookingSummary | null
  /**
   * landr-otml0.1 (API): a one-time credential for
   * `POST /api/public/bookings/{id}/invites/{companion_id}/send`, returned
   * ONCE at submit time — never re-derivable afterward. Present on every
   * submit response (not only invite/join ones); the confirmation screen
   * (landr-otml0.4) needs it to re-send a companion's invite link.
   */
  share_secret?: string
  /**
   * landr-otml0.1 (API): one entry per `companion_kind='separate_guiding'`
   * companion on this booking. Empty array when there are none.
   */
  invites?: InviteSummary[]
  /**
   * landr-otml0.1 (API): the booking group this submission joined, once it
   * has >= 2 live members — null otherwise (ungrouped, or joined a group
   * that dropped back to one member). See GroupSummary's doc.
   */
  group?: GroupSummary | null
  /**
   * landr-otml0.1 (API): present ONLY when this submit carried a `join_ref`
   * that the server could not honour. The booking itself still succeeded —
   * this is surfaced as a soft notice, not a blocking error.
   */
  join_error?: JoinError | null
  /**
   * landr-otml0.2 (API, coordinate): the per-booking customer page
   * (`/t/{token}` briefing) URL — hosts the join-by-reference form the
   * shared-double "add reference later" hint links to. NOT YET on the
   * public submit response as of landr-otml0.4 (confirmed against
   * `booking_submit.py`) — every reader must treat this as optional and
   * simply omit the link when absent, per the epic D6/D5 contract.
   */
  customer_page_url?: string | null
  /**
   * Present only when a booked product requires verification. The
   * upload_token is a scoped token that opens this verification and nothing else.
   */
  verification?: VerificationState | null
}

/** The customer's signed waiver, sent with the booking. */
export interface VerificationWaiver {
  waiver_accepted: boolean
  waiver_signature_name: string
  waiver_locale?: string | null
}

export type VerificationStatus = 'pending' | 'approved' | 'rejected'

/** Verification progress as the customer may see it. */
export interface VerificationState {
  status: VerificationStatus
  licence_uploaded: boolean
  insurance_uploaded: boolean
  note?: string | null
  upload_token?: string | null
}

export type VerificationFileKind = 'licence' | 'insurance'

/**
 * landr-otml0.1 (API) — GET /api/public/invites/{token}. Strict allowlist on
 * the wire (`extra="forbid"`) — no `host_booking_id`, no `companion_id`. 404
 * on every miss: bad token, wrong shape, or a cancelled host booking.
 */
/**
 * landr-frqgv.3 (epic landr-frqgv D1) — GET
 * /api/public/contact-page/{token}/prefill. The contact's OWN
 * name/email/phone/language, scoped to exactly the (operator, contact)
 * pair the token was minted for. Feeds the widget's `?c=<token>` re-book
 * prefill (App.tsx) — unlike InvitePrefill, there is no product_id/dates
 * to jump to; this only seeds the booker's identity fields. `language` is
 * carried on the wire but currently unused by the widget, which stays
 * English-only.
 */
export interface ContactPagePrefill {
  first_name: string | null
  last_name: string | null
  email: string | null
  phone: string | null
  language: string | null
}

export interface InvitePrefill {
  operator_id: string
  /**
   * landr-5lrov: the operator's PUBLIC widget token — the same value the
   * embed snippet carries in `?w=`. The shared invite link is
   * `<base>/i/<token>` and deliberately has no `?w=`, so this is how the
   * widget learns which operator it is rendering. Empty string is possible
   * (operator row without a token) and is treated as "invite unusable".
   */
  widget_token: string
  /**
   * landr-otml0.3 review fix (MINOR 5): nullable on the wire
   * (`InvitePrefillOut.product_id: str | None` — the host's original
   * product can be deleted/deactivated between minting the invite and it
   * being opened). A null here means "prefill everything else, but there is
   * no product to jump to" — the widget falls back to the plain wizard.
   */
  product_id: string | null
  dates: string[]
  /**
   * landr-my6fc.11: the host's fixed-date course window, so an invitee joins
   * the host's tour. Optional for rolling deploy / non-course products.
   */
  fixed_date_window_id?: string | null
  hotel_location_id: string | null
  is_shared_double: boolean
  invitee_first_name: string
  invitee_last_name: string
  host_display_name: string
  host_reference: string
  language: string | null
  /** landr-f987a.3 — same semantics as InviteSummary (live-only deadline, hours 0/null). */
  seat_hold_expires_at?: components['schemas']['InvitePrefillOut']['seat_hold_expires_at']
  seat_hold_hours?: components['schemas']['InvitePrefillOut']['seat_hold_hours']
  seats_were_free?: components['schemas']['InvitePrefillOut']['seats_were_free']
  /**
   * landr-wp8e9.2: beds still free in the inviter's room, the invitee's own bed
   * already counted as taken (floored at 0). null / absent = unknown (no room
   * assignment or unknown capacity, or an API that predates the field) — never
   * blocks. Hand-typed rather than generated so the widget merges before the
   * API half (landr-wp8e9.1).
   */
  host_room_free_beds?: number | null
  /**
   * landr-wp8e9.2: display name of the hotel_room product the inviter booked for
   * the invitee, and its capacity_per_unit. null / absent = unknown (legacy data
   * or an API predating the field); the copy then omits the room name.
   */
  host_room_name?: string | null
  host_room_capacity?: number | null
  /**
   * landr-qw2v8.2: the inviter booked this person WITHOUT a room ("arranges own
   * accommodation"). When true is_shared_double is false and host_room_* are
   * null; the invitee chooses guiding only or their own room. Optional so an
   * API predating the field reads as false.
   */
  own_accommodation?: boolean
}

/**
 * landr-otml0.1 (API) — GET
 * /api/public/operators/{operator_id}/bookings/lookup?ref=<REF>. 404 when the
 * reference doesn't exist for this operator (cancelled/soft-deleted bookings
 * are invisible too). Masking happens in SQL — `masked_name` is the only name
 * data this endpoint will ever return.
 */
export interface BookingLookupResult {
  reference: string
  masked_name: string
  created_at: string
}

/** One product row of BookingSummary.products. */
export interface BookingSummaryProduct {
  product_id: string
  label: string
  qty: number
  selected_days?: string[]
}

/**
 * Activity days (hotel nights excluded). `label` is the localized human
 * form with consecutive runs folded, e.g. "14–16 Sep 2026".
 */
export interface BookingSummaryDates {
  days: string[]
  start: string | null
  end: string | null
  label: string
}

/** One participant of BookingSummary.participants — names from THIS
 * request's payload only, never stored contact rows; no email/phone. */
export interface BookingSummaryParticipant {
  name: string
  is_guiding?: boolean
  /** landr-jsu3n.1: set on non-guiding companions; groups the Party block
   * exactly like the confirmation email. */
  companion_kind?: 'guest' | 'separate_guiding' | null
  /** landr-qw2v8.2: no room booked through us for this separate_guiding companion. */
  own_accommodation?: boolean
}

/**
 * One pickup option of BookingSummary.pickup_locations. landr-5aih0.1: the
 * API now sends the full MeetingPoint block; the extra fields are optional
 * here so an older API response still type-checks.
 */
export interface BookingSummaryPickup extends Partial<MeetingPoint> {
  id: string
  name: string
}

export interface BookingSummaryRoomAddon {
  label: string
  qty: number
}

export interface BookingSummaryRoom {
  label: string
  qty: number
  addons?: BookingSummaryRoomAddon[]
}

export interface BookingSummaryStayWindow {
  check_in: string
  check_out: string
  nights: number
}

export interface BookingSummaryHotel {
  stay_window?: BookingSummaryStayWindow | null
  rooms?: BookingSummaryRoom[]
  total: string
}

/**
 * landr-nva1a.2 (in flight alongside this ticket): per-product
 * "after booking" content — optional rich text (already-sanitized HTML
 * from the dashboard's tiptap editor) and/or a simple link. Both may be
 * set, either may be null. `html` is sanitized again client-side via a
 * scoped DOMPurify instance before rendering (defence in depth — the API
 * already sanitizes on save).
 *
 * landr-nva1a.4 review round: matches the real API shape verbatim
 * (`app/routers/public_bookings.py:BookingSummaryPostBooking`,
 * `booking_emails._build_post_booking` on the sibling landr-nva1a.2
 * branch) — there is NO `label` field on the item itself. The widget
 * derives a heading (when one is shown at all) by looking the
 * `product_id` up in `BookingSummary.products`.
 */
export interface PostBookingLink {
  url: string
  label: string
}

export interface PostBookingContent {
  product_id: string
  html: string | null
  link: PostBookingLink | null
}

/**
 * landr-78i5e.1/.8: one row of `BookingSummary.periods` — the arrival/
 * activity/departure schedule that replaces the raw `selected_days` day
 * chips on the confirmation screen (and, per booking, in the confirmation
 * email — same derivation, see `app/services/booking_periods.py`).
 *
 * Rows arrive already ordered: arrival, then activity periods by
 * `start_date`, then departure. A gap between two booked activity days
 * splits the run into two `activity` rows, so a single consecutive booking
 * yields exactly three rows total. `product_name` is `null` for
 * arrival/departure, and "A + B" when several products share a run's days.
 * `label` is the server-localized display string (falls back to English
 * for locales beyond en/de) — prefer it over building one from `kind`.
 */
export interface BookingPeriod {
  kind: 'arrival' | 'activity' | 'departure'
  start_date: string
  end_date: string
  label: string
  product_name: string | null
  days: number
  meta: Record<string, unknown>
}

/**
 * What was booked (landr-nva1a.1/.4) — built by the same server-side
 * builder that feeds the booking confirmation email, so the success
 * screen and the email agree verbatim. Money fields are bare decimal
 * strings, matching every other estimate/summary figure.
 */
/**
 * landr-1l6hl.4: a LEGACY operator price override explained as one row
 * (`imported_price` for a historical import price, else `price_override`).
 * `amount` = list price − charged price (negative when above list). The
 * operator's reason is staff-only and never in the public payload. Money
 * fields are decimal strings.
 */
export interface PriceAdjustment {
  kind: 'imported_price' | 'price_override'
  label: string
  amount: string
  regular_total: string
  price: string
}

export interface BookingSummary {
  booking_id: string
  booking_reference: string
  operator_name: string
  product_label: string
  products: BookingSummaryProduct[]
  dates: BookingSummaryDates
  participant_count: number
  participants: BookingSummaryParticipant[]
  pickup_location: string | null
  pickup_locations: BookingSummaryPickup[]
  /** landr-5aih0.1 — first pickup location's block, or the all-"" block. */
  meeting_point?: MeetingPoint | null
  hotel: BookingSummaryHotel | null
  line_items: EstimateLineItem[]
  operator_total: string
  hotel_total: string
  /** landr-hzovu.5: absent on an older API. */
  performer_total?: string
  grand_total: string
  currency: string
  savings: SavingLine[]
  savings_total: string
  subtotal_before_savings: string
  amount_due: string
  multi_day_savings: MultiDaySavings | null
  /** landr-fcoh2: see EstimateResponse.surcharges. Absent on an older API. */
  surcharges?: SurchargeLine[] | null
  surcharges_total?: string | null
  subtotal_before_surcharges?: string | null
  /**
   * True when an operator price override replaced the engine price:
   * `amount_due` is then the override and `savings` is empty — the
   * success screen skips the savings congrats card in that case.
   */
  price_overridden?: boolean
  /** landr-1l6hl.4: the legacy override, explained. Absent on an older API. */
  price_adjustment?: PriceAdjustment | null
  /**
   * landr-nva1a.2: per-product after-booking content. Absent until that
   * sibling ticket's API PR merges — Confirmation must tolerate absence
   * (render nothing for step 7 of the success screen).
   */
  post_booking?: PostBookingContent[]
  /**
   * landr-78i5e.1: the arrival/activity/departure periods table — see
   * BookingPeriod. Best-effort/optional: absent or `[]` on an older API
   * deploy, or on a periods_for_booking lookup failure. landr-78i5e.8
   * review fix (MAJOR): Confirmation must not go dateless when this is
   * empty — it falls back to the hotel check-in/check-out stay-window
   * line (the old per-product DayChips are NOT restored; those dates were
   * always redundant with `dates.label` above them).
   */
  periods?: BookingPeriod[]
}

/**
 * One row in the PriceSidebar breakdown (landr-qez0). Returned by
 * POST /api/public/operators/{slug}/products/{id}/estimate (landr-xbqh).
 * `paid_to` mirrors revenue_flows_through_operator: 'operator' means the
 * customer pays the operator at checkout; 'hotel' means the customer
 * settles directly with the hotel on arrival; 'performer' (landr-hzovu.5)
 * means the customer pays the pilot / guide on the day.
 *
 * landr-y3oj.3 codegen note: NOT sourced from the generated
 * `components['schemas']['EstimateLineItem']` (src/types/api.gen.ts). The
 * Python `EstimateLineItem` model types `paid_to: str` (a plain string,
 * not a `Literal["operator", "hotel"]`), so openapi-typescript emits
 * `paid_to: string` — adopting it would lose the literal-union narrowing
 * this interface exists to provide. Codegen gap (needs a `Literal` on the
 * API side to fix at the source), not something to paper over here.
 */
export interface EstimateLineItem {
  product_id: string
  label: string
  qty: number
  /** Units underlying the line (e.g. days, nights). 0 for flat-priced lines. */
  units: number
  /** Per-unit gross as a decimal string ("60.00"). */
  unit_price: string
  /** Total gross for the line (qty × unit pricing) as a decimal string. */
  line_total: string
  paid_to: 'operator' | 'hotel' | 'performer'
  /**
   * landr-hzovu.5: performer lines only — the bare noun for who the customer
   * pays on the day ("Tandem pilot"; the API falls back to "guide"). Absent
   * on an older API and on operator/hotel lines.
   */
  payee_label?: string | null
  /** landr-hzovu.5: operator override text replacing the standard caveat. */
  payment_note?: string | null
  /** An add-on's price unit when it is not once per item; `units` is then nights / guests / both. */
  price_unit?: Exclude<AddonPriceUnit, 'booking'> | null
  /** A stay line's one-off cleaning fee (decimal string), inside line_total but not unit_price. */
  cleaning_fee?: string | null
  /** Offer lines: where the line hangs in the cart tree and which offer made it. */
  line_id?: string | null
  parent_line_id?: string | null
  offer_id?: string | null
  option_key?: string | null
  collection?: OfferCollection | null
  mode?: OfferMode | null
  schedule?: OfferSchedule | null
  /** The guests (refs) a per-person line covers. */
  participant_ids?: string[] | null
  /** An on_site line: what is paid on arrival (decimal string), never part of amount_due. */
  collection_amount?: string | null
  /** The server attached this line itself (a mandatory offer). */
  auto_attached?: boolean | null
  missing_attribute_keys?: string[] | null
  /** landr-zorj8: the bands an age-banded charge (tourist tax) counted its guests by. */
  attribute_bands?: {
    attribute_key: string
    unit?: string | null
    bands: { min: number | null; max: number | null; guests: number }[]
  } | null
}

/**
 * One entry in the applied_rules trace. The widget surfaces tier matches
 * (per_total_days_tier, per_streak_tier, etc.) as small "discount" tags
 * in the sidebar. Other rule kinds (per_day_base, …) are included for
 * transparency but only the tier/discount kinds get a tag. The detail
 * payload is an opaque object — its shape depends on `kind`.
 *
 * landr-qj1g: for per_streak_tier and per_total_days_tier, detail may
 * carry base_tier: { threshold_min: number; amount_per_unit: number } —
 * the first (short-stay) bracket of the schedule. The widget uses this
 * to show "saves €X/day vs standard rate" alongside the applied per-day
 * rate. Absent when the applied tier IS the base tier (no savings).
 *
 * landr-y3oj.3 codegen note: NOT sourced from the generated
 * `components['schemas']['EstimateAppliedRule']` (src/types/api.gen.ts).
 * The generated schema is a strict superset (it also carries
 * rule_id/before/after/skipped/skipped_reason, and types `kind` as plain
 * `string`) — this interface intentionally only declares the two fields
 * the sidebar tag actually reads. Already flagged as a divergence in
 * landr-y3oj.1's handoff; not re-litigated here.
 */
export interface EstimateAppliedRule {
  kind: string
  detail?: Record<string, unknown>
}

/**
 * One add-on line in the request body. `product_id` is the add-on
 * product (not the parent service); the FastAPI route validates the
 * parent ↔ add-on link (its offers) before computing the price.
 */
export interface EstimateAddonLine extends OfferLineWire {
  product_id: string
  qty: number
  /**
   * landr-a27k9.6: the days of a day-pickable companion add-on; the API prices
   * the line on these (inside the booking's days). Absent = the shared days.
   */
  selected_days?: string[]
}

/** landr-qwamg: one language's guide surcharge on a product. */
export interface GuideLanguageSurcharge {
  amount_cents: number
  unit: 'person' | 'booking'
}

export interface EstimateRequestBody {
  selected_days: string[]
  participants_count: number
  addon_lines: EstimateAddonLine[]
  /**
   * landr-nva1a.4: locale for the savings row labels ("Multi-day savings" /
   * "Mehrtagesrabatt" / ...), sent as browserLocale(). Optional — older
   * widget builds omit it and the API falls back to 'en'.
   */
  locale?: string
  /**
   * landr-k9pji.25: the picked slot of the main product, so a start-time
   * price (early-morning discount, sunset surcharge) is quoted exactly as
   * submit charges it. Same meaning as the submit line's fields; omitted
   * when nothing is picked (older APIs ignore them).
   */
  product_availability_id?: string
  slot_start_time?: string
  /**
   * A voucher code to preview against the main product line. Sent only when
   * the customer typed (or arrived with) one; the estimate never consumes it.
   */
  voucher_code?: string
  /**
   * landr-hfvyc.1: ages (0-17) of the children among participants_count, for
   * stays with occupancy pricing. adults = participants_count - length.
   * Omitted = everyone is an adult.
   */
  child_ages?: number[]
  /**
   * The party and the attributes answered so far, keyed by the same refs the
   * offer lines' `participant_id` use, so the API attaches per-person
   * mandatory offers and judges offer rules like submit does.
   */
  guests?: OfferEvaluateGuest[]
  /** The main line's id in the cart tree (`main`): the parent of top-level offer lines. */
  main_line_id?: string
  /**
   * landr-qwamg: one language code per guided participant answered so far, so
   * the API adds the guide-language surcharge. Omitted when nobody is assigned
   * (an older API ignores it).
   */
  participant_languages?: string[]
}

/**
 * Verdict on the voucher code an estimate carried. The API deliberately
 * collapses every reason a code fails (unknown, inactive, expired, exhausted,
 * wrong product) into the single `not_applicable` so the endpoint is no
 * code-guessing oracle.
 */
export type VoucherStatus = 'applied' | 'not_applicable'

/**
 * How much of a cart's operator total a credit voucher pays. Amounts are
 * decimal strings; the totals of the estimate itself stay at full price.
 * Absent for every other code and on an older API.
 */
export interface EstimateVoucherCredit {
  available: string
  amount_applied: string
  remaining_after: string
  amount_to_pay: string
  currency: string
}

/** The credit voucher part of a placed booking (submit response). */
export interface SubmitVoucherCredit {
  amount_applied: string
  remaining_after: string
  /** Calendar date (YYYY-MM-DD) in the operator's timezone. */
  valid_until?: string | null
}

/** landr-k9pji.25: the slot half of an estimate request (see EstimateRequestBody). */
export type EstimateSlotFields = Pick<EstimateRequestBody, 'product_availability_id' | 'slot_start_time'>

/**
 * One "− <label>  <amount>" row of a customer-facing price breakdown
 * (landr-nva1a.1/.4). `kind` is 'multi_day' | 'voucher' | 'perk' |
 * 'discount', plus (landr-1l6hl.4) 'special_price' | 'offer_discount' |
 * 'group_discount' | 'free_spots' when an offer is applied; `amount` is a
 * positive decimal string. `label` is localized server-side for the older
 * kinds and English for the offer kinds — the widget translates those by
 * `kind` (see savingRows.savingLabel). Shared by EstimateResponse.savings,
 * BookingSummary.savings and PublicBookingOffer.savings.
 */
export interface SavingLine {
  kind:
    | 'multi_day'
    | 'voucher'
    | 'perk'
    | 'discount'
    | 'special_price'
    | 'offer_discount'
    | 'group_discount'
    | 'free_spots'
    | 'imported_price'
    | 'price_override'
  label: string
  amount: string
  /** landr-soewf: the operator's explanation of a named weekday / start-time price, in the request locale. */
  description?: string | null
}

/**
 * landr-fcoh2: one "+ <label>  <amount>" row — a price-raising slot / weekday /
 * time-of-day step (weekend surcharge, sundowner). `label` is localized
 * server-side; `amount` is a positive decimal string.
 */
export interface SurchargeLine {
  kind: 'surcharge'
  label: string
  amount: string
  /** landr-soewf: the operator's explanation of a named weekday / start-time price, in the request locale. */
  description?: string | null
}

/**
 * Congrats-card payload (landr-nva1a.1/.4): `days` is the longest
 * consecutive run (streak pricing) or the total priced days (total-days
 * pricing); `amount` is the summed multi-day saving; `consecutive` is
 * true only when every contributing saving came from streak pricing.
 */
export interface MultiDaySavings {
  days: number
  amount: string
  consecutive: boolean
}

/**
 * landr-5h28p: what the guest pays now and the rest, computed by the API from the
 * operator's deposit rules (estimate, submit and /pay responses).
 */
export interface ChargePlan {
  /** Decimal string. */
  amount_now: string
  /** Decimal string. */
  rest_amount: string
  is_deposit: boolean
  deposit_percent?: number | null
  adjusted?: 'none' | 'minimum' | 'rounding' | 'both'
  currency?: string | null
}

/**
 * landr-y3oj.3 codegen note: NOT sourced from the generated
 * `components['schemas']['EstimateResponse']` (src/types/api.gen.ts). The
 * Python model has `model_config = {"extra": "allow"}`, so
 * openapi-typescript adds a `& { [key: string]: unknown }` catch-all and
 * marks `line_items`/`applied_rules` optional (they carry
 * `Field(default_factory=list)` defaults) even though the router always
 * serializes them. Kept hand-written for the required-array + nested
 * literal-type guarantees (see EstimateLineItem/EstimateAppliedRule notes
 * above). Codegen gap, not something to paper over.
 */
export interface EstimateResponse {
  /**
   * With what this cart can be paid now, when its products decide it. Null /
   * absent = the operator setting. [] = nothing: with `payment_conflict` the
   * products have no way in common, without it none of their ways works now.
   */
  ways_to_pay?: components['schemas']['EstimateResponse']['ways_to_pay']
  payment_conflict?: components['schemas']['EstimateResponse']['payment_conflict']
  /** landr-5h28p.3: the pay-now / rest split for this cart; absent/null when no deposit applies. */
  charge_plan?: ChargePlan | null
  line_items: EstimateLineItem[]
  /** Decimal string. Sum of line_items where paid_to='operator'. */
  operator_total: string
  /** Decimal string. Sum of line_items where paid_to='hotel'. */
  hotel_total: string
  /** landr-hzovu.5: Decimal string. Sum of line_items where paid_to='performer'. Absent on an older API. */
  performer_total?: string
  /** Decimal string. operator_total + hotel_total. */
  grand_total: string
  currency: string
  applied_rules: EstimateAppliedRule[]
  /**
   * landr-zenj.1: customer-safe warnings from the pricing engine — neutral
   * mappings, never the raw engine strings (which can carry rule/scheme/
   * product UUIDs). Empty when nothing was flagged. Always present (the
   * router emits it on every response, never omitted).
   */
  warnings: string[]
  /**
   * landr-zenj.1: true when at least one line could not be priced at all
   * (a per_total_days_tier gap the booked length falls into, a scheme with
   * no active rules, or a deleted/missing scheme) — the reachable
   * misconfigurations that used to silently price at gross_total 0.00 as
   * if it were a real, bookable price. The totals above are NOT a quote
   * when this is true: PriceSidebar MUST block the breakdown behind an
   * explanatory message instead of rendering €0 (or any total) as
   * bookable, and BookingForm MUST disable the Confirm CTA. POST
   * …/bookings independently hard-fails 422 {"error":"un_priceable"} for
   * the same conditions (fail-closed server-side either way), but the
   * widget must not let the customer attempt — and be confused by — a
   * doomed submit. Always present, defaults false.
   */
  un_priceable: boolean
  /**
   * landr-nva1a.4: savings breakdown over OPERATOR-paid lines, computed
   * server-side once (booking_savings.py) from applied_rules — the widget
   * only renders. `amount_due` === `operator_total` when present (hotel
   * lines are never discounted, so `hotel_total` stays a separate,
   * un-discounted figure); `subtotal_before_savings` === `amount_due` +
   * `savings_total`. All optional/absent on an older API deploy — every
   * caller MUST tolerate absence and fall back to today's rendering
   * (no Subtotal row, no savings rows, total labelled as before).
   */
  savings?: SavingLine[] | null
  savings_total?: string | null
  subtotal_before_savings?: string | null
  amount_due?: string | null
  /**
   * Offer lines collected on arrival (collection = on_site): their sum, as a
   * decimal string. Excluded from every other total, amount_due included.
   */
  on_site_total?: string | null
  multi_day_savings?: MultiDaySavings | null
  /**
   * landr-fcoh2: itemised surcharges; `subtotal_before_surcharges` +
   * `surcharges_total` === `subtotal_before_savings`. Absent on an older API.
   */
  surcharges?: SurchargeLine[] | null
  surcharges_total?: string | null
  subtotal_before_surcharges?: string | null
  /**
   * Present only when the product is a stay: check-in / check-out, nights,
   * the cleaning fee and every rule the range breaks (`errors`, the same
   * codes the submit refuses with). Checkout is blocked while errors exist.
   */
  stay?: StayEstimate | null
  /**
   * Verdict on `voucher_code` from the request; null/absent when the request
   * carried no code (or the API predates vouchers in the estimate).
   */
  voucher_status?: VoucherStatus | null
  /** Set when the code is a usable credit voucher. */
  voucher_credit?: EstimateVoucherCredit | null
}

// ─── Hotel room-request reply loop (landr-em0r / landr-em0r.9) ──────────────
//
// Hand-written, NOT sourced from src/types/api.gen.ts. Originally built
// against the epic's frozen HTTP contract (landr-em0r description, section
// 7) before the API PR (landr-em0r.8) landed — the same house convention
// getBookingByToken/PublicBookingOffer already follows.
//
// RECONCILED against the real generated schema in landr-em0r.13 (the router
// merged in landr-em0r.8, commit 381026e). DECISION: kept hand-written —
// see src/api/approvalReplyTypes.contract.test.ts for the field-by-field
// compile-time proof and the one documented gap (`current_response.decision`
// is typed as a bare `string` on the API side, not the shared
// `ApprovalDecision` literal its two sibling `decision` fields use — DB
// CHECK-constrained at runtime, but not schema-guaranteed; flagged as a
// landr-api follow-up, not fixed here). Everything else below matches the
// generated components["schemas"][...] shapes exactly.

/**
 * Lifecycle state of a `booking_approval_requests` row, as returned by
 * `GET /api/public/approval-requests/{token}`. `open` and `answered` both
 * render the reply form (answered shows the recorded answer first, with a
 * "Change my answer" affordance); the other four are read-only named
 * terminal cards and NEVER a bare/opaque error.
 */
export type ApprovalRequestState =
  | 'open'
  | 'answered'
  | 'closed_confirmed'
  | 'closed_cancelled'
  | 'superseded'
  | 'expired'

/**
 * The hotel's answer. Maps 1:1 to the three reply-email buttons /
 * `/reply/{token}/{intent}` URL segments: yes → confirmed,
 * no → declined, changes → confirmed_with_changes.
 */
export type ApprovalDecision =
  | 'confirmed'
  | 'declined'
  | 'confirmed_with_changes'

/** Branding fields for the confirm page (epic decision g — branded per operator). */
export interface ApprovalRequestOperator {
  name: string
  logo_url: string | null
  primary_color: string | null
  phone: string | null
}

export interface ApprovalRequestResponder {
  location_name: string
}

export interface ApprovalRequestRoomLine {
  qty: number
  label: string
}

/** Allowlisted booking fields only — no prices, no customer PII (epic section 7). */
export interface ApprovalRequestBooking {
  reference: string
  check_in: string
  check_out: string
  nights: number
  guests_count: number
  room_lines: ApprovalRequestRoomLine[]
}

/** The currently-recorded answer, present only when `state === 'answered'`. */
export interface ApprovalRequestCurrentResponse {
  decision: ApprovalDecision
  comment: string | null
  responder_name: string | null
  responded_at: string
}

/**
 * `GET /api/public/approval-requests/{token}` response body. Read-only —
 * fetching this must NEVER record anything (prefetcher-safety layer 2 of 4,
 * epic section 4). `confirm_nonce` exists only in this body and is required
 * by the POST below (prefetcher-safety layer 3).
 */
export interface ApprovalRequestContext {
  state: ApprovalRequestState
  can_respond: boolean
  locale: string
  request_ref: string
  confirm_nonce: string
  /**
   * Which ask this is (landr-xtkae.16): 'partner' = the manual "Ask partner"
   * request, which may go to a driver — the page then drops hotel/rooms
   * wording. Optional/nullable: an API that predates the field omits it, and
   * the page then behaves as a hotel request.
   */
  branch?: string | null
  operator: ApprovalRequestOperator
  responder: ApprovalRequestResponder
  booking: ApprovalRequestBooking
  current_response: ApprovalRequestCurrentResponse | null
}

/** `POST /api/public/approval-requests/{token}/response` request body. */
export interface ApprovalReplyRequestBody {
  decision: ApprovalDecision
  comment: string | null
  responder_name: string | null
  confirm_nonce: string
}

/**
 * `POST /api/public/approval-requests/{token}/response` 200 response.
 * `already_recorded: true` means the same decision + normalised comment was
 * already on file — no new row, no duplicate notification (epic decision d).
 * A 422 (`invalid_confirm_nonce` / `comment_required_for_changes`) throws an
 * `HttpError` instead of resolving this type — see submitApprovalReply.
 */
export interface ApprovalReplyResult {
  ok: boolean
  state: ApprovalRequestState
  decision: ApprovalDecision
  recorded_at: string
  already_recorded: boolean
  booking_advanced: boolean
  superseded_previous: boolean
}
