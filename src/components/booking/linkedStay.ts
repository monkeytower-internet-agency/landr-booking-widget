/**
 * landr-08ckd: pure logic behind the stay picker's "Free on your dates"
 * suggestions — stays of LINKED accounts (other Landr accounts of the same
 * hosts). Every date is an ISO `YYYY-MM-DD` string in the operator's calendar.
 */
import type { LinkedAlternative } from '@/api/types'
import { checkStayRange, nightsBetween } from '@/components/booking/accommodationCalc'
import type { StayNights, StayRange } from '@/components/booking/stayRange'

/**
 * Nights not free on this stay but free on at least one linked stay: the
 * calendar keeps them clickable and marks them with the rescue dot.
 */
export function linkedFreeNights(
  alternatives: readonly LinkedAlternative[] | null,
  nights: StayNights,
  todayIso: string,
): Set<string> {
  const out = new Set<string>()
  if (!alternatives) return out
  for (const alt of alternatives) {
    for (const d of alt.free_nights) {
      if (d >= todayIso && !nights.free.has(d)) out.add(d)
    }
  }
  return out
}

/** Can this linked stay take the whole range (every night free, its own min / max nights)? */
export function linkedStayFits(alt: LinkedAlternative, range: StayRange, todayIso: string): boolean {
  if (range.checkIn === null || range.checkOut === null) return false
  const nights = nightsBetween(range.checkIn, range.checkOut)
  const free = new Set(alt.free_nights)
  return (
    checkStayRange({
      check_in: range.checkIn,
      check_out: range.checkOut,
      min_nights: alt.min_nights || 1,
      max_nights: alt.max_nights ?? null,
      guests: 1,
      capacity: null,
      today: todayIso,
      unavailable: nights.filter((d) => !free.has(d)),
    }).length === 0
  )
}

/**
 * The linked stays to offer for a complete range, in the API's order: every
 * first-tier stay that fits; the fallback tier only when none of the first
 * tier fits.
 */
export function linkedChoicesForRange(
  alternatives: readonly LinkedAlternative[] | null,
  range: StayRange,
  todayIso: string,
): LinkedAlternative[] {
  if (!alternatives || range.checkIn === null || range.checkOut === null) return []
  const fitting = alternatives.filter((a) => linkedStayFits(a, range, todayIso))
  const first = fitting.filter((a) => !a.fallback)
  return first.length > 0 ? first : fitting.filter((a) => a.fallback)
}

/** URL params of the guest's widget that travel to the linked account's widget. */
const CARRIED_PARAMS = ['lang', 'theme', 'variant'] as const

/**
 * The linked account's own widget, opened on its stay picker with the range
 * chosen: `?w=<token>&product=<slug>&start=dates&date=<check-in>&checkout=<check-out>`.
 * The party size travels only as a count (`guests`), never names.
 */
export function linkedStayUrl(args: {
  alternative: LinkedAlternative
  range: { checkIn: string; checkOut: string }
  party?: number
  /** The current location; only its origin and the carried params are used. */
  current: { origin: string; search: string }
}): string {
  const { alternative, range, party, current } = args
  const from = new URLSearchParams(current.search)
  const next = new URLSearchParams({
    w: alternative.widget_token,
    product: alternative.slug,
    start: 'dates',
    date: range.checkIn,
    checkout: range.checkOut,
  })
  if (party && party > 1) next.set('guests', String(party))
  for (const key of CARRIED_PARAMS) {
    const v = from.get(key)
    if (v) next.set(key, v)
  }
  // Always the booking route: an invite (`/i/<token>`) or reply path must not travel.
  return `${current.origin}/?${next.toString()}`
}
