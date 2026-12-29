import type { AvailabilitySlot } from '@/api/types'
import type { ExtraLine } from '@/components/booking/crossSell'
import { pickLocalized } from '@/lib/locale'
import { fmt, tr } from '@/lib/strings'

/**
 * A departure with a minimum number of guests, and its boarding time. All
 * three slot fields are optional: without them nothing here says anything.
 */
export function minimumHint(slot: AvailabilitySlot, locale?: string): string | null {
  const min = slot.min_participants
  if (!min || min < 2) return null
  const from = fmt(tr('minimumFromTemplate', locale), { n: min })
  const booked = slot.booked ?? 0
  if (booked <= 0 || booked >= min) return from
  return `${from} · ${fmt(tr('minimumMoreTemplate', locale), { n: min - booked })}`
}

/** The minimum, when the departure stays under it with this party; else null. */
export function unmetMinimum(slot: AvailabilitySlot, partySize: number): number | null {
  const min = slot.min_participants
  if (!min || min < 2) return null
  return (slot.booked ?? 0) + partySize < min ? min : null
}

/** One booked timed tour, as the review step and the success screen show it. */
export interface Departure {
  key: string
  slot: AvailabilitySlot
  /** Guests of this booking on it. */
  partySize: number
  tourName: string
  /** Head the block with the tour name: there is more than the one main tour. */
  named?: boolean
}

/**
 * The timed tours of one booking: the main line's picked slot, then every
 * added line with its own. Each line takes the whole party.
 */
export function departuresOf(
  main: { slot: AvailabilitySlot | null; name: string; localized?: Record<string, string> | null },
  extraLines: readonly ExtraLine[],
  partySize: number,
  locale: string,
): Departure[] {
  const extras = extraLines.flatMap((l) =>
    l.slot
      ? [
          {
            key: l.key,
            slot: l.slot,
            partySize,
            tourName: pickLocalized(l.product.name, l.product.name_localized, locale),
            named: true,
          },
        ]
      : [],
  )
  if (!main.slot) return extras
  const tourName = pickLocalized(main.name, main.localized, locale)
  return [
    { key: 'main', slot: main.slot, partySize, tourName, named: extras.length > 0 },
    ...extras,
  ]
}
