/**
 * Persistent price sidebar for the booking flow (landr-qez0). Visible
 * on every step from pick-selection onward through fill-form so the
 * customer always sees what they'll pay before continuing.
 *
 * - Desktop (md and up): renders as a sticky right rail in the page
 *   flex layout. Width clamped around 20rem so it doesn't shove the
 *   main content too far left on narrower laptops.
 * - Mobile (below md): renders as a fixed-bottom bar showing only the
 *   grand total plus a "Tap to expand" affordance. Tapping toggles a
 *   slide-up panel revealing the same full breakdown the desktop rail
 *   shows. The panel opens ABOVE the bar (flex-col-reverse), so the
 *   toggle never moves (landr-v94dz). We hand-rolled the drawer (vs. the radix Dialog) because the
 *   widget bundle already includes the Dialog primitive for the form
 *   modal flow and stacking + scroll-lock interactions get hairy when
 *   the sidebar is open across step transitions.
 *
 * Data source: useBookingEstimate hook (debounced 300ms) wrapping the
 * POST /api/public/operators/{slug}/products/{id}/estimate endpoint
 * (landr-xbqh). The endpoint reuses the canonical pricing engine so the
 * preview is bit-for-bit identical to what gets persisted on submit
 * (no "estimated" disclaimer — the label is literally "Booking
 * overview").
 *
 * States:
 *   - First load (no data, isLoading): "Calculating…"
 *   - Stale (debounce pending OR fetch in flight WITH prior data):
 *     show the prior breakdown + a small spinner; never blank the panel
 *   - Error (no data, latest fetch errored): friendly fallback string
 *     so the customer keeps progressing — the final total is canonical
 *     and surfaced on the confirmation page
 *   - Happy path: full breakdown with operator/hotel split + applied
 *     discount tags
 */
import {
  cartVoucherDeposit,
  checkoutPaymentTermsNote,
  restCollection,
  voucherPaymentTermsNote,
  type CheckoutPaymentTerms,
  type VoucherDeposit,
} from '@/lib/paymentTerms'
import { cartWays, type CartWays, type WaysGroup } from '@/lib/cartWays'
import { bookingTerms, paysDirectly, waysAsMethods } from '@/lib/paymentMode'
import { chargePlanLines, showChargeSplit, type ChargePlan, type ChargePlanLines } from '@/lib/chargePlan'
import {
  ALTERNATIVE_BACK_SLOT_ID,
  ALTERNATIVES_SLOT_ID,
  CROSS_SELL_HINTS_SLOT_ID,
} from '@/components/booking/alternativesSlot'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronUp, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type {
  EstimateLineItem,
  EstimateSlotFields,
  EstimateVoucherCredit,
  Product,
  VoucherStatus,
} from '@/api/types'
import { useStaffMode } from '@/lib/staffMode'
import { cn } from '@/lib/utils'
import { deriveStayWindow, type RoomSelection } from './accommodationCalc'
import { formatDayLabel } from './dateLabel'
import { browserLocale, pickLocalized } from '@/lib/locale'
import {
  addonUnitsTimesRate,
  fmt,
  forNamesLine,
  hotelSpanLabel,
  payeeText,
  qtyOnly,
  qtyTimesUnits,
  staySpanLabel,
  stayNightsTimesRate,
  stayViolationMessage,
  tr,
} from '@/lib/strings'
import { EMBEDDED_ATTR } from '@/lib/autoHeight'
import { eligibilityRefusal } from '@/lib/eligibilityRefusal'
import { DayChips } from './DayChips'
import { PerformerPaySections } from './PerformerPaySections'
import { PriceBreakdown } from './PriceBreakdown'
import { taxedGuestsLine } from './taxedGuests'
import { useBookingEstimate } from './useBookingEstimate'
import {
  extraEstimateRequests,
  mergeEstimates,
  type ExtraEstimateRequest,
  type ExtraLine,
} from './crossSell'
import {
  cartTree,
  extraOfferEstimateLines,
  guestsWire,
  mainEstimateLines,
  reasonText,
  type OfferPick,
  type PartyMember,
} from './offerCart'
import { useExtraLineEstimates } from './useExtraLineEstimates'
import {
  buildAddonLines,
  buildDiscountExplanation,
  groupPerformerLines,
  mergeSameLines,
  isSavingsLine,
  formatMoney,
  isDiscountRule,
  splitLineItems,
  unPriceableMessage,
} from './priceSidebarHelpers'

interface Props {
  operatorToken: string
  product: Product
  selectedDays: string[]
  participantCount: number
  /**
   * Optional. When supplied (landr-8c03 — populated once DetailsStep
   * has run), renders a "For Ada, Grace + 1 other" sub-line under the
   * Booking overview header so the customer sees who they're paying
   * for. Empty/undefined falls back to the count-only behaviour.
   */
  participantNames?: string[]
  accommodationRooms: RoomSelection[]
  /**
   * The offers taken (room types' and the main line's, see offerCart.ts):
   * priced as offer lines of the main estimate, an added product's own on its
   * estimate. `offerMembers` is the party they name (refs + attributes),
   * sent as the estimate's `guests` so the server attaches what it attaches.
   */
  offerPicks?: OfferPick[]
  offerMembers?: readonly PartyMember[]
  /** landr-qwamg: one language code per guided participant answered so far (guide-language surcharge). */
  participantLanguages?: readonly string[]
  /** The visible estimate's line items, for the offer rows' prices. */
  onLineItemsChange?: (items: EstimateLineItem[] | null) => void
  /**
   * landr-k9pji.25: the picked slot of the product (estimateSlotFields), so
   * start-time prices show before submit. Omitted = no slot picked.
   */
  slot?: EstimateSlotFields
  /** Debounce delay in ms before firing the estimate RPC (default 300). */
  debounceMs?: number
  /**
   * landr-zenj.1: fires whenever the currently-visible estimate's
   * un_priceable flag changes (including back to false, and to false when
   * there is no visible estimate at all). BookingForm — a sibling, not a
   * child, of this component — has no other way to learn that the price
   * it's about to submit against is un-priceable, so App.tsx lifts this
   * into shared state and threads it into BookingForm's `unPriceable`
   * prop to gate the Confirm CTA. Deliberately reuses THIS component's
   * existing useBookingEstimate fetch rather than giving BookingForm its
   * own — on the review step both components are fed byte-identical
   * inputs (see sidebarInputsForStep's 'fill-form' case), so a second
   * fetch would just double the request for the same answer.
   */
  onUnPriceableChange?: (unPriceable: boolean) => void
  /**
   * The ways to pay of the whole cart (and the products without a common one),
   * for the review step. Null = as the operator setting says.
   */
  onCartWaysChange?: (ways: CartWays | null) => void
  /**
   * landr-h0opd.3: fires with the visible estimate's calculated booking total
   * (`amount_due`, falling back to `operator_total` on an older API — the
   * figure a booking's `gross_total` is stamped from; hotel lines are paid
   * at the hotel and never part of it) and its currency, or `null` when
   * there is no priceable estimate on screen (loading, error, empty
   * selection, un_priceable). Same lifting pattern as onUnPriceableChange:
   * App.tsx threads it into BookingForm so the staff price-override input
   * can show the calculated total as its placeholder.
   */
  onCalculatedTotalChange?: (total: CalculatedTotal | null) => void
  /**
   * The voucher code the customer typed on the details step (or arrived with
   * via `?voucher=`). Priced by the estimate, so a valid code shows its saving
   * here before submit; an invalid one shows `voucherNotApplicable`.
   */
  voucherCode?: string
  /**
   * Lifts the visible estimate's verdict on `voucherCode` (null when no code
   * was sent or no estimate is on screen) so DetailsStep can show it inline
   * and BookingForm can refuse to submit a rejected code unknowingly. Same
   * lifting pattern as onUnPriceableChange.
   */
  onVoucherStatusChange?: (status: VoucherStatus | null) => void
  /**
   * Products added on the review step ("Add more to this booking"). Each is
   * priced by its own estimate and folded into this panel's breakdown and
   * total, so every figure here covers ALL lines of the booking.
   */
  extraLines?: ExtraLine[]
  /**
   * landr-hfvyc.2: ages (0-17) of the children among `participantCount`, from
   * the guest step. Sent as `child_ages` only to occupancy-priced stays.
   */
  childAges?: readonly number[]
  /** Units of the product being booked (more than 1 only when carried over). */
  mainQuantity?: number
  /**
   * The party is still being typed: if the server needs an answer a guest has
   * not given yet, price without `offerMembers` instead of showing an error.
   */
  partyOptional?: boolean
  /**
   * True when the operator takes no online payment (derived from the public
   * config's payment methods): the price is shown with "pay directly to
   * <operator>" under the total.
   */
  payDirectly?: boolean
  /** The operator's display name for the "pay directly" line. */
  operatorName?: string | null
  /**
   * The operator's payment terms (public settings): the summary states
   * "30% deposit today (non-refundable), the rest by <date>" before the
   * guest books. Absent / defaults: nothing extra.
   */
  paymentTerms?: CheckoutPaymentTerms | null
}

