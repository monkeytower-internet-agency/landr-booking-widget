import { useEffect, useMemo, useRef, useState } from 'react'
import {
  checkoutPaymentTermsNote,
  restCollection,
  type CheckoutPaymentTerms,
  voucherPaymentTermsNote,
} from '@/lib/paymentTerms'
import { chargePlanLines, showChargeSplit } from '@/lib/chargePlan'
import { ChargePlanBlock } from '@/components/booking/ChargePlanBlock'
import {
  HttpError,
  getAvailability,
  getStaffBookingOverlaps,
  submitBooking,
  submitStaffBooking,
  type BookingOverlap,
} from '@/api/client'
import { formatWindowRangeLabel } from './dateLabel'
import { seatsNeeded, shortDays } from '@/lib/seatHold'
import type {
  AvailabilitySlot,
  Companion,
  Product,
  ProductHint,
  ProductLine,
  SubmitBookingBody,
  SubmitBookingResponse,
  VoucherStatus,
} from '@/api/types'
import {
  deriveStayWindow,
  disambiguatePartyLabels,
  stayNightIsos,
  type BreakfastMap,
  type OccupantAgeMap,
  type RoomAssignmentMap,
  type RoomSelection,
} from './accommodationCalc'
import {
  cartTree,
  evaluateLines,
  guestsWire,
  orphanExtraKeys,
  MAIN_LINE_ID,
  partyMembers,
  picksBlocking,
  reconcile,
  roomExtraQty,
  roomLineId,
  seedMandatory,
  toProductLines,
  type OfferPick,
  type PartyMember,
  removeLine,
} from './offerCart'
import { useOffers } from './useOffers'
import { useJsonMemo } from './useJsonMemo'
import { MainIneligible } from './MainIneligible'
import { formatDayLabel, formatDayRange } from './dateLabel'
import { hasFixedStartTimes, toHHMM } from './slotKey'
import {
  billingAddressComplete,
  billingHasAny,
  billingToPayload,
  bookerJoins,
  firstMissingBillingField,
  participantsForSubmit,
  withBilling,
  type BookerDetails,
  type CompanionDetails,
  type ParticipantDetails,
  phoneForSubmit,
} from './detailsTypes'
import { ADULT_FROM, DEFAULT_AGE_BANDS, adultAgeWire, adultFloorOf, resolveBands } from './ageBands'
import { ContinueAction } from './ContinueAction'
import { isOwnAccommodation, ownAccommodationWire } from './ownAccommodation'
import { CustomerCommentField } from './CustomerCommentField'
import { BillingSummaryCard } from './BillingSummaryCard'
import { DepartureTimes } from './DepartureTimes'
import { departuresOf, startLabel } from '@/lib/departure'
import { AddMoreProducts } from './AddMoreProducts'
import { CrossSellHintCards } from './CrossSellHintCards'
import {
  bookingLanguageOffer,
  effectiveLanguages,
  extraLinesBlocking,
  extraProductLines,
  inlineModulesPending,
  lineNeeds,
  productOfferedLanguages,
  type CrossSellContext,
  type ExtraLine,
  extraLineFamily,
  type GuestAgeEntry,
  type InlineModuleState,
  childAgesFromEntries,
} from './crossSell'
import { unPriceableMessage } from './priceSidebarHelpers'
import { PaymentConflict } from './PaymentConflict'
import { separateTitle } from './paymentConflictText'
import { noCommonWayProducts } from './noCommonWay'
import type { CartWays, WaysProduct } from '@/lib/cartWays'
import { bookingTerms, waysAsMethods } from '@/lib/paymentMode'
import { waysToPayLine } from '@/lib/waysText'
import type { HintCarry } from '../../appStepMachine'
import {
  additionalAccommodationHeading,
  fmt,
  forceBookReasonMessage,
  pastStartText,
  nightsWord,
  partyTr,
  pickedSpanLabel,
  seatsShortMessage,
  seatsShortDaysMessage,
  tr,
  qtyAdjustAriaLabel,
  type ForceReason,
} from '@/lib/strings'
import {
  distinctAssignedLanguages,
  languageFlag,
  languageName,
  type ParticipantLanguageMap,
} from './participantLanguages'
import { withFallbackGuestLanguage } from './stayFlow'
import type { AskedParticipant } from './SecondLanguageQuestions'
import { SecondLanguageSummaryCard } from './SecondLanguageSummaryCard'
import { VerificationSummaryCard } from './VerificationSummaryCard'
import {
  askedParticipants,
  pruneAcceptedAnswers,
  secondLanguageCartFor,
  unansweredIndices,
  type AcceptedLanguagesMap,
} from './secondLanguage'
import { isStayKind } from '@/flowPlan'

/** Answers given inline on added lines (language board, forms, pickup). */
export interface InlineAnswers {
  languages: ParticipantLanguageMap | null
  forms: Record<string, { entry: FormResponseEntry; raw: Record<string, unknown> }>
  pickupId: string | null
  /** landr-hfvyc.2: raw inline guest ages by roster index (for re-seeding). */
  ages?: Record<number, GuestAgeEntry> | null
  /** landr-hfvyc.2: child ages the estimate should send, when inline ages apply. */
  childAges?: number[]
}

export type BookingSelection =
  | {
      kind: 'slot'
      slot: AvailabilitySlot
      /**
       * landr-aoak.2 [S3]: set when an operator (staff mode) force-booked a
       * full / blocked fixed-date window. Carried through to the submit adapter
       * which raises the booking-level ignore_capacity flag. Undefined / false
       * for every normal customer selection (the byte-identical path).
       */
      forced?: boolean
      /**
       * landr-t869m.5: WHICH gate(s) `forced` bypassed (capacity and/or
       * lead time) — undefined/empty whenever `forced` is undefined/false.
       * Drives the review-forced banner's copy (see forceBookReasonMessage
       * in @/lib/strings); a caller that predates this ticket and only sets
       * `forced` still gets the pre-existing capacity-flavoured copy
       * (forceBookReasonMessage's own fail-open default).
       */
      forcedReasons?: ForceReason[]
    }
  | {
      kind: 'days'
      selectedDays: string[]
      /**
       * landr-my6fc.7: id of the fixed-date course window these days were
       * expanded from (FixedDateWindowPicker). Sent as
       * products[0].fixed_date_window_id; absent for every other picker.
       */
      fixedDateWindowId?: string
      /**
       * landr-aoak.2 [S3]: the subset of selectedDays the operator force-booked
       * past zero availability (blocked / sold-out days). Empty / undefined for
       * normal customer selections. Drives the submit adapter's force flag.
       */
      forcedDays?: string[]
      /** Staff only: earliest day (ISO) when the operator picked a start before today. */
      pastStart?: { iso: string; daysAgo: number }
      /** landr-t869m.5: see the `kind: 'slot'` variant's doc above. */
      forcedReasons?: ForceReason[]
    }

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { browserLocale, browserTimezone, pickLocalized } from '@/lib/locale'
import { StepBackButton } from './StepBackButton'
import { isRetryableStatus, logCustomerError } from '@/lib/customerError'
import { alignFormResponses, parseFormResponseErrors } from './formScopes'
import type { FormResponseEntry, ProductFlowResponse } from '@/api/flowTypes'
import { findFlowField, localizeFieldError } from './formErrorText'
import { Button } from '@/components/ui/button'
import { useStaffMode, resolveParentTargetOrigin } from '@/lib/staffMode'
import { OperatorOverrideBadge } from '@/components/booking/OperatorOverrideBadge'
import {
  dailyCapMessage,
  EMPTY_VERIFICATION,
  isDailyCapReached,
  isPersonalCapReached,
  needsVerification,
  toWaiver,
  uploadChosenFiles,
  verificationReady,
  type VerificationInput,
} from './verification'
import type { CalculatedTotal } from '@/components/booking/PriceSidebar'
import {
  augmentStaffSubmit,
  type CustomerCompletesForm,
  isStaffSubmitBody,
  type PriceOverride,
} from './staffSubmitAdapter'

interface Props {
  widgetToken: string
  /**
   * The operator's payment terms (public settings): the review card states
   * "30% deposit today (non-refundable), the rest by <date>" before submit.
   */
  paymentTerms?: CheckoutPaymentTerms | null
  /** The operator's IANA zone: start times are wall clock there, not at the guest's. */
  operatorTimezone?: string | null
  /**
   * landr-7zc5.3: operator preview token. When present the submit body
   * carries preview_token so the API accepts bookings against draft products.
   * Absent for all normal customer-facing embeds.
   */
  previewToken?: string
  product: Product
  selection: BookingSelection
  /**
   * Booker contact details captured upstream by DetailsStep (landr-8c03).
   * Required — the BookingForm is review-only and no longer collects
   * input. Callers that previously omitted booker fields must update.
   */
  booker: BookerDetails
  /**
   * landr-rw8i2: the billing address is entered on the Address step before
   * this one; Review shows it as a summary card and this takes the customer
   * back to edit it.
   */
  onEditBilling?: () => void
  /**
   * landr-kq0l4: documents + signed waiver are entered on the Details step
   * (held by App so they survive the round trip); Review only summarises them.
   * Absent = nothing entered (a deep link, a reload): Confirm stays disabled
   * for a product that asks for verification.
   */
  verification?: VerificationInput
  /** landr-kq0l4: back to the Details step to add or change the documents. */
  onEditVerification?: () => void
  /** landr-kq0l4: back to the Language step to answer the second-language question. */
  onEditLanguages?: () => void
  /**
   * Full participant roster captured by DetailsStep (landr-8c03) —
   * includes the booker as participant 1 plus any additional people.
   * Threaded through into the submit payload's participants[] array.
   */
  participants: ParticipantDetails[]
  /**
   * landr-87n9.3: non-guiding companions collected by DetailsStep. Sent as
   * the submit body's top-level `companions: Companion[]` (PINNED wire
   * contract — landr-87n9.5 on the API builds the same shape). Each
   * companion's room assignment comes from the whole-party `roomAssignment`
   * map at index >= participants.length (the unified party index space).
   * Empty array when nobody extra joins. Companions are NOT in
   * participants[] — they carry no service_role and are not in the guiding
   * price. Defaults to empty so legacy call-sites need no change.
   */
  companions?: CompanionDetails[]
  pickupLocationId: string | null
  /**
   * Additional hotel_room line items captured by the AccommodationStep
   * (landr-vyaz). Empty array when the product has no hotel offering or
   * the customer opted out.
   */
  accommodationRooms?: RoomSelection[]
  /**
   * The offers taken under the booked room types (AccommodationStep), each
   * hanging off its room type's line `r-<productId>`.
   */
  roomPicks?: OfferPick[]
  /**
   * The offers taken on this step (the main line's and their children's).
   * App owns the state so the PriceSidebar prices the same lines.
   */
  offerPicks?: OfferPick[]
  onOfferPicksChange?: import('react').Dispatch<import('react').SetStateAction<OfferPick[]>>
  /** Reports the party as the offers name it, for the PriceSidebar's estimate. */
  onOfferMembersChange?: (members: import('./offerCart').PartyMember[]) => void
  /** The PriceSidebar estimate's line items (prices of the picked offers). */
  estimateItems?: import('@/api/types').EstimateLineItem[] | null
  /**
   * The operator's cross-sell switch (`widget_cross_sell_enabled`): off hides
   * the offers every booking gets (parent-less) and the products they add.
   */
  crossSellEnabled?: boolean
  /**
   * landr-f210e.5: the operator shows cross-sell as hint cards (settings
   * `cross_sell_hints_enabled`): the cards render under "Add more" and the
   * in-tree parent-less offers are hidden.
   */
  crossSellHintsEnabled?: boolean
  /** A hint card was tapped: open that product as its own booking. */
  onOpenCrossSellHint?: (
    hint: Pick<ProductHint, 'product_id'>,
    carry: HintCarry,
  ) => void
  /**
   * The suggested products' own availability check on the booking's dates and
   * party (product id -> available). Required for the hint block to render.
   */
  onCheckCrossSellHints?: (
    hints: ProductHint[],
    carry: { days: string[]; seats: number },
  ) => Promise<Record<string, boolean>>
  /**
   * landr-sbhz.3: pre-booking customer declarations. When present,
   * both fields are included in the submit body. Omitted for operators
   * that have not adopted the declarations feature.
   */
  customerDeclarations?: Record<string, true> | null
  /**
   * landr-87n9.4: BCP-47 codes selected by the customer from the offered
   * language list (multi-select). Replaces the legacy single customerLanguage
   * prop. Empty array or omitted when no offered language was picked (must be
   * accompanied by a non-empty customerOtherLanguages in that case).
   */
  customerLanguages?: string[] | null
  /**
   * landr-87n9.4: free-text languages spoken not covered by the offered list.
   * Null / omitted when the free-text was not filled.
   */
  customerOtherLanguages?: string | null
  /**
   * landr-de6ej: optional free-text comment collected on DetailsStep's
   * "Anything we should know?" field, read off the persistent draft (see
   * App.tsx's bookingDraft.customerComment). Trimmed and sent as
   * `customer_comment` when non-empty; omitted entirely otherwise so a
   * booking with no comment stays byte-identical to the pre-landr-de6ej
   * submit body. A non-empty value forces the API's approval evaluator
   * into requires_general_approval — see approval.py's synthetic
   * customer_comment rule.
   *
   * landr-n6ii3: also editable right here on the review screen — the
   * field below writes straight back through onCustomerCommentChange, so
   * this prop always reflects the live value at submit time.
   */
  customerComment?: string | null
  /**
   * landr-n6ii3: fires on every keystroke in the review screen's editable
   * copy of the comment field, writing straight through to App.tsx's
   * bookingDraft.customerComment (the same slot `customerComment` above
   * reads) — mirrors every other downstream step's onCustomerCommentChange.
   * Optional (defaults to a no-op) so existing tests need no change.
   */
  onCustomerCommentChange?: (comment: string) => void
  /**
   * landr-r6e5x.4 / epic decision D3, narrowed by landr-9sjw5:
   * guide-language assignment (memberIndex → ISO 639-1 code), captured by
   * the LanguageStep's assignment board. Unified index space, identical to
   * roomAssignment: indices 0..P-1 are guiding participants, P..P+C-1 are
   * companions — but the board only ever populates participant indices now
   * (landr-9sjw5: a companion's language never mattered to the operator).
   * Each member WITH an entry ships it as `language` on their
   * participants[] / companions[] entry, which the API persists to
   * `booking_participants.language` so the calendar can show a per-person
   * flag without inheriting the booking-level list.
   *
   * WIRE CONTRACT (PINNED — landr-r6e5x.2 on the API builds the same shape):
   * `language` is REQUIRED on every PARTICIPANT and the API enforces it on
   * EVERY public submit — `assert_participant_languages` runs
   * unconditionally, with no dependence on the operator's configured flow. A
   * missing participant language is a typed 422
   * (`participant_language_missing`), never a silent default. A companion's
   * language is optional — the API validates it only if present. The
   * LanguageStep therefore runs for every language-restricted product.
   *
   * landr-pv2r1 (E2/E3): an "any language" product (`guide_languages = []`)
   * skips the LanguageStep and the API treats languages as optional for it;
   * App.tsx then passes an EMPTY map here, so no participant/companion
   * `language` and no derived `customer_languages` are sent. For a
   * restricted product, a map with no participant entries means the funnel
   * was driven past the step, and the submit will be rejected.
   */
  participantLanguages?: Record<number, string>
  /**
   * landr-hdk4y.2: the language step's answers to "which other guiding
   * languages would also work?" (party index → codes, `[]` = only the main
   * language). Never trusted as-is: who is asked, and which values are valid, is
   * re-derived here from the WHOLE cart (an added product can change both), and
   * an asked participant without an answer is asked again on this screen.
   */
  participantAcceptedLanguages?: Record<number, string[]>
  /**
   * landr-ffyg.2: "second pilot in a shared double room" mode. When true
   * the submit carries the top-level is_shared_double=true (landr-ffyg.1)
   * and the pickupLocationId is the shared hotel. The booker's own bed is
   * the shared double, so accommodationRooms is usually empty; when it is
   * not, those hotel_room lines are ADDITIONAL rooms for the people
   * travelling with the booker (landr-zeg4u.4 / .5), labelled as such on the
   * review. Defaults false.
   */
  isSharedDouble?: boolean
  /**
   * landr-gb2f.2 / landr-87n9.3: WHOLE-PARTY → room assignment map
   * (memberIndex → {roomProductId, unitIndex}), captured by AccommodationStep
   * in package mode. The index space is unified: indices 0..P-1 are guiding
   * participants, indices P..P+C-1 are companions (P = participants.length).
   * Each assigned member gets room_product_id + room_unit_index attached to
   * its participants[] / companions[] entry on submit; unassigned members
   * (and all members in guiding-only / shared-double modes) send null/omit.
   * Defaults to empty — the products[] line items are NOT affected by this
   * assignment (PINNED wire contract, landr-87n9.5).
   */
  roomAssignment?: RoomAssignmentMap
  /**
   * landr-doam.1: per-occupant age band + age, captured by AccommodationStep
   * in the room-assignment UI. Unified index space (same as roomAssignment).
   * Each member with band='child' gets occupant_age_band='child' +
   * occupant_age=<age> in the submit body; all others get occupant_age_band
   * omitted (API default = adult). Purely informational for the hotel —
   * no pricing impact. Defaults to empty (all adults).
   *
   * WIRE CONTRACT (PINNED — landr-doam.2 on the API builds the same shape).
   */
  occupantAgeMap?: OccupantAgeMap
  /**
   * landr-gb2f.5: room product display names from AccommodationStep, keyed
   * by product_id. Used to label room units as "Single Room 1 — …" in the
   * per-room breakfast section. Falls back to the product_id when absent.
   */
  roomProductNames?: Record<string, string>
  /**
   * landr-a4fy: per-occupant breakfast flag map from AccommodationStep
   * (memberIndex → boolean). Unified party index space (participants 0..P-1,
   * companions P..P+C-1). When present, each Participant/Companion in the
   * submit body carries has_breakfast=true/false. Also drives the review-
   * screen breakfast display (replaces the index-order heuristic when present).
   * Absent / empty → no has_breakfast sent; review falls back to the
   * heuristic (backward-compatible).
   */
  breakfastMap?: BreakfastMap
  /**
   * landr-71kz.4: optional form_responses collected by CustomFormStep(s).
   * Each entry carries a form_key + pruned answers (hidden-field answers
   * already dropped by CustomFormStep before reaching here). Only sent
   * when the product has a configured flow with at least one custom_form
   * module — omitted for legacy-flow operators so the submit body is
   * byte-identical to the pre-71kz path. Optional for backward compat.
   */
  formResponses?: import('@/api/flowTypes').FormResponseEntry[]
  /**
   * Staff mode only: the custom forms the operator left for the customer to
   * complete via their booking link (the default in staff mode). Their names
   * are listed on the review and the submit sends `customer_completes_forms`.
   * Ignored without an active staff session, so the public path is unchanged.
   */
  customerCompletesForms?: CustomerCompletesForm[]
  /**
   * landr-kcxx5.10: the product's already-resolved flow (App's cache), used
   * only to look up field labels/bounds when a form-answer 422 comes back so
   * its messages can be shown in the customer's language.
   */
  productFlow?: ProductFlowResponse | null
  /**
   * landr-fn4i / landr-5krc: the one-time subscription-perk code the
   * customer typed into DetailsStep's optional inline field, lifted live
   * into App.tsx's top-level state (NOT threaded through the Step union —
   * unlike booker/participants it only ever matters at this final submit,
   * and its 5-minute TTL makes full back-nav round-tripping pointless).
   * Trimmed and sent as `member_perk_otp` when non-empty; omitted otherwise
   * so the payload stays byte-identical to the pre-fn4i shape for a booking
   * with no code entered. Wrong/expired/spent/absent all price at list —
   * never a 4xx — so an empty/undefined value here is always safe.
   */
  memberPerkOtp?: string
  /**
   * The voucher code from DetailsStep's field (prefilled from `?voucher=`),
   * sent as `voucher_code` when non-empty. Public bookings only.
   */
  voucherCode?: string
  /**
   * The estimate's verdict on `voucherCode`, lifted from PriceSidebar. While it
   * is `not_applicable` the Confirm CTA is blocked, so a customer never submits
   * a code the operator would flag without seeing that it did not apply.
   */
  voucherStatus?: VoucherStatus | null
  /**
   * The link's `?campaign=` code, sent as `campaign_code` when present. Invisible
   * to the customer; the API resolves it to the operator's own campaign and
   * ignores a code it does not recognise.
   */
  campaignCode?: string
  /**
   * The sales agent's referral token (`?a=` on the link, remembered for a few
   * days), sent as `agent_token` on public bookings. The API checks it against
   * the operator's live agents; the customer never sees it.
   */
  agentToken?: string
  /**
   * landr-otml0.3: the raw `?invite=<token>` value, sent as `invite_token`
   * so the API can re-resolve it server-side and join this booking into the
   * host's group. Omitted for every non-invite booking, and for an invite
   * link that failed to resolve (App.tsx only passes it through when the
   * prefill actually succeeded).
   */
  inviteToken?: string
  /**
   * The product the guest switched away from via the "Also available" panel.
   * Sent as `via_alternative_of`; the API keeps it only when it is a linked
   * alternative of the booked product. Omitted otherwise.
   */
  viaAlternativeOf?: string
  /**
   * landr-otml0.3: the shared-double reference the customer confirmed via
   * AccommodationStep's masked-lookup field, sent as `join_ref`. Omitted
   * when no reference was entered/confirmed (the common case).
   */
  joinRef?: string
  /**
   * landr-zenj.1: true when App.tsx's PriceSidebar has flagged the
   * currently-priced selection as un_priceable (see PriceSidebar's
   * onUnPriceableChange doc — both components are fed the same inputs on
   * this step, so this mirrors what a live estimate for this exact
   * submission would say). Disables the Confirm CTA and shows
   * unPriceableMessage instead of letting the customer attempt a submit
   * the API would 422 anyway. Defaults false so existing callers/tests
   * are unaffected.
   */
  unPriceable?: boolean
  /**
   * The cart's ways to pay, from the sidebar's estimates (PriceSidebar
   * onCartWaysChange). Null / absent = the operator setting.
   */
  cartWays?: CartWays | null
  /** Units of the product being booked, when more than one was carried over. */
  mainQuantity?: { quantity: number; max: number }
  onMainQuantityChange?: (quantity: number) => void
  /**
   * landr-h0opd.3: the calculated booking total from App.tsx's PriceSidebar
   * estimate (see its onCalculatedTotalChange doc). Shown as the staff
   * price-override input's placeholder and as a "Calculated: …" line under
   * it, so the operator sees what they are overriding. Display only — an
   * empty override input still means "no override" (the submit uses the
   * calculated total server-side). Absent/null → the generic placeholder.
   */
  calculatedTotal?: CalculatedTotal | null
  /**
   * landr-otml0.3 review fix (MINOR 6): fires with the 0-based companion
   * index when the API rejects submit with 422 companion_contact_required
   * (the client-side D11 gate should make this unreachable in the normal
   * flow — see detailsAreComplete — this is the server-side backstop's UX
   * half). The caller is expected to navigate back to DetailsStep and pass
   * the index through as its initialFocusCompanionContactIndex prop.
   * Optional — omitting it just means the customer sees formatHttpError's
   * text message instead of being navigated there directly.
   */
  onCompanionContactRequired?: (companionIndex: number) => void
  /**
   * landr-nj4z0: fires when the API 422s `form_responses_required` — a required
   * custom form was never shown. `formKeys` is the API's `form_keys` (may be
   * empty). The caller refetches the flow and routes to the first missing form.
   */
  onFormResponsesRequired?: (formKeys: string[]) => void
  /**
   * landr-f987a.1: jump back to the dates step (re-fetches availability) —
   * offered after a capacity_exceeded 422. Falls back to onBack.
   */
  onChangeDates?: () => void
  /**
   * "Add more to this booking": products the customer added on this step,
   * each one more line of the same booking (crossSell.ts). App owns the
   * state so the PriceSidebar prices the same lines. Absent = no cross-sell.
   */
  extraLines?: ExtraLine[]
  onExtraLinesChange?: import('react').Dispatch<import('react').SetStateAction<ExtraLine[]>>
  /**
   * The answers given inline on added lines, kept by the parent so they
   * survive Back from review (BookingForm unmounts). Seeds the inline state
   * on mount; every change is reported through onInlineAnswersChange.
   */
  inlineAnswers?: InlineAnswers
  onInlineAnswersChange?: (answers: InlineAnswers) => void
  onBack: () => void
  onConfirmed: (response: SubmitBookingResponse, email: string) => void
}

