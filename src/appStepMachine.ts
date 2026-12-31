/**
 * Pure step-machine helpers for App.tsx. Kept in a sibling .ts file so
 * the react-refresh/only-export-components ESLint rule stays happy
 * (App.tsx exports a React component as default — adding non-component
 * exports there would trigger the rule and block CI).
 */
import type { Departure } from '@/lib/departure'
import type { AccommodationMode } from '@/components/booking/AccommodationStep'
import type { RoomSelection } from '@/components/booking/accommodationCalc'
// landr-uwvl: the step machine + the persistent draft carry the three
// party maps keyed by STABLE PartyMemberId, never by party index — they
// outlive DetailsStep roster edits, which renumber the index space. The
// positional twins (RoomAssignmentMap / OccupantAgeMap / BreakfastMap) never
// leave AccommodationStep; App.tsx converts at the seam. See partyIdentity.ts.
import type {
  PartyAssignmentMap,
  PartyBreakfastMap,
  PartyAcceptedLanguagesMap,
  PartyLanguageMap,
  PartyOccupantAgeMap,
} from '@/components/booking/partyIdentity'
import type { OfferPick } from '@/components/booking/offerCart'
import type { BookingSelection } from '@/components/booking/BookingForm'
import type { VerificationInput } from '@/components/booking/verification'

import type {
  BookerDetails,
  CompanionDetails,
  ParticipantDetails,
} from '@/components/booking/detailsTypes'
import { hasFixedStartTimes } from '@/components/booking/slotKey'
import { maxPartySize, seatsNeeded } from '@/lib/seatHold'
import type { Product, ProductGroup, ProductKind, SubmitBookingResponse,
} from '@/api/types'
import type {
  FlowGuestAttribute,
  FormResponseEntry,
  ProductFlowResponse,
} from '@/api/flowTypes'
import {
  buildFlowPlan,
  isBookableKind,
  planHasParticipantsFirst,
  productHasHotelOffering,
  type FlowStep,
  type FlowStepKind,
  type RemoteFlow,
} from './flowPlan'

/**
 * landr-nmed: the persistent booking-draft of all downstream data the
 * customer has already entered. App.tsx holds ONE of these in state for the
 * whole flow; it survives ALL step navigation (breadcrumb jumps included) and
 * re-seeds the downstream steps on the way forward.
 *
 * Without this, jumping back to Dates (or the product crumb) and clicking
 * Continue rebuilt the details step from scratch and wiped the booker +
 * participants + companions + accommodation + declarations the customer had
 * already typed. This generalises the landr-b3g5 "Back from downstream"
 * restore (which only covered ADJACENT back-steps) to arbitrary breadcrumb
 * jumps to the two earliest steps.
 *
 * Every field is optional — the draft only carries what the customer has
 * actually reached/entered so far. Re-validation / re-clamping (e.g. room
 * assignment when a date change alters the day count) happens where the
 * downstream step re-seeds (AccommodationStep already re-clamps room add-ons
 * against capacity — landr-u4fl); the identities (names) are always kept.
 */
export interface BookingDraft {
  /**
   * Units of one product, carried over when the guest takes the other product
   * out of a cart that cannot be paid together. `max` is what the guest had
   * picked. Only applies while that product is the one being booked.
   */
  lineQuantity?: { productId: string; quantity: number; max: number }
  /**
   * landr-rmcsu.5: the group size (seats needed on every day — guiding
   * participants + held separate_guiding invitees) from the dates step's
   * "How many of you?" stepper. Re-seeds that stepper, drives the seat-aware
   * calendar, and pre-creates participant rows on the details step. Re-set to
   * the real need whenever the details step confirms, so a later "Change
   * dates" judges days against the party actually entered.
   */
  partySize?: number
  booker?: BookerDetails
  participants?: ParticipantDetails[]
  companions?: CompanionDetails[]
  // Accommodation slice — re-seeds AccommodationStep on the way forward.
  hotelLocationId?: string | null
  accommodationRooms?: RoomSelection[]
  addons?: OfferPick[]
  includeHotel?: boolean
  isSharedDouble?: boolean
  accommodationMode?: AccommodationMode
  roomAssignment?: PartyAssignmentMap
  occupantAgeMap?: PartyOccupantAgeMap
  roomProductNames?: Record<string, string>
  breakfastMap?: PartyBreakfastMap
  // Intermediate-step provenance + their entered values.
  pickupLocationId?: string | null
  // Declarations slice — re-seeds DeclarationsStep on the way forward.
  customerDeclarations?: Record<string, true> | null
  customerLanguages?: string[] | null
  customerOtherLanguages?: string | null
  /**
   * landr-de6ej: optional free-text comment first collected on DetailsStep's
   * "Anything we should know?" field.
   *
   * landr-n6ii3: unlike booker/participants/companions it is NOT threaded
   * through the Step union at all — every step from 'details' onward
   * (pick-accommodation, pick-pickup, assign-languages,
   * custom-form, fill-form) renders the shared CustomerCommentField reading
   * and writing this slot DIRECTLY via App.tsx's mergeDraft, on every
   * keystroke (not gated behind that step's Continue), so an edit made on
   * any step survives a breadcrumb jump or reload without the customer
   * having to press Continue again. This is the single source of truth:
   * DetailsStep itself still buffers the comment in local state until its
   * own Continue (like booker/participants/companions), but every step
   * after it reads/writes here straight away. BookingForm ('fill-form')
   * submits this value as `customer_comment`.
   * Persists across reloads via bookingPersistence.ts like every other
   * draft slice (unlike memberPerkOtp, which deliberately does not).
   */
  customerComment?: string | null
  // landr-71kz.3: per-custom-form answers, keyed by form key → (field key →
  // value). PLUMBING ONLY for this child — the BookingDraft carries the slot
  // and the persistence layer round-trips it, but the CustomFormStep that reads
  // /writes it lands in landr-71kz.4. Survives breadcrumb jumps + reloads exactly
  // like every other draft slice. Empty/undefined until the customer answers a
  // custom form.
  customFormAnswers?: Record<string, Record<string, unknown>>
  /**
   * landr-kcxx5.8: the SUBMITTED form_responses entries (hidden fields pruned,
   * per-person answers included), keyed by form_key — what CustomFormStep built
   * on confirm. `customFormAnswers` above is only the RAW answers for re-seeding
   * the renderer; without this slot a reload lost the entries of every form the
   * customer had already confirmed, so a multi-form submit carried only the
   * last form. Written/cleared in lock-step with `customFormAnswers`; a form the
   * operator hands to the customer (staff mode) has no entry here.
   */
  customFormResponses?: Record<string, FormResponseEntry>
  /**
   * landr-r6e5x.4 / epic decision D3: which offered guide language each party
   * member was assigned to, keyed by stable PartyMemberId (participants and
   * companions alike). Written by the custom-form step's assignment board and
   * read back on the review step, where BookingForm turns it into each
   * participant's / companion's `language` on the submit body.
   *
   * Identity-keyed for the same reason the room/age/breakfast maps are: a
   * roster edit in DetailsStep renumbers positions, and a positional key would
   * hand one person another person's language (landr-uwvl). App.tsx converts
   * at the seam with toIdentityKeyed / toIndexKeyedOrUndefined.
   */
  participantLanguages?: PartyLanguageMap
  /**
   * landr-hdk4y.2: each guided participant's answer to "which other guiding
   * languages would also work?" (identity-keyed like `participantLanguages`).
   * Written by the language step, read back at review. `[]` = only the main
   * language. Never trusted as-is: the submit re-derives who is asked and which
   * values are valid from the current cart (see secondLanguage.ts).
   */
  participantAcceptedLanguages?: PartyAcceptedLanguagesMap
}

/**
 * Inputs for the persistent PriceSidebar (landr-qez0). Returns null
 * when the current step is BEFORE pick-selection (i.e. pick-product) or
 * AFTER fill-form (confirmed). For pick-selection where the customer
 * hasn't yet committed dates/slots we still show the sidebar — the
 * pricing engine handles 0 selected_days by emitting a base/fixed total
 * (or 0) so the customer sees a placeholder until they pick.
 *
 * For non-service product kinds (digital_good, gift_card, …) we
 * suppress the sidebar — those flows render the ShopComingSoonStub and
 * don't take a booking, so quoting a price would be misleading.
 *
 * participantNames (landr-8c03): once DetailsStep has been completed we
 * pass the list of first names down so the sidebar can label the line
 * items with "Ada, Grace + 1 other" instead of just "1×". Empty before
 * DetailsStep so the sidebar falls back to the count-only labels.
 */
export interface SidebarInputs {
  product: Product
  selectedDays: string[]
  /** Defaults to 1 before DetailsStep confirms. */
  participantCount: number
  participantNames: string[]
  accommodationRooms: RoomSelection[]
  addons: OfferPick[]
}

