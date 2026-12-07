/**
 * landr-4a5j: full date-window chips for a fixed_window product's card in
 * the expanded catalog — the same window data + Available/Full/seats-left
 * status as the "Dates" tab (FixedDateWindowPicker), just read-only (the
 * card itself is the click target; onSelect navigates to product detail).
 *
 * Fetches getFixedDateWindows(productId) itself so ExpandedCatalog's own
 * catalogue fetch stays a single unscoped listProducts call — this is a
 * bounded per-product fetch, gated by the caller on next_window_start/end
 * being present (i.e. only for products that actually have an upcoming
 * fixed-date window to show).
 */
import { useEffect, useState } from 'react'
import { getFixedDateWindows } from '@/api/client'
import type { FixedDateWindow, HotelOffering } from '@/api/types'
import { isDayBookable } from '@/components/booking/bookability'
import { formatWindowRangeLabel } from '@/components/booking/dateLabel'
import { browserLocale } from '@/lib/locale'
import { seatsLeftLabel, slotSeatsShortLabel, tr } from '@/lib/strings'
import { cn } from '@/lib/utils'

interface Props {
  productId: string
  slug: string
  /** Operator's expose_seats_to_customer flag — mirrors FixedDateWindowPicker. */
  exposeSeats?: boolean
  /**
   * landr-t869m.5: the product's hotel_offering, so a window can be gated on
   * BOTH activity_bookable and accommodation_bookable when it's 'mandatory'
   * — same isDayBookable() rule FixedDateWindowPicker uses. Undefined
   * (caller predates the field) behaves like 'none'/'optional'.
   */
  hotelOffering?: HotelOffering
  /**
   * landr-rmcsu.7: the group size when already known (e.g. restored from the
   * draft). A window with seats but fewer than this reads "Only n left (you
   * need N)" instead of an inviting "n seats left". Absent/1 → unchanged.
   */
  seatsNeeded?: number
}

export function FixedDateWindowChips({
  productId,
  slug,
  exposeSeats = true,
  hotelOffering,
  seatsNeeded,
}: Props) {
  const [windows, setWindows] = useState<FixedDateWindow[] | null>(null)
  const locale = browserLocale()

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const data = await getFixedDateWindows(productId)
        if (!cancelled) setWindows(data)
      } catch {
        // Informational chips on a catalogue card — a failed fetch just
        // means no chips render, the product card itself still works.
        if (!cancelled) setWindows([])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [productId])

  if (windows === null) {
    return (
      <div
        aria-hidden="true"
        data-testid={`product-date-chips-loading-${slug}`}
        className="flex flex-wrap gap-1.5 px-1"
      >
        <div className="h-6 w-36 animate-pulse rounded-full bg-muted" />
        <div className="h-6 w-36 animate-pulse rounded-full bg-muted" />
      </div>
    )
  }

  if (windows.length === 0) return null

  return (
    <div
      className="flex flex-wrap gap-1.5 px-1"
      data-testid={`product-date-chips-${slug}`}
    >
      {windows.map((dateWindow) => {
        const available = Math.max(0, dateWindow.capacity - dateWindow.capacity_reserved)
        const isFull = available === 0
        // landr-t869m.5: same lead-time rule as FixedDateWindowPicker — a
        // window that fails it is shown unavailable here too, never dropped,
        // so the customer sees the trip exists but can't be booked this late.
        const leadTimeBlocked = !isDayBookable(dateWindow, hotelOffering)
        const need = Math.max(1, seatsNeeded ?? 1)
        const isShort = !isFull && available < need
        const blocked = isFull || leadTimeBlocked || isShort
        return (
          <span
            key={dateWindow.id}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-raised px-2.5 py-1 text-xs"
          >
            <span className="font-medium tabular-nums">
              {formatWindowRangeLabel(dateWindow.start_date, dateWindow.end_date, locale)}
            </span>
            <span
              className={cn(
                'rounded-full px-1.5 py-0.5 text-[10px] font-semibold',
                blocked
                  ? 'bg-muted text-muted-foreground'
                  : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100',
              )}
            >
              {isFull
                ? tr('fullyBookedBadge', locale)
                : leadTimeBlocked
                  ? tr('tooLateToBook', locale)
                  : isShort
                    ? slotSeatsShortLabel(available, need, exposeSeats, locale)
                    : exposeSeats
                      ? seatsLeftLabel(available, locale)
                      : tr('availableBadge', locale)}
            </span>
          </span>
        )
      })}
    </div>
  )
}