/** landr-h0opd.3: the estimate's calculated total, lifted out of PriceSidebar. */
export interface CalculatedTotal {
  /** Decimal string, e.g. "250.00". */
  amount: string
  /** ISO 4217 code, e.g. "EUR". */
  currency: string
  /** The API's pay-now / rest split for this cart (Smart deposit), when a deposit applies. */
  chargePlan?: ChargePlan | null
  /**
   * Set while a credit voucher pays part of the total (`amount` is then what is
   * left): 'covered' when nothing is, else what remains of the deposit.
   */
  voucherDeposit?: 'covered' | VoucherDeposit
}

/**
 * Inner content used by both the desktop rail and the mobile drawer
 * body. Stateless — receives the resolved estimate data as props plus
 * the selectedDays so it can render day chips per operator line item
 * (landr-2wyi) and derive the hotel check-in / check-out span.
 */
interface BookingOverviewBodyProps
  extends ReturnType<typeof useBookingEstimate> {
  /** ISO YYYY-MM-DD days the customer picked for the guided service. */
  product: Product
  selectedDays: string[]
  /** landr-zorj8: the party, to name the guests an age-banded line counted. */
  members?: readonly PartyMember[]
  /**
   * The days a day-pickable companion add-on was picked on, by add-on
   * product id: its line shows these instead of the whole stay.
   */
  companionDays?: Record<string, string[]>
  /**
   * landr-t869m.1: forwarded to deriveStayWindow so the "Hotel: Sun 24 May
   * → …" header respects the product's own check-in offset instead of the
   * old hardcoded -1. Undefined (product predates the field, or an older
   * API) falls back to deriveStayWindow's own default of 1 — byte-identical
   * to pre-landr-t869m behaviour.
   */
  accommodationCheckinOffsetDays?: number
  /**
   * landr-hzovu.5: true when the customer picked at least one hotel room.
   * The "Hotel: Tue → Thu, 2 nights" stay line and the "night(s)" unit word
   * only make sense then; a hotel-paid add-on alone (no room) has neither.
   */
  hasHotelRoom: boolean
  /** The customer's voucher code did not apply: show the hint under the total. */
  voucherRejected?: boolean
  /** A credit voucher pays part of the total: its row and what is left to pay. */
  voucherCredit?: EstimateVoucherCredit | null
  /** No online payment: show "pay directly to <operator>" under the total. */
  payDirectly?: boolean
  /** The products leave no way to pay now: the price is not "paid now". */
  noWayNow?: boolean
  operatorName?: string | null
  /** Payment terms line under the total (checkoutPaymentTermsNote). */
  paymentTermsNote?: string | null
  /** Pay now / rest lines of a deposit (Smart deposit), from the API's charge plan. */
  chargeLines?: ChargePlanLines | null
  /**
   * Whether the price-error block is a live `role="alert"` region. The
   * desktop rail and the mobile drawer both render this body; only one copy
   * may be live at a time or a screen reader announces the error twice.
   */
  announceError?: boolean
}

/** landr-752vu: the API labels a line with the product's base name; show it in the guest's language. */
function lineLabel(
  li: EstimateLineItem,
  product: Pick<Product, 'product_id' | 'name' | 'name_localized'>,
  locale: string,
): string {
  return li.product_id === product.product_id && li.label === product.name
    ? pickLocalized(product.name, product.name_localized, locale)
    : li.label
}