export type Step =
  | { name: 'pick-product' }
  /**
   * landr-d8rg.4: category entrance — shown when the operator has more than
   * one non-empty product group AND no ?group= / ?product= deep link is set.
   * The groups array comes from listProductGroups (landr-d8rg.1) fetched at
   * boot. Selecting a group transitions to pick-product scoped to that group.
   * sidebarInputsForStep returns null (no product chosen yet, no price).
   */
  | { name: 'pick-category'; groups: ProductGroup[] }
  /**
   * landr-d8rg.4: product detail page — shown when a card is selected from
   * pick-product (or via a ?product= deep link). The customer can review the
   * product and hit the "Book" CTA to enter the existing afterSelection flow.
   * sidebarInputsForStep returns null (no date/selection yet — landr-hpyn
   * convention: price only after dates are committed).
   * groups is optional (set when the user came from a category, so Back can
   * return to the scoped pick-product with the same group filter).
   */
  | { name: 'product-detail'; product: Product; groups?: ProductGroup[] }
  // landr (breadcrumb): `selection` carries the previously-committed dates/slot
  // when the customer navigates BACK to this step (via the breadcrumb or the
  // back affordance). The date pickers re-seed from it so the customer sees and
  // can edit their prior choice instead of starting from scratch. Undefined on
  // the initial forward visit (no prior selection to restore).
  | {
      name: 'pick-selection'
      product: Product
      selection?: BookingSelection
      /**
       * Set when the customer arrived by tapping an "Also available" row on
       * another product's date step: the day (and start time) to preselect on a
       * picker that cannot be seeded from a `selection`.
       */
      carry?: AlternativeCarry
    }
  // landr-7jgo: a single-product deep link (?product=<slug>) that resolved to
  // a SOLD-OUT product. The product is always rendered (informational "Fully
  // booked" state), but with NO date picker and NO Select CTA — there is
  // nothing to book. Only reachable via a deep link; the catalogue overview
  // hides sold-out products (or shows them as inline cards when the embed
  // opts in via show_sold_out), never as this standalone step.
  | {
      name: 'fully-booked'
      product: Product
      /** landr-f210e.5: reached from a cross-sell hint card -- the notice names the carried days. */
      fromHint?: boolean
    }
  // landr-8c03 (was 'participants' / landr-mbge): collects full booker
  // + participant details right after dates. The booker fields and the
  // participants array thread through every downstream step + the
  // submit payload. Replaces the count-only ParticipantsStep.
  //
  // landr-b3g5: optional booker + participants carry over when the
  // customer hits Back from a downstream step. They seed the form so
  // previously entered data isn't wiped on re-mount. Undefined on the
  // initial forward visit (no prior data to restore).
  //
  // landr-rmcsu.6: `selection` is undefined when the operator's flow runs
  // participants BEFORE the dates step (participantsBeforeSelection) and the
  // customer has not picked dates yet. When present on that order it is the
  // previously committed selection, carried so the dates step that follows
  // re-seeds from it.
  | {
      name: 'details'
      product: Product
      selection?: BookingSelection
      booker?: BookerDetails
      participants?: ParticipantDetails[]
      // landr-87n9.3: non-guiding companions carry over on Back-restore.
      companions?: CompanionDetails[]
      /**
       * A day/start time carried over from an "Also available" switch while
       * participants run first: handed on to the dates step that follows.
       */
      carry?: AlternativeCarry
    }
  // The 'About your guests' interstitial: right after the party step, once
  // per booking, only when the product (or an offer that can be shown for it)
  // asks for per-guest attributes. Not a breadcrumb crumb: it is part of
  // finishing the party step, and Back returns to it.
  | {
      name: 'guest-attributes'
      product: Product
      selection: BookingSelection
      booker: BookerDetails
      participants: ParticipantDetails[]
      companions: CompanionDetails[]
      attributes: FlowGuestAttribute[]
    }
  // landr-yf0n: optional initialHotelLocationId / accommodationRooms /
  // addons / includeHotel let AccommodationStep re-seed its internal
  // state when the customer hits Back from a downstream step. Undefined
  // on the initial forward visit (no prior data to restore).
  // landr-ffyg.2: isSharedDouble + accommodationMode carry the top-level
  // accommodation mode so back-nav restores the chosen mode (guiding-only
  // / package / shared-double). isSharedDouble is the persisted submit
  // flag (true only for the shared-double mode).
  | {
      name: 'pick-accommodation'
      product: Product
      selection: BookingSelection
      booker: BookerDetails
      participants: ParticipantDetails[]
      // landr-87n9.3: non-guiding companions thread through so the
      // whole-party room assignment + occupancy gating has them.
      companions: CompanionDetails[]
      hotelLocationId?: string | null
      accommodationRooms?: RoomSelection[]
      addons?: OfferPick[]
      includeHotel?: boolean
      isSharedDouble?: boolean
      accommodationMode?: AccommodationMode
      // landr-gb2f.2 / landr-87n9.3: persisted WHOLE-PARTY → room assignment
      // (unified index space: participants 0..P-1, companions P..P+C-1) for
      // back-nav restoration of the chips/units layout.
      roomAssignment?: PartyAssignmentMap
      // landr-doam.1: per-occupant age band + age for back-nav restoration.
      occupantAgeMap?: PartyOccupantAgeMap
      // landr-gb2f.5: room product display names for the review labels.
      roomProductNames?: Record<string, string>
      // landr-a4fy: per-occupant breakfast flag map for back-nav restoration.
      breakfastMap?: PartyBreakfastMap
    }
  // landr-yf0n: optional pickupLocationId lets PickupLocationPicker re-
  // seed its radio selection on back-nav re-entry. hotelLocationId remembers
  // which upstream step the customer originally confirmed through so the
  // back-nav routing can hop back through the same intermediate steps instead
  // of jumping straight to DetailsStep.
  // landr-sbhz.4: isSharedDouble threads through for back-nav restoration.
  | {
      name: 'pick-pickup'
      product: Product
      selection: BookingSelection
      booker: BookerDetails
      participants: ParticipantDetails[]
      // landr-87n9.3: companions roster threads through.
      companions: CompanionDetails[]
      accommodationRooms: RoomSelection[]
      addons: OfferPick[]
      pickupLocationId?: string | null
      hotelLocationId?: string | null
      includeHotel?: boolean
      isSharedDouble?: boolean
      accommodationMode?: AccommodationMode
      // landr-gb2f.2: carry the assignment through the pickup step so the
      // back-nav into pick-accommodation restores it.
      roomAssignment?: PartyAssignmentMap
      // landr-doam.1: carry the age map through the pickup step.
      occupantAgeMap?: PartyOccupantAgeMap
      // landr-gb2f.5: room product display names for the review labels.
      roomProductNames?: Record<string, string>
      // landr-a4fy: carry the breakfast map through the pickup step.
      breakfastMap?: PartyBreakfastMap
    }
  // landr-71kz.10: the legacy hardcoded `declarations` Step variant has been
  // retired. Para42's eligibility declarations are now an operator-configured
  // `custom_form` step (form_key `customer_declarations`), rendered by the
  // `custom-form` Step variant below and submitted as `form_responses` — the
  // server mirrors that form into bookings.customer_declarations +
  // customer_language. The data path replaces the constant-driven branch.
  //
  // landr-71kz.3: a single operator-defined custom form, carrying its library
  // `formKey`. PLUMBING ONLY here — the field renderer + submit wiring land in
  // landr-71kz.4; for now this variant exists so the Step union, the plan walk,
  // and the persisted-draft schema all carry it. Threads the same provenance bag
  // every other downstream step does, so back-nav restores the upstream state.
  // `initialAnswers` re-seeds the (future) renderer on back-nav from the draft's
  // customFormAnswers[formKey] slice.
  | {
      name: 'custom-form'
      product: Product
      selection: BookingSelection
      booker: BookerDetails
      participants: ParticipantDetails[]
      companions: CompanionDetails[]
      pickupLocationId: string | null
      accommodationRooms: RoomSelection[]
      addons: OfferPick[]
      hotelLocationId?: string | null
      includeHotel?: boolean
      isSharedDouble?: boolean
      accommodationMode?: AccommodationMode
      roomAssignment?: PartyAssignmentMap
      occupantAgeMap?: PartyOccupantAgeMap
      roomProductNames?: Record<string, string>
      breakfastMap?: PartyBreakfastMap
      // landr-71kz.3: which operator form this step renders.
      formKey: string
      // landr-71kz.4 (forward-compat): prior answers for back-nav restoration.
      initialAnswers?: Record<string, unknown>
    }
  // landr-yf0n: hotelLocationId / includeHotel remember
  // the upstream path so the BookingForm back button can restore the
  // intermediate steps with their previously confirmed state.
  // landr-sbhz.4: isSharedDouble threads through so the back button
  // from fill-form restores the shared-double tick on re-entry.
  /**
   * landr-r6e5x.4 / epic decision D3: the per-participant guide-language
   * assignment board, as its OWN step between the middles and the custom-form
   * chain.
   *
   * It is NOT a custom-form field. The API validates `participants[].language`
   * on EVERY public submit (`assert_participant_languages`, landr-r6e5x.2) —
   * unconditionally, with no dependence on the operator's flow — so a widget
   * that only collected languages inside a custom form would dead-end with a
   * 422 on every product that has no such form. Operators genuinely have those:
   * at review time kayak-demo had none of 3 products with a custom form, and
   * para42 6 of 13. The step therefore runs whenever the selected product
   * offers a guide language (landr-p68d2: per-product `guide_languages`,
   * falling back to the platform default when absent). landr-pv2r1 (E3): the
   * one exception is an "any language" product (`guide_languages = []`) —
   * the API treats participant languages as optional there, so the step is
   * skipped.
   *
   * It sits BEFORE the custom-form chain so a flow that also declares a
   * `language` field can mirror the board's answer rather than ask twice.
   *
   * Carries the identical provenance bag as `fill-form`, so the forward and
   * backward walks thread state through it unchanged.
   */
  | {
      name: 'assign-languages'
      product: Product
      selection: BookingSelection
      booker: BookerDetails
      participants: ParticipantDetails[]
      companions: CompanionDetails[]
      pickupLocationId: string | null
      accommodationRooms: RoomSelection[]
      addons: OfferPick[]
      hotelLocationId?: string | null
      includeHotel?: boolean
      isSharedDouble?: boolean
      accommodationMode?: AccommodationMode
      roomAssignment?: PartyAssignmentMap
      occupantAgeMap?: PartyOccupantAgeMap
      roomProductNames?: Record<string, string>
      breakfastMap?: PartyBreakfastMap
    }
  /**
   * The billing-address step (landr-rw8i2): the invoice address the review
   * used to collect, as its OWN step right before Review, so Review only ever
   * shows finished data. Carries the identical provenance bag as `fill-form`
   * (PreReviewArgs), so the forward and backward walks thread state through it
   * unchanged. Shown in every flow that reaches Review (staff mode included,
   * where the address is optional).
   */
  | ({ name: 'billing-address' } & PreReviewArgs)
  | {
      name: 'fill-form'
      product: Product
      selection: BookingSelection
      booker: BookerDetails
      participants: ParticipantDetails[]
      // landr-87n9.3: companions roster — BookingForm sends it as the
      // top-level companions[] and maps the assignment-map tail
      // (indices >= participants.length) onto each companion's
      // room_product_id + room_unit_index on submit.
      companions: CompanionDetails[]
      pickupLocationId: string | null
      accommodationRooms: RoomSelection[]
      addons: OfferPick[]
      hotelLocationId?: string | null
      includeHotel?: boolean
      isSharedDouble?: boolean
      accommodationMode?: AccommodationMode
      // landr-gb2f.2 / landr-87n9.3: WHOLE-PARTY assignment BookingForm maps
      // onto each participant + companion's room_product_id + room_unit_index
      // on submit (unified index: participants first, companions after).
      roomAssignment?: PartyAssignmentMap
      // landr-doam.1: per-occupant age band + age threaded to BookingForm
      // for populating occupant_age_band + occupant_age on submit.
      occupantAgeMap?: PartyOccupantAgeMap
      // landr-gb2f.5: raw per-room add-on map threaded to BookingForm so
      // the review can show which room unit has breakfast vs not.
      // landr-gb2f.5: room product display names for the review labels.
      roomProductNames?: Record<string, string>
      // landr-a4fy: per-occupant breakfast flag map threaded to BookingForm
      // for has_breakfast on each Participant / Companion in the submit body.
      breakfastMap?: PartyBreakfastMap
      // landr-sbhz.3: declarations confirmed upstream by DeclarationsStep.
      // Only present when the operator requires declarations.
      customerDeclarations?: Record<string, true> | null
      // landr-87n9.4: replaces customerLanguage (single) with the multi-select
      // BCP-47 list and the free-text "other languages" field.
      customerLanguages?: string[] | null
      customerOtherLanguages?: string | null
    }
  // landr-otml0.4: isSharedDouble carries through from the review step so
  // the confirmation screen can show the "add reference later" hint when
  // the booker chose shared-double but never confirmed a reference (no
  // `group` and no `join_error` on the response either).
  | {
      name: 'confirmed'
      response: SubmitBookingResponse
      email: string
      isSharedDouble?: boolean
      // landr-h0opd.3: the booked product's share_reference_enabled flag,
      // captured at submit time (the confirmed step carries no product).
      shareReferenceEnabled?: boolean
      // landr-3knn9: the main product's kind, captured at submit time, so the
      // confirmation words a stay's people as guests (the response has none).
      productKind?: ProductKind | null
      // The booked timed tours (boarding, start, minimum), captured at
      // submit time like productKind.
      departures?: Departure[]
    }