/**
 * Default cancellation deadline: 24 h before midnight UTC of the first
 * booked day (landr-piyv). The widget always sends *something* because
 * the API marks the field required; the server stores it on the booking
 * row but does not enforce cancellation logic at submit time, so the
 * exact policy can evolve without breaking submits. Operator-configurable
 * deadlines are a future enhancement.
 */
const cancellationDeadline = (slotDateIso: string) => {
  const d = new Date(slotDateIso)
  d.setUTCHours(0, 0, 0, 0)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString()
}

/**
 * landr-f7ae: a plain-string `detail` on a 4xx can be a raw Postgres
 * exception forwarded verbatim from the RPC (booking_submit.py's generic
 * `except Exception as exc: raise RpcSubmit(str(exc))`). Several
 * `RAISE EXCEPTION` branches in `public_submit_booking` interpolate
 * internal product/operator/availability-slot UUIDs straight into the
 * message text — e.g. a booking's picked availability slot going stale
 * between selection and Confirm (the operator regenerated the schedule
 * template mid-checkout) raises "...does not belong to product % /
 * operator %". Detected generically by UUID shape rather than by
 * matching this one message, since the same leak pattern likely repeats
 * in other branches (e.g. a stale voucher rejection) that this widget
 * has never specifically audited for.
 */
const UUID_PATTERN =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

/**
 * Pretty-print a FastAPI 422 `detail` payload. Pydantic emits an array
 * of {loc, msg, type} entries — we surface up to the first few as
 * "field: message" lines so the user sees the actual contract issue
 * instead of an opaque "Failed to fetch". Falls back to the raw
 * stringified detail when the shape is unexpected.
 */
/**
 * landr-r6e5x.4: the typed per-participant-language 422s from the submit
 * contract (landr-r6e5x.2). Wire shape, straight from the API's own tests:
 *
 *   {error: "participant_language_missing", missing: [{role, index}], message}
 *   {error: "participant_language_invalid",
 *    invalid: [{role, index, language}], offered: [...], message}
 *
 * `role` is "participant" or "companion" and `index` is 1-BASED WITHIN THAT
 * ROLE'S OWN LIST — not the widget's unified party index. Every offender is
 * aggregated into one response rather than failing on the first, so the widget
 * names all of them.
 */
const LANGUAGE_ERROR_CODES = [
  'participant_language_missing',
  'participant_language_invalid',
] as const

type LanguageErrorCode = (typeof LANGUAGE_ERROR_CODES)[number]

interface LanguageErrorEntry {
  /** Unified party index (participants 0..P-1, companions P..P+C-1), or null. */
  partyIndex: number | null
  /** The rejected language, for the "invalid" case. */
  language: string | null
}

interface LanguageError {
  code: LanguageErrorCode
  entries: LanguageErrorEntry[]
  /** The operator's full offered set, when the API sent it. */
  offered: string[]
}

/**
 * role + 1-based per-role index → the widget's unified party index.
 * Participants occupy 0..P-1 and companions follow at P..P+C-1, which is the
 * same index space the language board and every party map already use.
 */
function toPartyIndex(
  role: unknown,
  index: unknown,
  participantCount: number,
): number | null {
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 1) return null
  if (role === 'participant') return index - 1
  if (role === 'companion') return participantCount + index - 1
  return null
}

function readLanguageError(
  detail: unknown,
  participantCount: number,
): LanguageError | null {
  if (detail === null || typeof detail !== 'object' || Array.isArray(detail)) {
    return null
  }
  const obj = detail as Record<string, unknown>
  const code = LANGUAGE_ERROR_CODES.find((c) => obj.error === c)
  if (!code) return null

  const rawEntries =
    code === 'participant_language_missing' ? obj.missing : obj.invalid
  const entries: LanguageErrorEntry[] = []
  if (Array.isArray(rawEntries)) {
    for (const raw of rawEntries) {
      if (!raw || typeof raw !== 'object') continue
      const row = raw as Record<string, unknown>
      entries.push({
        partyIndex: toPartyIndex(row.role, row.index, participantCount),
        language: typeof row.language === 'string' ? row.language : null,
      })
    }
  }
  const offered = Array.isArray(obj.offered)
    ? obj.offered.filter((v): v is string => typeof v === 'string')
    : []
  return { code, entries, offered }
}

/**
 * landr-h0opd.3: "250.00 EUR" — the calculated total in the same plain
 * decimal form the operator types into the override input, plus the
 * booking currency. Falls back to the raw string for a non-numeric amount.
 */
function formatOverridePlaceholder(total: CalculatedTotal): string {
  const n = Number(total.amount)
  const amount = Number.isFinite(n) ? n.toFixed(2) : total.amount
  return `${amount} ${total.currency}`
}

/**
 * The customer-facing sentence for a language 422 — the same wording the
 * language step's own gate uses, so a server rejection and a client-side block
 * never read as two different problems. Names EVERY offender the API listed
 * (it aggregates them), and quotes the operator's offered set when the API
 * sent it, so "pick another" is actionable rather than a guessing game.
 */
function languageErrorMessage(
  err: LanguageError,
  memberLabels: string[],
): string {
  const named = err.entries
    .map((entry) =>
      entry.partyIndex !== null && entry.partyIndex >= 0
        ? (memberLabels[entry.partyIndex] ?? null)
        : null,
    )
    .filter((label): label is string => label !== null)
  const who = named.length > 0 ? named.join(', ') : null

  const locale = browserLocale()
  if (err.code === 'participant_language_invalid') {
    const offeredText =
      err.offered.length > 0
        ? tr('languageOfferedList', locale).replace(
            '{offered}',
            err.offered.map((code) => languageName(code)).join(', '),
          )
        : tr('languageOfferedNone', locale)
    return who
      ? fmt(tr(named.length > 1 ? 'languageInvalidNamedMany' : 'languageInvalidNamedOne', locale), {
          who,
          offered: offeredText,
        })
      : fmt(tr('languageInvalidUnnamed', locale), { offered: offeredText })
  }
  return who
    ? tr(named.length > 1 ? 'languageMissingNamedMany' : 'languageMissingNamedOne', locale).replace(
        '{who}',
        who,
      )
    : tr('languageMissingUnnamed', locale)
}

const isCapacityExceeded = (err: HttpError): boolean =>
  err.status === 422 &&
  err.detail !== null &&
  typeof err.detail === 'object' &&
  !Array.isArray(err.detail) &&
  (err.detail as { error?: unknown }).error === 'capacity_exceeded'

/**
 * landr-xtkae.2: the picked fixed start time is gone (operator edited the
 * list, the slot started meanwhile, weekday no longer offered). Same recovery
 * as a full slot: back to the picker, which re-fetches.
 */
const isSlotStartTimeInvalid = (err: HttpError): boolean =>
  err.status === 422 &&
  err.detail !== null &&
  typeof err.detail === 'object' &&
  !Array.isArray(err.detail) &&
  (err.detail as { error?: unknown }).error === 'slot_start_time_invalid'

/** landr-my6fc.11: several course windows share the start day and none was named. */
const isFixedDateWindowAmbiguous = (err: HttpError): boolean =>
  err.status === 422 &&
  err.detail !== null &&
  typeof err.detail === 'object' &&
  !Array.isArray(err.detail) &&
  ['fixed_date_window_ambiguous', 'fixed_date_window_invalid'].includes(
    String((err.detail as { error?: unknown }).error),
  )

/** landr-f987a.3: `days: [{date, seats_short}]` on a capacity_exceeded 422. */
const readShortDay = (err: HttpError): { date: string; seats_short: number } | null => {
  const days = (err.detail as { days?: unknown }).days
  if (!Array.isArray(days) || days.length === 0) return null
  const d = days[0] as { date?: unknown; seats_short?: unknown }
  return typeof d.date === 'string' && typeof d.seats_short === 'number'
    ? { date: d.date, seats_short: d.seats_short }
    : null
}

/**
 * 422 codes of an offer / add-on line -> widget copy key. Offer codes come
 * from the server's re-resolution of every offer line (landr-api
 * offer_lines.py); an unknown offer code reads as "the extras changed".
 */
const OFFER_ERROR_COPY: Record<string, Parameters<typeof tr>[0]> = {
  offer_not_eligible: 'offerErrNotEligible',
  product_not_eligible: 'offerErrProductNotEligible',
  attribute_missing: 'offerErrAttributeMissing',
  offer_parent_unknown: 'offerErrParentUnknown',
  offer_participant_required: 'offerErrParticipantRequired',
  offer_participant_duplicate: 'offerErrParticipantDuplicate',
  offer_option_required: 'offerErrOptionRequired',
  offer_option_unknown: 'offerErrOptionUnknown',
  offer_quantity_out_of_range: 'offerErrQuantity',
  offer_days_required: 'offerErrDaysRequired',
  bad_parent_line: 'offerErrBadParent',
  offer_not_found: 'offerErrStale',
  offer_parent_mismatch: 'offerErrStale',
  offer_parent_cycle: 'offerErrStale',
  offer_override_rejected: 'offerErrStale',
  companion_days_required: 'companionErrDaysRequired',
  companion_days_outside_parent: 'companionErrOutsideParent',
  companion_parent_missing: 'companionErrParentMissing',
  addon_out_of_stock: 'companionErrOutOfStock',
  addon_quantity_exceeds_max: 'companionErrQuantityMax',
  companion_addon_no_longer_fits: 'companionErrNoLongerFits',
}