function BookingOverviewBody({
  product,
  data,
  isLoading,
  isStale,
  error,
  refresh,
  selectedDays,
  members = [],
  companionDays,
  accommodationCheckinOffsetDays,
  hasHotelRoom,
  voucherRejected = false,
  voucherCredit = null,
  payDirectly = false,
  noWayNow = false,
  operatorName = null,
  paymentTermsNote = null,
  chargeLines = null,
  announceError = true,
}: BookingOverviewBodyProps) {
  const locale = browserLocale()
  if (!data && isLoading) {
    return (
      <p className="text-sm text-muted-foreground">{tr('calculatingEllipsis', locale)}</p>
    )
  }
  const refusal = !data ? eligibilityRefusal(error) : null
  if (refusal) {
    return (
      <p
        role={announceError ? 'alert' : undefined}
        className="text-sm text-amber-900 dark:text-amber-100"
        data-testid="price-sidebar-not-eligible"
      >
        {fmt(tr('notBookableForParty', locale), {
          reason: reasonText(refusal.reasonKey, refusal.reasonParams, locale),
        })}
      </p>
    )
  }
  if (!data && error) {
    return (
      <div
        role={announceError ? 'alert' : undefined}
        className="flex flex-col items-start gap-2 text-sm text-muted-foreground"
        data-testid="price-sidebar-error"
      >
        <p>{tr('couldNotFetchPrice', locale)}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={refresh}
          data-testid="price-sidebar-retry"
        >
          {tr('tryAgain', locale)}
        </Button>
      </div>
    )
  }
  if (!data) {
    return (
      <p className="text-sm text-muted-foreground">
        {tr('pickYourOptionsToSeePrice', locale)}
      </p>
    )
  }
  if (data.un_priceable) {
    // landr-zenj.1: the API flagged this selection as un-priceable (a
    // tier-set gap / scheme with no active rules / deleted-in-use scheme
    // — an operator misconfiguration, not a real €0 price). Block the
    // breakdown entirely rather than rendering any of data's totals —
    // gross_total 0.00 must never reach the screen as a bookable price.
    return (
      <div
        className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm dark:border-amber-600 dark:bg-amber-950/40"
        data-testid="price-sidebar-unpriceable"
      >
        <p className="text-amber-900 dark:text-amber-100">
          {unPriceableMessage()}
        </p>
        {data.warnings.length > 0 ? (
          <ul className="mt-2 space-y-1 text-xs text-amber-800 dark:text-amber-200">
            {data.warnings.map((warning, idx) => (
              <li key={idx}>{warning}</li>
            ))}
          </ul>
        ) : null}
      </div>
    )
  }
  const { operator, hotel, performer, onSite } = splitLineItems(data.line_items)
  const performerGroups = groupPerformerLines(performer)
  // A standalone stay: the main line (always first) shows the night span,
  // nights × rate and the cleaning fee instead of day chips.
  const stayEstimate = data.stay ?? null
  const stayLineId = stayEstimate ? (data.line_items[0]?.product_id ?? null) : null
  const stayErrors = stayEstimate?.errors ?? []
  // Hotel check-in / check-out span (landr-2wyi). Derived from the
  // selected guided days: check-in = first day − 1, check-out = last
  // day + 1 (see deriveStayWindow / accommodationCalc.ts). We surface
  // this as an explicit "Hotel: Sun 24 May → Thu 29 May, 5 nights"
  // header above the hotel line items so the customer sees the actual
  // night range — the chips on the operator side only cover the
  // guided days, not the +1 buffer nights.
  const stay =
    hotel.length > 0 && hasHotelRoom && selectedDays.length > 0
      ? deriveStayWindow(selectedDays, accommodationCheckinOffsetDays)
      : null
  const showStaleSpinner = isStale && data !== null
  // landr-8sk6l: the discount explanation sits inside the price block, under
  // the savings rows it explains (Subtotal → − saving → this → Amount due),
  // so Grand total is the sidebar's last line.
  const discountBlock =
    data.applied_rules.some((r) => isDiscountRule(r.kind, r.detail)) ? (
      // landr-8s6c: each discount rule renders its terse tag PLUS a
      // plain-language explanation of why the price dropped — the
      // consecutive-day count + the per-day rate that was applied —
      // so the customer sees the multi-day rate working, not just a
      // bare "Streak discount" pill. Explanation lines come from
      // buildDiscountExplanation (reads applied_rules[].detail).
      <ul className="space-y-2 py-1" data-testid="price-sidebar-discounts">
        {data.applied_rules
          .filter((r) => isDiscountRule(r.kind, r.detail))
          .map((rule, idx) => {
            const lines = buildDiscountExplanation(rule, data.currency, locale)
            return (
              // landr-8sk6l: chip and heading share one line so the block
              // stays compact inside the price well.
              <li key={`rule-${idx}`} data-testid="price-sidebar-discount">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-900">
                    {discountLabel(rule.kind, locale)}
                  </span>
                  {lines.length > 0 ? (
                    <span className="text-xs font-medium text-foreground/80">
                      {explanationHeading(rule.kind, locale)}
                    </span>
                  ) : null}
                </div>
                {lines.length > 0 ? (
                  <div
                    className="mt-1 text-xs text-muted-foreground"
                    data-testid="price-sidebar-discount-explanation"
                  >
                    {lines.map((line, lineIdx) => (
                      <span
                        key={`rule-${idx}-line-${lineIdx}`}
                        className={cn(
                          'block tabular-nums',
                          isSavingsLine(line, locale) &&
                            'text-emerald-700 dark:text-emerald-400',
                        )}
                      >
                        {line}
                      </span>
                    ))}
                  </div>
                ) : null}
              </li>
            )
          })}
      </ul>
    ) : null

  return (
    <div className="space-y-4">
      {stayErrors.length > 0 ? (
        <ul
          className="space-y-1 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-600 dark:bg-amber-950/40 dark:text-amber-100"
          data-testid="price-sidebar-stay-errors"
        >
          {stayErrors.map((err, idx) => (
            <li key={`${err.code}-${idx}`}>
              {stayViolationMessage(
                err.code,
                err.date ? formatDayLabel(err.date, locale) : undefined,
                locale,
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {operator.length > 0 ? (
        <section data-testid="price-sidebar-operator-section">
          <h4 className="mb-1 text-sm font-semibold text-foreground">
            {tr(
              payDirectly || noWayNow || chargeLines || voucherCredit ? 'yourPriceHeading' : 'youPayNowHeading',
              locale,
            )}
          </h4>
          <ul className="space-y-2 text-sm">
            {operator.map((li, liIdx) => (
              <li
                key={`op-${li.product_id}-${liIdx}`}
                className="flex items-baseline justify-between gap-2"
              >
                <span className="flex-1">
                  <span className="block">{lineLabel(li, product, locale)}</span>
                  {taxedGuestsLine(li.attribute_bands, members, locale) ? (
                    <span
                      className="block text-xs text-muted-foreground"
                      data-testid="price-sidebar-taxed-guests"
                    >
                      {taxedGuestsLine(li.attribute_bands, members, locale)}
                    </span>
                  ) : null}
                  {li.product_id === stayLineId && stayEstimate ? (
                    <>
                      {stayEstimate.check_in && stayEstimate.check_out ? (
                        <span
                          className="block text-xs text-muted-foreground"
                          data-testid="price-sidebar-stay-span"
                        >
                          {staySpanLabel(
                            formatDayLabel(stayEstimate.check_in, locale),
                            formatDayLabel(stayEstimate.check_out, locale),
                            stayEstimate.nights,
                            locale,
                          )}
                        </span>
                      ) : null}
                      <span
                        className="block text-xs text-muted-foreground tabular-nums"
                        data-testid="price-sidebar-stay-rate"
                      >
                        {stayNightsTimesRate(
                          li.units,
                          formatMoney(li.unit_price, data.currency, locale),
                          locale,
                        )}
                      </span>
                      {li.cleaning_fee ? (
                        <span
                          className="block text-xs text-muted-foreground tabular-nums"
                          data-testid="price-sidebar-cleaning-fee"
                        >
                          {stayEstimate.check_out
                            ? fmt(tr('cleaningFeeOnDay', locale), {
                                day: formatDayLabel(stayEstimate.check_out, locale),
                              })
                            : tr('cleaningFeeLabel', locale)}{' '}
                          {formatMoney(li.cleaning_fee, data.currency, locale)}
                        </span>
                      ) : null}
                    </>
                  ) : li.price_unit ? (
                    <span
                      className="block text-xs text-muted-foreground tabular-nums"
                      data-testid="price-sidebar-addon-units"
                    >
                      {addonUnitsTimesRate(
                        li.units,
                        formatMoney(li.unit_price, data.currency, locale),
                        li.price_unit,
                        locale,
                      )}
                    </span>
                  ) : (
                    // DayChips: one chip per picked date — replaces the
                    // previous "qty × units days" subtitle which conflated
                    // non-contiguous selections with a range.
                    <DayChips dates={companionDays?.[li.product_id] ?? selectedDays} locale={locale} />
                  )}
                  {/* We still show the participant-count multiplier when
                      qty > 1 so the customer sees why the line total scales. */}
                  {li.qty > 1 ? (
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {qtyTimesUnits(li.qty, li.units, 'day', locale)}
                    </span>
                  ) : null}
                </span>
                <span className="tabular-nums">
                  {formatMoney(li.line_total, data.currency, locale)}
                </span>
              </li>
            ))}
          </ul>
          {/* landr-kat8: "Amount due" (was "Booking total") — what the
              customer pays now to the operator. The hotel line items are
              rendered as a separate pill below with their own subtotal
              + "paid at check-in" caveat so the customer can't mistake
              the hotel charge for part of the booking checkout total.
              landr-3mo4: the total sits in a recessed brand-tinted well so
              the key number reads as the anchor of the panel.
              landr-nva1a.4: PriceBreakdown inserts a Subtotal row + one
              "− label" row per data.savings[] above the well when the API
              returned savings; with no savings (or an older API deploy
              missing the fields) it renders exactly the old single total
              row, just re-labelled and falling back to operator_total. */}
          <PriceBreakdown
            subtotalBeforeSavings={data.subtotal_before_savings}
            savings={data.savings}
            surcharges={data.surcharges}
            subtotalBeforeSurcharges={data.subtotal_before_surcharges}
            amountDue={data.amount_due ?? data.operator_total}
            currency={data.currency}
            totalLabel={tr('amountDueLabel', locale)}
            totalClassName="mt-3 rounded-lg bg-primary/5 px-3 py-2 shadow-well text-base"
            voucher={voucherCredit}
            voucherRowsClassName="mt-3 px-3"
            testIdPrefix="price-sidebar"
            details={discountBlock}
          />
          {payDirectly && !(voucherCredit && Number(voucherCredit.amount_to_pay) === 0) ? (
            <p className="mt-2 text-xs text-muted-foreground" data-testid="price-sidebar-pay-directly">
              {operatorName?.trim()
                ? fmt(tr('payDirectlyNote', locale), { operator: operatorName.trim() })
                : tr('payDirectlyNoteNoOperator', locale)}
            </p>
          ) : null}
          {chargeLines ? (
            <div className="mt-2 space-y-0.5 text-sm" data-testid="price-sidebar-charge-plan">
              <p className="flex items-baseline justify-between gap-2 font-medium">
                <span>{chargeLines.nowLabel}</span>
                <span data-testid="price-sidebar-charge-now">{chargeLines.nowAmount}</span>
              </p>
              <p className="flex items-baseline justify-between gap-2">
                <span>{chargeLines.restLabel}</span>
                <span data-testid="price-sidebar-charge-rest">{chargeLines.restAmount}</span>
              </p>
              {chargeLines.reason ? (
                <p className="text-xs text-muted-foreground" data-testid="price-sidebar-charge-reason">
                  {chargeLines.reason}
                </p>
              ) : null}
            </div>
          ) : null}
          {paymentTermsNote ? (
            <p className="mt-2 text-xs font-medium" data-testid="price-sidebar-payment-terms">
              {paymentTermsNote}
            </p>
          ) : null}
          {onSite.length > 0 ? (
            <div data-testid="price-sidebar-on-site" className="mt-3 space-y-1 text-sm">
              <h4 className="font-semibold">{tr('offerPayOnArrivalTotal', locale)}</h4>
              <ul className="space-y-0.5">
                {mergeSameLines(onSite).map((li, i) => (
                  <li
                    key={`${li.line_id ?? li.product_id}-${i}`}
                    className="flex items-baseline justify-between gap-2"
                  >
                    <span className="flex-1">
                      <span className="block">{lineLabel(li, product, locale)}</span>
                      <span className="block text-xs text-muted-foreground">
                        {hasHotelRoom
                          ? qtyTimesUnits(li.qty, li.units, 'night', locale)
                          : qtyOnly(li.qty, locale)}
                      </span>
                    </span>
                    <span>{formatMoney(li.collection_amount ?? li.line_total, data.currency, locale)}</span>
                  </li>
                ))}
              </ul>
              {data.on_site_total ? (
                <p className="flex justify-between gap-2 font-medium" data-testid="price-sidebar-on-site-total">
                  <span>{tr('offerPayOnArrivalTotal', locale)}</span>
                  <span>{formatMoney(data.on_site_total, data.currency, locale)}</span>
                </p>
              ) : null}
              <p className="text-xs text-muted-foreground">{tr('offerPayOnArrivalNote', locale)}</p>
            </div>
          ) : null}
        </section>
      ) : null}
      {voucherRejected ? (
        <p
          role="status"
          className="text-xs text-destructive"
          data-testid="price-sidebar-voucher-rejected"
        >
          {tr('voucherNotApplicable', locale)}
        </p>
      ) : null}
      {hotel.length > 0 ? (
        // landr-kat8: hotel rendered as a visually distinct pill/card
        // (border + tinted background) so the customer reads it as a
        // separate concern from the booking total above. The explicit
        // caveat at the bottom reinforces that the hotel charge is NOT
        // part of the operator checkout.
        <section
          data-testid="price-sidebar-hotel-section"
          className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900 dark:bg-amber-950/40"
        >
          <h4 className="mb-1 text-sm font-semibold text-foreground">
            {tr('atHotelTotalPayAtCheckin', locale)}
          </h4>
          {stay && stay.checkInIso && stay.checkOutIso ? (
            <p
              className="mb-2 text-xs text-muted-foreground"
              data-testid="price-sidebar-hotel-span"
            >
              {hotelSpanLabel(
                formatDayLabel(stay.checkInIso, locale),
                formatDayLabel(stay.checkOutIso, locale),
                stay.nights,
                locale,
              )}
            </p>
          ) : null}
          <ul className="space-y-1 text-sm">
            {mergeSameLines(hotel).map((li, i) => (
              <li
                key={`hot-${li.product_id}-${i}`}
                className="flex items-baseline justify-between gap-2"
              >
                <span className="flex-1">
                  <span className="block">{lineLabel(li, product, locale)}</span>
                  <span className="block text-xs text-muted-foreground">
                    {hasHotelRoom
                      ? qtyTimesUnits(li.qty, li.units, 'night', locale)
                      : qtyOnly(li.qty, locale)}
                  </span>
                </span>
                <span className="tabular-nums">
                  {formatMoney(li.line_total, data.currency, locale)}
                </span>
              </li>
            ))}
          </ul>
          <div
            className="mt-2 flex items-baseline justify-between border-t border-amber-200 pt-2 text-sm dark:border-amber-900"
            data-testid="price-sidebar-hotel-total"
          >
            <span className="font-medium">{tr('offerSubtotalLabel', locale)}</span>
            <span className="font-medium tabular-nums">
              {formatMoney(data.hotel_total, data.currency, locale)}
            </span>
          </div>
          <p
            className="mt-2 text-xs italic text-muted-foreground"
            data-testid="price-sidebar-hotel-caveat"
          >
            {tr('payableDirectlyToHotelCaveat', locale)}
          </p>
        </section>
      ) : null}
      {performerGroups.length > 0 ? (
        <PerformerPaySections
          groups={performerGroups}
          currency={data.currency}
          testIdPrefix="price-sidebar"
        />
      ) : null}
      {operator.length === 0 ? discountBlock : null}
      <div
        className="flex items-baseline justify-between border-t pt-3"
        data-testid="price-sidebar-grand-total"
        aria-live="polite"
        aria-atomic="true"
      >
        <span className="text-base font-semibold">{tr('grandTotalLabel', locale)}</span>
        {isLoading ? (
          <div className="h-4 w-16 animate-pulse rounded bg-muted" />
        ) : (
          <span className="text-base font-semibold tabular-nums">
            {formatMoney(data.grand_total, data.currency, locale)}
          </span>
        )}
      </div>
      {showStaleSpinner ? (
        <p
          className="text-xs text-muted-foreground"
          data-testid="price-sidebar-stale"
        >
          {tr('updatingEllipsis', locale)}
        </p>
      ) : null}
    </div>
  )
}

/** Human label for the supported discount-rule kinds. */
function discountLabel(kind: string, locale?: string): string {
  switch (kind) {
    case 'per_total_days_tier':
      return tr('multiDayDiscountLabel', locale)
    case 'per_streak_tier':
      return tr('streakDiscountLabel', locale)
    case 'voucher_percent':
    case 'voucher_fixed':
      return tr('voucherAppliedLabel', locale)
    default:
      return kind
  }
}

/**
 * Heading above the per-day explanation lines (landr-8s6c). Names the
 * WHY in plain language — both tier kinds resolve to "Multi-day rate
 * applied" since that's the reason the per-day price dropped.
 */
function explanationHeading(kind: string, locale?: string): string {
  switch (kind) {
    case 'per_streak_tier':
    case 'per_total_days_tier':
      return tr('multiDayRateAppliedHeading', locale)
    default:
      return ''
  }
}

export default function PriceSidebar(props: Props) {
  const {
    operatorToken,
    product,
    selectedDays,
    participantCount,
    participantNames,
    accommodationRooms,
    offerPicks,
    offerMembers,
    participantLanguages,
    onLineItemsChange,
    slot,
    debounceMs,
    onUnPriceableChange,
    onCartWaysChange,
    onCalculatedTotalChange,
    voucherCode,
    onVoucherStatusChange,
    extraLines,
    childAges,
    mainQuantity = 1,
    partyOptional,
    payDirectly,
    operatorName,
    paymentTerms,
  } = props
  const rest = restCollection(paymentTerms, selectedDays, browserLocale())

  const offerTree = useMemo(
    () => cartTree(product, selectedDays, accommodationRooms, extraLines ?? []),
    [product, selectedDays, accommodationRooms, extraLines],
  )
  const members = useMemo(() => offerMembers ?? [], [offerMembers])
  const offerLines = useMemo(
    () => mainEstimateLines(offerPicks ?? [], offerTree, members),
    [offerPicks, offerTree, members],
  )
  const addonLines = useMemo(
    () => buildAddonLines(accommodationRooms, offerLines),
    [accommodationRooms, offerLines],
  )
  const guests = useMemo(() => (members.length > 0 ? guestsWire(members) : undefined), [members])

  // Human-friendly "for Ada, Grace + 1 other" line. Only renders when
  // DetailsStep has surfaced the names (landr-8c03). Three or fewer
  // names: list them all; otherwise show the first two + "+N others".
  const locale = browserLocale()
  const namesLine = useMemo(() => {
    const names = (participantNames ?? []).filter((n) => n.length > 0)
    if (names.length === 0) return null
    if (names.length <= 3) return forNamesLine(names, 0, locale)
    const head = names.slice(0, 2)
    const rest = names.length - 2
    return forNamesLine(head, rest, locale)
  }, [participantNames, locale])

  // landr-hpyn: never price an empty selection. selectedDays only ever
  // arrives empty on the pick-selection step BEFORE the customer has
  // chosen anything (every later step derives ≥1 day from the committed
  // selection — see selectionToDays). The estimate endpoint happily
  // returns the product's base price for selected_days=[], which made a
  // fixed-window course with zero upcoming windows render "No upcoming
  // windows" next to a €450 Booking overview. Gate BOTH the fetch
  // (enabled) and the render (`visible` below) — the hook deliberately
  // keeps the previous response for stale-while-loading, so deselecting
  // the last day would otherwise leave the old price on screen.
  const companionDays = useMemo(() => {
    const byProduct: Record<string, string[]> = {}
    for (const a of offerLines) if (a.selected_days?.length) byProduct[a.product_id] = a.selected_days
    return byProduct
  }, [offerLines])
  const hasSelection = selectedDays.length > 0

  const estimate = useBookingEstimate({
    operatorToken,
    productId: product.product_id,
    selectedDays,
    participantCount,
    addonLines,
    slot,
    voucherCode,
    childAges: product.occupancy_pricing ? childAges : undefined,
    guests,
    partyOptional,
    participantLanguages,
    enabled: hasSelection,
    debounceMs,
  })

  // What the UI is allowed to show: identical to `estimate` while a
  // selection exists; collapses to the no-data empty state ("Pick your
  // options to see the price.") when nothing is selected.
  const requestLocale = browserLocale()
  const lineRequests = useMemo(
    () =>
      extraEstimateRequests(extraLines ?? [], participantCount, requestLocale, childAges, {
        linesFor: (lineId) => extraOfferEstimateLines(lineId, offerPicks ?? [], offerTree, members),
        guests,
      }, participantLanguages),
    [extraLines, participantCount, requestLocale, childAges, offerPicks, offerTree, members, guests, participantLanguages],
  )
  // Further units of the product itself are priced like an added line of it,
  // without the offers: those are counted once, on the main estimate.
  const slotId = slot?.product_availability_id
  const slotStart = slot?.slot_start_time
  const extraRequests = useMemo(() => {
    if (mainQuantity <= 1 || selectedDays.length === 0) return lineRequests
    const units: ExtraEstimateRequest = {
      key: 'main-units',
      productId: product.product_id,
      quantity: mainQuantity - 1,
      body: {
        selected_days: [...selectedDays].sort(),
        participants_count: Math.max(1, participantCount),
        addon_lines: [],
        ...(requestLocale ? { locale: requestLocale } : {}),
        ...(slotId ? { product_availability_id: slotId } : {}),
        ...(slotStart ? { slot_start_time: slotStart } : {}),
        ...(product.occupancy_pricing && childAges?.length ? { child_ages: [...childAges] } : {}),
        ...(participantLanguages?.length
          ? { participant_languages: [...participantLanguages] }
          : {}),
      },
    }
    return [...lineRequests, units]
  }, [lineRequests, mainQuantity, product, selectedDays, participantCount, requestLocale, slotId, slotStart, childAges, participantLanguages])
  const extras = useExtraLineEstimates(operatorToken, extraRequests)
  // The main estimate with every added line folded in. While an added line's
  // estimate is in flight the panel marks the main figure stale; a failed one
  // shows the error state — never a total that silently misses a line.
  // Further units read as one row with the product, not as a second one.
  const withUnitRows = (data: ReturnType<typeof mergeEstimates>): ReturnType<typeof mergeEstimates> =>
    mainQuantity > 1
      ? {
          ...data,
          line_items: mergeSameLines(data.line_items),
        }
      : data
  const combined: typeof estimate =
    extraRequests.length === 0 || !estimate.data
      ? estimate
      : extras.data
        ? { ...estimate, data: withUnitRows(mergeEstimates(estimate.data, extras.data)) }
        : extras.error
          ? { ...estimate, data: null, isStale: false, error: extras.error }
          : { ...estimate, isStale: true }

  const visible: typeof estimate = hasSelection
    ? combined
    : {
        data: null,
        dataVoucherCode: '',
        isLoading: false,
        isStale: false,
        error: null,
        refresh: estimate.refresh,
      }
  // A credit voucher's part of the visible total: only while the figures on
  // screen were priced for the code now in the field (stale data outlives a
  // changed or cleared field, and a failed re-estimate) and on a public booking
  // (a staff submit sends no code).
  const staff = useStaffMode()
  const code = voucherCode?.trim() ?? ''
  const dataCredit = visible.data?.voucher_credit ?? null
  const voucherCredit =
    dataCredit !== null &&
    code !== '' &&
    estimate.dataVoucherCode === code &&
    !estimate.error &&
    !staff.active &&
    visible.data?.un_priceable !== true
      ? dataCredit
      : null
  const covered = voucherCredit !== null && Number(voucherCredit.amount_to_pay) === 0
  // Ways to pay come from the products, one estimate per added product. A staff
  // booking is never blocked by them, so it keeps the operator setting.
  const waysGroups: WaysGroup[] = []
  if (!staff.active && hasSelection && estimate.data) {
    waysGroups.push({ product, estimate: estimate.data, limits: true })
    extras.data?.forEach((extra, i) => {
      const line = extraLines?.find((l) => l.key === extraRequests[i]?.key)
      if (!line) return
      waysGroups.push({
        product: line.product,
        estimate: extra.estimate,
        limits:
          (line.collection ?? 'online') === 'online' &&
          // Without its own choice an extra follows the line it hangs on.
          !(line.offerId && !line.product.payment_methods?.length),
      })
    })
  }
  const ways = cartWays(waysGroups, paymentTerms?.payment_methods, !covered)
  const terms = paymentTerms && bookingTerms(paymentTerms, ways?.ways)
  const upfront = !ways || waysAsMethods(ways.ways).some((m) => m !== 'on_site')
  const waysKey = JSON.stringify(ways)
  useEffect(() => {
    onCartWaysChange?.(JSON.parse(waysKey) as CartWays | null)
  }, [waysKey, onCartWaysChange])
  // A plan capped by a voucher that does not apply here describes no booking.
  const unusablePlan = covered || (dataCredit !== null && voucherCredit === null)
  // The server's split is for one unit, so it is not shown for more.
  const plan = unusablePlan || mainQuantity > 1 ? null : (visible.data?.charge_plan ?? null)
  const chargeLines = rest.atOnce || !upfront
    ? null
    : chargePlanLines(plan, {
        smartOn: showChargeSplit(terms),
        restByDate: rest.restByDate,
        locale: browserLocale(),
      })
  let voucherDeposit: VoucherDeposit | null = null
  if (voucherCredit && !covered) {
    if (rest.atOnce) voucherDeposit = 'none'
    else if (extraRequests.length === 0) voucherDeposit = plan?.is_deposit ? 'exact' : 'none'
    else {
      voucherDeposit = cartVoucherDeposit(
        terms,
        visible.data?.amount_due ?? visible.data?.operator_total ?? '0',
        voucherCredit.amount_to_pay,
      )
    }
  }
  const paymentTermsNote = covered
    ? null
    : voucherDeposit
      ? voucherPaymentTermsNote(
          terms, selectedDays, voucherDeposit, chargeLines !== null, browserLocale(),
        )
      : checkoutPaymentTermsNote(
          terms, selectedDays, browserLocale(), undefined, chargeLines !== null,
        )

  useEffect(() => {
    onLineItemsChange?.(visible.data?.line_items ?? null)
  }, [visible.data, onLineItemsChange])

  // landr-zenj.1: report the visible estimate's un_priceable flag up to
  // the parent (App.tsx lifts it into BookingForm's `unPriceable` prop —
  // see the Props doc above). Reports false whenever there's no visible
  // estimate (loading/error/empty-selection), never leaving the CTA
  // gated on stale information.
  useEffect(() => {
    // A stay range that breaks a rule (min nights, a blocked or taken
    // night) gates the Confirm CTA the same way — the submit would 422.
    onUnPriceableChange?.(
      visible.data?.un_priceable === true ||
        (visible.data?.stay?.errors?.length ?? 0) > 0,
    )
  }, [visible.data, onUnPriceableChange])

  // Report the voucher verdict up (see the prop doc). Null whenever there is
  // no code in play, so clearing the field clears a stale rejection at once.
  const voucherActive = (voucherCode?.trim() ?? '') !== ''
  const voucherStatus: VoucherStatus | null = voucherActive
    ? (visible.data?.voucher_status ?? null)
    : null
  useEffect(() => {
    onVoucherStatusChange?.(voucherStatus)
  }, [voucherStatus, onVoucherStatusChange])

  // landr-h0opd.3: report the calculated total up (see the prop doc). Keyed
  // on the two primitives so the parent's state only changes when the
  // figure does, not on every estimate refetch.
  const calculatedAmount =
    visible.data && visible.data.un_priceable !== true
      ? (voucherCredit?.amount_to_pay ?? visible.data.amount_due ?? visible.data.operator_total)
      : null
  const calculatedCurrency = calculatedAmount !== null ? (visible.data?.currency ?? null) : null
  // The API's pay-now / rest split rides along (keyed on its JSON so the
  // parent's state only changes when the figures do).
  const chargePlanKey = calculatedAmount !== null && plan ? JSON.stringify(plan) : null
  const reportedDeposit = covered ? 'covered' : voucherDeposit
  useEffect(() => {
    onCalculatedTotalChange?.(
      calculatedAmount !== null && calculatedCurrency
        ? {
            amount: calculatedAmount,
            currency: calculatedCurrency,
            chargePlan: chargePlanKey ? (JSON.parse(chargePlanKey) as ChargePlan) : null,
            ...(reportedDeposit ? { voucherDeposit: reportedDeposit } : {}),
          }
        : null,
    )
  }, [calculatedAmount, calculatedCurrency, chargePlanKey, reportedDeposit, onCalculatedTotalChange])

  // Mobile drawer open state — collapsed by default so the customer
  // sees just the grand total + a tap target. Resetting it to false on
  // step change would be friendlier, but step transitions don't
  // re-mount this component (it lives in App.tsx around the step
  // switch), so we leave the drawer state alone and trust the customer
  // to dismiss it.
  const [mobileOpen, setMobileOpen] = useState(false)
  const mobileBarRef = useRef<HTMLDivElement>(null)
  const mobileToggleRef = useRef<HTMLButtonElement>(null)
  // Height of the collapsed bar (its toggle row, which keeps the same height
  // open or closed), so the spacer below the step reserves exactly what the
  // fixed bar covers (it grows with the sub-lines). Measured on mount and on
  // every resize, whether or not the drawer is open.
  const [barHeight, setBarHeight] = useState(80)
  useEffect(() => {
    const toggle = mobileToggleRef.current
    if (!toggle || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      const h = Math.ceil(toggle.getBoundingClientRect().height)
      if (h > 0) setBarHeight(h)
    })
    observer.observe(toggle)
    return () => observer.disconnect()
  }, [])

  // Lock body scroll while the mobile drawer is open so the underlying
  // step doesn't scroll behind the modal — same convention the Dialog
  // primitive uses for the booking-form modal.
  // landr-v94dz: hiding the page scrollbar widens the viewport wherever
  // scrollbars take up space (desktop browsers, e.g. the WordPress iframe
  // embed below md), which slid the right-aligned pill sideways by the
  // scrollbar width. Pad the body and the fixed bar by that width while
  // locked so neither the page nor the toggle moves.
  useEffect(() => {
    if (!mobileOpen) return
    // landr-tkgx8.3: embedded, the bar is in normal flow (not an overlay)
    // and the auto-height document never scrolls — nothing to lock.
    if (document.documentElement.hasAttribute(EMBEDDED_ATTR)) return
    const { body, documentElement } = document
    const bar = mobileBarRef.current
    // 0 on phones / overlay scrollbars. clientWidth is 0 without layout
    // (jsdom) — treat that as "no scrollbar".
    const gap =
      documentElement.clientWidth > 0
        ? window.innerWidth - documentElement.clientWidth
        : 0
    const prev = {
      overflow: body.style.overflow,
      bodyPadding: body.style.paddingRight,
      barPadding: bar?.style.paddingRight ?? '',
    }
    if (gap > 0) {
      const bodyPadding =
        parseFloat(window.getComputedStyle(body).paddingRight) || 0
      body.style.paddingRight = `${bodyPadding + gap}px`
      if (bar) bar.style.paddingRight = `${gap}px`
    }
    body.style.overflow = 'hidden'
    return () => {
      body.style.overflow = prev.overflow
      body.style.paddingRight = prev.bodyPadding
      if (bar) bar.style.paddingRight = prev.barPadding
    }
  }, [mobileOpen])

  // landr-kat8: the collapsed mobile bar shows the AMOUNT DUE (operator
  // only, after savings — what the customer pays now at checkout). The
  // hotel charge is surfaced as a separate "+ €X at hotel" sub-line so the
  // customer sees it exists without conflating it into the checkout
  // number. landr-nva1a.4: falls back to operator_total on an older API
  // deploy that doesn't return amount_due yet.
  // Smart deposit: with a pay-now / rest plan the bar names what is paid now
  // (the plan's amount), never the whole total next to a pay-now figure.
  // With a voucher the headline is what is left to pay (or the plan's pay-now
  // amount), never the full price.
  const voucherToPay = voucherCredit
    ? formatMoney(voucherCredit.amount_to_pay, voucherCredit.currency, locale)
    : null
  const mobileAmountLabel = chargeLines
    ? chargeLines.nowLabel
    : tr(voucherCredit ? 'voucherToPayLabel' : 'amountDueLabel', locale)
  const bookingTotalLabel = chargeLines
    ? chargeLines.nowAmount
    : voucherToPay !== null
    ? voucherToPay
    : visible.data
    ? formatMoney(
        visible.data.amount_due ?? visible.data.operator_total,
        visible.data.currency,
        locale,
      )
    : '—'
  const atHotelLabel =
    visible.data && Number(visible.data.hotel_total) > 0
      ? formatMoney(visible.data.hotel_total, visible.data.currency, locale)
      : null
  // landr-hzovu.5: performer-paid money gets its own suffix per payee
  // ("+ €25.00 to your Tandem pilot"), never "at hotel".
  const performerSuffixes = visible.data
    ? groupPerformerLines(
        visible.data.line_items.filter((li) => li.paid_to === 'performer'),
      )
        .filter((g) => Number(g.total) > 0)
        .map((g) => ({
          key: g.payeeLabel ?? '',
          text: `+ ${formatMoney(g.total, visible.data!.currency, locale)} ${payeeText('paidToPayeeSuffix', g.payeeLabel, locale)}`,
        }))
    : []
  const hasHotelRoom = accommodationRooms.some((r) => r.quantity > 0)

  return (
    <>
      {/* Desktop: sticky right rail. Visible from md upward. */}
      <aside
        data-testid="price-sidebar-desktop"
        className="hidden md:block w-80 shrink-0"
      >
        {/* landr-3mo4: the rail is a level-2 elevated card on the tinted page,
            so it reads as a distinct panel rather than blending into the
            canvas. */}
        <div className="sticky top-6 flex flex-col gap-4">
        <div className="rounded-xl border bg-surface-card p-4 shadow-elev-2">
          <div className="mb-1 flex items-center justify-between">
            <h3 className="text-base font-semibold">{tr('bookingOverviewTitle', locale)}</h3>
            {visible.isStale ? (
              <button
                type="button"
                onClick={visible.refresh}
                title={tr('updatePriceTitle', locale)}
                data-testid="price-sidebar-refresh"
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
          {namesLine ? (
            <p
              className="mb-3 text-xs text-muted-foreground"
              data-testid="price-sidebar-names"
            >
              {namesLine}
            </p>
          ) : (
            <div className="mb-3" />
          )}
          <BookingOverviewBody
            product={product}
            {...visible}
            selectedDays={selectedDays}
            members={members}
            companionDays={companionDays}
            accommodationCheckinOffsetDays={product.accommodation_checkin_offset_days}
            hasHotelRoom={hasHotelRoom}
            voucherRejected={voucherStatus === 'not_applicable'}
            voucherCredit={voucherCredit}
            payDirectly={ways ? paysDirectly(waysAsMethods(ways.ways)) : payDirectly}
            noWayNow={ways?.ways.length === 0}
            operatorName={operatorName}
            paymentTermsNote={paymentTermsNote}
            chargeLines={chargeLines}
            // The open mobile drawer carries the live alert instead.
            announceError={!mobileOpen}
          />
        </div>
        {/* "Also available" panel of the date step portals in here. The extra
            top margin (on top of the rail's gap) keeps it clear of the total,
            so it never reads as part of the price (landr-p2du5). */}
        <div className="mt-4 flex flex-col gap-4">
          <div id={CROSS_SELL_HINTS_SLOT_ID} data-testid="cross-sell-hints-desktop-slot" className="empty:hidden" />
          {/* landr-d9qs8: the way back after an alternative switch sits where
              the tapped row was, above the new product's own alternatives. */}
          <div id={ALTERNATIVE_BACK_SLOT_ID} data-testid="alternative-back-desktop-slot" className="empty:hidden" />
          <div id={ALTERNATIVES_SLOT_ID} data-testid="alternatives-desktop-slot" className="empty:hidden" />
        </div>
        </div>
      </aside>

      {/* Mobile: fixed bottom bar (collapsed) + slide-up drawer (expanded).
          landr-3mo4: the bar was the user's top contrast complaint. It now
          sits on a raised surface with the strongest elevation (it floats
          ABOVE the step content), a brand top-edge accent, and a clear
          two-tier total. The whole bar is a ≥44px tap target.
          landr-v94dz: the toggle stays exactly where the customer tapped it
          (it used to sit above the panel and jump up by the panel's
          height). The toggle is the FIRST child — control before revealed
          content, so Tab / a screen reader's next-item lands in the
          breakdown — and flex-col-reverse paints it at the bottom of the
          bottom-anchored container, so opening grows the bar upward above
          it.
          landr-tkgx8.3: embedded, the iframe is as tall as the widget, so
          `fixed bottom-0` means the bottom of the WHOLE widget — far below
          whatever part of the host page the customer is looking at. There
          the bar sits in normal flow under the step instead, and opens
          downward (flex-col: toggle stays put, breakdown below it). */}
      <div
        ref={mobileBarRef}
        data-testid="price-sidebar-mobile"
        className={cn(
          'md:hidden fixed inset-x-0 bottom-0 z-40 flex flex-col-reverse overflow-hidden shadow-elev-3',
          'embedded:static embedded:flex-col embedded:rounded-xl',
          // Open: the container itself takes the tint so the freshly grown
          // area never flashes the bar colour while the panel fades in.
          mobileOpen
            ? 'rounded-t-2xl border-t-2 border-t-primary bg-surface-tint'
            : 'border-t border-t-primary/20 bg-surface-raised',
        )}
      >
        <button
          ref={mobileToggleRef}
          type="button"
          data-testid="price-sidebar-mobile-toggle"
          className="tap-44 relative z-10 flex w-full items-center justify-between gap-3 bg-surface-raised px-4 py-3 text-left transition-colors hover:bg-surface-well focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          onClick={() => setMobileOpen((open) => !open)}
          aria-expanded={mobileOpen}
          aria-controls="price-sidebar-mobile-panel"
        >
          <span className="flex min-w-0 flex-col">
            <span className="text-xs font-medium text-muted-foreground">
              {mobileAmountLabel}
            </span>
            <span
              className="text-lg font-semibold tabular-nums text-foreground"
              aria-live="polite"
              aria-atomic="true"
            >
              {bookingTotalLabel}
            </span>
            {voucherCredit && chargeLines ? (
              <span
                className="text-sm font-semibold tabular-nums text-foreground"
                data-testid="price-sidebar-mobile-to-pay"
              >
                {tr('voucherToPayLabel', locale)} {voucherToPay}
              </span>
            ) : voucherCredit ? (
              <span
                className="text-xs text-muted-foreground"
                data-testid="price-sidebar-mobile-voucher"
              >
                {tr('voucherRowLabel', locale)} −
                {formatMoney(voucherCredit.amount_applied, voucherCredit.currency, locale)}
              </span>
            ) : null}
            {atHotelLabel ? (
              <span
                className="text-xs text-muted-foreground"
                data-testid="price-sidebar-mobile-athotel"
              >
                + {atHotelLabel} {tr('atHotelSuffix', locale)}
              </span>
            ) : null}
            {performerSuffixes.map((sfx) => (
              <span
                key={sfx.key}
                className="text-xs text-muted-foreground"
                data-testid="price-sidebar-mobile-performer"
              >
                {sfx.text}
              </span>
            ))}
          </span>
          {/* landr-v94dz: solid brand pill + chevron so the affordance is
              unmistakable. Both labels share one grid cell and the inactive
              one is only hidden (visibility, not display), so the pill keeps
              the width of the longer label and never shifts on toggle. */}
          <span
            data-testid="price-sidebar-mobile-pill"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground shadow-elev-2"
          >
            <span className="grid justify-items-center">
              <span
                className={cn(
                  'col-start-1 row-start-1',
                  mobileOpen && 'invisible',
                )}
                aria-hidden={mobileOpen || undefined}
              >
                {tr('tapToExpand', locale)}
              </span>
              <span
                className={cn(
                  'col-start-1 row-start-1',
                  !mobileOpen && 'invisible',
                )}
                aria-hidden={!mobileOpen || undefined}
              >
                {tr('tapToCollapse', locale)}
              </span>
            </span>
            <ChevronUp
              aria-hidden
              data-testid="price-sidebar-mobile-chevron"
              className={cn(
                'size-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none',
                mobileOpen && 'rotate-180',
              )}
            />
          </span>
        </button>
        {mobileOpen ? (
          // landr-v94dz: brand-tinted opaque surface (bg-surface-tint) so the
          // breakdown reads as its own layer, not more page. Slides up from
          // behind the bar (the toggle is relative + z-10 with its own
          // background, so the entering panel passes underneath it). Muted
          // text is darkened here only — the default grey falls below AA on
          // the tint.
          <div
            id="price-sidebar-mobile-panel"
            data-testid="price-sidebar-mobile-panel"
            // landr-tkgx8.3: vh inside an auto-height iframe is the whole
            // widget's height (and grows with the drawer) — cap in px there.
            className="[--muted-foreground:var(--surface-tint-muted-foreground)] max-h-[60dvh] embedded:max-h-[480px] overflow-y-auto overscroll-contain border-b border-b-primary/15 bg-surface-tint px-4 py-4 animate-in fade-in-0 slide-in-from-bottom-4 duration-200 motion-reduce:animate-none"
          >
            <BookingOverviewBody
              product={product}
            {...visible}
            selectedDays={selectedDays}
            members={members}
            companionDays={companionDays}
            accommodationCheckinOffsetDays={product.accommodation_checkin_offset_days}
            hasHotelRoom={hasHotelRoom}
            voucherRejected={voucherStatus === 'not_applicable'}
            voucherCredit={voucherCredit}
            payDirectly={ways ? paysDirectly(waysAsMethods(ways.ways)) : payDirectly}
            noWayNow={ways?.ways.length === 0}
            operatorName={operatorName}
            paymentTermsNote={paymentTermsNote}
            chargeLines={chargeLines}
          />
          </div>
        ) : null}
      </div>
      {/* Spacer so the mobile fixed bar never covers the last bit of
          step content; its height is the measured collapsed bar (barHeight). */}
      <div
        aria-hidden
        className="md:hidden embedded:hidden"
        style={{ height: barHeight }}
      />
    </>
  )
}