/**
 * landr-ffyg.2: derive the top-level accommodation mode from an
 * AccommodationStep onConfirm payload, for back-nav restoration. The
 * three arguments AccommodationStep reports fully determine the mode:
 *
 *   - isSharedDouble === true            → 'shared-double' (hotel set, no rooms)
 *   - hotelLocationId === null           → 'guiding-only'  (opt-out, no hotel)
 *   - otherwise (hotel set, rooms picked)→ 'package'
 *
 * Kept here (not in App.tsx) so App.tsx stays component-only for the
 * react-refresh/only-export-components rule.
 */
export function deriveAccommodationMode(
  hotelLocationId: string | null,
  isSharedDouble: boolean | undefined,
): AccommodationMode {
  if (isSharedDouble) return 'shared-double'
  if (hotelLocationId === null) return 'guiding-only'
  return 'package'
}

// ─── Plan walks (landr-71kz.3, remote flow activated in landr-71kz.10) ────────
//
// The routing helpers below are thin plan-index WALKS over the FlowStep[] the
// funnel is configured with, instead of hardcoded `if (hotel) … else if (pickup)
// …` ladders. With a null/absent remoteFlow `buildFlowPlan` yields the LEGACY
// plan, so the walk reproduces today's routing bit-for-bit — proven by the
// equivalence suite in flowPlan.equivalence.test.ts.
//
// landr-71kz.10: the helpers now take an OPTIONAL `remoteFlow`. When App.tsx has
// fetched a product's operator-configured flow, it threads it here so the plan
// includes `custom_form` steps in their configured positions. The forward
// routing into a custom-form step is driven by `customFormKeysBeforeReview`
// (which reads the formKeys off the plan); the BACKWARD walks treat `custom_form`
// like any other middle step (always live; reconstructed via the `custom-form`
// Step variant). When `remoteFlow` is undefined/null every helper falls back to
// the legacy plan — identical to before this change.
//
// Two gates stay RUNTIME decisions applied during the walk, exactly as today —
// they are NOT pruned from the plan, because the plan is the declared order, not
// the per-booking realised path:
//
//   - `pickup` is SKIPPED when a hotel was booked (hotelLocationId != null): the
//     hotel becomes the pickup point (landr-4r80). On the back-nav walk the same
//     gate means a booked hotel hops back PAST pickup to accommodation.
//   - `accommodation` is present in the plan iff the product offers a hotel; the
//     back-nav walk treats a hotel-offering product as having passed THROUGH
//     accommodation even on the guiding-only opt-out (matching today's
//     stepBeforeReview, which routes guiding-only opt-outs back to accommodation).
//

/**
 * The middle step kinds (everything strictly between participants and review)
 * of the plan for a product + (optional) remote flow. The pinned frame
 * (selection, participants, review) is dropped because the routing helpers only
 * ever choose among the middle steps + the review terminus. With `remoteFlow`
 * absent this is the legacy plan; with it present, `custom_form` steps appear
 * in their configured order.
 */
function planMiddleKinds(
  product: Product,
  remoteFlow?: RemoteFlow | null,
): FlowStepKind[] {
  const plan: FlowStep[] = buildFlowPlan(product, {}, remoteFlow ?? null)
  return plan
    .map((m) => m.kind)
    .filter((k) => k !== 'selection' && k !== 'participants' && k !== 'review')
}

/**
 * landr-71kz.10: the ordered library keys of the `custom_form` steps in the
 * plan, in their configured positions. Empty when there is no remote flow (the
 * legacy plan never contains a custom_form). Drives the FORWARD routing into the
 * custom-form step chain before review.
 */
export function customFormKeysBeforeReview(
  product: Product,
  remoteFlow?: RemoteFlow | null,
): string[] {
  const plan: FlowStep[] = buildFlowPlan(product, {}, remoteFlow ?? null)
  return plan
    .filter((m): m is FlowStep & { formKey: string } =>
      m.kind === 'custom_form' && typeof m.formKey === 'string',
    )
    .map((m) => m.formKey)
}

/**
 * Staff mode: the product's custom forms (in plan order) that have no
 * form_response yet, with their display names. These are the forms the customer
 * completes via their booking link, derived at render time so a reload (which
 * drops the in-memory responses) can never disagree with what the submit sends.
 * `undefined` when there is nothing to list.
 */
export function customFormsWithoutResponse(
  product: Product,
  flow: ProductFlowResponse | null | undefined,
  formResponses: readonly { form_key: string }[],
): { form_key: string; name: string }[] | undefined {
  const names = new Map<string, string>()
  for (const m of flow?.steps ?? []) {
    if (m.kind === 'custom_form' && m.form && typeof m.form.name === 'string') {
      names.set(m.form.key, m.form.name)
    }
  }
  const answered = new Set(formResponses.map((r) => r.form_key))
  const left = customFormKeysBeforeReview(product, flow ?? null)
    .filter((key) => !answered.has(key))
    .map((key) => ({ form_key: key, name: names.get(key) || key }))
  return left.length > 0 ? left : undefined
}

/**
 * landr-rmcsu.6: does this product's flow run the participants step BEFORE the
 * dates step? Only when the operator stored the participants row ahead of the
 * selection row (see buildFlowPlan); the legacy plan and every other flow keep
 * today's dates-first order. Either way every middle step runs after BOTH.
 */
export function participantsBeforeSelection(
  product: Product,
  remoteFlow?: RemoteFlow | null,
): boolean {
  return planHasParticipantsFirst(buildFlowPlan(product, {}, remoteFlow ?? null))
}

/**
 * landr-rmcsu.6: the frame step the middles walk back to — the step that ran
 * SECOND of {dates, participants}: `details` on today's order, the dates step
 * (with its committed selection restored) when participants run first.
 */
export function frameBackStep(
  args: Pick<
    StepBeforeReviewArgs,
    'product' | 'selection' | 'booker' | 'participants' | 'companions' | 'remoteFlow'
  >,
): Step {
  if (participantsBeforeSelection(args.product, args.remoteFlow)) {
    return { name: 'pick-selection', product: args.product, selection: args.selection }
  }
  return {
    name: 'details',
    product: args.product,
    selection: args.selection,
    booker: args.booker,
    participants: args.participants,
    companions: args.companions,
  }
}

/**
 * Runtime predicate: is this potential middle step actually LIVE for the
 * current booking state? Encodes the runtime gate (hotel-skips-pickup) so the
 * plan walk yields the realised path.
 *
 * `accommodation` is always live when present (the product offers a hotel, and
 * the customer always passes through the step — booking, opting out, or
 * shared-double). `custom_form` is always live when present (no runtime skip in
 * v1).
 */
function isModuleLive(
  kind: FlowStepKind,
  ctx: {
    hotelLocationId?: string | null
  },
): boolean {
  switch (kind) {
    case 'pickup':
      // Hotel booked → the hotel IS the pickup; the free picker is skipped.
      return ctx.hotelLocationId == null
    default:
      return true
  }
}

/**
 * Walk BACKWARD from `review` (or from a given step) to find the LIVE step
 * that immediately precedes it. Returns null when nothing live precedes it (the
 * walk has reached the implicit participants/details frame). `fromKind`
 * undefined means "the step before review".
 */
function liveModuleBefore(
  product: Product,
  remoteFlow: RemoteFlow | null | undefined,
  ctx: { hotelLocationId?: string | null },
  fromKind?: FlowStepKind,
): FlowStepKind | null {
  const kinds = planMiddleKinds(product, remoteFlow)
  const start = fromKind ? kinds.indexOf(fromKind) : kinds.length
  for (let i = start - 1; i >= 0; i -= 1) {
    const kind = kinds[i]!
    if (isModuleLive(kind, ctx)) return kind
  }
  return null
}

