import type { AvailabilitySlot } from '@/api/types'
import type { ExtraLine } from '@/components/booking/crossSell'
import { toHHMM } from '@/components/booking/slotKey'
import { pickLocalized } from '@/lib/locale'
import { fmt, tr } from '@/lib/strings'

/**
 * A departure with a minimum number of guests, and its boarding time. All
 * slot fields are optional: without them nothing here says anything.
 */
export function minimumHint(slot: AvailabilitySlot, locale?: string): string | null {
  const min = slot.min_participants
  if (!min || min < 2) return null
  const from = fmt(tr('minimumFromTemplate', locale), { n: min })
  const booked = slot.booked ?? 0
  if (booked <= 0 || booked >= min) return from
  return `${from} · ${fmt(tr('minimumMoreTemplate', locale), { n: min - booked })}`
}

/** "5:45", as the guest's mails, page and ticket write it. */
export function clock(hhmm: string): string {
  return hhmm.replace(/^0(?=\d)/, '')
}

/** The start is only known roughly: the exact time follows on the day. */
export function startIsProvisional(slot: AvailabilitySlot): boolean {
  return slot.start_time_follows === true && !slot.final_start_time && !!slot.start_time
}

/** The start of a slot as the guest reads it: "06:00", "around 20:00" while the
 *  exact time follows, then that time. null = a slot without a start time. */
export function startLabel(slot: AvailabilitySlot, locale?: string): string | null {
  const start = toHHMM(slot.start_time)
  if (!start || !slot.start_time_follows) return start
  return slot.final_start_time
    ? clock(slot.final_start_time)
    : fmt(tr('startAboutTemplate', locale), { time: clock(start) })
}

/** The small line at a start time: boarding once the exact start is set, and the
 *  minimum. */
export function slotNote(slot: AvailabilitySlot, locale?: string): string | null {
  const boarding =
    slot.start_time_follows && slot.final_start_time && slot.boarding_time
      ? `${tr('boardingLabel', locale)} ${clock(slot.boarding_time)}`
      : null
  return [boarding, minimumHint(slot, locale)].filter(Boolean).join(' · ') || null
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