/** The 422 is Pydantic's `offer_override_rejected` (a list entry of that type). */
function offerOverrideRejected(detail: unknown): boolean {
  return (
    Array.isArray(detail) &&
    detail.some((d) => !!d && typeof d === 'object' && (d as { type?: unknown }).type === 'offer_override_rejected')
  )
}

/** The cart line a 422 names (`line_id`), if any. */
function offerErrorLineId(err: HttpError): string | null {
  const d = err.detail
  if (d && typeof d === 'object' && !Array.isArray(d)) {
    const id = (d as { line_id?: unknown }).line_id
    return typeof id === 'string' ? id : null
  }
  return null
}

/** The 422 code (`error`) of an offer line refusal, if any. */
function offerErrorCode(err: HttpError): string | null {
  const d = err.detail
  if (d && typeof d === 'object' && !Array.isArray(d)) {
    const code = (d as { error?: unknown }).error
    return typeof code === 'string' && (code.startsWith('offer_') || code === 'bad_parent_line') ? code : null
  }
  return offerOverrideRejected(d) ? 'offer_override_rejected' : null
}

const formatHttpError = (
  err: HttpError,
  memberLabels: string[] = [],
  participantCount: number = 0,
  timedSlot: boolean = false,
  productFlow: ProductFlowResponse | null | undefined = undefined,
): string => {
  // landr-r6e5x.4: the typed per-participant-language rejections come first —
  // they are actionable ("go back and assign X") in a way the generic 422
  // dump below is not.
  if (err.status === 422) {
    const languageError = readLanguageError(err.detail, participantCount)
    if (languageError) return languageErrorMessage(languageError, memberLabels)
  }
  // The second-guiding-language question (typed 422s): a friendly line in the
  // customer's language instead of the generic rejection.
  if (
    err.status === 422 &&
    err.detail !== null &&
    typeof err.detail === 'object' &&
    !Array.isArray(err.detail)
  ) {
    const code = (err.detail as { error?: unknown }).error
    if (code === 'participant_accepted_languages_missing') {
      return tr('secondLanguageErrorMissing', browserLocale())
    }
    if (code === 'participant_accepted_languages_invalid') {
      return tr('secondLanguageErrorInvalid', browserLocale())
    }
  }
  // landr-t869m.1: the submit endpoint hard-rejects a booking that falls
  // inside the product's preparation window, or (separately) a stay whose
  // derived check-in day no longer satisfies its own lead time. Both raise
  // a 422 with {"error": "lead_time_not_met" | "accommodation_lead_time_not_met",
  // "violations": [...], "earliest_bookable_date", "message"} — see
  // app/services/booking_submit_errors.py. The server already builds the
  // exact customer-facing sentence (including OMITTING any date promise
  // when nothing qualifies within the lookahead horizon), so this reuses
  // `message` verbatim rather than re-deriving it, and reads defensively
  // (both an omitted key and an explicit null degrade to the generic 422
  // dump below rather than crashing).
  if (
    err.status === 422 &&
    err.detail !== null &&
    typeof err.detail === 'object' &&
    !Array.isArray(err.detail)
  ) {
    const code = (err.detail as { error?: unknown }).error
    if (code === 'lead_time_not_met' || code === 'accommodation_lead_time_not_met') {
      const message = (err.detail as { message?: unknown }).message
      if (typeof message === 'string' && message.length > 0) return message
    }
  }
  // landr-a27k9.2: the day-pickable companion add-on rules the step already
  // enforces (a day or more, inside the parent's days, in stock, within the
  // party size). Server backstop for a stale tab / a race: friendly copy per
  // code instead of the generic 422 dump.
  if (
    err.status === 422 &&
    err.detail !== null &&
    typeof err.detail === 'object' &&
    !Array.isArray(err.detail)
  ) {
    const code = (err.detail as { error?: unknown }).error
    const key =
      typeof code === 'string' ? OFFER_ERROR_COPY[code] : undefined
    if (key) return tr(key, browserLocale())
  }
  // A request field the server alone decides (a price, the collection, the
  // mode) arrives as a Pydantic error list; the extras changed under the tab.
  if (err.status === 422 && offerOverrideRejected(err.detail)) {
    return tr('offerErrStale', browserLocale())
  }
  // landr-zenj.1: the submit endpoint hard-rejects an un-priceable booking
  // with 422 {"error": "un_priceable", "product_ids": [...], "warnings":
  // [...]} — reachable if an estimate the customer is looking at goes
  // stale (the operator's price list changes mid-session) between the
  // last estimate fetch and Confirm. Map it to the SAME customer-facing
  // message PriceSidebar shows pre-emptively, not the generic 422 dump
  // below (which would otherwise print raw Pydantic-shaped noise for a
  // detail that isn't a validation-error array).
  if (
    err.status === 422 &&
    err.detail !== null &&
    typeof err.detail === 'object' &&
    (err.detail as { error?: unknown }).error === 'un_priceable'
  ) {
    return unPriceableMessage()
  }
  // landr-otml0.3 D11: server-side backstop for the same rule DetailsStep
  // already enforces client-side (detailsAreComplete) — should be
  // unreachable in the normal flow, but a clear message beats a raw 422
  // dump if it ever is (e.g. a stale form submitted after a slow reload).
  if (
    err.status === 422 &&
    err.detail !== null &&
    typeof err.detail === 'object' &&
    !Array.isArray(err.detail) &&
    (err.detail as { error?: unknown }).error === 'companion_contact_required'
  ) {
    const name = (err.detail as { first_name?: unknown }).first_name
    return typeof name === 'string' && name.trim()
      ? tr('companionContactRequiredNamed', browserLocale()).replace('{name}', name)
      : tr('companionContactRequiredUnnamed', browserLocale())
  }
  // landr-jiagg.1/.2: server backstop — a shared double without the booker
  // in the roster. The widget never sends that (no shared-double option, no
  // key on the wire when the booker does not take part); a clear message if
  // a stale tab ever does.
  if (
    err.status === 422 &&
    err.detail !== null &&
    typeof err.detail === 'object' &&
    !Array.isArray(err.detail) &&
    (err.detail as { error?: unknown }).error === 'shared_double_requires_booker'
  ) {
    return tr('sharedDoubleRequiresBookerMessage', browserLocale())
  }
  // landr-zeg4u.6: server backstop for the shared-double room rules the
  // accommodation step already enforces — only the booker's bed is the host's
  // double, so every other guiding participant needs a booked room.
  if (
    err.status === 422 &&
    err.detail !== null &&
    typeof err.detail === 'object' &&
    !Array.isArray(err.detail) &&
    (err.detail as { error?: unknown }).error === 'shared_double_room_occupancy_invalid'
  ) {
    const detail = err.detail as { reason?: unknown; participant_index?: unknown }
    if (detail.reason === 'participant_unassigned') {
      const idx = detail.participant_index
      const label = typeof idx === 'number' ? memberLabels[idx] : undefined
      const who =
        label && label.trim() ? label : tr('sharedDoubleUnassignedWhoFallback', browserLocale())
      return tr('sharedDoubleUnassignedTemplate', browserLocale()).replace('{who}', who)
    }
    return tr('sharedDoubleRoomsMismatch', browserLocale())
  }
  // landr-9d82r.4: a custom-form answer was rejected. Per-person items name
  // the right person (participants first, then companions — the same index
  // space as `memberLabels`); booking-level items carry no name.
  const formErrors = parseFormResponseErrors(err.detail, participantCount)
  if (err.status === 422 && formErrors && formErrors.length > 0) {
    const lines = formErrors.slice(0, 6).map((item) => {
      const who = item.partyIndex !== null ? memberLabels[item.partyIndex] : undefined
      // landr-kcxx5.10: known codes read in the customer's language, with the
      // field label from the product flow App already resolved; a field that
      // cannot be resolved keeps the server's message.
      const text = localizeFieldError(
        { field_key: item.fieldKey, code: item.code, message: item.message },
        findFlowField(productFlow, item.formKey, item.fieldKey),
        browserLocale(),
      )
      return who && who.trim() ? `${who}: ${text}` : text
    })
    return `${tr('formResponsesInvalidIntro', browserLocale())} ${lines.join('; ')}`
  }
  // landr-k9pji.11: operator-setup gap — see DECLARATIONS_SETUP_ERROR_MESSAGE.
  if (
    err.status === 422 &&
    err.detail !== null &&
    typeof err.detail === 'object' &&
    !Array.isArray(err.detail) &&
    ((err.detail as { error?: unknown }).error === 'declarations_required' ||
      (err.detail as { error?: unknown }).error === 'form_responses_required')
  ) {
    return tr('declarationsSetupError', browserLocale())
  }
  // landr-f987a.1: a day filled up between selection and Confirm. Localized
  // copy only — never the raw `422 : {"detail":...}` dump.
  if (isCapacityExceeded(err)) {
    return tr(
      timedSlot ? 'slotCapacityExceededMessage' : 'capacityExceededMessage',
      browserLocale(),
    )
  }
  // landr-xtkae.2: friendly retry for a stale/invalid fixed start time.
  if (isSlotStartTimeInvalid(err)) {
    return tr('slotStartTimeInvalidMessage', browserLocale())
  }
  if (isFixedDateWindowAmbiguous(err)) {
    return tr('fixedDateWindowAmbiguousMessage', browserLocale())
  }
  if (err.status === 422 && Array.isArray(err.detail)) {
    const lines = err.detail
      .slice(0, 4)
      .map((entry: unknown) => {
        if (entry && typeof entry === 'object') {
          const e = entry as { loc?: unknown[]; msg?: string }
          const path = Array.isArray(e.loc)
            ? e.loc.filter((p) => p !== 'body').join('.')
            : ''
          const msg = e.msg ?? 'invalid value'
          return path ? `${path}: ${msg}` : msg
        }
        return String(entry)
      })
    console.error('[booking-widget] booking rejected (422):', lines.join('; '))
    return tr('submitFailedNotMade', browserLocale())
  }
  if (err.status >= 400 && err.detail && typeof err.detail === 'string') {
    if (UUID_PATTERN.test(err.detail)) {
      // The raw detail is never customer-safe once it contains a UUID, but
      // it's still the real diagnostic — keep it available to developers
      // and telemetry via the console instead of dropping it entirely.
      console.error(
        '[booking-widget] sanitized a raw backend error before display:',
        err.detail,
      )
      return tr('sanitizedRejection', browserLocale())
    }
    console.error(`[booking-widget] booking rejected (${err.status}):`, err.detail)
    return tr('submitFailedNotMade', browserLocale())
  }
  // Object detail with no dedicated mapping: never show the raw JSON body.
  if (err.detail && typeof err.detail === 'object' && !Array.isArray(err.detail)) {
    const msg = (err.detail as { message?: unknown }).message
    if (typeof msg === 'string' && msg.trim() && !UUID_PATTERN.test(msg)) {
      console.error('[booking-widget] unmapped booking rejection:', msg)
      return tr('submitFailedNotMade', browserLocale())
    }
    return tr('sanitizedRejection', browserLocale())
  }
  // Anything else (a 5xx with an HTML or empty body, a bare 4xx): the raw
  // `${status} ${statusText}: ${body}` stays in the console.
  logCustomerError('booking submit failed', err)
  return tr('submitFailedNotMade', browserLocale())
}

/**
 * landr-otml0.3 review fix (MINOR 6): pull `companion_index` out of the
 * companion_contact_required 422 so the submit handler can navigate the
 * customer back to DetailsStep and focus that exact row, instead of just
 * showing formatHttpError's text message and leaving them to find the field
 * themselves. Wire shape: `{error, companion_index, first_name}` (PR #799) —
 * `companion_index` is a plain 0-based index into `companions[]`, the same
 * array this component's own `companions` prop is.
 */
function readCompanionContactRequiredIndex(err: unknown): number | null {
  if (!(err instanceof HttpError) || err.status !== 422) return null
  if (err.detail === null || typeof err.detail !== 'object' || Array.isArray(err.detail)) {
    return null
  }
  const obj = err.detail as Record<string, unknown>
  if (obj.error !== 'companion_contact_required') return null
  return typeof obj.companion_index === 'number' ? obj.companion_index : null
}

function readFormResponsesRequiredKeys(err: unknown): string[] | null {
  if (!(err instanceof HttpError) || err.status !== 422) return null
  if (err.detail === null || typeof err.detail !== 'object' || Array.isArray(err.detail)) {
    return null
  }
  const obj = err.detail as Record<string, unknown>
  if (obj.error !== 'form_responses_required') return null
  return Array.isArray(obj.form_keys)
    ? obj.form_keys.filter((k): k is string => typeof k === 'string')
    : []
}

const firstSelectionDate = (selection: BookingSelection): string => {
  if (selection.kind === 'slot') return selection.slot.date
  return selection.selectedDays[0] ?? ''
}

/**
 * Short selection summary for the review card. Mirrors DetailsStep
 * (landr-2wyi): the persistent PriceSidebar carries day chips for
 * multi-day picks, so we collapse them to a count here instead of
 * repeating the misleading "first → last (N days)" range that
 * conflated non-contiguous selections with a contiguous span.
 */
const describeSelection = (
  selection: BookingSelection,
  locale: string,
  isStay: boolean,
): string => {
  if (selection.kind === 'slot') {
    const label = formatDayLabel(selection.slot.date, locale)
    const start = startLabel(selection.slot, locale)
    return start ? `${label} · ${start}` : label
  }
  const days = selection.selectedDays
  if (days.length === 0) return ''
  if (days.length === 1) return formatDayLabel(days[0]!, locale)
  return pickedSpanLabel(days.length, isStay, locale)
}

/**
 * BookingForm — review-only step (landr-8c03). All inputs (booker
 * contact, participant names/emails/phones) are now collected upstream
 * in the DetailsStep. This screen renders a read-only summary of every
 * choice the customer has made — dates, participants, accommodation,
 * pickup — and a single Confirm button that POSTs the assembled
 * submit_booking payload. The PriceSidebar in the right rail (or
 * mobile drawer) carries the financial summary, so the review card
 * sticks to the WHAT (dates / who / where) and leaves the HOW MUCH to
 * the sidebar.
 */
/**
 * landr-my6fc.7: the API returns one row per booking LINE, so one booking can
 * appear several times. Collapse to one entry per booking_id: span =
 * min(start)..max(end), product names joined.
 */
function groupOverlaps(rows: BookingOverlap[]): BookingOverlap[] {
  const byId = new Map<string, BookingOverlap>()
  for (const r of rows) {
    const prev = byId.get(r.booking_id)
    if (!prev) {
      byId.set(r.booking_id, { ...r })
      continue
    }
    const names = [prev.product_name, r.product_name].filter((n): n is string => !!n)
    byId.set(r.booking_id, {
      ...prev,
      start: r.start < prev.start ? r.start : prev.start,
      end: r.end > prev.end ? r.end : prev.end,
      product_name: [...new Set(names.flatMap((n) => n.split(', ')))].join(', ') || null,
    })
  }
  return [...byId.values()]
}

/** Stable empty list (a fresh `[]` per render would re-run every memo on it). */
const NO_EXTRA_LINES: ExtraLine[] = []
const NO_PICKS: OfferPick[] = []

