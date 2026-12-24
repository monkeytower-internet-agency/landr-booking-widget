import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getAvailability } from '@/api/client'
import type { AvailabilitySlot, Product } from '@/api/types'
import { Calendar } from '@/components/ui/calendar'
import { CalendarDayHintContext, CalendarPartyContext } from '@/components/ui/calendarDayHints'
import { forceReasonsFor } from '@/components/booking/bookability'
import {
  availableDaysForLabel,
  seatsLeftLabel,
  seatsShortMessage,
  singleDateGate,
  tr,
  type ForceReason,
} from '@/lib/strings'
import { maxPartySize, seatFit, shortDays, windowRangeLabel } from '@/lib/seatHold'
import { formatDayLabel } from '@/components/booking/dateLabel'
import {
  PartySizeStepper,
  SeatFitNotice,
  ShortDayLegend,
} from '@/components/booking/PartySize'
import { browserLocale, pickLocalized } from '@/lib/locale'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { StepBackButton } from '@/components/booking/StepBackButton'
import { dateFromIso, formatDisplayDate, isoDate } from '@/components/booking/dateUtils'
import {
  availabilityWindow,
  startOfToday,
  useNothingBeforeNotice,
  useStartMonth,
} from '@/components/booking/calendarStart'
import { confirmOverride } from '@/lib/confirmOverride'
import { useStaffMode } from '@/lib/staffMode'
import { OperatorOverrideBadge } from '@/components/booking/OperatorOverrideBadge'
import { NextAction } from '@/components/booking/NextAction'
import { ContinueAction } from '@/components/booking/ContinueAction'
import { useReportLoaded } from '@/lib/bootSplash'
import {
  AlternativesSection,
  type AlternativeSelectHandler,
} from '@/components/booking/AlternativesPanel'
import { AltOnlyLegend, AltOnlyNotice } from '@/components/booking/AltOnlyParts'
import {
  monthHasAltOnly,
  notOfferedDatesFor,
  useAltOnly,
  useDateStepAlternatives,
} from '@/components/booking/altOnlyDays'

interface Props {
  product: Product
  /** landr-f987a.4: invite token — a live seat hold counts as available. */
  inviteToken?: string
  /** Absent → no Back affordance (landr-6eita.1: start=dates entry). */
  onBack?: () => void
  /**
   * Commits the picked date as a one-element selected_days array, matching
   * the BookingForm contract used by the days-range and fixed-window paths.
   * landr-aoak.2: in staff mode `forcedDays` carries the picked date when it
   * was force-booked past zero availability (empty otherwise).
   * landr-t869m.5: `forcedReasons` names WHICH gate(s) that override
   * bypassed (capacity and/or lead time) — empty/undefined when `forcedDays`
   * is empty/undefined.
   */
  onConfirm: (
    selectedDays: string[],
    forcedDays?: string[],
    forcedReasons?: ForceReason[],
  ) => void
  /**
   * Called when the user selects a date so App.tsx can feed the live
   * selection into PriceSidebar before Continue is pressed (landr-w7pi).
   */
  onLiveDaysChange?: (isoDays: string[]) => void
  /**
   * landr (breadcrumb): previously-committed ISO day (single-element array),
   * restored when the customer navigates BACK so the prior pick is pre-selected
   * instead of empty. Empty/undefined on the first visit.
   */
  initialSelectedDays?: string[]
  /**
   * landr-tkgx8.1: called once the initial fetch settles (data or error), so
   * the boot splash can stay up until this step has something to show.
   */
  onLoaded?: () => void
  /**
   * landr-rmcsu.5: seats the group needs (known from the draft). Days with
   * fewer free seats are marked short and disabled for a customer.
   */
  seatsNeeded?: number
  /** landr-rmcsu.5: see MultiDayStep's prop of the same name. */
  showPartySizeStepper?: boolean
  onPartySizeChange?: (partySize: number) => void
  operatorToken?: string
  /**
   * landr-8ht3m.12: the operator's IANA timezone. "Today" (past-day disabling,
   * fetch window) is the operator's day, not the browser's. Absent -> browser.
   */
  operatorTimezone?: string | null
  /** How many months ahead guests may book (null / absent = unlimited). */
  bookingWindowMonths?: number | null
  contactEmail?: string | null
  /**
   * Tapping a row of the "Also available" panel. A wiring point: the product
   * switch hooks in here; without a handler a tap does nothing.
   */
  onSelectAlternative?: AlternativeSelectHandler
}

// Stable empty reference while availability loads (see MultiDayStep's
// EMPTY_SLOTS: an unstable [] in a memo input once looped renders).
const EMPTY_SLOTS: AvailabilitySlot[] = []