/**
 * Pick the next step after the AccommodationStep returns (or after
 * pick-selection when the product has no hotel offering and we short-
 * circuit straight through).
 *
 * landr-4r80: when the customer booked a hotel (hotelLocationId !==
 * null), the hotel IS the pickup point — Martin's bus picks up AT the
 * hotel — so we skip the pick-pickup step entirely and pre-set
 * pickup_location_id to the hotel's locations.id row. The locations FK
 * on bookings is unconstrained on role_type, so any location row is a
 * valid pickup_location_id (no schema change needed).
 *
 * When hotelLocationId is null (no hotel offering on the product, or
 * the customer answered "No" to an optional hotel), fall back to the
 * pre-existing branch: pick-pickup if needs_pickup, else fill-form
 * with pickupLocationId=null.
 *
 * landr-8c03: booker + participants now thread through every branch so
 * the final fill-form (review screen) can show the whole party.
 */
export function stepAfterAccommodation(
  product: Product,
  selection: BookingSelection,
  booker: BookerDetails,
  participants: ParticipantDetails[],
  // landr-87n9.3: companions roster threaded to the submit step.
  companions: CompanionDetails[],
  accommodationRooms: RoomSelection[],
  hotelLocationId: string | null,
  addons: OfferPick[] = [],
  // landr-yf0n: optional provenance flag so downstream steps can hand it
  // back when the customer hits Back. includeHotel preserves the optional-mode
  // Yes/No state.
  includeHotel: boolean | undefined = undefined,
  // landr-sbhz.4: shared-double flag for back-nav restoration.
  isSharedDouble: boolean | undefined = undefined,
  // landr-ffyg.2: top-level accommodation mode for back-nav restoration.
  accommodationMode: AccommodationMode | undefined = undefined,
  // landr-gb2f.2: participant → room assignment, threaded to the submit step.
  roomAssignment: PartyAssignmentMap | undefined = undefined,
  // landr-doam.1: per-occupant age band + age, threaded to the submit step.
  occupantAgeMap: PartyOccupantAgeMap | undefined = undefined,
  // landr-gb2f.5: room product display names for the review labels.
  roomProductNames: Record<string, string> | undefined = undefined,
  // landr-a4fy: per-occupant breakfast flag map, threaded to the review screen.
  breakfastMap: PartyBreakfastMap | undefined = undefined,
): Step {
  // landr-71kz.3: plan walk for the post-accommodation forward target. The
  // legacy forward contract out of this call is EXACTLY three branches, and
  // no other step may be a forward target here:
  //   1. hotel booked (hotelLocationId != null) → fill-form (hotel is pickup);
  //   2. else needs_pickup → pick-pickup;
  //   3. else fill-form (pickup null).
  // The ONLY middle step that can terminate the post-accommodation search is
  // `pickup`. It is "live forward" iff it is in the plan (needs_pickup) AND no
  // hotel was booked (landr-4r80: a booked hotel becomes the pickup point, so
  // the free picker is skipped). Any other step (custom_form, declarations)
  // is upstream-of or layered-on and must not divert this branch.
  //
  // Historical note (PR #119 review; the service_addons step is since
  // retired): an earlier walk let ANY live step
  // terminate the search and, for a no-hotel product, started at index 0 (no
  // accommodation step ⇒ indexOf === -1 ⇒ start at the first middle), so a
  // product with service add-ons + needs_pickup wrongly terminated on
  // service_addons → fill-form, skipping the pickup picker. We now look up
  // the `pickup` step directly and apply only its forward gate.
  // The pickup gate is purely product-driven (needs_pickup), identical in the
  // legacy and remote plans, and the custom-form chain is layered on AFTER this
  // call by App's pre-review router — so this lookup stays on the legacy plan.
  const kinds = planMiddleKinds(product)
  const pickupLive =
    kinds.includes('pickup') && isModuleLive('pickup', { hotelLocationId })
  if (pickupLive) {
    return {
      name: 'pick-pickup',
      product,
      selection,
      booker,
      participants,
      companions,
      accommodationRooms,
      addons,
      hotelLocationId: null,
      includeHotel,
      isSharedDouble,
      accommodationMode,
      roomAssignment,
      occupantAgeMap,
      roomProductNames,
      breakfastMap,
    }
  }
  // No live pickup ahead → straight to the pre-review terminus: the billing
  // address step (landr-rw8i2), then Review. When a hotel was
  // booked the hotel IS the pickup (landr-4r80 / landr-ffyg.2: package +
  // shared-double); otherwise pickup_location_id is null.
  return {
    name: 'billing-address',
    product,
    selection,
    booker,
    participants,
    companions,
    // landr-zy2wm.2: a single-location operator's pickup is auto-selected
    // (product.auto_pickup_location_id, set by listProducts).
    pickupLocationId:
      hotelLocationId !== null
        ? hotelLocationId
        : (product.auto_pickup_location_id ?? null),
    accommodationRooms,
    addons,
    hotelLocationId,
    includeHotel,
    isSharedDouble,
    accommodationMode,
    roomAssignment,
    occupantAgeMap,
    roomProductNames,
    breakfastMap,
  }
}

/**
 * landr-87n9.1: pick the step to return to when the customer hits Back
 * from the billing-address step (landr-rw8i2: the step right before the
 * review screen; same walk as the review had before). This MIRRORS the
 * forward stepAfterAccommodation routing so Back retraces exactly the
 * steps that were shown on the way forward — it must NOT route to a step
 * that was skipped.
 *
 * The bug this fixes: the previous handlers tested `product.needs_pickup`
 * FIRST and routed to pick-pickup. But when a hotel is booked the pickup
 * step is SKIPPED on the way forward (stepAfterAccommodation: a non-null
 * hotelLocationId makes the hotel the pickup and bypasses pick-pickup), so
 * Back wrongly landed on the free-pickup picker the customer never saw.
 *
 * Routing rule (mirrors stepAfterAccommodation, in reverse):
 *   1. hotelLocationId != null → pickup was SKIPPED forward → Back goes to
 *      pick-accommodation (the hotel/room page). Covers package AND
 *      shared-double modes (both set a hotel).
 *   2. else if product.needs_pickup → pick-pickup actually showed forward
 *      → Back goes to pick-pickup.
 *   3. else if a hotel offering exists (service + hotel_offering != 'none')
 *      → the customer passed through pick-accommodation (guiding-only
 *      opt-out) → Back goes to pick-accommodation.
 *   4. else → details.
 *
 * `args` carries every field the upstream steps need to be reconstructed
 * with their previously-confirmed state restored (the same provenance
 * bag fill-form / declarations already thread through).
 */
export interface StepBeforeReviewArgs {
  product: Product
  selection: BookingSelection
  booker: BookerDetails
  participants: ParticipantDetails[]
  // landr-87n9.3: companions roster restored on back-nav.
  companions: CompanionDetails[]
  pickupLocationId: string | null
  accommodationRooms: RoomSelection[]
  addons: OfferPick[]
  hotelLocationId?: string | null
  includeHotel?: boolean
  isSharedDouble?: boolean
  accommodationMode?: AccommodationMode
  roomAssignment?: PartyAssignmentMap
  // landr-doam.1: carry the age map back for pick-accommodation restoration.
  occupantAgeMap?: PartyOccupantAgeMap
  // landr-gb2f.5: room product display names for the review labels.
  roomProductNames?: Record<string, string>
  // landr-a4fy: carry the breakfast map back for pick-accommodation restoration.
  breakfastMap?: PartyBreakfastMap
  // landr-71kz.10: the operator-configured remote flow (when fetched) so the
  // backward walk sees the custom_form steps in their configured positions.
  // Absent → legacy plan (no custom forms), identical to before.
  remoteFlow?: RemoteFlow | null
  // landr-71kz.10: prior custom-form answers keyed by form_key, so a back hop
  // into a custom-form step re-seeds the renderer from the draft.
  customFormAnswers?: Record<string, Record<string, unknown>>
  // landr-r6e5x.4 / landr-p68d2: does the per-participant language step run
  // for this product? True whenever it offers a guide language; false for an
  // "any language" product (landr-pv2r1, `guide_languages = []`). Absent →
  // the pre-r6e5x walk.
  languageStep?: boolean
}

/**
 * landr-71kz.10: reconstruct the `custom-form` Step for a given form key from the
 * provenance bag, re-seeding the renderer from the draft's prior answers. Threads
 * the same downstream context every pre-review step carries so back-nav restores
 * upstream state.
 */
function reconstructCustomFormStep(
  formKey: string,
  args: StepBeforeReviewArgs,
): Step {
  return {
    name: 'custom-form',
    product: args.product,
    selection: args.selection,
    booker: args.booker,
    participants: args.participants,
    companions: args.companions,
    pickupLocationId: args.pickupLocationId,
    accommodationRooms: args.accommodationRooms,
    addons: args.addons,
    hotelLocationId: args.hotelLocationId,
    includeHotel: args.includeHotel,
    isSharedDouble: args.isSharedDouble,
    accommodationMode: args.accommodationMode,
    roomAssignment: args.roomAssignment,
    occupantAgeMap: args.occupantAgeMap,
    roomProductNames: args.roomProductNames,
    breakfastMap: args.breakfastMap,
    formKey,
    initialAnswers: args.customFormAnswers?.[formKey],
  }
}

/**
 * landr-nj4z0: the `custom-form` step for `formKey`, built from any step that
 * carries the pre-review provenance bag (used to route a customer back to a
 * required form after the submit 422'd form_responses_required).
 */
export function customFormStepFor(
  formKey: string,
  args: StepBeforeReviewArgs,
  customFormAnswers?: Record<string, Record<string, unknown>>,
): Step {
  return reconstructCustomFormStep(formKey, { ...args, customFormAnswers })
}

/**
 * Reconstruct the upstream Step for a given middle step kind from the
 * provenance bag, with its previously-confirmed state restored. The single
 * place that maps a plan step → a concrete back-nav Step, so the routing
 * helpers stay declarative walks. `accommodation` covers package + shared-double
 * + guiding-only opt-out (the forward path always inserts it when the product
 * offers a hotel); `null` is the implicit details frame.
 */
