import type { AvailabilitySlot } from '@/api/types'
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
