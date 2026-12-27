/**
 * Intl-based weekday-aware date labels for the BookingForm summary
 * (landr-iu3s). Kept in a sibling .ts file so React Fast Refresh
 * stays happy — the widget deploy pipeline blocks
 * `react-refresh/only-export-components` (see expandWindowDays.ts +
 * accommodationCalc.ts for the same pattern).
 *
 * Output format: 'Sat 23 Nov' — weekday short + day numeric + month
 * short. Cache the formatter per locale so multi-day ranges don't
 * pay the Intl construction cost on every label.
 */

const formatterCache = new Map<string, Intl.DateTimeFormat>()

function getFormatter(locale: string | undefined): Intl.DateTimeFormat {
  const key = locale ?? ''
  const cached = formatterCache.get(key)
  if (cached) return cached
  const fmt = new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    // Pin to UTC so ISO dates like '2026-11-23' render as the same
    // calendar day regardless of the viewer's local timezone offset.
    timeZone: 'UTC',
  })
  formatterCache.set(key, fmt)
  return fmt
}

const windowFormatterCache = new Map<string, Intl.DateTimeFormat>()

/**
 * Sibling cache for formatWindowDate's shape (day/month short/year, no
 * weekday). Deliberately does NOT pin timeZone: 'UTC' like getFormatter
 * above — formatWindowDate never did, and changing that now would shift
 * which calendar day a fixed-date window's chip shows for viewers west of
 * UTC, a behaviour change out of scope for landr-5aih0.9 (German UI only).
 */
function getWindowFormatter(locale: string | undefined): Intl.DateTimeFormat {
  const key = locale ?? ''
  const cached = windowFormatterCache.get(key)
  if (cached) return cached
  const fmt = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
  windowFormatterCache.set(key, fmt)
  return fmt
}

/**
 * Format a single ISO date (YYYY-MM-DD) as 'Sat 23 Nov'.
 * Returns an empty string when the input is empty or unparseable
 * so the caller can render a placeholder without throwing.
 */
export function formatDayLabel(iso: string, locale?: string): string {
  if (!iso) return ''
  const d = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return ''
  return getFormatter(locale).format(d)
}

/**
 * Format a calendar date (YYYY-MM-DD) with its year, e.g. '31 December 2029'.
 * Pinned to UTC so no viewer timezone shifts the day. Empty for no or
 * unparseable input.
 */
export function formatCalendarDate(iso: string | null | undefined, locale?: string): string {
  if (!iso) return ''
  const d = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d)
}

/**
 * Format a date range as 'Sat 23 Nov → Sun 30 Nov'. Uses an arrow
 * separator (U+2192) to match the dashboard's DayChips convention.
 * When the two dates collapse to the same ISO, returns just one
 * label.
 */
export function formatDayRange(
  firstIso: string,
  lastIso: string,
  locale?: string,
): string {
  const first = formatDayLabel(firstIso, locale)
  const last = formatDayLabel(lastIso, locale)
  if (!first) return last
  if (!last || firstIso === lastIso) return first
  return `${first} → ${last}`
}

/**
 * Format a single ISO date (YYYY-MM-DD) as 'Aug 4, 2027' (day/month
 * short/year — no weekday). Used by the fixed-date-window chip (the
 * "Dates" tab picker, and the expanded-catalog card that mirrors it) where
 * a full year matters because windows can span into next year.
 *
 * landr-5aih0.9: `locale` was previously always omitted (falling through to
 * `toLocaleDateString(undefined, …)`, the browser's raw OS/UI locale) —
 * that bypassed the widget's resolved customer_languages/whitelist locale
 * entirely, so a German-configured operator's fixed-date-window chips could
 * still render US-English month names. Threaded through like every other
 * formatDayLabel/formatDayRange caller now; still optional so an un-migrated
 * caller keeps its previous (raw browser locale) behaviour.
 */
export function formatWindowDate(iso: string, locale?: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  return getWindowFormatter(locale).format(d)
}

/**
 * Format a fixed-date window as a single-date or range label using
 * formatWindowDate, e.g. 'Aug 4, 2027 – Aug 10, 2027'.
 */
export function formatWindowRangeLabel(
  startDate: string,
  endDate: string,
  locale?: string,
): string {
  if (startDate === endDate) return formatWindowDate(startDate, locale)
  return `${formatWindowDate(startDate, locale)} – ${formatWindowDate(endDate, locale)}`
}