export function BookingForm({
  widgetToken,
  paymentTerms,
  operatorTimezone,
  previewToken,
  product,
  selection,
  booker,
  onEditBilling,
  verification = EMPTY_VERIFICATION,
  onEditVerification,
  onEditLanguages,
  participants,
  companions = [],
  pickupLocationId: mainPickupLocationId,
  accommodationRooms,
  roomPicks = NO_PICKS,
  offerPicks: offerPicksProp,
  onOfferPicksChange,
  onOfferMembersChange,
  estimateItems = null,
  crossSellEnabled = true,
  crossSellHintsEnabled = false,
  onCheckCrossSellHints,
  onOpenCrossSellHint,
  customerDeclarations,
  customerLanguages,
  customerOtherLanguages,
  customerComment,
  onCustomerCommentChange = () => {},
  participantLanguages: mainParticipantLanguages = {},
  participantAcceptedLanguages: mainAcceptedLanguages,
  isSharedDouble: isSharedDoubleProp = false,
  roomAssignment,
  occupantAgeMap = {},
  roomProductNames,
  breakfastMap = {},
  formResponses: mainFormResponses,
  customerCompletesForms,
  productFlow,
  memberPerkOtp,
  voucherCode,
  voucherStatus = null,
  campaignCode,
  agentToken,
  inviteToken,
  viaAlternativeOf,
  joinRef,
  unPriceable = false,
  mainQuantity,
  onMainQuantityChange,
  cartWays: cartWaysProp = null,
  calculatedTotal = null,
  onCompanionContactRequired,
  onFormResponsesRequired,
  onBack,
  onChangeDates,
  extraLines = NO_EXTRA_LINES,
  onExtraLinesChange,
  inlineAnswers,
  onInlineAnswersChange,
  onConfirmed,
}: Props) {
  // landr-jiagg.2: the shared double covers the BOOKER'S own bed, so it only
  // exists when the booker takes part. A booker booking for someone else is
  // never offered it (AccommodationStep) and this is the belt-and-braces gate:
  // no shared-double review copy, and no is_shared_double key on the wire.
  const bookerJoining = bookerJoins(booker)
  const isSharedDouble = isSharedDoubleProp && bookerJoining
  const [serverError, setServerError] = useState<string | null>(null)
  // A failed Confirm worth retrying (no response, 5xx, throttled): shows Try again.
  const [submitRetry, setSubmitRetry] = useState(false)
  const serverErrorRef = useRef<HTMLDivElement>(null)
  // Options of the last submit, replayed by Try again (e.g. staff buildOffer).
  const lastConfirmOpts = useRef<{ buildOffer?: boolean }>({})
  const [capacityExceeded, setCapacityExceeded] = useState(false)
  const [windowAmbiguous, setWindowAmbiguous] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const locale = browserLocale()
  // Registration with organizer verification: documents + signed waiver are
  // collected on the Details step (landr-kq0l4) and sent with / right after the
  // booking; Review only reads them.
  // The start time is wall clock at the operator, so the zone beside it must be
  // the operator's too, never the guest's browser zone (landr-jysci.5).
  const timezone = (operatorTimezone || browserTimezone()).replace(/_/g, ' ')

  // landr-aoak.2 [S3]: staff/operator mode. When inactive, none of the staff
  // branches below render and the submit body is byte-identical to today.
  const staff = useStaffMode()
  // The billing address is collected on the Address step (landr-rw8i2) and
  // read here off the booker. Staff-entered bookings (phone walk-ins) may not
  // have the customer's address to hand: optional there, required publicly.
  // Confirm stays disabled without it (a deep link or Back-navigation can
  // still land here with it empty).
  const billing = withBilling(booker).billing
  const requireBilling = !staff.active
  const missingBilling = requireBilling ? firstMissingBillingField(billing) : undefined
  // "Add more to this booking" is the public funnel's; a staff booking keeps
  // its single product (staff add lines on the booking afterwards).
  const setExtraLines = staff.active ? undefined : onExtraLinesChange
  const sendsPublicCodes = !staff.active
  // A code the estimate says does not apply blocks Confirm (see voucherStatus).
  const voucherBlocked =
    sendsPublicCodes &&
    (voucherCode?.trim() ?? '') !== '' &&
    voucherStatus === 'not_applicable'
  const crossSellLines = setExtraLines ? extraLines : NO_EXTRA_LINES
  // An added product's guide language, custom forms and pickup point run
  // inline on its line below (AddMoreProducts) when the main flow did not
  // cover them. What the customer answers there is shared across lines (the
  // submit takes one language per participant, one pickup, one answer per
  // form key) and is folded into the submit values right here.
  const [inlineLanguages, setInlineLanguages] = useState<ParticipantLanguageMap | null>(
    inlineAnswers?.languages ?? null,
  )
  const [inlineForms, setInlineForms] = useState<InlineAnswers['forms']>(
    inlineAnswers?.forms ?? {},
  )
  const [inlinePickupId, setInlinePickupId] = useState<string | null>(
    inlineAnswers?.pickupId ?? null,
  )
  const [inlineAges, setInlineAges] = useState<Record<number, GuestAgeEntry> | null>(
    inlineAnswers?.ages ?? null,
  )
  // landr-hfvyc.2: inline ages apply only while an occupancy-priced added line
  // exists and the guest step never collected ages.
  const agesNeeded =
    participants.length >= 2 && !participants.some((p) => p.occupant_age_band !== undefined)
  const inlineAgesApply =
    agesNeeded && crossSellLines.some((l) => l.product.occupancy_pricing || l.flow?.age_needed === true)
  const inlineChildAges = useMemo(
    () => (inlineAgesApply ? childAgesFromEntries(inlineAges, participants.length) : undefined),
    [inlineAgesApply, inlineAges, participants.length],
  )
  useEffect(() => {
    onInlineAnswersChange?.({
      languages: inlineLanguages,
      forms: inlineForms,
      pickupId: inlinePickupId,
      ages: inlineAges,
      childAges: inlineChildAges,
    })
  }, [inlineLanguages, inlineForms, inlinePickupId, inlineAges, inlineChildAges, onInlineAnswersChange])
  const mainOfferedLanguages = useMemo(() => productOfferedLanguages(product), [product])
  // landr-zcb24.12/.27: the party step asked the ages as the main flow's bands and
  // stored each adult's band floor, or asked Adult/Child only (no bands: an adult
  // is at least 18). An added line with a finer cut re-asks the guests whose band
  // it splits (see `refinedAges`): the companions too, indexed after the
  // participants like the rest of the party.
  const mainAgeBands =
    productFlow?.age_needed === true && productFlow.age_collect_as !== 'exact'
      ? resolveBands(productFlow.age_bands)
      : null
  const partyAskedAdultChild =
    !agesNeeded && mainAgeBands === null && participants.some((p) => p.occupant_age_band != null)
  const storedAdultFloors: Record<number, number | undefined> = {}
  if (mainAgeBands || partyAskedAdultChild) {
    ;[...participantsForSubmit(booker, participants), ...companions].forEach((g, i) => {
      if (g.occupant_age_band === 'child') return
      if (mainAgeBands) storedAdultFloors[i] = adultFloorOf(g)
      // Adult/Child only: an adult without an exact age is known to be 18 or older
      else if (typeof g.occupant_age !== 'number') storedAdultFloors[i] = ADULT_FROM
    })
  }
  const ageRefineBands = mainAgeBands ?? (partyAskedAdultChild ? DEFAULT_AGE_BANDS : null)
  const crossSellContext: CrossSellContext = {
    participantLanguages: mainParticipantLanguages,
    participantCount: participants.length,
    mainLanguages: mainOfferedLanguages,
    answeredFormKeys: (mainFormResponses ?? []).map((f) => f.form_key),
    hasPickup: mainPickupLocationId != null || (accommodationRooms ?? []).length > 0,
    agesNeeded,
    ...(ageRefineBands ? { ageRefine: { bands: ageRefineBands, floors: storedAdultFloors } } : {}),
  }
  const inlineModuleState: InlineModuleState = {
    languages: inlineLanguages,
    formKeys: Object.keys(inlineForms),
    pickupLocationId: inlinePickupId,
    ages: inlineAges,
  }
  const addedNeeds = Object.values(lineNeeds(crossSellLines, crossSellContext))
  // The roster guests re-asked with the refined bands, and the floors they picked.
  const refinedGuests = addedNeeds.find((n) => n.ageGuests !== undefined)?.ageGuests ?? []
  const refinedFloor = (idx: number): number | undefined =>
    refinedGuests.includes(idx) ? inlineAges?.[idx]?.floor : undefined
  const participantLanguages = effectiveLanguages(
    mainParticipantLanguages,
    inlineLanguages,
    bookingLanguageOffer(mainOfferedLanguages, crossSellLines),
    participants.length + companions.length,
  )
  // landr-hdk4y.2 / landr-kq0l4: the second-guiding-language question over the
  // WHOLE cart — the same rule the API validates the submit against. The answers
  // are given on the Language step; here they are re-checked against the cart
  // (an added product can ask more or fewer people and offer other options) and
  // anything missing is flagged with a way back, never asked inline. An answer
  // belongs to the main language it was given for: when a participant's main
  // language changes (an added product's own language module can do it), their
  // answer is dropped so it is asked again on the Language step.
  const secondLanguageCart = useMemo(
    () => secondLanguageCartFor(product, crossSellLines),
    [product, crossSellLines],
  )
  const acceptedAnswers: AcceptedLanguagesMap = {}
  for (const [k, v] of Object.entries(mainAcceptedLanguages ?? {})) {
    const i = Number(k)
    if (mainParticipantLanguages[i] === participantLanguages[i]) acceptedAnswers[i] = v
  }
  const submitParticipantCount = participantsForSubmit(booker, participants).length
  const askedSecondLanguage = askedParticipants(
    secondLanguageCart,
    participantLanguages,
    submitParticipantCount,
  )
  const acceptedLanguages = pruneAcceptedAnswers(acceptedAnswers, askedSecondLanguage)
  const unansweredSecondLanguage = unansweredIndices(askedSecondLanguage, acceptedLanguages)
  const secondLanguageBlocked = unansweredSecondLanguage.length > 0
  const secondLanguageNames = disambiguatePartyLabels(
    participantsForSubmit(booker, participants).map((p) => ({
      first: p.first_name,
      last: p.last_name,
    })),
  )
  const askedSecondLanguageList: AskedParticipant[] = Object.keys(askedSecondLanguage)
    .map(Number)
    .sort((a, b) => a - b)
    .map((index) => ({
      index,
      name: secondLanguageNames[index] || tr('guestFallbackTemplate', locale).replace('{n}', String(index + 1)),
      main: participantLanguages[index]!,
      options: askedSecondLanguage[index]!,
      answer: acceptedLanguages[index],
    }))
  const pickupLocationId =
    mainPickupLocationId ?? (addedNeeds.some((n) => n.pickup) ? inlinePickupId : null)
  // Only the forms a CURRENT line still needs are sent (a removed line's
  // answers would be an unknown form to the server).
  const neededInlineFormKeys = new Set(addedNeeds.flatMap((n) => n.forms.map((f) => f.key)))
  const formResponses = [
    ...(mainFormResponses ?? []),
    ...Object.values(inlineForms)
      .filter((f) => neededInlineFormKeys.has(f.entry.form_key))
      .map((f) => f.entry),
  ]
  // ---- offers (POST /offers/evaluate) ------------------------------------
  // The cart tree the offers hang in, the party they name, the verdict.
  // Without a parent-owned state (a test, an old caller) the picks live here.
  const [ownOfferPicks, setOwnOfferPicks] = useState<OfferPick[]>([])
  const offerPicks = offerPicksProp ?? ownOfferPicks
  const setOfferPicks = onOfferPicksChange ?? setOwnOfferPicks
  const mainDays = useMemo(
    () => (selection.kind === 'slot' ? [selection.slot.date] : selection.selectedDays),
    [selection],
  )
  const offerTree = useMemo(
    () => cartTree(product, mainDays, accommodationRooms ?? [], crossSellLines),
    [product, mainDays, accommodationRooms, crossSellLines],
  )
  // Keyed on its JSON so a re-render with equal inputs (fresh default
  // objects) keeps the same members, and nothing downstream re-runs.
  const offerMembersKey = (() => {
    const ages: Record<number, GuestAgeEntry> = { ...(inlineAgesApply ? (inlineAges ?? {}) : {}) }
    for (const [k, v] of Object.entries(occupantAgeMap)) ages[Number(k)] = v
    // a re-asked guest's refined floor judges the offers, not the stale party-step one
    for (const i of refinedGuests) {
      const picked = inlineAges?.[i]
      if (picked?.floor !== undefined) ages[i] = picked
    }
    return JSON.stringify(
      partyMembers(participantsForSubmit(booker, participants), companions, ages, (n) =>
        tr('guestFallbackTemplate', locale).replace('{n}', String(n)),
      ),
    )
  })()
  const offerMembers = useJsonMemo<PartyMember[]>(offerMembersKey)
  useEffect(() => {
    onOfferMembersChange?.(offerMembers)
  }, [offerMembers, onOfferMembersChange])
  const allPicks = useMemo(() => [...roomPicks, ...offerPicks], [roomPicks, offerPicks])
  const [offerRefresh, setOfferRefresh] = useState(0)
  const offerEvalLines = useMemo(() => evaluateLines(offerTree, allPicks), [offerTree, allPicks])
  const offerGuests = useMemo(() => guestsWire(offerMembers), [offerMembers])
  const offers = useOffers({
    widgetToken,
    lines: offerEvalLines,
    guests: offerGuests,
    refreshKey: offerRefresh,
  })
  const [offersRemoved, setOffersRemoved] = useState(false)
  const [offerErrorLine, setOfferErrorLine] = useState<string | null>(null)
  // A fresh verdict: drop what no longer fits, then preselect what is mandatory.
  const handledVerdict = useRef<string | null>(null)
  useEffect(() => {
    if (!offers.answeredKey || offers.isPending || handledVerdict.current === offers.answeredKey) return
    handledVerdict.current = offers.answeredKey
    setOfferPicks((prev) => {
      const { picks, dropped } = reconcile(prev, offers.byLine, offerTree, offerMembers)
      if (dropped > 0) setOffersRemoved(true)
      const seeded = seedMandatory(
        [...roomPicks, ...picks],
        offers.byLine,
        offerTree,
        offerMembers,
        'o',
        (parent) => !parent.startsWith('r-'),
      ).filter((p) => !roomPicks.includes(p))
      return seeded.length === prev.length && seeded.every((p, i) => p === prev[i]) ? prev : seeded
    })
  }, [offers.answeredKey, offers.isPending, offers.byLine, offerTree, offerMembers, roomPicks, setOfferPicks])
  // A Confirm pressed while the extras were being checked (see onConfirm).
  const queuedConfirm = useRef<{ buildOffer?: boolean } | null>(null)
  const onConfirmRef = useRef<((opts?: { buildOffer?: boolean }) => Promise<void>) | null>(null)
  useEffect(() => {
    if (offers.isPending || !queuedConfirm.current) return
    const opts = queuedConfirm.current
    void Promise.resolve().then(() => {
      // Release the held button; the gates below decide afresh.
      setSubmitting(false)
      return onConfirmRef.current?.(opts)
    })
  }, [offers.isPending])
  // An added product whose parent pick went (unticked, quantity 0, dropped by
  // a verdict) goes too, with everything under it: it would be refused.
  const orphanKey = [...orphanExtraKeys(crossSellLines, offerTree, allPicks)].sort().join(',')
  useEffect(() => {
    if (!orphanKey || !setExtraLines) return
    const gone = new Set(orphanKey.split(','))
    void Promise.resolve().then(() => setExtraLines((prev) => prev.filter((l) => !gone.has(l.key))))
  }, [orphanKey, setExtraLines])
  const mainVerdict = offers.byLine[MAIN_LINE_ID]
  const mainIneligible = !offers.isPending && mainVerdict?.eligible === false
  const offersBlocked = picksBlocking(offerPicks)
  // landr-gb2f.5: the room types' extras per room ({room: {product: qty}}),
  // the shape the review's per-room breakfast rows read.
  // Present whenever rooms are booked (an included-breakfast room still shows).
  const roomExtras = (accommodationRooms ?? []).length > 0 ? roomExtraQty(roomPicks) : undefined

  const extrasBlocked =
    extraLinesBlocking(crossSellLines) ||
    inlineModulesPending(crossSellLines, crossSellContext, inlineModuleState) ||
    offersBlocked
  // An added product's verification runs inline here too: one set of
  // documents and one signed waiver covers every line that asks for it.
  const verificationProducts = [product, ...crossSellLines.map((l) => l.product)]
  const verificationRequired = needsVerification(verificationProducts)
  const verificationBlocked = verificationRequired && !verificationReady(verification)
  // ---- ways to pay of this booking ---------------------------------------
  // A staff booking is never blocked: the server makes it pay-on-site.
  const bookingWays = staff.active ? null : cartWaysProp
  const waysTerms = paymentTerms && bookingTerms(paymentTerms, bookingWays?.ways)
  // What the products' ways depend on; a refusal (409) holds until it changes.
  const waysCartKey = JSON.stringify([
    product.product_id,
    crossSellLines.map((l) => l.key),
    offerPicks.map((p) => p.lineId),
  ])
  const [refused, setRefused] = useState<{ key: string; products: WaysProduct[] } | null>(null)
  const waysConflict =
    refused?.key === waysCartKey ? refused.products : (bookingWays?.conflict ?? null)
  // What "Remove <product>" does here; undefined = it cannot be taken out.
  const removalOf = (productId: string): (() => void) | undefined => {
    if (productId === product.product_id) {
      // The main product goes by booking an added one of the others instead.
      const other = waysConflict?.find(
        (p) => p.productId !== productId && crossSellLines.some((l) => l.product.product_id === p.productId),
      )
      if (!other || !onOpenCrossSellHint) return undefined
      // Its own days, window, start time and units, not those of the one removed.
      const staying = crossSellLines.find((l) => l.product.product_id === other.productId)!
      return () =>
        onOpenCrossSellHint(
          { product_id: other.productId },
          {
            days: staying.days,
            seats: seatsNeeded(participants.length, companions, product.invite_hold_hours),
            windowId: staying.windowId ?? undefined,
            startTime: staying.slot?.start_time ?? undefined,
            quantity: staying.quantity,
          },
        )
    }
    const lines = crossSellLines.filter((l) => l.product.product_id === productId)
    const picks = offerPicks.filter((p) => p.productId === productId)
    if (lines.length + picks.length === 0) return undefined
    if (lines.some((l) => l.mandatory) || picks.some((p) => p.mode === 'mandatory')) return undefined
    return () => {
      const lineIds = [...picks.map((p) => p.lineId), ...lines.flatMap((l) => (l.lineId ? [l.lineId] : []))]
      setOfferPicks((prev) => lineIds.reduce<OfferPick[]>((rest, id) => removeLine(rest, id), [...prev]))
      setExtraLines?.((prev) => {
        const gone = new Set(
          lines.flatMap((l) => [...extraLineFamily(prev, l)]),
        )
        return prev.filter((l) => !gone.has(l.key))
      })
    }
  }
  const canOverridePrice =
    staff.active && staff.powers.includes('price_override')
  // Operator price-override inputs (amount + reason). Empty strings ⇒ no
  // override. Only ever shown / read in staff mode.
  const [overrideAmount, setOverrideAmount] = useState('')
  const [overrideReason, setOverrideReason] = useState('')
  // landr-v78ap: the fixed-price section is a disclosure, collapsed by default.
  // Collapsing clears both inputs so a hidden value is never submitted.
  const [overrideOpen, setOverrideOpen] = useState(false)
  // A typed fixed price needs a valid amount and a reason; until then Book is
  // disabled and the offending input is outlined in place.
  const overrideAmountNum = Number(overrideAmount)
  const overrideAmountInvalid =
    canOverridePrice &&
    overrideAmount.trim() !== '' &&
    (!Number.isFinite(overrideAmountNum) || overrideAmountNum < 0)
  const overrideReasonMissing =
    canOverridePrice && overrideAmount.trim() !== '' && overrideReason.trim() === ''
  const overrideBlocked = overrideAmountInvalid || overrideReasonMissing
  const collapseOverride = () => {
    setOverrideAmount('')
    setOverrideReason('')
    setOverrideOpen(false)
  }

  // landr-aoak.2: did the operator force-book past capacity? Derived from the
  // forced markers the pickers attached to the selection. Always false for a
  // normal customer selection (no forced fields present).
  // landr-f987a.1: customer sessions never see operator-override chrome, even
  // if a stale selection somehow carries forced markers.
  const canForce = staff.active && staff.powers.includes('force_book')
  const forced =
    canForce &&
    (selection.kind === 'slot'
      ? selection.forced === true
      : (selection.forcedDays?.length ?? 0) > 0)
  const forcedDays =
    canForce && selection.kind === 'days' ? (selection.forcedDays ?? []) : []
  // landr-t869m.5: WHICH gate(s) the force-book bypassed — empty/undefined
  // (any caller that predates this ticket) falls back to the pre-existing
  // capacity-flavoured copy inside forceBookReasonMessage itself.
  const forcedReasons: ForceReason[] = selection.forcedReasons ?? []
  const pastStart =
    canForce && selection.kind === 'days' ? selection.pastStart : undefined

  // landr-my6fc.7: staff-only, NON-BLOCKING warning when the customer already
  // holds a booking on overlapping dates. Public mode never calls the endpoint
  // (privacy): the effect bails unless a staff session is active.
  const overlapDays =
    selection.kind === 'slot' ? [selection.slot.date] : selection.selectedDays
  const overlapStart = overlapDays.length ? [...overlapDays].sort()[0] : null
  const overlapEnd = overlapDays.length ? [...overlapDays].sort()[overlapDays.length - 1] : null
  const overlapEmail = booker.email.trim()
  const overlapEligible =
    staff.active &&
    staff.mode !== 'agent' &&
    !!staff.operatorId &&
    !!staff.token &&
    !!overlapEmail &&
    !!overlapStart &&
    !!overlapEnd
  const overlapKey = overlapEligible
    ? `${staff.operatorId}|${overlapEmail}|${overlapStart}|${overlapEnd}`
    : null
  const [overlapResult, setOverlapResult] = useState<{
    key: string
    rows: BookingOverlap[]
  } | null>(null)
  const overlapLookupRef = useRef<{ key: string; p: Promise<BookingOverlap[]> } | null>(null)
  useEffect(() => {
    if (!overlapKey || !staff.operatorId || !staff.token || !overlapStart || !overlapEnd) return
    let cancelled = false
    // Advisory only — a failed lookup resolves to [] and never blocks.
    const p = getStaffBookingOverlaps(
      staff.operatorId,
      staff.token,
      overlapEmail,
      overlapStart,
      overlapEnd,
    ).catch((): BookingOverlap[] => [])
    overlapLookupRef.current = { key: overlapKey, p }
    void p.then((rows) => {
      if (!cancelled) setOverlapResult({ key: overlapKey, rows })
    })
    return () => {
      cancelled = true
    }
  }, [overlapKey, staff.operatorId, staff.token, overlapEmail, overlapStart, overlapEnd])
  const overlaps: BookingOverlap[] = groupOverlaps(
    overlapKey && overlapResult?.key === overlapKey ? overlapResult.rows : [],
  )

  // landr-r6e5x.4: whole-party display labels in the unified index space
  // (participants first, companions after) — the same order the API's typed
  // language 422 indexes into, so a rejection can name the actual person.
  // Disambiguated like every other party label in this file so two people
  // sharing a first name stay distinguishable.
  // landr-r6e5x.4: the distinct languages the party was assigned to, booker
  // first. Empty for a flow with no language step.
  const assignedLanguages = distinctAssignedLanguages(
    participantLanguages,
    participants.length + companions.length,
  )

  const partyMemberLabels = disambiguatePartyLabels([
    ...participants.map((p) => ({ first: p.first_name, last: p.last_name })),
    ...companions.map((c) => ({ first: c.first_name, last: c.last_name })),
  ]).map((label, i) =>
    label && label.trim() ? label : tr('guestFallbackTemplate', locale).replace('{n}', String(i + 1)),
  )

  // Derive the hotel check-in/check-out window when the booking
  // includes room line items (landr-vyaz). The widget intentionally
  // shows this for the GUIDED date range only — slot-style bookings
  // never carry rooms today.
  const selectedDays =
    selection.kind === 'days' ? selection.selectedDays : []
  const hasRooms = (accommodationRooms?.length ?? 0) > 0
  // landr-zeg4u.6: in a shared double only the booker's bed is the host's
  // room, so the booked rooms hold companions and/or the other guiding
  // participants ("co-pilots", party indices 1..P-1). Name who they are for.
  const sharedDoubleRoomsHeading = (() => {
    const assigned = Object.keys(roomAssignment ?? {}).map(Number)
    const hasCoPilots = assigned.some((i) => i >= 1 && i < participants.length)
    const hasCompanions = assigned.some((i) => i >= participants.length)
    return additionalAccommodationHeading(hasCoPilots, hasCompanions, locale)
  })()
  const stay = hasRooms
    ? deriveStayWindow(selectedDays, product.accommodation_checkin_offset_days)
    : null
  // landr-xtkae.2: route on the data — a single_date product with fixed start
  // times shows a clock time too.
  const showTimezone =
    product.service_time_shape === 'time_slot' || hasFixedStartTimes(product)

  // landr-gb2f.4 / gb2f.5 / landr-a4fy: build the per-room-unit breakfast
  // breakdown for the review. Only rendered when we have rooms AND a
  // roomExtras map (i.e. the customer booked in package mode with
  // add-ons configured).
  //
  // landr-a4fy: when breakfastMap is populated (per-occupant flags from
  // the room-assignment step), derive per-unit hasBreakfast from the
  // occupants of that unit: a unit "has breakfast" when ANY assigned
  // occupant has has_breakfast=true. This is the correct authoritative
  // source once the user has toggled.
  //
  // Fallback: when breakfastMap is empty (legacy / pre-a4fy path), use
  // the index-order heuristic (first totalAddonQty units get breakfast).
  // Skipped when roomExtras is absent or empty (guiding-only,
  // shared-double, or no add-ons configured).
  //
  // landr-rjvd: row shape extended to carry per-occupant breakfast data so
  // the review can show WHO gets breakfast rather than collapsing to a
  // per-unit boolean. Legacy path (empty breakfastMap) retains the prior
  // per-unit rendering via hasBreakfastMapData=false.
  type ReviewRoomRow = {
    label: string
    /** Room-level breakfast state derived from per-occupant flags. */
    breakfastState: 'all' | 'some' | 'none'
    /** Per-occupant names paired with their individual breakfast flag. */
    occupants: { name: string; hasBreakfast: boolean }[]
    /** false when breakfastMap is empty → fall back to legacy per-unit display. */
    hasBreakfastMapData: boolean
    /** Legacy-only: kept for backward-compatible rendering when hasBreakfastMapData=false. */
    hasBreakfast: boolean
    /** Legacy-only: plain occupant names list (no per-occupant breakfast data). */
    occupantNames: string[]
  }
  const perRoomBreakfastRows: ReviewRoomRow[] = (() => {
    if (!roomExtras || !hasRooms || !accommodationRooms) return []
    // Only show this section when at least one room type has any add-on qty.
    const hasAnyAddons = Object.values(roomExtras).some((qtys) =>
      Object.values(qtys).some((q) => q > 0),
    )
    // landr — rooms whose breakfast is INCLUDED in the room itself (e.g.
    // "Premium Double Room with Breakfast") carry no breakfast add-on. They
    // must NEVER render as "no breakfast" — that contradicts the room name.
    // Detect them by name so the review shows "breakfast included" for them,
    // and so a pure-included-breakfast booking still surfaces the section.
    // (A structured breakfast_included flag would be more robust than name-
    // matching — tracked as a follow-up; today the operator encodes inclusion
    // in the product name.)
    const roomIncludesBreakfast = (productId: string): boolean =>
      /breakfast/i.test(roomProductNames?.[productId] ?? '')
    const hasIncludedBreakfast = accommodationRooms.some((r) =>
      roomIncludesBreakfast(r.productId),
    )
    if (!hasAnyAddons && !hasIncludedBreakfast) return []

    // landr-rxjo: use disambiguated labels so two guests with the same first
    // name are distinguishable. Party order: participants first, then
    // companions — matching the RoomAssignmentMap index space.
    const allPartyNames = disambiguatePartyLabels([
      ...participants.map((p) => ({ first: p.first_name, last: p.last_name })),
      ...companions.map((c) => ({ first: c.first_name, last: c.last_name })),
    ]).map((label, i) => {
      if (label) return label
      // Fallback for empty first name (rule 5 of disambiguatePartyLabels).
      return i < participants.length ? '?' : '?'
    })
    const hasBreakfastMapData = Object.keys(breakfastMap).length > 0
    const rows: ReviewRoomRow[] = []
    for (const room of accommodationRooms) {
      const roomName = roomProductNames?.[room.productId] ?? room.productId
      const includesBreakfast = roomIncludesBreakfast(room.productId)
      const roomAddonQtys = roomExtras[room.productId] ?? {}
      // Sum total add-on qty for this room type (breakfast is the only
      // per-room add-on today; if more are added we sum all of them).
      const totalAddonQty = Object.values(roomAddonQtys).reduce((a, b) => a + b, 0)
      for (let unitIndex = 0; unitIndex < room.quantity; unitIndex += 1) {
        // Build unit label: "Single Room 1" (1-based) or "Single Room" when qty=1.
        const label =
          room.quantity > 1 ? `${roomName} ${unitIndex + 1}` : roomName
        // Collect occupant first names and member indices from the assignment map.
        const occupantNames: string[] = []
        const occupantIndices: number[] = []
        if (roomAssignment) {
          for (const [memberIdxStr, entry] of Object.entries(roomAssignment)) {
            if (
              entry.roomProductId === room.productId &&
              entry.unitIndex === unitIndex
            ) {
              const memberIdx = Number(memberIdxStr)
              const name = allPartyNames[memberIdx]
              // landr-f4dm: push unconditionally so occupantNames stays
              // index-aligned with occupantIndices (a falsy name must not
              // shift the positional pairing used by the `occupants` map).
              occupantNames.push(name ?? '?')
              occupantIndices.push(memberIdx)
            }
          }
        }
        if (hasBreakfastMapData) {
          // landr-rjvd: build per-occupant pairs and derive room-level state.
          const occupants = occupantIndices.map((memberIdx, i) => ({
            name: occupantNames[i] ?? '?',
            // Included-breakfast rooms: every occupant gets breakfast (it's
            // baked into the room). Otherwise honour the per-occupant add-on.
            hasBreakfast: includesBreakfast || breakfastMap[memberIdx] === true,
          }))
          const withCount = occupants.filter((o) => o.hasBreakfast).length
          const breakfastState: 'all' | 'some' | 'none' = includesBreakfast
            ? 'all'
            : withCount === occupants.length && occupants.length > 0
              ? 'all'
              : withCount > 0
                ? 'some'
                : 'none'
          rows.push({
            label,
            breakfastState,
            occupants,
            hasBreakfastMapData: true,
            // Legacy fields not used in this path but kept for type completeness.
            hasBreakfast: includesBreakfast || withCount > 0,
            occupantNames,
          })
        } else {
          // Legacy: included-breakfast rooms always count; otherwise distribute
          // breakfast sequentially — first totalAddonQty units get it.
          const hasBreakfast = includesBreakfast || unitIndex < totalAddonQty
          rows.push({
            label,
            breakfastState: hasBreakfast ? 'all' : 'none',
            occupants: [],
            hasBreakfastMapData: false,
            hasBreakfast,
            occupantNames,
          })
        }
      }
    }
    return rows
  })()

  // landr-v78ap: `buildOffer` is the staff-only "Book & build offer" submit —
  // the same flow with the fixed-price override forced off, and the completion
  // message asks the dashboard to land on the Offer tab (open_tab:'offer').
  const onConfirm = async (opts: { buildOffer?: boolean } = {}) => {
    queuedConfirm.current = null
    lastConfirmOpts.current = opts
    const buildOffer = opts.buildOffer === true && staff.active
    setServerError(null)
    setSubmitRetry(false)
    setCapacityExceeded(false)
    setWindowAmbiguous(false)
    // landr-zenj.1: belt-and-braces — the Confirm button below is already
    // disabled while unPriceable, but a disabled control shouldn't be the
    // ONLY thing standing between the customer and a doomed submit.
    if (unPriceable) {
      setServerError(unPriceableMessage())
      return
    }
    if (voucherBlocked) {
      setServerError(tr('voucherFixBeforeConfirm', locale))
      return
    }
    // the public booking needs the invoice address before Buchen.
    if (missingBilling) {
      setServerError(tr('reviewAddressGate', locale))
      return
    }
    if (extrasBlocked) {
      setServerError(tr('addMoreIncomplete', locale))
      return
    }
    if (secondLanguageBlocked) {
      setServerError(
        fmt(tr('reviewSecondLanguageGate', locale), {
          names: unansweredSecondLanguage.map((i) => secondLanguageNames[i] || String(i + 1)).join(', '),
        }),
      )
      return
    }
    // landr-kq0l4: defence in depth — the documents are entered on Details.
    if (verificationBlocked) {
      setServerError(tr('reviewDocumentsGate', locale))
      return
    }
    if (mainIneligible || waysConflict) return
    // The extras are being re-checked for a changed cart / party: hold the
    // Confirm (spinner) until the verdict is in, then submit (bounded by the
    // evaluate timeout; a failed check submits and the server re-judges).
    if (offers.isPending) {
      queuedConfirm.current = opts
      setSubmitting(true)
      return
    }
    setOfferErrorLine(null)
    setSubmitting(true)
    // landr-my6fc.7: staff mode — if the overlap lookup is still in flight, give
    // it a short window so "Book anyway" is not skipped. Timeout/error proceeds.
    if (overlapKey && overlapResult?.key !== overlapKey && overlapLookupRef.current?.key === overlapKey) {
      let timer: ReturnType<typeof setTimeout> | undefined
      const rows = await Promise.race([
        overlapLookupRef.current.p,
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), 3000)
        }),
      ])
      clearTimeout(timer)
      if (rows && rows.length > 0) {
        setOverlapResult({ key: overlapKey, rows })
        setSubmitting(false)
        return
      }
    }
    try {
      const selectedDaysForSubmit =
        selection.kind === 'slot' ? [selection.slot.date] : selection.selectedDays
      // landr-f987a.4 / landr-rmcsu.7: party-size check before submit — the
      // whole group (guiding participants + invited companions) must fit on
      // every selected day. Runs for ANY group > 1, not only when invitees
      // were added: a participants-only group of 3 used to fall through to
      // the API's capacity_exceeded 422, which names ONE day. Best effort: a
      // failed availability read never blocks the submit (the API re-checks
      // and answers capacity_exceeded). A fixed course window is judged by
      // its own picker, not here.
      const need = seatsNeeded(participants.length, companions, product.invite_hold_hours)
      if (
        !staff.active &&
        selection.kind === 'days' &&
        !selection.fixedDateWindowId &&
        need > 1 &&
        selectedDaysForSubmit.length > 0
      ) {
        try {
          const sorted = [...selectedDaysForSubmit].sort()
          const slots = await getAvailability(
            product.product_id,
            sorted[0],
            sorted[sorted.length - 1],
            inviteToken,
          )
          const short = shortDays(slots, sorted, need)
          if (short.length > 0) {
            // landr-rmcsu.5: name every short day, not just the first.
            setServerError(
              seatsShortDaysMessage(
                short.map((d) => ({
                  label: formatDayLabel(d.date, locale),
                  left: d.left,
                  need: d.need,
                })),
                locale,
              ),
            )
            setCapacityExceeded(true)
            setSubmitting(false)
            return
          }
        } catch {
          /* fall through to the real submit */
        }
      }
      // Hotel-room lines book the night window (check-in → check-out
      // exclusive) — distinct from the service's selected_days. Empty
      // when the customer chose no rooms or picked a slot-style service.
      const nightIsos = stayNightIsos(
        selectedDaysForSubmit,
        product.accommodation_checkin_offset_days,
      )
      const offerLines = toProductLines(allPicks, offerTree, offerMembers)
      // Build the primary service line + any hotel_room line items
      // captured by AccommodationStep (landr-vyaz: public_submit_booking
      // already iterates products[]). Add-ons become their own lines
      // (landr-cip6). landr-fxza.4: service-tied add-ons (e.g. a Video
      // Package) correctly piggyback on the service days, but ROOM-tied
      // add-ons (e.g. breakfast) must use the SAME night window room
      // lines get below — nightIsos.length only equals
      // selectedDaysForSubmit.length when the stay is a single
      // already-padded day, which is never true once deriveStayWindow's
      // check-in/check-out padding is in play (accommodationCalc.ts), so
      // the old "same total either way" assumption undercounted every
      // multi-night breakfast by construction. Discriminate by the
      // add-on's own product_kind === 'hotel_room' (addon.productKind,
      // threaded through from the offered product — see offerCart.ts /
      // accommodationCalc.ts's flattenPerRoomAddons), NOT by name/slug.
      const productLines: ProductLine[] = [
        {
          product_id: product.product_id,
          quantity: mainQuantity?.quantity ?? 1,
          selected_days: selectedDaysForSubmit,
          // The cart tree's root: every offer line names it (or a line under it).
          line_id: MAIN_LINE_ID,
          // landr-6stj: forward the exact product_availability row the
          // customer clicked (AvailabilityPicker/FixedDateWindowPicker both
          // populate slot.availability_id) so the RPC can persist it instead
          // of leaving booking_products.product_availability_id NULL. Only
          // the primary service line carries a single time slot — the
          // accommodationRooms/addons lines below span the whole stay and
          // have no one availability row to attach.
          // landr-k9pji.1: a synthesised on-request day has NO row
          // (availability_id === null) — omit the key entirely; the RPC only
          // validates product_availability_id when one is supplied.
          ...(selection.kind === 'slot' && selection.slot.availability_id
            ? { product_availability_id: selection.slot.availability_id }
            : {}),
          // landr-xtkae.2: a synthesised fixed-time slot has no availability
          // row — the API identifies it by date + start time instead. The
          // availability read returns "HH:MM:SS"; the contract takes "HH:MM".
          ...(selection.kind === 'slot' &&
          !selection.slot.availability_id &&
          selection.slot.start_time
            ? { slot_start_time: toHHMM(selection.slot.start_time) }
            : {}),
          // landr-my6fc.7: overlapping course windows — say WHICH one.
          ...(selection.kind === 'days' && selection.fixedDateWindowId
            ? { fixed_date_window_id: selection.fixedDateWindowId }
            : {}),
        },
        ...(accommodationRooms ?? []).map<ProductLine>((room) => ({
          product_id: room.productId,
          quantity: room.quantity,
          selected_days: nightIsos,
          // A room type's id only matters as the parent of its offer lines.
          ...(offerLines.some((l) => l.parent_line_id === roomLineId(room.productId))
            ? { line_id: roomLineId(room.productId) }
            : {}),
        })),
        // The offers taken (room types' and this step's): one line per pick,
        // a per-person pick one per ticked guest (participant_id = the
        // guest's ref below). Days follow the schedule: the parent's
        // (locked), the picked ones (subset). The server re-resolves price,
        // collection and mode; a mandatory per-person offer it attaches itself.
        ...offerLines,
        // "Add more to this booking": the products added on this step.
        ...extraProductLines(crossSellLines),
      ]
      // Drop participant phone before submit — backend ParticipantIn
      // doesn't accept it yet (follow-up filed in landr-8c03 handoff).
      // The booker phone goes through as customer_phone as before.
      const body: SubmitBookingBody = {
        widget_token: widgetToken,
        customer_first_name: booker.first_name,
        customer_last_name: booker.last_name,
        customer_email: booker.email,
        customer_phone: phoneForSubmit(booker.phone),
        // landr-uuntm.3: invoice recipient's billing address. The public
        // widget requires it (review-step gate); a staff-entered booking may
        // legitimately leave it out, in which case the key is omitted rather
        // than sent half-filled (the API 422s an incomplete address).
        ...(billingAddressComplete(billing)
          ? { customer_billing: billingToPayload(billing) }
          : {}),
        customer_preferred_locale: locale,
        cancellation_deadline: cancellationDeadline(firstSelectionDate(selection)),
        booking_channel: 'public_website',
        // landr-hdk4y.2: this widget can ask the second-guiding-language
        // question; the API enforces the required answer only when told so.
        accepted_languages_supported: true,
        products: productLines,
        // landr-jiagg.2: no booker row when the booker does not take part
        // (DetailsStep already left it out); "Participant 1"'s blank
        // email/phone are filled from the booker here, at the wire only.
        participants: participantsForSubmit(booker, participants).map((p, idx) => {
          // landr-gb2f.2: attach the participant's assigned hotel_room unit
          // (room_product_id + room_unit_index, PINNED wire contract). The
          // assignment map is keyed by participant index. Unassigned (and
          // every participant in guiding-only / shared-double modes, where
          // the map is empty) sends both fields as null. products[] line
          // items are NOT affected.
          const assigned = roomAssignment?.[idx]
          // landr-doam.1: per-occupant age band + age (hotel informational).
          // Absent/null = adult (default). Only 'child' sends occupant_age.
          // landr-hfvyc.2: falls back to the age the guest step captured on
          // the participant row (stays with occupancy pricing).
          const ageEntry =
            occupantAgeMap[idx] ??
            (inlineAgesApply && idx > 0 ? inlineAges?.[idx] : undefined) ??
            (p.occupant_age_band === 'child'
              ? { band: 'child' as const, age: p.occupant_age ?? null }
              : undefined)
          const isChild = ageEntry?.band === 'child'
          // landr-a4fy: per-occupant breakfast flag. Omit when false/absent
          // to keep the payload compact (API default = false).
          const hasBreakfast = breakfastMap[idx] === true
          return {
            // The person's id inside this body; offer lines name it.
            ref: offerMembers[idx]?.ref,
            first_name: p.first_name,
            last_name: p.last_name || null,
            email: p.email || null,
            // landr-zaan: per-participant phone now round-trips to
            // contacts.phone server-side (no longer dropped). Normalised to
            // null when the field is blank so the RPC's COALESCE-update
            // never overwrites an existing phone with an empty string.
            phone: phoneForSubmit(p.phone),
            // landr-mg0a: pick the participant's chosen role (set by
            // DetailsStep). Falls back to the legacy hardcoded 'participant'
            // code in the rare race where DetailsStep submitted before the
            // App-mount service-roles fetch resolved — every operator now
            // has a 'participant' row seeded by the AFTER INSERT trigger,
            // so the fallback path stays valid for fresh tenants too.
            service_role_code: p.service_role_code || 'participant',
            pickup_location_id: pickupLocationId ?? null,
            room_product_id: assigned ? assigned.roomProductId : null,
            room_unit_index: assigned ? assigned.unitIndex : null,
            // landr-doam.1 wire fields (PINNED contract — landr-doam.2):
            // omit when adult (default) to keep the payload compact.
            ...(isChild
              ? {
                  occupant_age_band: 'child' as const,
                  occupant_age: ageEntry.age ?? null,
                }
              : {}),
            // landr-zcb24.2: an adult band is sent as its floor + age_exact=false.
            ...adultAgeWire(
              p,
              isChild,
              inlineAgesApply ? inlineAges?.[idx]?.floor : refinedFloor(idx),
              inlineAgesApply ? (inlineAges?.[idx]?.age ?? undefined) : undefined,
            ),
            // landr-a4fy wire field (PINNED contract):
            // omit when false to keep the payload compact.
            ...(hasBreakfast ? { has_breakfast: true as const } : {}),
            // landr-r6e5x.4 wire field (PINNED contract — landr-r6e5x.2): the
            // participant's assigned guide language, captured by the
            // LanguageStep. Omitted when the map is empty: legitimate for an
            // "any language" product (landr-pv2r1 — the step is skipped and
            // the API accepts no language), otherwise rejected by the API —
            // deliberately, so a funnel bug surfaces as a typed 422 rather
            // than a booking with silently missing language data.
            ...(participantLanguages[idx]
              ? { language: participantLanguages[idx] }
              : {}),
            // landr-hdk4y.2: the accepted other guiding languages — only for a
            // participant the cart asks (the API rejects an answer otherwise).
            ...(acceptedLanguages[idx] ? { accepted_languages: acceptedLanguages[idx] } : {}),
          }
        }),
        // landr-87n9.3: non-guiding companions as the top-level companions[]
        // (PINNED wire contract — landr-87n9.5 builds the same shape). Each
        // companion's room assignment lives in the WHOLE-PARTY roomAssignment
        // map at index participants.length + companionIdx (the unified party
        // index space: participants first, companions after). Unassigned (and
        // every companion in guiding-only / shared-double modes, where the
        // map is empty) sends both room fields as null. Optional fields
        // normalised to null when blank.
        ...(companions.length > 0
          ? {
              companions: companions.map<Companion>((c, cIdx) => {
                const memberIdx = participants.length + cIdx
                // landr-qw2v8.2: an own-accommodation companion never carries a
                // room (the API 422s own_accommodation_invalid otherwise), even
                // if a stale assignment entry for them is still in the draft.
                const assigned = isOwnAccommodation(c)
                  ? undefined
                  : roomAssignment?.[memberIdx]
                // landr-doam.1: per-occupant age band + age for companions.
                // landr-zcb24.2: falls back to the child age the party step took.
                const ageEntry =
                  occupantAgeMap[memberIdx] ??
                  (c.occupant_age_band === 'child'
                    ? { band: 'child' as const, age: c.occupant_age ?? null }
                    : undefined)
                const isChild = ageEntry?.band === 'child'
                // landr-a4fy: per-occupant breakfast flag for companions.
                const hasBreakfast = breakfastMap[memberIdx] === true
                return {
                  ref: offerMembers[memberIdx]?.ref,
                  first_name: c.first_name,
                  last_name: c.last_name || null,
                  email: c.email || null,
                  phone: phoneForSubmit(c.phone),
                  room_product_id: assigned ? assigned.roomProductId : null,
                  room_unit_index: assigned ? assigned.unitIndex : null,
                  // landr-doam.1 wire fields (PINNED contract — landr-doam.2):
                  // omit when adult (default) to keep the payload compact.
                  ...(isChild
                    ? {
                        occupant_age_band: 'child' as const,
                        occupant_age: ageEntry.age ?? null,
                      }
                    : {}),
                  ...adultAgeWire(c, isChild, refinedFloor(memberIdx)),
                  // landr-a4fy wire field (PINNED contract):
                  // omit when false to keep the payload compact.
                  ...(hasBreakfast ? { has_breakfast: true as const } : {}),
                  // landr-doam.1 scope-add: companion kind (PINNED contract).
                  // Omit when 'guest' (the API default) to keep payload compact.
                  ...(c.companion_kind === 'separate_guiding'
                    ? { companion_kind: 'separate_guiding' as const }
                    : {}),
                  // landr-qw2v8.2: "arranges own accommodation" — no room on
                  // this booking. Omitted when false.
                  ...ownAccommodationWire(c),
                  // landr-r6e5x.4 wire field (PINNED contract): companions are
                  // assigned a guide language exactly like participants — the
                  // board makes no distinction and neither does the API.
                  ...(participantLanguages[memberIdx]
                    ? { language: participantLanguages[memberIdx] }
                    : {}),
                }
              }),
            }
          : {}),
        // landr-sbhz.3: thread declarations through to the submit payload.
        // Only included when they were collected upstream by DeclarationsStep
        // (non-null). Omitted for operators that have not adopted the
        // declarations feature.
        ...(customerDeclarations != null
          ? { customer_declarations: customerDeclarations }
          : {}),
        // landr-87n9.4: multi-select languages + free-text other. Send when
        // the declarations step was shown (i.e. when customerDeclarations is
        // non-null — they are always collected together). Omit otherwise so
        // non-declarations operators get a clean payload.
        ...(customerDeclarations != null && customerLanguages != null
          ? { customer_languages: customerLanguages }
          : {}),
        // landr-r6e5x.4: the booking-level language list is now DERIVED from
        // the per-participant assignment (booker first — the backend reads
        // entry 0 as the preferred locale for the confirmation email). The API
        // derives the same list from participants[].language, so this is
        // belt-and-braces for existing readers of bookings.customer_languages
        // rather than the source of truth. Sent only when the language board
        // actually ran, so a flow without a language step is unaffected.
        ...(assignedLanguages.length > 0
          ? { customer_languages: assignedLanguages }
          : {}),
        ...(customerDeclarations != null && customerOtherLanguages != null
          ? { customer_other_languages: customerOtherLanguages }
          : {}),
        // landr-ffyg.2: top-level shared-double marker (landr-ffyg.1).
        // Always sent — true for the second-pilot-sharing mode (in which
        // case pickupLocationId is the shared hotel and any hotel_room line
        // is an additional room for companions only — landr-zeg4u.4), false
        // for every other
        // mode. The API persists it on bookings.is_shared_double.
        // landr-jiagg.2: never sent when the booker does not take part — the
        // API 422s shared_double_requires_booker on a true, and the key has no
        // meaning without the booker's own bed.
        ...(bookerJoining ? { is_shared_double: isSharedDouble } : {}),
        // landr-71kz.4: form_responses from CustomFormStep(s). Optional —
        // only sent when the product has a configured flow; hidden-field
        // answers are already pruned by CustomFormStep before reaching here.
        // Server prunes again for defence-in-depth (landr-9ut4 lesson).
        ...(formResponses && formResponses.length > 0
          ? {
              form_responses: alignFormResponses(
                formResponses,
                participants.length,
                companions.length,
              ),
            }
          : {}),
        // landr-fn4i / landr-5krc: only sent when the customer actually typed
        // a code — omitted (not even an empty string) so a booking with no
        // code entered is byte-identical to the pre-fn4i submit body. The API
        // treats a wrong/expired/spent code the same as an absent one (list
        // price, never a 4xx), so trimming here is purely payload hygiene.
        ...(memberPerkOtp && memberPerkOtp.trim() !== ''
          ? { member_perk_otp: memberPerkOtp.trim() }
          : {}),
        // Public bookings only (staff bookings go through their own endpoint):
        // omitted when empty so a booking without a code or campaign link keeps
        // the exact pre-voucher body.
        ...(sendsPublicCodes && voucherCode && voucherCode.trim() !== ''
          ? { voucher_code: voucherCode.trim() }
          : {}),
        ...(sendsPublicCodes && campaignCode && campaignCode.trim() !== ''
          ? { campaign_code: campaignCode.trim() }
          : {}),
        ...(sendsPublicCodes && agentToken && agentToken.trim() !== ''
          ? { agent_token: agentToken.trim() }
          : {}),
        // landr-de6ej: only sent when the customer actually typed a
        // comment — omitted (not even an empty string) so a booking with
        // none entered is byte-identical to the pre-landr-de6ej submit body.
        ...(customerComment && customerComment.trim() !== ''
          ? { customer_comment: customerComment.trim() }
          : {}),
        // landr-otml0.3: omitted (not even null) for every non-invite /
        // no-reference booking, matching every other optional-marker field
        // in this payload.
        ...(inviteToken ? { invite_token: inviteToken } : {}),
        ...(viaAlternativeOf ? { via_alternative_of: viaAlternativeOf } : {}),
        // landr-jiagg.2: a shared-double reference joins the booker's OWN bed
        // into the host's group — gated exactly like is_shared_double, so a
        // reference confirmed before the booker stepped out never links a
        // non-participating booker's booking into someone's group.
        ...(joinRef && bookerJoining ? { join_ref: joinRef } : {}),
        ...(verificationRequired ? { verification: toWaiver(verification, locale) } : {}),
      }
      // landr-aoak.2 [S3].3/.6: parse the optional operator price-override and
      // route the whole body through the SINGLE staff adapter. With no staff
      // session augmentStaffSubmit returns `body` unchanged (byte-identical).
      let priceOverride: PriceOverride | null = null
      if (!buildOffer && canOverridePrice && overrideAmount.trim() !== '') {
        const grossTotal = Number(overrideAmount)
        // Both cases are surfaced inline as field state (overrideBlocked
        // disables Book and outlines the input); this guard is a no-op backstop.
        if (!Number.isFinite(grossTotal) || grossTotal < 0 || overrideReason.trim() === '') {
          setSubmitting(false)
          return
        }
        priceOverride = { grossTotal, reason: overrideReason.trim() }
      }
      const submitBody = augmentStaffSubmit(body, {
        session: staff,
        forced,
        priceOverride,
      })
      // landr-aoak.4: a staff submit goes to the SEPARATE operator-scoped staff
      // endpoint (POST /api/staff/operators/{operator_id}/bookings/submit) where
      // the signed staff_session unlocks the operator powers. The public
      // endpoint silently drops force-book / price-override, so routing a staff
      // body there was a no-op of the whole feature. A non-staff body stays on
      // the public path, byte-identically to before.
      // landr-m6tp4.55: a stay-only cart sends no participant language. An API
      // that predates that rule (promotion skew) rejects it with a typed
      // `participant_language_missing` 422; retry exactly once with the
      // customer's UI language so the booking still goes through.
      const withStayLanguageFallback = async <
        B extends { participants: Array<object>; customer_languages?: string[] | null },
        R,
      >(
        send: (b: B) => Promise<R>,
        b: B,
      ): Promise<R> => {
        try {
          return await send(b)
        } catch (err) {
          const missing =
            err instanceof HttpError &&
            err.status === 422 &&
            readLanguageError(err.detail, participants.length)?.code ===
              'participant_language_missing'
          if (!missing || !isStayKind(product.product_kind)) throw err
          return send(withFallbackGuestLanguage(b))
        }
      }
      let result: SubmitBookingResponse
      if (isStaffSubmitBody(submitBody)) {
        if (!staff.operatorId) {
          // The staff endpoint is operator-path-scoped; without the operator id
          // we cannot route it. Fail loudly rather than silently downgrading to
          // the public path (which would drop the operator powers).
          setServerError(tr('passStaffNoOperator', locale))
          setSubmitting(false)
          return
        }
        result = await withStayLanguageFallback(
          (b) => submitStaffBooking(staff.operatorId!, b),
          submitBody,
        )
      } else {
        // landr-7zc5.3: pass preview_token so the API can accept draft
        // products during operator preview. The option is harmlessly
        // ignored when previewToken is undefined (normal customer flow).
        result = await withStayLanguageFallback(
          (b) => submitBooking(b, previewToken ? { previewToken } : undefined),
          submitBody,
        )
        // The booking exists and waits for the organizer; send the documents.
        if (result.verification) {
          result = {
            ...result,
            verification: await uploadChosenFiles(result.verification, verification),
          }
        }
      }
      // landr-aoak.2 [S3].5: notify the embedding dashboard parent so it can
      // refetch + open the new booking. Only fires in staff mode (active
      // session); a normal customer embed never posts to its parent.
      if (staff.active && typeof window !== 'undefined' && window.parent !== window) {
        window.parent.postMessage(
          buildOffer
            ? {
                type: 'landr:booking-created',
                booking_id: result.booking_id,
                open_tab: 'offer',
              }
            : { type: 'landr:booking-created', booking_id: result.booking_id },
          resolveParentTargetOrigin(),
        )
      }
      onConfirmed(result, booker.email)
    } catch (err) {
      const refusedProducts = noCommonWayProducts(err)
      if (refusedProducts) {
        // Nothing was booked: name the products, as before the send.
        setRefused({ key: waysCartKey, products: refusedProducts })
      } else if (err instanceof HttpError) {
        const timedSlot = selection.kind === 'slot' && !!selection.slot.start_time
        setSubmitRetry(isRetryableStatus(err))
        // The Personal plan's monthly cap refused this staff-typed booking: tell
        // the embedding dashboard (explicit origin, staff mode only) so it can
        // offer the plan switch, and say so here instead of a generic error.
        const capRefused = staff.active && isPersonalCapReached(err)
        if (capRefused && typeof window !== 'undefined' && window.parent !== window) {
          window.parent.postMessage(
            { type: 'landr:booking-refused', status: 409, error: 'personal_cap_reached' },
            resolveParentTargetOrigin(),
          )
        }
        setServerError(
          capRefused
            ? tr('personalCapReached', locale)
            : isDailyCapReached(err)
            ? dailyCapMessage(err)
            : formatHttpError(err, partyMemberLabels, participants.length, timedSlot, productFlow),
        )
        // A stale start time recovers the same way as a full day/slot: the
        // "change" button returns to the picker, which re-fetches availability.
        setCapacityExceeded(
          isCapacityExceeded(err) || isSlotStartTimeInvalid(err) || isDailyCapReached(err),
        )
        setWindowAmbiguous(isFixedDateWindowAmbiguous(err))
        // An offer line refused: mark its row, scroll to it, re-ask the
        // evaluator (the offers may have changed under the tab).
        if (offerErrorCode(err)) {
          const lineId = offerErrorLineId(err)
          setOfferErrorLine(lineId)
          setOfferRefresh((n) => n + 1)
          if (lineId) {
            requestAnimationFrame(() => {
              const row = document.querySelector(`[data-line-id="${CSS.escape(lineId.replace(/-g\d+$/, ''))}"]`)
              row?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
            })
          }
        }
        // landr-f987a.4: the 422 names the first short day — say which one.
        const shortDay = isCapacityExceeded(err) ? readShortDay(err) : null
        if (shortDay) {
          const needNow = seatsNeeded(participants.length, companions, product.invite_hold_hours)
          setServerError(
            seatsShortMessage(
              // landr-xtkae.2: capacity is per slot — name the start time too.
              timedSlot && selection.kind === 'slot' && selection.slot.start_time
                ? `${formatDayLabel(shortDay.date, locale)} · ${startLabel(selection.slot, locale)}`
                : formatDayLabel(shortDay.date, locale),
              Math.max(0, needNow - shortDay.seats_short),
              needNow,
              locale,
            ),
          )
        }
        // landr-otml0.3 review fix (MINOR 6): navigate the customer straight
        // back to the exact companion row instead of leaving them to find it
        // from a text message alone. Fires in addition to setServerError
        // above (belt-and-braces: this navigates AWAY from this component,
        // but the error text is what shows if the caller hasn't wired the
        // callback).
        const companionIndex = readCompanionContactRequiredIndex(err)
        if (companionIndex !== null) {
          onCompanionContactRequired?.(companionIndex)
        }
        // landr-nj4z0: route to the missing required form.
        const missingFormKeys = readFormResponsesRequiredKeys(err)
        if (missingFormKeys !== null) {
          onFormResponsesRequired?.(missingFormKeys)
        }
      } else {
        // No HTTP response (network drop, timeout, CORS): the server may have
        // processed the booking, so never claim it was not made. Raw browser
        // text ("Failed to fetch") goes to the console only.
        logCustomerError('booking submit got no response', err)
        setServerError(tr('submitUnconfirmed', locale))
        setSubmitRetry(true)
      }
    } finally {
      setSubmitting(false)
    }
  }

  useEffect(() => {
    onConfirmRef.current = onConfirm
  })

  // A failed Confirm disables then re-enables the focused button, dropping
  // focus to <body>: put it on the (announced) error beside the button.
  useEffect(() => {
    if (serverError) serverErrorRef.current?.focus({ preventScroll: false })
  }, [serverError])

  // landr-5h28p.3: the API's pay-now / rest split for this cart (Smart deposit).
  const reviewRest = restCollection(
    waysTerms,
    selection.kind === 'slot' ? [selection.slot.date] : selection.selectedDays,
    locale,
  )
  const voucherDeposit = calculatedTotal?.voucherDeposit
  const upfrontWay =
    !bookingWays || waysAsMethods(bookingWays.ways).some((m) => m !== 'on_site')
  const reviewChargeLines = reviewRest.atOnce || !upfrontWay
    ? null
    : chargePlanLines(calculatedTotal?.chargePlan, {
        smartOn: showChargeSplit(waysTerms),
        restByDate: reviewRest.restByDate,
        locale,
      })
  const reviewDays = selection.kind === 'slot' ? [selection.slot.date] : selection.selectedDays
  const reviewPaymentTerms =
    voucherDeposit === 'covered'
      ? null
      : voucherDeposit
        ? voucherPaymentTermsNote(
            waysTerms, reviewDays, voucherDeposit, reviewChargeLines !== null, locale,
          )
        : checkoutPaymentTermsNote(
            waysTerms, reviewDays, locale, undefined, reviewChargeLines !== null,
          )

  return (
    <Card>
      <StepBackButton onBack={onBack} />
      <CardHeader>
        <CardTitle>{tr('reviewYourBookingTitle', locale)}</CardTitle>
        <CardDescription>
          {pickLocalized(product.name, product.name_localized, locale)} · {describeSelection(selection, locale, isStayKind(product.product_kind))}
          {showTimezone ? ` · ${timezone}` : ''}
        </CardDescription>
        {mainQuantity && onMainQuantityChange ? (
          <div className="mt-2 flex items-center gap-2 text-sm" data-testid="review-main-quantity">
            <span>{tr('addMoreQuantity', locale)}</span>
            <Button
              type="button"
              size="icon-sm"
              variant="outline"
              aria-label={qtyAdjustAriaLabel(
                'decrease',
                pickLocalized(product.name, product.name_localized, locale),
                locale,
              )}
              disabled={mainQuantity.quantity <= 1}
              onClick={() => onMainQuantityChange(mainQuantity.quantity - 1)}
            >
              −
            </Button>
            <span data-testid="review-main-quantity-value">{mainQuantity.quantity}</span>
            <Button
              type="button"
              size="icon-sm"
              variant="outline"
              aria-label={qtyAdjustAriaLabel(
                'increase',
                pickLocalized(product.name, product.name_localized, locale),
                locale,
              )}
              disabled={mainQuantity.quantity >= mainQuantity.max}
              onClick={() => onMainQuantityChange(mainQuantity.quantity + 1)}
            >
              +
            </Button>
          </div>
        ) : null}
        {bookingWays && !waysConflict && voucherDeposit !== 'covered' &&
        Number(calculatedTotal?.amount ?? 1) !== 0 ? (
          <p className="mt-1 text-sm" data-testid="review-ways">
            {waysToPayLine(bookingWays.ways, locale)}
          </p>
        ) : null}
        {reviewPaymentTerms ? (
          <p className="mt-1 text-sm font-medium" data-testid="review-payment-terms">
            {reviewPaymentTerms}
          </p>
        ) : null}
        {reviewChargeLines ? (
          <ChargePlanBlock lines={reviewChargeLines} testId="review-charge-plan" className="mt-2" />
        ) : null}
        {stay && stay.checkInIso && stay.checkOutIso ? (
          <div
            className="mt-2 rounded-lg border bg-surface-well px-3 py-2 text-sm shadow-well"
            data-testid="hotel-stay-block"
          >
            {/* landr-8yaz: weekday-prefixed dates ("Sun 24 May → Wed 28 May,
                4 nights") via formatDayRange (sibling helper in dateLabel.ts
                already pins UTC for ISO inputs). */}
            <div className="font-medium">
              {/* landr-zeg4u.5 / .6: in a shared double these rooms are not
                  the booker's — say whose they are. */}
              {isSharedDouble ? `${sharedDoubleRoomsHeading}: ` : `${tr('hotelPrefix', locale)} `}
              {formatDayRange(stay.checkInIso, stay.checkOutIso, locale)},{' '}
              {stay.nights} {nightsWord(stay.nights, locale)}
            </div>
            {isSharedDouble ? (
              <p
                className="text-muted-foreground mt-1 text-xs"
                data-testid="shared-double-own-bed-note"
              >
                {tr('sharedDoubleOwnBedNote', locale)}
              </p>
            ) : null}
            <p className="text-muted-foreground mt-1 text-xs">
              {tr('paidDirectlyToHotel', locale)}
            </p>
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {departuresOf(
          {
            slot: selection.kind === 'slot' ? selection.slot : null,
            name: product.name,
            localized: product.name_localized,
          },
          crossSellLines,
          participantsForSubmit(booker, participants).length,
          locale,
        ).map(({ key, ...departure }) => (
          <DepartureTimes key={key} {...departure} />
        ))}

        {/* Booker summary — pulled from DetailsStep upstream.
            landr-3mo4: review sections are raised sub-cards so each block of
            the summary reads as a discrete, scannable card. */}
        <section
          data-testid="review-booker"
          className="rounded-lg border bg-surface-raised p-3 shadow-elev-1"
        >
          <h3 className="mb-2 text-sm font-semibold">{tr('yourContactHeading', locale)}</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">{tr('nameLabel', locale)}</dt>
            <dd>
              {booker.first_name} {booker.last_name}
            </dd>
            <dt className="text-muted-foreground">{tr('emailLabel', locale)}</dt>
            <dd className="break-all">{booker.email}</dd>
            {booker.phone ? (
              <>
                <dt className="text-muted-foreground">{tr('phoneLabel', locale)}</dt>
                <dd>{booker.phone}</dd>
              </>
            ) : null}
          </dl>
          {/* landr-jiagg.2: the payer who is not in the participant list. */}
          {!bookerJoining ? (
            <p
              className="mt-2 text-xs text-muted-foreground"
              data-testid="review-booker-not-joining"
            >
              {tr('notTakingPartPaysInvoice', locale)}
            </p>
          ) : null}
        </section>

        {/* landr-rw8i2: the billing address, entered on the Address step, as a
            finished summary with an Edit way back. Staff may leave it empty. */}
        {billingHasAny(billing) ? (
          <BillingSummaryCard booker={booker} billing={billing} onEdit={onEditBilling} />
        ) : null}

        {/* landr-kq0l4: documents + waiver (Details step) and the second guiding
            language (Language step) as finished summaries with an Edit way back. */}
        {verificationRequired ? (
          <VerificationSummaryCard value={verification} onEdit={onEditVerification} />
        ) : null}
        {askedSecondLanguageList.length > 0 ? (
          <SecondLanguageSummaryCard asked={askedSecondLanguageList} onEdit={onEditLanguages} />
        ) : null}

        {/* Participants summary. participants[0] mirrors the booker when they
            take part; when they book for someone else (landr-jiagg.2) it is
            the roster alone. Either way: heading + one row per person. */}
        <section
          data-testid="review-participants"
          className="rounded-lg border bg-surface-raised p-3 shadow-elev-1"
        >
          <h3 className="mb-2 text-sm font-semibold">
            {partyTr('participantsTitle', locale, product.product_kind)} ({participants.length})
          </h3>
          <ol className="space-y-1 text-sm">
            {participants.map((p, idx) => (
              <li
                key={`participant-${idx}`}
                className="flex items-baseline justify-between gap-2 border-b py-1 last:border-b-0"
              >
                <span>
                  <span className="font-medium">
                    {idx + 1}. {p.first_name} {p.last_name}
                  </span>
                  {p.email ? (
                    <span className="ml-2 text-xs text-muted-foreground break-all">
                      {p.email}
                    </span>
                  ) : null}
                  {p.phone ? (
                    <span className="ml-2 text-xs text-muted-foreground">
                      {p.phone}
                    </span>
                  ) : null}
                </span>
                {/* landr-r6e5x.4: the guide language this person was assigned
                    on the language board. Shown here so a mis-assignment is
                    catchable on the review screen rather than only after the
                    booking exists. */}
                {participantLanguages[idx] ? (
                  <span
                    className="shrink-0 text-xs text-muted-foreground"
                    data-testid={`review-participant-language-${idx}`}
                  >
                    <span aria-hidden className="mr-1">
                      {languageFlag(participantLanguages[idx])}
                    </span>
                    {languageName(participantLanguages[idx], locale)}
                  </span>
                ) : null}
              </li>
            ))}
          </ol>
        </section>

        {/* landr-87n9.3 / landr-wv0m: non-guiding companions summary. Rendered
            only when the customer added someone in the "Others joining" section.
            companion_kind distinguishes a non-participating guest from a
            self-paying activity participant (separate_guiding). */}
        {companions.length > 0 ? (
          <section
            data-testid="review-companions"
            className="rounded-lg border bg-surface-raised p-3 shadow-elev-1"
          >
            <h3 className="mb-2 text-sm font-semibold">
              {tr('othersJoiningReviewHeading', locale)} ({companions.length})
            </h3>
            <ol className="space-y-1 text-sm">
              {companions.map((c, idx) => (
                <li
                  key={`companion-${idx}`}
                  className="flex items-baseline justify-between gap-2 border-b py-1 last:border-b-0"
                >
                  <span>
                    <span className="font-medium">
                      {idx + 1}. {c.first_name} {c.last_name}
                    </span>
                    {c.companion_kind === 'separate_guiding' ? (
                      <span
                        className="ml-2 text-xs text-primary font-medium"
                        data-testid={`companion-kind-label-${idx}`}
                      >
                        {tr('joiningActivitySeparateGuiding', locale)}
                      </span>
                    ) : (
                      <span
                        className="ml-2 text-xs text-muted-foreground"
                        data-testid={`companion-kind-label-${idx}`}
                      >
                        {tr('notDoingActivity', locale)}
                      </span>
                    )}
                    {isOwnAccommodation(c) ? (
                      <span
                        className="ml-2 text-xs font-medium text-amber-700 dark:text-amber-400"
                        data-testid={`companion-own-accommodation-label-${idx}`}
                      >
                        {tr('ownAccommodationNoRoomBooked', locale)}
                      </span>
                    ) : null}
                    {c.email ? (
                      <span className="ml-2 text-xs text-muted-foreground break-all">
                        {c.email}
                      </span>
                    ) : null}
                    {c.phone ? (
                      <span className="ml-2 text-xs text-muted-foreground">
                        {c.phone}
                      </span>
                    ) : null}
                  </span>
                  {/* landr-9sjw5: the LanguageStep board never assigns a
                      companion a language anymore, so this normally has
                      nothing to show — kept purely defensive (a stale draft
                      from before this change, or a future staff-side edit)
                      rather than removed, since `participantLanguages` stays
                      a generic sparse map. Party index continues after the
                      participants. */}
                  {participantLanguages[participants.length + idx] ? (
                    <span
                      className="shrink-0 text-xs text-muted-foreground"
                      data-testid={`review-companion-language-${idx}`}
                    >
                      <span aria-hidden className="mr-1">
                        {languageFlag(
                          participantLanguages[participants.length + idx]!,
                        )}
                      </span>
                      {languageName(
                        participantLanguages[participants.length + idx]!,
                        locale,
                      )}
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        {/* landr-gb2f.4 / gb2f.5: per-room breakfast summary. Shown when the
            customer booked rooms in package mode with add-ons (typically
            breakfast). Lists each room unit with its breakfast status and,
            when a room assignment is present, the occupants so the booker
            can confirm the pairing ("Single Room 1 — with breakfast · Ada,
            Grace"). Placed here (after the party roster, before Confirm) so
            it reads naturally alongside the participant list. */}
        {perRoomBreakfastRows.length > 0 ? (
          <section
            data-testid="review-per-room-breakfast"
            className="rounded-lg border bg-surface-raised p-3 shadow-elev-1"
          >
            <h3 className="mb-2 text-sm font-semibold">{tr('roomBreakfastHeading', locale)}</h3>
            <ol className="space-y-1 text-sm">
              {perRoomBreakfastRows.map((row, idx) => (
                <li
                  key={`room-unit-${idx}`}
                  className="border-b py-1 last:border-b-0"
                >
                  {/* Room label + room-level breakfast state */}
                  <div className="flex items-baseline gap-2">
                    <span className="font-medium">{row.label}</span>
                    <span
                      className={[
                        'text-xs font-medium',
                        row.hasBreakfastMapData
                          ? row.breakfastState === 'all'
                            ? 'text-primary'
                            : row.breakfastState === 'some'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-muted-foreground'
                          : row.hasBreakfast
                            ? 'text-primary'
                            : 'text-muted-foreground',
                      ].join(' ')}
                      data-testid={`room-breakfast-status-${idx}`}
                    >
                      {row.hasBreakfastMapData
                        ? row.breakfastState === 'all'
                          ? `· ${tr('breakfastIncludedLabel', locale)}`
                          : row.breakfastState === 'some'
                            ? `· ${tr('breakfastPartialLabel', locale)}`
                            : `· ${tr('noBreakfastLabel', locale)}`
                        : row.hasBreakfast
                          ? tr('withBreakfastLabel', locale)
                          : tr('withoutBreakfastLabel', locale)}
                    </span>
                    {/* Legacy path: show plain occupant names when no per-occupant data */}
                    {!row.hasBreakfastMapData && row.occupantNames.length > 0 ? (
                      <span className="text-xs text-muted-foreground">
                        · {row.occupantNames.join(', ')}
                      </span>
                    ) : null}
                  </div>
                  {/* landr-rjvd: per-occupant breakfast flags when map data is present */}
                  {row.hasBreakfastMapData && row.occupants.length > 0 ? (
                    <ul className="ml-3 mt-0.5 space-y-0.5">
                      {row.occupants.map((occupant, oIdx) => (
                        <li
                          key={`occupant-${idx}-${oIdx}`}
                          className="flex items-baseline gap-1.5 text-xs text-muted-foreground"
                          data-testid={`room-occupant-breakfast-${idx}-${oIdx}`}
                        >
                          <span>{occupant.name}</span>
                          <span
                            className={
                              occupant.hasBreakfast ? 'text-primary' : 'text-muted-foreground'
                            }
                          >
                            {occupant.hasBreakfast
                              ? `· ${tr('withBreakfastLabel', locale)}`
                              : `· ${tr('noBreakfastLabel', locale)}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        {/* Staff mode: custom forms the customer fills in themselves via their
            booking link. Never rendered without an active staff session. */}
        {staff.active &&
        staff.mode !== 'agent' &&
        (customerCompletesForms?.length ?? 0) > 0 ? (
          <section
            data-testid="review-customer-completes"
            className="rounded-lg border bg-surface-raised p-3 text-sm shadow-elev-1"
          >
            <span className="font-semibold">
              {tr('staffReviewCustomerCompletes', locale)}
            </span>{' '}
            {customerCompletesForms!.map((f) => f.name).join(', ')}
          </section>
        ) : null}

        {/* landr-aoak.2 [S3]: force-book summary — shown only when the operator
            (staff mode) pushed this booking past a gate it would normally have
            been blocked by. Makes the override explicit on the review screen
            before Confirm. landr-t869m.5: the copy now names the ACTUAL
            reason(s) (capacity and/or lead time) instead of always claiming
            "capacity will be exceeded" — false whenever the override was
            really about lead time. */}
        {forced ? (
          <section
            data-testid="review-forced"
            className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm dark:border-amber-600 dark:bg-amber-950/40"
          >
            <div className="mb-1 flex items-center gap-2">
              <OperatorOverrideBadge />
            </div>
            <p className="text-amber-900 dark:text-amber-100">
              {forceBookReasonMessage(forcedReasons, forcedDays.length, locale)}
            </p>
          </section>
        ) : null}

        {pastStart ? (
          <section
            data-testid="review-past-start"
            className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm dark:border-amber-600 dark:bg-amber-950/40"
          >
            <p className="text-amber-900 dark:text-amber-100">
              {pastStartText(
                'pastStartReviewNote',
                formatDayLabel(pastStart.iso, browserLocale()),
                pastStart.daysAgo,
                browserLocale(),
              )}
            </p>
          </section>
        ) : null}

        {/* landr-my6fc.7: staff-only overlap warning. Never blocks — the Confirm
            button turns into an explicit "Book anyway". */}
        {overlaps.length > 0 ? (
          <section
            data-testid="review-overlap-warning"
            className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm dark:border-amber-600 dark:bg-amber-950/40"
          >
            <p className="mb-1 font-medium text-amber-900 dark:text-amber-100">
              Already booked
            </p>
            <ul className="list-disc pl-5 text-amber-900 dark:text-amber-100">
              {overlaps.map((o) => (
                <li key={o.booking_id} data-testid="review-overlap-item">
                  {o.product_name ? `${o.product_name} ` : ''}
                  {formatWindowRangeLabel(o.start, o.end, locale)} ({o.reference})
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* landr-zenj.1: mirrors PriceSidebar's un_priceable block — see
            that component's onUnPriceableChange doc for why this reads a
            prop instead of fetching its own estimate. Takes priority over
            serverError below (the same wording covers the belt-and-braces
            422 case in onConfirm's catch block too). */}
        {unPriceable ? (
          <div
            className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm dark:border-amber-600 dark:bg-amber-950/40"
            data-testid="review-unpriceable"
          >
            <p className="text-amber-900 dark:text-amber-100">
              {unPriceableMessage()}
            </p>
          </div>
        ) : null}

        {mainIneligible && mainVerdict ? (
          <MainIneligible verdict={mainVerdict} locale={locale} onAnswerQuestions={onBack} />
        ) : null}

        {(
          <AddMoreProducts
            operatorToken={widgetToken}
            previewToken={previewToken}
            inviteToken={inviteToken}
            mainDays={mainDays}
            partySize={seatsNeeded(participants.length, companions, product.invite_hold_hours)}
            lines={crossSellLines}
            onLinesChange={crossSellEnabled ? setExtraLines : undefined}
            crossSellEnabled={crossSellEnabled && !crossSellHintsEnabled}
            offers={{
              verdicts: offers.byLine,
              picks: offerPicks,
              onPicksChange: setOfferPicks,
              tree: offerTree,
              members: offerMembers,
              isPending: offers.isPending,
              checkFailed: offers.checkFailed,
              removedNotice: offersRemoved,
              estimateItems: estimateItems ?? undefined,
              currency: product.currency ?? 'EUR',
              errorLineId: offerErrorLine,
            }}
            locale={locale}
            context={crossSellContext}
            modules={{
              state: inlineModuleState,
              formAnswers: Object.fromEntries(
                Object.entries(inlineForms).map(([k, v]) => [k, v.raw]),
              ),
              participantLabels: partyMemberLabels.slice(0, participants.length),
              partyLabels: partyMemberLabels,
              participants,
              companions,
              onLanguages: setInlineLanguages,
              onForm: (entry, raw) =>
                setInlineForms((prev) => ({ ...prev, [entry.form_key]: { entry, raw } })),
              onPickup: setInlinePickupId,
              onAges: setInlineAges,
            }}
          />
        )}

        {crossSellHintsEnabled && onOpenCrossSellHint && onCheckCrossSellHints ? (
          <CrossSellHintCards
            operatorToken={widgetToken}
            productId={product.product_id}
            onOpen={(hint) =>
              onOpenCrossSellHint(hint, {
                days: mainDays,
                seats: seatsNeeded(participants.length, companions, product.invite_hold_hours),
              })
            }
            onCheckAvailability={(hints) =>
              onCheckCrossSellHints(hints, {
                days: mainDays,
                seats: seatsNeeded(participants.length, companions, product.invite_hold_hours),
              })
            }
          />
        ) : null}

        {/* landr-n6ii3 / landr-rw8i2: same field DetailsStep collects, editable
            here too. Always the LAST thing, directly above Confirm booking. */}
        <CustomerCommentField
          value={customerComment ?? ''}
          onChange={onCustomerCommentChange}
          collapsible
        />

        {/* landr-xpbt2: every control that finishes the booking sits in this
            one box — above Confirm, the operator price-override
            (landr-aoak.2 [S3].3: sets override_gross_total + override_reason
            via the submit adapter); below it, the staff-only secondary submit
            (landr-v78ap: books with NO fixed-price override and asks the
            dashboard to open the booking on its Offer tab; mutually exclusive
            with the fixed price at creation, so disabled while an amount is
            entered). Both are hidden entirely for normal customers. */}
        {waysConflict ? (
          <PaymentConflict products={waysConflict} removalOf={removalOf} locale={locale} />
        ) : null}

        <ContinueAction
          active={missingBilling === undefined && !submitting && !unPriceable && !voucherBlocked && !overrideBlocked && !verificationBlocked && !extrasBlocked && !secondLanguageBlocked && !mainIneligible && !waysConflict}
          ready={
            missingBilling === undefined &&
            !submitting && !unPriceable && !voucherBlocked && !overrideBlocked && !verificationBlocked && !extrasBlocked &&
            !secondLanguageBlocked && !mainIneligible && !waysConflict
          }
          reason={
            mainIneligible && mainVerdict
              ? tr('offerErrProductNotEligible', locale)
              : submitting && offers.isPending
              ? tr('offerChecking', locale)
              : unPriceable
              ? unPriceableMessage()
              : waysConflict
              ? separateTitle(waysConflict, locale)
              : voucherBlocked
              ? tr('voucherFixBeforeConfirm', locale)
              : extrasBlocked
              ? tr('addMoreIncomplete', locale)
              : secondLanguageBlocked
              ? fmt(tr('reviewSecondLanguageGate', locale), {
                  names: unansweredSecondLanguage
                    .map((i) => secondLanguageNames[i] || String(i + 1))
                    .join(', '),
                })
              : verificationBlocked
              ? tr('reviewDocumentsGate', locale)
              : missingBilling
              ? tr('reviewAddressGate', locale)
              : overrideAmountInvalid
              ? 'Enter a valid price'
              : overrideReasonMissing
              ? 'Give a reason for the fixed price'
              : overlaps.length > 0 && !submitting
                ? 'This customer already has a booking on these dates. You can still book.'
                : submitting
                ? tr('submittingYourBookingEllipsis', locale)
                : tr('readyToConfirm', locale)
          }
          reasonId="review-step-gate"
          cueLabel={
            canOverridePrice
              ? 'Last step: confirm, optionally change the price'
              : tr('reviewStepCueLabel', locale)
          }
          label={
            submitting
              ? tr('submittingEllipsis', locale)
              : overlaps.length > 0
                ? 'Book anyway'
                : tr('confirmBookingLabel', locale)
          }
          onContinue={() => void onConfirm()}
          data-testid="review-confirm-btn"
          above={
            canOverridePrice ? (
              <section
                data-testid="staff-price-override"
                className="rounded-lg border bg-surface-raised p-3 shadow-elev-1"
              >
                {overrideOpen ? (
                  <>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">Fixed price (operator)</h3>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={collapseOverride}
                        data-testid="override-collapse"
                      >
                        Use calculated price
                      </Button>
                    </div>
                    <p className="mb-2 text-xs text-muted-foreground">
                      Leave blank to use the calculated total. When set, this gross total
                      replaces the computed price for this booking.
                    </p>
                    <div className="flex flex-col gap-2">
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="override-amount">New gross total</Label>
                        <Input
                          id="override-amount"
                          data-testid="override-amount"
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.01"
                          placeholder={
                            calculatedTotal
                              ? formatOverridePlaceholder(calculatedTotal)
                              : 'e.g. 250.00'
                          }
                          aria-invalid={overrideAmountInvalid || undefined}
                          value={overrideAmount}
                          onChange={(e) => setOverrideAmount(e.target.value)}
                        />
                        {calculatedTotal ? (
                          <p
                            className="text-xs text-muted-foreground"
                            data-testid="override-calculated-total"
                          >
                            Calculated: {formatOverridePlaceholder(calculatedTotal)}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="override-reason">Reason</Label>
                        <Input
                          id="override-reason"
                          data-testid="override-reason"
                          type="text"
                          placeholder="Reason for the fixed price (required)"
                          aria-invalid={overrideReasonMissing || undefined}
                          value={overrideReason}
                          onChange={(e) => setOverrideReason(e.target.value)}
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setOverrideOpen(true)}
                    aria-expanded={false}
                    data-testid="override-toggle"
                  >
                    Set a fixed price instead
                  </Button>
                )}
              </section>
            ) : null
          }
          below={
            staff.active && staff.mode !== 'agent' ? (
              <div className="flex items-center justify-end gap-3">
                {overrideAmount.trim() !== '' ? (
                  <p
                    className="min-w-0 flex-1 text-xs text-muted-foreground"
                    data-testid="review-build-offer-hint"
                  >
                    Clear the fixed price to build an offer instead
                  </p>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void onConfirm({ buildOffer: true })}
                  disabled={submitting || unPriceable || overrideAmount.trim() !== ''}
                  data-testid="review-build-offer-btn"
                >
                  Book &amp; build offer
                </Button>
              </div>
            ) : null
          }
        />

        {serverError ? (
          <div
            ref={serverErrorRef}
            tabIndex={-1}
            role="alert"
            className="flex flex-col items-start gap-2 outline-none"
            data-testid="review-error-box"
          >
            <p className="text-sm text-destructive" data-testid="review-error">
              {serverError}
            </p>
            {submitRetry ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => void onConfirm(lastConfirmOpts.current)}
                disabled={submitting}
                data-testid="review-retry"
              >
                {tr('tryAgain', locale)}
              </Button>
            ) : null}
            {capacityExceeded ? (
              // landr-f987a.1: back to the dates step, which re-fetches
              // availability on mount, so the full day shows as unavailable.
              <Button
                type="button"
                variant="outline"
                onClick={onChangeDates ?? onBack}
                data-testid="review-change-dates"
              >
                {tr('changeDates', locale)}
              </Button>
            ) : null}
            {windowAmbiguous ? (
              // landr-my6fc.11: back to the course picker to name the course.
              <Button
                type="button"
                variant="outline"
                onClick={onChangeDates ?? onBack}
                data-testid="review-pick-course"
              >
                {tr('pickCourse', locale)}
              </Button>
            ) : null}
          </div>
        ) : null}

      </CardContent>
    </Card>
  )
}