function reconstructStepForModule(
  kind: FlowStepKind | null,
  args: StepBeforeReviewArgs,
): Step {
  switch (kind) {
    case 'accommodation':
      return {
        name: 'pick-accommodation',
        product: args.product,
        selection: args.selection,
        booker: args.booker,
        participants: args.participants,
        companions: args.companions,
        hotelLocationId: args.hotelLocationId,
        accommodationRooms: args.accommodationRooms,
        addons: args.addons,
        includeHotel: args.includeHotel,
        isSharedDouble: args.isSharedDouble,
        accommodationMode: args.accommodationMode,
        roomAssignment: args.roomAssignment,
        occupantAgeMap: args.occupantAgeMap,
        roomProductNames: args.roomProductNames,
        breakfastMap: args.breakfastMap,
      }
    case 'pickup':
      return {
        name: 'pick-pickup',
        product: args.product,
        selection: args.selection,
        booker: args.booker,
        participants: args.participants,
        companions: args.companions,
        accommodationRooms: args.accommodationRooms,
        addons: args.addons,
        pickupLocationId: args.pickupLocationId,
        hotelLocationId: args.hotelLocationId,
        includeHotel: args.includeHotel,
        isSharedDouble: args.isSharedDouble,
        accommodationMode: args.accommodationMode,
        roomAssignment: args.roomAssignment,
        occupantAgeMap: args.occupantAgeMap,
        roomProductNames: args.roomProductNames,
        breakfastMap: args.breakfastMap,
      }
    default:
      // null (or any non-back-nav kind) → the implicit frame: details, or the
      // dates step when participants ran first (landr-rmcsu.6).
      return frameBackStep(args)
  }
}

/**
 * Backward walk for the REVIEW back-target. Resolves which middle step the
 * review/declarations step returns to. This is NOT a pure mirror of the forward
 * walk: on a hotel-offering product the customer always returns to
 * `accommodation` (never the pickup picker), EVEN on the guiding-only opt-out
 * that forward routed through pickup. This asymmetry is the long-standing
 * landr-87n9.1 contract (back-from-review collapses the accommodation+pickup
 * branch onto the accommodation page so the customer re-confirms their hotel
 * choice, which drives whether pickup shows again). The walk reproduces it
 * exactly by treating a hotel-offering product as "accommodation absorbs the
 * pickup back-target":
 *
 *   - hotel offering present (accommodation in the plan) → accommodation.
 *   - else pickup live (needs_pickup, no hotel) → pickup.
 *   - else details.
 */
function reviewBackModule(args: StepBeforeReviewArgs): FlowStepKind | null {
  // The custom_form chain is walked separately (stepBeforeReview); this resolves
  // only the NON-custom-form middles, so it stays on the legacy plan.
  const kinds = planMiddleKinds(args.product)
  // A hotel-offering product always routes Back to accommodation (it is in the
  // plan iff the product offers a hotel — productHasHotelOffering).
  if (kinds.includes('accommodation') || args.hotelLocationId != null) {
    return 'accommodation'
  }
  // No hotel offering: the standard mirror over the remaining live middles.
  return liveModuleBefore(args.product, null, {
    hotelLocationId: args.hotelLocationId,
  })
}

/**
 * Resolve the back-target from a step that sits AT or AFTER the custom-form
 * chain (the billing-address step, or a custom-form step identified by
 * `fromFormKey`; undefined = coming from the address step).
 *
 * landr-71kz.10: when the operator configured custom forms, the chain
 * custom-form[0] → … → custom-form[n] → review sits just before review. Back
 * from review lands on the LAST custom form; Back from custom-form[k] lands on
 * custom-form[k-1]; Back from custom-form[0] falls through to the non-custom
 * middle walk (reviewBackModule). With no custom forms this is a no-op and the
 * non-custom walk runs directly — identical to the pre-71kz.10 behaviour.
 */
export function stepBeforeReview(
  args: StepBeforeReviewArgs,
  fromFormKey?: string,
): Step {
  const formKeys = customFormKeysBeforeReview(args.product, args.remoteFlow)
  if (formKeys.length > 0) {
    // Index of the step we're walking back FROM within the custom-form chain.
    // undefined fromFormKey → coming from review (one past the last form).
    const fromIdx =
      fromFormKey === undefined ? formKeys.length : formKeys.indexOf(fromFormKey)
    if (fromIdx > 0) {
      // There is a preceding custom form → hop back to it.
      return reconstructCustomFormStep(formKeys[fromIdx - 1]!, args)
    }
    // fromIdx === 0 (or an unknown formKey treated as the chain head) → fall
    // through to the language step / non-custom middle walk below.
  }
  // landr-r6e5x.4: the language step sits between the middles and the
  // custom-form chain, so it is what the chain head (or review, with no forms)
  // walks back to.
  if (args.languageStep) return assignLanguagesStep(args)
  // landr-71kz.3: backward plan walk for the review back-target (see
  // reviewBackModule for the hotel-absorbs-pickup asymmetry it preserves).
  return reconstructStepForModule(reviewBackModule(args), args)
}

/**
 * landr-r6e5x.4: Back out of the language step — the non-custom middle walk,
 * identical to what review used to fall through to. The language step never
 * walks back into the custom-form chain: the chain sits AFTER it.
 */
export function stepBeforeLanguages(args: StepBeforeReviewArgs): Step {
  return reconstructStepForModule(reviewBackModule(args), args)
}

/**
 * The provenance bag every pre-review step threads through (booker /
 * participants / accommodation / pickup context). Shared by the forward
 * custom-form router + the review terminus so the chain carries identical state.
 */
export interface PreReviewArgs {
  product: Product
  selection: BookingSelection
  booker: BookerDetails
  participants: ParticipantDetails[]
  // landr-87n9.3: companions roster threads through to the submit step.
  companions: CompanionDetails[]
  pickupLocationId: string | null
  accommodationRooms: RoomSelection[]
  addons: OfferPick[]
  hotelLocationId?: string | null
  includeHotel?: boolean
  isSharedDouble?: boolean
  accommodationMode?: AccommodationMode
  roomAssignment?: PartyAssignmentMap
  occupantAgeMap?: PartyOccupantAgeMap
  roomProductNames?: Record<string, string>
  breakfastMap?: PartyBreakfastMap
}

/** Build the terminal `fill-form` (review) step from the provenance bag. */
function fillFormStep(args: PreReviewArgs): Step {
  return { ...args, name: 'fill-form' as const }
}

/**
 * landr-rw8i2: build the `billing-address` step (the one right before Review)
 * from the provenance bag. Review's Back and its "Edit" affordance land here;
 * the forward pre-review router ends here.
 */
export function billingAddressStep(args: PreReviewArgs): Step {
  return { ...args, name: 'billing-address' as const }
}

/** landr-rw8i2: forward out of the billing-address step, into the read-only Review. */
export function stepAfterBillingAddress(args: PreReviewArgs): Step {
  return fillFormStep(args)
}

/**
 * landr-r6e5x.4: build the per-participant language step from the provenance
 * bag. Same shape as `fillFormStep` — the two steps carry identical context and
 * differ only in what they render.
 */
export function assignLanguagesStep(args: PreReviewArgs): Step {
  return {
    name: 'assign-languages' as const,
    product: args.product,
    selection: args.selection,
    booker: args.booker,
    participants: args.participants,
    companions: args.companions,
    pickupLocationId: args.pickupLocationId,
    accommodationRooms: args.accommodationRooms,
    addons: args.addons,
    hotelLocationId: args.hotelLocationId,
    includeHotel: args.includeHotel,
    isSharedDouble: args.isSharedDouble,
    accommodationMode: args.accommodationMode,
    roomAssignment: args.roomAssignment,
    occupantAgeMap: args.occupantAgeMap,
    roomProductNames: args.roomProductNames,
    breakfastMap: args.breakfastMap,
  }
}

/**
 * The custom-form chain head, or the review terminus when the operator
 * configured no forms. Shared by the two forward entries into the pre-review
 * tail — the one that runs before the language step (when it is disabled) and
 * the one that runs after it.
 */
function customFormChainOrReview(
  args: PreReviewArgs,
  remoteFlow?: RemoteFlow | null,
  customFormAnswers?: Record<string, Record<string, unknown>>,
): Step {
  const formKeys = customFormKeysBeforeReview(args.product, remoteFlow)
  if (formKeys.length === 0) return billingAddressStep(args)
  return reconstructCustomFormStep(formKeys[0]!, { ...args, customFormAnswers })
}

/**
 * landr-71kz.10: the FORWARD entry into the pre-review tail. When the operator
 * configured custom forms (delivered via the remote flow), routes to the FIRST
 * custom form in the plan; otherwise straight to the review screen (fill-form),
 * byte-for-byte the legacy behaviour. Replaces the hardcoded
 * `fillFormOrDeclarations` declarations branch — Para42's declarations are now
 * the first (and only) custom form (form_key `customer_declarations`).
 *
 * `customFormAnswers` re-seeds the renderer on a forward pass after a breadcrumb
 * jump (the draft round-trips it).
 */
export function enterReviewOrCustomForm(
  args: PreReviewArgs,
  remoteFlow?: RemoteFlow | null,
  customFormAnswers?: Record<string, Record<string, unknown>>,
  // landr-r6e5x.4 / landr-p68d2: when the product offers a guide language
  // (every product except an "any language" one — landr-pv2r1) the
  // assignment board is the FIRST pre-review step, ahead of the custom-form
  // chain, so a form that also declares a `language` field can mirror the
  // board's answer instead of asking the same question twice.
  languageStep: boolean = false,
): Step {
  if (languageStep) return assignLanguagesStep(args)
  return customFormChainOrReview(args, remoteFlow, customFormAnswers)
}

/**
 * landr-r6e5x.4: forward out of the language step — into the custom-form chain
 * when the operator configured one, else straight to review.
 */
export function stepAfterLanguages(
  args: PreReviewArgs,
  remoteFlow?: RemoteFlow | null,
  customFormAnswers?: Record<string, Record<string, unknown>>,
): Step {
  return customFormChainOrReview(args, remoteFlow, customFormAnswers)
}

/**
 * landr-71kz.10: advance the custom-form chain. Called when a custom-form step
 * (identified by `fromFormKey`) is confirmed — routes to the NEXT custom form in
 * the plan, or to the review screen (fill-form) when the chain is exhausted.
 */
