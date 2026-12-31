import type { AvailabilitySlot } from '@/api/types'
import { formatDayLabel } from '@/components/booking/dateLabel'
import { toHHMM } from '@/components/booking/slotKey'
import { clock, startIsProvisional, startLabel, unmetMinimum } from '@/lib/departure'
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
 * still under its minimum. Renders nothing when the API sends neither. A start
 * that follows on the day reads "around 20:00, the exact time follows ...".
 */
export function DepartureTimes({ slot, partySize, tourName, named = false }: Props) {
  const locale = browserLocale()
  const follows = slot.start_time_follows === true
  const provisional = startIsProvisional(slot)
  const start = toHHMM((follows ? slot.final_start_time : null) ?? slot.start_time)
  const boarding = provisional ? null : toHHMM(slot.boarding_time)
  const minimum = unmetMinimum(slot, partySize)
  const timed = !!boarding || (follows && !!start)
  if (!timed && minimum === null) return null
  const startText = provisional
    ? `${startLabel(slot, locale)}, ${tr('startFollows', locale)}`
    : startLabel(slot, locale)
  return (
    <section
      data-testid="departure-times"
      className="rounded-lg border bg-surface-raised p-3 text-sm shadow-elev-1"
    >
      {named ? <h3 className="mb-1 font-semibold">{tourName}</h3> : null}
      {timed ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          {boarding ? (
            <>
              <dt className="text-muted-foreground">{tr('boardingLabel', locale)}</dt>
              <dd className="font-semibold" data-testid="departure-boarding">
                {follows ? clock(boarding) : boarding}
                {/* Boarding later on the clock than the start = the evening before. */}
                {start && boarding > start
                  ? ` (${formatDayLabel(dayBefore(slot.date), locale)})`
                  : null}
              </dd>
            </>
          ) : null}
          {start ? (
            <>
              <dt className="text-muted-foreground">{tr('boardingStartLabel', locale)}</dt>
              <dd data-testid="departure-start">{startText}</dd>
            </>
          ) : null}
        </dl>
      ) : null}
      {minimum !== null ? (
        <p className={timed ? 'mt-2' : undefined} data-testid="departure-minimum-notice">
          {fmt(tr('minimumNoticeTemplate', locale), { tour: tourName, n: minimum })}
        </p>
      ) : null}
    </section>
  )
}