/**
 * Picker for service products with service_time_shape='single_date' (landr-y9k).
 *
 * Single click commits one date. No range concept. Past dates and dates with
 * zero availability are disabled. Reuses the same /availability endpoint the
 * MultiDayPicker uses — the only difference is one-click-only semantics.
 */
export function SingleDatePicker({
  product,
  onBack,
  onConfirm,
  onLiveDaysChange,
  initialSelectedDays,
  onLoaded,
  inviteToken,
  seatsNeeded,
  showPartySizeStepper = false,
  onPartySizeChange,
  operatorToken,
  operatorTimezone,
  bookingWindowMonths,
  contactEmail,
  onSelectAlternative,
}: Props) {
  const staff = useStaffMode()
  const locale = browserLocale()
  // landr-aoak.2: force-book is only offered when staff mode is active AND the
  // session carries the force_book power. Otherwise this is the normal picker.
  const canForce = staff.active && staff.powers.includes('force_book')
  const [slots, setSlots] = useState<AvailabilitySlot[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useReportLoaded(slots !== null || error !== null, onLoaded)
  // landr (breadcrumb): seed from the restored ISO day on back-nav re-entry.
  const [selected, setSelected] = useState<Date | null>(() =>
    initialSelectedDays && initialSelectedDays[0]
      ? dateFromIso(initialSelectedDays[0])
      : null,
  )

  const { fromIso, toIso, today } = useMemo(() => {
    const from = startOfToday(operatorTimezone)
    return { ...availabilityWindow(from, bookingWindowMonths), today: from }
  }, [operatorTimezone, bookingWindowMonths])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const data = await getAvailability(product.product_id, fromIso, toIso, inviteToken)
        if (!cancelled) setSlots(data)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [product.product_id, fromIso, toIso, inviteToken])

  // landr (breadcrumb): surface a restored selection in the live sidebar once
  // on mount, so the price preview reflects the prior pick immediately.
  useEffect(() => {
    if (selected) onLiveDaysChange?.([isoDate(selected)])
    // Fire once for the initial restored value only.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire once for the initial restored selection only
  }, [])

  // landr-t869m.2: gate on lead-time bookability too, folded into the same
  // availableSet a sold-out day already uses — see MultiDayPicker's
  // matching comment for why this transparently covers the staff
  // force-book path as well. isDayBookable also folds in
  // accommodation_bookable for a 'mandatory' hotel_offering — see its own
  // doc for why that combination is the widget's job, not the API's.
  // landr-rmcsu.5: group size — same contract as MultiDayStep.
  const partySizeMax = Math.max(maxPartySize(product.max_party_size), seatsNeeded ?? 1)
  const stepperShown = showPartySizeStepper && partySizeMax > 1
  const [partySize, setPartySize] = useState(() =>
    Math.min(Math.max(1, seatsNeeded ?? 1), partySizeMax),
  )
  const need = stepperShown ? partySize : Math.max(1, seatsNeeded ?? 1)
  const decreaseRef = useRef<HTMLButtonElement>(null)
  const changePartySize = (next: number) => {
    setPartySize(next)
    onPartySizeChange?.(next)
  }
  // "Available" = fits the whole group; fewer-but-some seats → short.
  const { fit: availableSet, short: shortSeats } = useMemo(
    () => seatFit(slots ?? EMPTY_SLOTS, product.hotel_offering, need),
    [slots, product.hotel_offering, need],
  )
  const shortDates = useMemo(
    () => Array.from(shortSeats.keys()).sort().map(dateFromIso),
    [shortSeats],
  )
  const dayHint = useCallback(
    (date: Date) => {
      const left = shortSeats.get(isoDate(date))
      return left === undefined
        ? undefined
        : { text: seatsLeftLabel(left, locale), seats: left }
    },
    [shortSeats, locale],
  )

  // landr-l38a4: open on the restored pick, else the first bookable day.
  const [month, setMonth] = useStartMonth(
    selected ? [isoDate(selected)] : [],
    availableSet,
    undefined,
    operatorTimezone,
  )
  const nothingBefore = useNothingBeforeNotice(availableSet, undefined, operatorTimezone)

  // A full / unscheduled day where another activity is free stays clickable
  // (dot + notice + alternatives panel). Customers only: staff force-book wins.
  const selectedIso = selected ? isoDate(selected) : null
  const alternatives = useDateStepAlternatives(
    product.product_id,
    month,
    selectedIso ? [selectedIso] : [],
    need,
    operatorTimezone,
  )
  const { days: altOnlyDays, dates: altOnlyDates } = useAltOnly({
    slots: canForce ? null : slots,
    fit: availableSet,
    short: shortSeats,
    alternatives,
    todayIso: isoDate(today),
  })
  // Not bookable for a customer, whether or not the alternatives have loaded
  // (they go null while a month or a new party size is fetched): the pick
  // must never turn Continue on for such a day.
  const selectedUnbookable =
    selectedIso !== null &&
    slots !== null &&
    !canForce &&
    !availableSet.has(selectedIso) &&
    !shortSeats.has(selectedIso)
  // A short day (seats left, fewer than the party) is rescued only once an
  // alternative is in; until then its own short gate holds Continue.
  const selectedShortAlt = selectedIso !== null && altOnlyDays.has(selectedIso) && shortSeats.has(selectedIso)
  const selectedAltOnly = selectedUnbookable || selectedShortAlt

  // landr-t869m.5: date → slot lookup so a force-booked pick can name WHICH
  // gate(s) it bypassed. landr-8ht3m.4: a date with no matching slot at all has
  // no availability on the schedule — it is OUTSIDE the schedule
  // ('off_schedule'), which the operator confirms once and the API records.
  const slotsByDate = useMemo(() => {
    return new Map((slots ?? []).map((slot) => [slot.date, slot]))
  }, [slots])
  const notOfferedDates = useMemo(
    () => notOfferedDatesFor(altOnlyDays, slotsByDate, shortSeats),
    [altOnlyDays, slotsByDate, shortSeats],
  )

  // landr-t869m.7: DERIVED from `selected`/`slots`/`availableSet`/`canForce`
  // rather than tracked as its own useState — that used to be the bug.
  // `selected` can be RESTORED from initialSelectedDays (Back nav) before
  // `slots` has loaded, and a separately-initialized-to-[] array was never
  // recomputed once availability loaded, so Back → Continue on a
  // force-booked date silently dropped the force flag AND its reasons, and
  // the staff submit 422'd (capacity, lead time, or a closed day). Deriving
  // it — matching MultiDayPicker's `forcedDays`/`forcedReasons` and
  // FixedDateWindowPicker's `selectedForceReasons`, both already useMemo —
  // makes it self-healing: it is always in sync with the CURRENT
  // availability the moment `slots` loads, for both a live pick and a
  // restored one, with no separate effect required. Gated on `slots !==
  // null` so it reads as "not yet known" (empty) rather than prematurely
  // flashing forced=true before the fetch resolves — the other two pickers
  // get this for free because their own loading state (`windows`/
  // `availability`) starts null/[] and their derived value naturally
  // resolves to "nothing selected yet" during that window.
  const selectedForceReasons: ForceReason[] = useMemo(() => {
    if (!selected || !canForce || slots === null) return []
    const iso = isoDate(selected)
    if (availableSet.has(iso)) return []
    const slot = slotsByDate.get(iso)
    // landr-rmcsu.5: a day short for the group is a capacity force too.
    return slot
      ? forceReasonsFor(slot.available_seats >= need, slot, product.hotel_offering)
      : // landr-8ht3m.4: no availability row at all → outside the schedule.
        (['off_schedule'] as ForceReason[])
  }, [selected, canForce, slots, availableSet, slotsByDate, product.hotel_offering, need])

  // landr-rmcsu.5: a restored pick (Back / Change dates) that no longer
  // takes the whole group blocks Continue with the reason. Staff may force.
  const selectedShort = useMemo(() => {
    if (!selected || canForce || slots === null) return null
    return shortDays(slots, [isoDate(selected)], need)[0] ?? null
  }, [selected, canForce, slots, need])

  // Stable handler so Calendar doesn't re-render on every parent render.
  // landr-aoak.2: in staff mode, picking a date with zero availability is the
  // operator-override path — confirm the intent (the actual forced flag +
  // reasons are read off the derived selectedForceReasons above once
  // `selected` changes, not set here). Normal customers can never reach this
  // (the day stays disabled when canForce is false).
  const handleSelect = useCallback((date: Date | undefined) => {
    const d = date ?? null
    if (d && canForce && !availableSet.has(isoDate(d))) {
      if (!confirmOverride()) {
        return
      }
      setSelected(d)
      onLiveDaysChange?.([isoDate(d)])
      return
    }
    setSelected(d)
    // An alt-only day is not bookable here: the price sidebar must not price it.
    onLiveDaysChange?.(d && availableSet.has(isoDate(d)) ? [isoDate(d)] : [])
  }, [availableSet, canForce, onLiveDaysChange])

  if (error) {
    return (
      <Card>
        <StepBackButton onBack={onBack} />
        <CardHeader>
          <CardTitle>{tr('couldNotLoadAvailability', locale)}</CardTitle>
          <CardDescription>{error}</CardDescription>
        </CardHeader>
      </Card>
    )
  }

  return (
    <Card>
      <StepBackButton onBack={onBack} />
      <CardHeader>
        <CardTitle>{tr('pickADate', locale)}</CardTitle>
        <CardDescription>{availableDaysForLabel(pickLocalized(product.name, product.name_localized, locale), locale)}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {stepperShown ? (
          <PartySizeStepper
            value={partySize}
            max={partySizeMax}
            onChange={changePartySize}
            decreaseRef={decreaseRef}
          />
        ) : null}
        {slots !== null ? (
          <SeatFitNotice
            need={need}
            fitCount={availableSet.size}
            rangeLabel={windowRangeLabel(fromIso, toIso, locale)}
            onFewer={stepperShown ? () => decreaseRef.current?.focus() : undefined}
            operatorToken={operatorToken}
            productSlug={product.slug}
            productName={pickLocalized(product.name, product.name_localized, locale)}
            contactEmail={contactEmail}
          />
        ) : null}
        {/* landr-80ubl.2: one-next-action rule — the calendar owns the ring
            until a date is picked, then ContinueAction (active by default)
            takes over. */}
        <NextAction active={selected === null} cue={tr('singleDatePickerCue', locale)}>
          {slots === null && !error ? (
            <p
              role="status"
              className="text-muted-foreground animate-pulse text-center text-sm"
              data-testid="availability-loading"
            >
              {tr('loadingAvailabilityEllipsis', locale)}
            </p>
          ) : null}
          <CalendarDayHintContext.Provider value={dayHint}>
          <CalendarPartyContext.Provider value={need}>
            <Calendar
              today={startOfToday(operatorTimezone)}
              mode="single"
              selected={selected ?? undefined}
              onSelect={handleSelect}
              // landr-aoak.2: in staff mode, zero-availability (sold-out / blocked)
              // days stay SELECTABLE so the operator can force-book them. Past dates
              // remain disabled for everyone. Normal customers keep today's exact
              // behaviour (both predicates apply).
              disabled={(date) =>
                date < today ||
                (!canForce &&
                  !availableSet.has(isoDate(date)) &&
                  !altOnlyDays.has(isoDate(date)))
              }
              month={month}
              onMonthChange={setMonth}
              modifiers={{ short: shortDates, altOnly: altOnlyDates, notOffered: notOfferedDates }}
            />
          </CalendarPartyContext.Provider>
          </CalendarDayHintContext.Provider>
          {shortSeats.size > 0 ? <ShortDayLegend /> : null}
          {monthHasAltOnly(altOnlyDays, month) ? <AltOnlyLegend /> : null}
          {nothingBefore ? (
            <p
              className="text-xs text-muted-foreground"
              data-testid="calendar-nothing-before"
            >
              {nothingBefore}
            </p>
          ) : null}
          {selected && selectedAltOnly ? (
            <AltOnlyNotice
              productName={pickLocalized(product.name, product.name_localized, locale)}
              iso={isoDate(selected)}
              offered={slotsByDate.has(isoDate(selected))}
              short={selectedShortAlt}
            />
          ) : selected ? (
            // landr-3mo4: selected date confirmed in a tinted (borderless) chip
            // so the choice reads as committed, not as muted helper text.
            <div className="flex flex-wrap items-center gap-2">
              <p
                className="inline-flex w-fit items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-sm font-medium text-foreground"
                data-testid="single-date-selected"
                data-date={isoDate(selected)}
              >
                {tr('selectedDateTemplate', locale).replace('{date}', formatDisplayDate(selected, locale))}
              </p>
              {selectedForceReasons.length > 0 ? <OperatorOverrideBadge /> : null}
            </div>
          ) : null}
        </NextAction>
        <AlternativesSection
          productId={product.product_id}
          party={need}
          selectedDays={selected ? [isoDate(selected)] : []}
          month={month}
          alternatives={alternatives}
          operatorTimezone={operatorTimezone}
          onSelectAlternative={onSelectAlternative}
        />
        <ContinueAction
          ready={selected !== null && selectedShort === null && !selectedAltOnly}
          reason={
            selectedAltOnly
              ? tr('altDayGate', locale)
              : selectedShort
              ? seatsShortMessage(
                  formatDayLabel(selectedShort.date, locale),
                  selectedShort.left,
                  selectedShort.need,
                  locale,
                )
              : singleDateGate(selected !== null, locale)
          }
          reasonId="single-date-picker-gate"
          onContinue={() => {
            if (selected) {
              const iso = isoDate(selected)
              // landr-aoak.2: pass forcedDays ONLY when the selection was
              // force-booked, so the normal path calls onConfirm([iso]) with
              // exactly one argument (byte-identical to before).
              if (selectedForceReasons.length > 0) {
                onConfirm([iso], [iso], selectedForceReasons)
              } else {
                onConfirm([iso])
              }
            }
          }}
          data-testid="single-date-picker-submit"
        />
      </CardContent>
    </Card>
  )
}