export function stepAfterCustomForm(
  args: PreReviewArgs,
  fromFormKey: string,
  remoteFlow?: RemoteFlow | null,
  customFormAnswers?: Record<string, Record<string, unknown>>,
): Step {
  const formKeys = customFormKeysBeforeReview(args.product, remoteFlow)
  const idx = formKeys.indexOf(fromFormKey)
  const nextKey = idx >= 0 ? formKeys[idx + 1] : undefined
  if (nextKey === undefined) return billingAddressStep(args)
  return reconstructCustomFormStep(nextKey, { ...args, customFormAnswers })
}

/**
 * Derive the PriceSidebar inputs for the current step (landr-qez0).
 * Returns null when the sidebar should NOT mount — pick-product (no
 * product chosen yet), confirmed (booking already done), or non-service
 * products on pick-selection (ShopComingSoonStub renders instead).
 */
function selectionToDays(selection: BookingSelection): string[] {
  if (selection.kind === 'slot') return [selection.slot.date]
  return selection.selectedDays
}

function namesFrom(participants: ParticipantDetails[]): string[] {
  return participants
    .map((p) => p.first_name.trim())
    .filter((s) => s.length > 0)
}

export function sidebarInputsForStep(
  step: Step,
  /**
   * landr-rmcsu.6: the party committed on a participants step that ran BEFORE
   * the dates step. The dates step then prices the real group (count + names)
   * instead of the count-only default of 1. Omit on today's dates-first order.
   */
  partyBeforeDates?: ParticipantDetails[],
): SidebarInputs | null {
  switch (step.name) {
    // landr-7jgo: 'fully-booked' has nothing to price (sold-out) — no sidebar.
    // landr-d8rg.4: pick-category and product-detail return null — no price
    // before a date/selection is committed (landr-hpyn convention).
    case 'pick-product':
    case 'pick-category':
    case 'product-detail':
    case 'confirmed':
    case 'fully-booked':
      return null
    case 'pick-selection':
      // A stay prices like a service: the sidebar shows nights × rate once
      // the range is picked (the live days are the night list).
      if (!isBookableKind(step.product.product_kind)) return null
      return {
        product: step.product,
        selectedDays: [],
        participantCount:
          partyBeforeDates && partyBeforeDates.length > 0 ? partyBeforeDates.length : 1,
        participantNames: partyBeforeDates ? namesFrom(partyBeforeDates) : [],
        accommodationRooms: [],
        addons: [],
      }
    case 'details':
      // landr-b3g5: when the customer re-enters DetailsStep via Back
      // from a downstream step, the prior booker + participants are
      // attached to the step state. Surface them so the sidebar keeps
      // the previously rendered names/count instead of resetting to the
      // forward-first-visit defaults (which would briefly flicker the
      // sidebar to "1×" while the customer just glances at the step).
      return {
        product: step.product,
        // landr-rmcsu.6: participants before dates → no dates yet; the
        // sidebar shows "—" until the dates step ran.
        selectedDays: step.selection ? selectionToDays(step.selection) : [],
        participantCount: step.participants?.length ?? 1,
        participantNames: step.participants ? namesFrom(step.participants) : [],
        accommodationRooms: [],
        addons: [],
      }
    case 'guest-attributes':
      // The party is settled; the sidebar prices it as on the details step.
      return {
        product: step.product,
        selectedDays: selectionToDays(step.selection),
        participantCount: step.participants.length,
        participantNames: namesFrom(step.participants),
        accommodationRooms: [],
        addons: [],
      }
    case 'pick-accommodation':
      // landr-yf0n: on re-entry via back-nav the step carries the
      // previously confirmed accommodationRooms + addons so the sidebar
      // keeps the rooms/add-ons subtotal visible while the customer
      // re-edits. Falls back to empty on the initial forward visit.
      return {
        product: step.product,
        selectedDays: selectionToDays(step.selection),
        participantCount: step.participants.length,
        participantNames: namesFrom(step.participants),
        accommodationRooms: step.accommodationRooms ?? [],
        addons: step.addons ?? [],
      }
    // landr-71kz.3/.10: pickup / custom-form / review share the price context
    // (rooms + add-ons already committed upstream). landr-r6e5x.4: so does the
    // language step — it sits in the same committed tail.
    case 'pick-pickup':
    case 'assign-languages':
    case 'custom-form':
    case 'billing-address':
    case 'fill-form':
      return {
        product: step.product,
        selectedDays: selectionToDays(step.selection),
        participantCount: step.participants.length,
        participantNames: namesFrom(step.participants),
        accommodationRooms: step.accommodationRooms,
        addons: step.addons,
      }
  }
}

// ─── Breadcrumb navigation (landr) ───────────────────────────────────────────

/**
 * One crumb in the step breadcrumb. `target` is the fully-reconstructed step to
 * navigate to when the crumb is clicked (with all previously-entered state
 * restored); null for the active (current) crumb, which is not clickable.
 */
export interface BreadcrumbItem {
  name: Step['name']
  label: string
  current: boolean
  target: Step | null
}

export interface BreadcrumbOptions {
  /**
   * landr-71kz.10: the operator-configured remote flow (when fetched). Drives the
   * custom-form crumbs in the trail. Absent/null → legacy plan (no custom forms),
   * identical to the pre-71kz.10 breadcrumb.
   */
  remoteFlow?: RemoteFlow | null
  /**
   * landr-71kz.10: prior custom-form answers keyed by form_key, so a crumb back
   * into a custom-form step re-seeds the renderer from the draft.
   */
  customFormAnswers?: Record<string, Record<string, unknown>>
  /** Display label for the product crumb (localized product name). */
  productLabel?: string
  /**
   * landr-r6e5x.4: does the per-participant language step run? Drives its crumb
   * and the review crumb's back-target. Absent → the pre-r6e5x trail.
   */
  languageStep?: boolean
  /**
   * landr-6eita.1: the product was entered via `?product=…&start=dates`, so
   * Dates is the first funnel step — there is no product-detail crumb before
   * it (the step was never shown and must not be reachable). Absent → the
   * trail starts at the product crumb as before.
   */
  startAtDates?: boolean
  /**
   * landr-rmcsu.6: the persistent booking draft. When participants run BEFORE
   * the dates step, the dates step's predecessor is `details`, which the
   * pick-selection step does not carry — it is rebuilt from the draft's
   * committed booker / participants / companions.
   */
  draft?: BookingDraft
}

/**
 * landr-6eita.1: the step a selected product opens on. Normally its
 * product-detail (Overview) page; with `?start=dates` (single-product embed
 * whose host page already describes the product) straight on the date picker.
 */
export function productEntryStep(product: Product, startAtDates: boolean): Step {
  return startAtDates
    ? { name: 'pick-selection', product }
    : { name: 'product-detail', product }
}

const BREADCRUMB_LABELS: Partial<Record<Step['name'], string>> = {
  'product-detail': 'Overview',
  'pick-selection': 'Dates',
  // The step collects the booker AND any additional participants (the booker
  // is participant 1), so "Participants" reads truer than "Your details".
  details: 'Participants',
  'pick-accommodation': 'Accommodation',
  'pick-pickup': 'Pickup',
  // landr-71kz.3: generic fallback label for a custom form. The CustomFormStep
  // renderer surfaces the operator's localized form name in the step itself;
  // the crumb shows a neutral default.
  'custom-form': 'Details',
  // landr-r6e5x.4: the per-participant guide-language step.
  'assign-languages': 'Language',
  // landr-rw8i2: the billing address, collected before the read-only review.
  'billing-address': 'Address',
  'fill-form': 'Review',
}

/** The funnel steps that render a breadcrumb (everything from dates onward). */
const BREADCRUMB_STEPS: ReadonlySet<Step['name']> = new Set([
  'pick-selection',
  'details',
  'pick-accommodation',
  'pick-pickup',
  'assign-languages',
  'custom-form',
  'billing-address',
  'fill-form',
])

/**
 * The funnel step that preceded pick-pickup on the way forward, reconstructed
 * with its prior state. landr-71kz.3: a backward plan walk from the `pickup`
 * step over the preceding live middles — hotel offering → accommodation (the
 * `accommodation` step is always present + live when the product offers a
 * hotel); else details. Reuses reconstructStepForModule so the back-nav Step
 * shapes live in one place.
 */
function stepBeforePickup(
  step: Extract<Step, { name: 'pick-pickup' }>,
  remoteFlow?: RemoteFlow | null,
): Step {
  // Hotel-offering products always route Back to accommodation (the original
  // hotel-first priority); else the standard backward walk over the live
  // middles preceding pickup.
  const kind = productHasHotelOffering(step.product)
    ? 'accommodation'
    : liveModuleBefore(
        step.product,
        null,
        {
          hotelLocationId: step.hotelLocationId,
        },
        'pickup',
      )
  return reconstructStepForModule(kind, {
    product: step.product,
    selection: step.selection,
    booker: step.booker,
    participants: step.participants,
    companions: step.companions,
    // pick-pickup's pickupLocationId is optional (string|null|undefined);
    // StepBeforeReviewArgs wants string|null — coalesce undefined to null.
    pickupLocationId: step.pickupLocationId ?? null,
    accommodationRooms: step.accommodationRooms,
    addons: step.addons,
    hotelLocationId: step.hotelLocationId,
    includeHotel: step.includeHotel,
    isSharedDouble: step.isSharedDouble,
    accommodationMode: step.accommodationMode,
    roomAssignment: step.roomAssignment,
    occupantAgeMap: step.occupantAgeMap,
    roomProductNames: step.roomProductNames,
    breakfastMap: step.breakfastMap,
    // landr-rmcsu.6: decides whether the frame back-target is details or dates.
    remoteFlow,
  })
}

/**
 * landr-nmed: collect every downstream slice the customer has entered so far
 * into a single BookingDraft, regardless of how deep into the funnel `step`
 * is. This is the single source the early crumbs (product-detail /
 * pick-selection) carry so a breadcrumb JUMP back to them — then forward —
 * re-seeds the funnel instead of wiping it.
 *
 * Returns undefined for steps before any downstream data exists (pick-product,
 * pick-category, product-detail, pick-selection, fully-booked, confirmed) and
 * for an empty-but-present draft, so callers attach `draft` only when there is
 * something to restore.
 */
