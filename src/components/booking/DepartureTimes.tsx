import type { AvailabilitySlot } from '@/api/types'
import { formatDayLabel } from '@/components/booking/dateLabel'
import { toHHMM } from '@/components/booking/slotKey'
import { unmetMinimum } from '@/lib/departure'
import { browserLocale } from '@/lib/locale'
import { fmt, tr } from '@/lib/strings'

interface Props {
  slot: AvailabilitySlot
  /** Guests of this booking on the departure. */
  partySize: number
  tourName: string
  /** Head the block with the tour name. */
  named?: boolean
}

/** The calendar day before an ISO date. */
function dayBefore(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

/**
 * Boarding and start of the picked departure, plus the notice when it is
 * still under its minimum. Renders nothing when the API sends neither.
 */
export function DepartureTimes({ slot, partySize, tourName, named = false }: Props) {
  const locale = browserLocale()
  const start = toHHMM(slot.start_time)
  const boarding = toHHMM(slot.boarding_time)
  const minimum = unmetMinimum(slot, partySize)
  if (!boarding && minimum === null) return null
  return (
    <section
      data-testid="departure-times"
      className="rounded-lg border bg-surface-raised p-3 text-sm shadow-elev-1"
    >
      {named ? <h3 className="mb-1 font-semibold">{tourName}</h3> : null}
      {boarding ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt className="text-muted-foreground">{tr('boardingLabel', locale)}</dt>
          <dd className="font-semibold" data-testid="departure-boarding">
            {boarding}
            {/* Boarding later on the clock than the start = the evening before. */}
            {start && boarding > start ? ` (${formatDayLabel(dayBefore(slot.date), locale)})` : null}
          </dd>
          {start ? (
            <>
              <dt className="text-muted-foreground">{tr('boardingStartLabel', locale)}</dt>
              <dd data-testid="departure-start">{start}</dd>
            </>
          ) : null}
        </dl>
      ) : null}
      {minimum !== null ? (
        <p className={boarding ? 'mt-2' : undefined} data-testid="departure-minimum-notice">
          {fmt(tr('minimumNoticeTemplate', locale), { tour: tourName, n: minimum })}
        </p>
      ) : null}
    </section>
  )
}