export function draftFromStep(step: Step): BookingDraft | undefined {
  const d: BookingDraft = {}
  if ('booker' in step && step.booker) d.booker = step.booker
  if ('participants' in step && step.participants)
    d.participants = step.participants
  if ('companions' in step && step.companions) d.companions = step.companions
  if ('hotelLocationId' in step) d.hotelLocationId = step.hotelLocationId
  if ('accommodationRooms' in step) d.accommodationRooms = step.accommodationRooms
  if ('addons' in step) d.addons = step.addons
  if ('includeHotel' in step) d.includeHotel = step.includeHotel
  if ('isSharedDouble' in step) d.isSharedDouble = step.isSharedDouble
  if ('accommodationMode' in step) d.accommodationMode = step.accommodationMode
  if ('roomAssignment' in step) d.roomAssignment = step.roomAssignment
  if ('occupantAgeMap' in step) d.occupantAgeMap = step.occupantAgeMap
  if ('roomProductNames' in step) d.roomProductNames = step.roomProductNames
  if ('breakfastMap' in step) d.breakfastMap = step.breakfastMap
  if ('pickupLocationId' in step) d.pickupLocationId = step.pickupLocationId
  if ('customerDeclarations' in step)
    d.customerDeclarations = step.customerDeclarations
  if ('customerLanguages' in step) d.customerLanguages = step.customerLanguages
  if ('customerOtherLanguages' in step)
    d.customerOtherLanguages = step.customerOtherLanguages
  // landr-71kz.3: capture a custom-form step's answers into the keyed slot so a
  // breadcrumb JUMP preserves them (renderer lands in landr-71kz.4; the draft
  // plumbing is wired now). Keyed by formKey so multiple forms coexist.
  if (step.name === 'custom-form' && step.initialAnswers) {
    d.customFormAnswers = { [step.formKey]: step.initialAnswers }
  }
  // A draft is only meaningful once the customer has at least entered details.
  return d.booker || d.participants ? d : undefined
}

/**
 * landr-iyyf: fold a freshly `draftFromStep`-captured slice into the
 * persistent draft, correctly for `customFormAnswers`.
 *
 * A `custom-form` Step variant only ever carries ONE form's answers (its own
 * `formKey` + `initialAnswers`) — it has no visibility into any OTHER form's
 * answers the customer already confirmed earlier in the flow. So
 * `captured.customFormAnswers` (when present) is always a single-key slice.
 * A naive `{...prev, ...captured}` spread would REPLACE the whole
 * `customFormAnswers` map with that one entry, silently dropping every other
 * form's already-confirmed answers on a breadcrumb jump (the landr-iyyf
 * finding). Deep-merge the keyed slot instead — same pattern the custom-form
 * `onConfirm` handler already uses when it first writes an entry in.
 *
 * When `captured` carries no `customFormAnswers` slice at all (the step being
 * left isn't a custom-form step, or it has no `initialAnswers` yet), `prev`'s
 * map is passed through untouched.
 */
export function mergeCapturedDraft(
  prev: BookingDraft,
  captured: BookingDraft,
): BookingDraft {
  return {
    ...prev,
    ...captured,
    customFormAnswers: captured.customFormAnswers
      ? { ...prev.customFormAnswers, ...captured.customFormAnswers }
      : prev.customFormAnswers,
  }
}

/**
 * landr-kcxx5.8: the submit-payload form_responses list, rebuilt from the
 * persisted draft slot. Defensive: sessionStorage is untrusted shape (there is
 * no error boundary — a throw here would blank the widget), so any malformed
 * entry is skipped rather than thrown on.
 */
export function formResponsesFromDraft(
  draft: BookingDraft | undefined,
): FormResponseEntry[] {
  const slot = draft?.customFormResponses
  if (!slot || typeof slot !== 'object' || Array.isArray(slot)) return []
  const out: FormResponseEntry[] = []
  for (const entry of Object.values(slot)) {
    if (
      entry &&
      typeof entry === 'object' &&
      typeof entry.form_key === 'string' &&
      entry.answers &&
      typeof entry.answers === 'object' &&
      !Array.isArray(entry.answers)
    ) {
      out.push(entry)
    }
  }
  return out
}

/**
 * landr-0l5q: merge a draft patch into `prev`, skipping any key whose value
 * is explicitly `undefined`. A plain `{...prev, ...patch}` spread does NOT
 * skip `undefined`-valued keys — `afterAccommodation`'s tail parameters all
 * default to `undefined`, so a caller that omits one (e.g. the short-circuit
 * call sites in `afterDetails` for a product with no hotel/add-ons) would
 * otherwise silently wipe an already-good slice of `prev` with an explicit
 * `undefined`. `null` is a meaningful value for some slices (hotelLocationId,
 * pickupLocationId, customerDeclarations, …) and still passes through
 * unaffected — only `undefined` is skipped.
 */
export function mergeDraftPatch(
  prev: BookingDraft,
  patch: BookingDraft,
): BookingDraft {
  const next = { ...prev } as Record<string, unknown>
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) next[key] = value
  }
  return next as BookingDraft
}

/**
 * landr-nmed: rebuild the `details` step from a BookingDraft + the (possibly
 * just-edited) product/selection. Threads the booker / participants /
 * companions forward so DetailsStep re-mounts pre-filled after a breadcrumb
 * jump back to Dates (or the product crumb) followed by Continue. The
 * accommodation / declarations slices live in App.tsx's persistent draft
 * state and are re-applied as the customer steps forward through each
 * downstream step (afterDetails seeds them from the same draft); this helper
 * only carries the three fields the `details` Step variant natively holds.
 */
export function detailsFromDraft(
  product: Product,
  // landr-rmcsu.6: undefined when participants run before the dates step and
  // no dates are committed yet.
  selection: BookingSelection | undefined,
  draft: BookingDraft | undefined,
  carry?: AlternativeCarry,
): Extract<Step, { name: 'details' }> {
  return {
    name: 'details',
    product,
    selection,
    booker: draft?.booker,
    participants: draft?.participants,
    companions: draft?.companions,
    ...(carry ? { carry } : {}),
  }
}

/**
 * The funnel step immediately PRECEDING `step` (one "back"), reconstructed with
 * its previously-confirmed state restored, or null when `step` is the first
 * funnel step (or not a funnel step at all). Mirrors the forward routing so it
 * only ever returns a step that was actually shown on the way forward, and
 * reuses stepBeforeReview for the review steps so the hotel-skips-pickup
 * routing lives in one place.
 */
export function stepBefore(step: Step, opts: BreadcrumbOptions): Step | null {
  switch (step.name) {
    case 'pick-selection':
      // landr-rmcsu.6: participants ran first → Dates walks back to them,
      // rebuilt from the draft (carrying the selection so their Continue
      // re-opens the calendar on it).
      if (participantsBeforeSelection(step.product, opts.remoteFlow)) {
        return detailsFromDraft(step.product, step.selection, opts.draft)
      }
      // landr-6eita.1: with start=dates, Dates is the first step.
      if (opts.startAtDates) return null
      return { name: 'product-detail', product: step.product }
    case 'details':
      // landr-rmcsu.6: participants ran first → they are the first funnel
      // step (after the product page, which start=dates skips).
      if (participantsBeforeSelection(step.product, opts.remoteFlow)) {
        if (opts.startAtDates) return null
        return { name: 'product-detail', product: step.product }
      }
      return {
        name: 'pick-selection',
        product: step.product,
        selection: step.selection,
      }
    case 'pick-accommodation':
      // landr-rmcsu.6: back to whichever of details / dates ran second.
      return frameBackStep({ ...step, remoteFlow: opts.remoteFlow })
    case 'pick-pickup':
      return stepBeforePickup(step, opts.remoteFlow)
    // landr-71kz.3/.10: a custom-form crumb routes Back through the custom-form
    // chain (stepBeforeReview with the step's formKey + the remote flow) — the
    // prior custom form, else the hotel-aware non-custom walk. With no remote
    // flow this never fires (the legacy plan produces no custom-form steps).
    case 'custom-form':
      return stepBeforeReview(
        {
          product: step.product,
          selection: step.selection,
          booker: step.booker,
          participants: step.participants,
          companions: step.companions,
          pickupLocationId: step.pickupLocationId,
          accommodationRooms: step.accommodationRooms,
          addons: step.addons,
          hotelLocationId: step.hotelLocationId,
          includeHotel: step.includeHotel,
          isSharedDouble: step.isSharedDouble,
          accommodationMode: step.accommodationMode,
          roomAssignment: step.roomAssignment,
          occupantAgeMap: step.occupantAgeMap,
          roomProductNames: step.roomProductNames,
          breakfastMap: step.breakfastMap,
          remoteFlow: opts.remoteFlow,
          customFormAnswers: opts.customFormAnswers,
          languageStep: opts.languageStep,
        },
        step.formKey,
      )
    // landr-r6e5x.4: the language step's crumb walks back over the non-custom
    // middles — the chain sits after it, never before.
    case 'assign-languages':
      return stepBeforeLanguages({
        product: step.product,
        selection: step.selection,
        booker: step.booker,
        participants: step.participants,
        companions: step.companions,
        pickupLocationId: step.pickupLocationId,
        accommodationRooms: step.accommodationRooms,
        addons: step.addons,
        hotelLocationId: step.hotelLocationId,
        includeHotel: step.includeHotel,
        isSharedDouble: step.isSharedDouble,
        accommodationMode: step.accommodationMode,
        roomAssignment: step.roomAssignment,
        occupantAgeMap: step.occupantAgeMap,
        roomProductNames: step.roomProductNames,
        breakfastMap: step.breakfastMap,
        // landr-rmcsu.6: frame back-target (details vs dates).
        remoteFlow: opts.remoteFlow,
      })
    // landr-rw8i2: Back from the read-only review is the address step it shows.
    case 'fill-form':
      return billingAddressStep(step)
    case 'billing-address':
      // landr-71kz.10: Back from the address step lands on the LAST custom form when the
      // operator configured any (stepBeforeReview walks the chain head-first);
      // otherwise the hotel-aware non-custom walk — byte-for-byte the legacy
      // routing for zero-config products.
      return stepBeforeReview({
        product: step.product,
        selection: step.selection,
        booker: step.booker,
        participants: step.participants,
        companions: step.companions,
        pickupLocationId: step.pickupLocationId,
        accommodationRooms: step.accommodationRooms,
        addons: step.addons,
        hotelLocationId: step.hotelLocationId,
        includeHotel: step.includeHotel,
        isSharedDouble: step.isSharedDouble,
        accommodationMode: step.accommodationMode,
        roomAssignment: step.roomAssignment,
        occupantAgeMap: step.occupantAgeMap,
        roomProductNames: step.roomProductNames,
        breakfastMap: step.breakfastMap,
        remoteFlow: opts.remoteFlow,
        customFormAnswers: opts.customFormAnswers,
        languageStep: opts.languageStep,
      })
    default:
      return null
  }
}

/**
 * Build the ordered breadcrumb trail for the current step: the chain of steps
 * actually shown on the way here, each (except the current) clickable to jump
 * back with its prior state restored. Returns [] for non-funnel steps (catalog,
 * confirmation, etc.) so the caller falls back to a plain back affordance.
 *
 * The trail is derived by walking stepBefore() backwards from the current step,
 * so it stays consistent with the real forward routing (skipped steps — e.g.
 * the pickup picker when a hotel is booked — never appear).
 */
export function buildBreadcrumb(
  step: Step,
  opts: BreadcrumbOptions,
): BreadcrumbItem[] {
  if (!BREADCRUMB_STEPS.has(step.name)) return []
  const chain: Step[] = [step]
  let cursor: Step = step
  // Guard against an accidental cycle — the funnel is at most ~8 deep.
  for (let guard = 0; guard < 16; guard += 1) {
    const prev = stepBefore(cursor, opts)
    if (!prev) break
    chain.unshift(prev)
    cursor = prev
  }
  const lastIndex = chain.length - 1
  return chain.map((s, i) => {
    const current = i === lastIndex
    const label =
      s.name === 'product-detail'
        ? (opts.productLabel ?? BREADCRUMB_LABELS['product-detail']!)
        : (BREADCRUMB_LABELS[s.name] ?? s.name)
    return { name: s.name, label, current, target: current ? null : s }
  })
}

/**
 * Where the current crumb sits in the whole route, for the "Step n of m"
 * announcement: `step` is 1-based (the trail walked so far), `total` adds the
 * steps still ahead, read off the product's flow plan (the same plan the
 * forward routing follows). Null when the step has no breadcrumb. The count is
 * an estimate only where routing decides at runtime (e.g. a hotel booking
 * skipping the pickup step); it never reports `total` below `step`.
 */
export function breadcrumbProgress(
  step: Step,
  opts: BreadcrumbOptions,
  trailLength: number,
): { step: number; total: number } | null {
  if (!BREADCRUMB_STEPS.has(step.name) || trailLength < 1 || !('product' in step)) {
    return null
  }
  const plan = buildFlowPlan(step.product, null, opts.remoteFlow)
  const route: Array<Step['name']> = []
  for (const m of plan) {
    switch (m.kind) {
      case 'selection':
        route.push('pick-selection')
        break
      case 'participants':
        route.push('details')
        break
      case 'accommodation':
        route.push('pick-accommodation')
        break
      case 'pickup':
        route.push('pick-pickup')
        break
      case 'custom_form':
        // The guide-language step runs before the custom forms.
        if (opts.languageStep && !route.includes('assign-languages')) {
          route.push('assign-languages')
        }
        route.push('custom-form')
        break
      case 'review':
        if (opts.languageStep && !route.includes('assign-languages')) {
          route.push('assign-languages')
        }
        route.push('billing-address', 'fill-form')
        break
    }
  }
  // Steps ahead of the current one: everything after it in the route (the
  // last custom form stands in when the active one is not found).
  let at = route.lastIndexOf(step.name)
  if (step.name === 'custom-form' && 'formKey' in step) {
    const formIndexes = plan
      .map((m, i) => (m.kind === 'custom_form' ? i : -1))
      .filter((i) => i >= 0)
    const nth = formIndexes.findIndex((i) => plan[i].formKey === step.formKey)
    const customAt = route
      .map((n, i) => (n === 'custom-form' ? i : -1))
      .filter((i) => i >= 0)
    if (nth >= 0 && customAt[nth] !== undefined) at = customAt[nth]
  }
  const ahead = at >= 0 ? route.length - 1 - at : 0
  return { step: trailLength, total: trailLength + ahead }
}

/** Day and start time carried onto a time-slot picker when switching product. */
export interface AlternativeCarry {
  date?: string
  startTime?: string
}

export interface AlternativeSwitchArgs {
  target: Product
  /** Days picked on the product being left (empty when none yet). */
  days: string[]
  /** A course row's window, when the tapped row was one. */
  windowId?: string
  /** Start time picked on the product being left, if it was a time-slot one. */
  startTime?: string | null
}

/**
 * Tapping an "Also available" row: the date step of the other product with the
 * customer's day(s) preselected, never skipping ahead; the target's own flow
 * plan then decides the steps after Dates exactly as for a direct booking.
 *
 *  - fixed_window: lands on the tapped course window.
 *  - time_slot / fixed start times: the first day plus the start time; the
 *    picker keeps the time only if that slot exists there.
 *  - single_date: the first day.  days_range: every day carried.
 */
export function stepForAlternativeSwitch(args: AlternativeSwitchArgs): Step {
  const { target, days, windowId, startTime } = args
  const first = days[0]
  if (target.service_time_shape === 'fixed_window') {
    return {
      name: 'pick-selection',
      product: target,
      selection:
        windowId !== undefined
          ? { kind: 'days', selectedDays: first ? [first] : [], fixedDateWindowId: windowId }
          : undefined,
    }
  }
  if (
    target.service_time_shape === 'time_slot' ||
    (hasFixedStartTimes(target) && target.service_time_shape === 'single_date')
  ) {
    return {
      name: 'pick-selection',
      product: target,
      carry: first ? { date: first, ...(startTime ? { startTime } : {}) } : undefined,
    }
  }
  if (days.length === 0) return { name: 'pick-selection', product: target }
  return {
    name: 'pick-selection',
    product: target,
    selection: {
      kind: 'days',
      selectedDays: target.service_time_shape === 'single_date' ? [days[0] as string] : days,
    },
  }
}

/**
 * What goes along when a suggested or added product opens as its own booking:
 * its days and party, and for an added line its course window, start time and
 * units.
 */
export interface HintCarry {
  days: string[]
  seats: number
  windowId?: string
  startTime?: string
  quantity?: number
}

/** The date step such a product opens on. */
export function stepForHintSwitch(target: Product, carry: HintCarry): Step {
  // A course takes its own windows, not carried days.
  const takesDays = target.service_time_shape !== 'fixed_window' || carry.windowId !== undefined
  return stepForAlternativeSwitch({
    target,
    days: takesDays ? carry.days : [],
    windowId: carry.windowId,
    startTime: carry.startTime,
  })
}

/**
 * landr-p2du5: what the "Also available" switch left behind, so the guest can
 * go back to the product they came from with their picks intact.
 */
export interface AlternativeBack {
  /** The step the row was tapped on (the origin's date step or fully-booked notice). */
  from: Extract<
    Step,
    { name: 'pick-selection' } | { name: 'fully-booked' } | { name: 'fill-form' }
  >
  /** Product switched to; the way back is offered only while on its date step. */
  toProductId: string
  /** Live day(s) picked on the origin at tap time. */
  days: string[]
  /** Origin is a course: the live window picked. */
  windowId?: string
  /** Origin is time-slot: the live start time picked. */
  startTime?: string | null
  /** The draft (party, booker, participants) as it was before the switch. */
  draft: BookingDraft
  /** Documents + signed waiver entered for the product being left (memory only). */
  verification?: VerificationInput
}

/** The origin step re-seeded with the picks it had when the guest left it. */
export function stepForAlternativeBack(back: AlternativeBack): Step {
  const from = back.from
  if (from.name !== 'pick-selection') return from
  const committedWindow =
    from.selection?.kind === 'days' ? from.selection.fixedDateWindowId : undefined
  return stepForAlternativeSwitch({
    target: from.product,
    days: back.days,
    windowId: back.windowId ?? committedWindow,
    startTime: back.startTime,
  })
}

/**
 * The party cap of the product being switched to, when the carried group
 * exceeds it (the number to clamp to), else null.
 */
export function partyClampForSwitch(
  draft: BookingDraft,
  target: Pick<Product, 'max_party_size' | 'invite_hold_hours'>,
): number | null {
  const cap = maxPartySize(target.max_party_size)
  const seats = seatsNeeded(
    draft.participants?.length ?? 0,
    draft.companions,
    target.invite_hold_hours,
  )
  return Math.max(draft.partySize ?? 0, seats) > cap ? cap : null
}

/**
 * The draft that rides along a product switch: who is booking, how many, and
 * the comment. Everything that belongs to the product being left (add-ons,
 * rooms, pickup, custom-form answers, language assignment) is dropped. A group
 * larger than the target's max_party_size is cut to it (party size, roster and
 * invitees) so the calendar and the server never see an impossible group.
 */
export function draftForProductSwitch(
  draft: BookingDraft,
  target?: Pick<Product, 'max_party_size' | 'invite_hold_hours'>,
): BookingDraft {
  const kept: BookingDraft = {}
  if (draft.partySize !== undefined) kept.partySize = draft.partySize
  if (draft.booker) kept.booker = draft.booker
  if (draft.participants) kept.participants = draft.participants
  if (draft.companions) kept.companions = draft.companions
  if (draft.customerComment !== undefined) kept.customerComment = draft.customerComment
  const cap = target ? partyClampForSwitch(draft, target) : null
  if (cap !== null) {
    if (kept.partySize !== undefined) kept.partySize = Math.min(kept.partySize, cap)
    if (kept.participants) kept.participants = kept.participants.slice(0, cap)
    if (kept.companions) {
      const room = Math.max(0, cap - (kept.participants?.length ?? 0))
      let invitees = 0
      kept.companions = kept.companions.filter((c) => {
        if (c.companion_kind !== 'separate_guiding') return true
        invitees += 1
        return invitees <= room
      })
    }
  }
  return kept
}
