/**
 * landr-08ckd: the stay picker's linked-account suggestions. A night taken
 * here but free on a linked account's stay stays clickable (rescue dot); a
 * range this stay cannot take shows the linked stays that can, first tier
 * before the fallback; a tap opens that account's widget with the range.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { AvailabilitySlot, LinkedAlternative, Product } from '@/api/types'
import { StayRangePicker } from './StayRangePicker'
import { startOfToday } from './calendarStart'
import { dateFromIso, isoDate } from './dateUtils'

vi.setConfig({ testTimeout: 30_000 })
const SLOW = { timeout: 8000 }
const OPERATOR_TZ = 'Atlantic/Canary'
const TODAY = isoDate(startOfToday(OPERATOR_TZ))

function addDays(iso: string, n: number): string {
  const d = dateFromIso(iso)
  d.setDate(d.getDate() + n)
  return isoDate(d)
}

const stay: Product = {
  product_id: 'p-rustico',
  slug: 'rustico',
  name: 'Rustico',
  name_localized: null,
  short_description: null,
  short_description_localized: null,
  description: null,
  product_kind: 'stay',
  service_time_shape: null,
  is_contiguous: false,
  duration_minutes: null,
  fixed_start_date: null,
  fixed_end_date: null,
  product_group_id: null,
  group_slug: null,
  group_name: null,
  sort_order: 0,
  sport_subcategory_codes: [],
  location_ids: [],
  needs_pickup: false,
  stay: {
    min_nights: 2,
    max_nights: null,
    cleaning_fee_cents: 0,
    check_in_time: '15:00',
    check_out_time: '11:00',
    sleeps: 4,
  },
}

/** Nights today+3 .. today+5 are taken here. */
function nights(): AvailabilitySlot[] {
  return Array.from({ length: 40 }, (_, i) => ({
    availability_id: null,
    date: addDays(TODAY, i),
    start_time: '15:00:00',
    end_time: '11:00:00',
    capacity: 1,
    capacity_reserved: 0,
    available_seats: i >= 3 && i <= 5 ? 0 : 1,
    status: 'open',
    activity_bookable: true,
  }))
}

function linked(id: string, free: number[], fallback = false): LinkedAlternative {
  return {
    product_id: id,
    slug: `${id}-slug`,
    name: id,
    product_kind: 'stay',
    capacity_per_unit: 4,
    min_nights: 2,
    max_nights: null,
    fallback,
    widget_token: `tok-${id}`,
    free_nights: free.map((i) => addDays(TODAY, i)),
    price_from: '200.00',
    currency: 'EUR',
  }
}

function dayButton(iso: string): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>(
    `button[data-day="${dateFromIso(iso).toLocaleDateString()}"]`,
  )
}

async function clickDay(iso: string) {
  for (let i = 0; i < 3; i += 1) {
    const btn = dayButton(iso)
    if (btn) {
      fireEvent.click(btn)
      return
    }
    fireEvent.click(screen.getByRole('button', { name: /next month/i }))
  }
  throw new Error(`no day button for ${iso}`)
}

function renderPicker(alts: LinkedAlternative[], onLeaveTo = vi.fn(), partySize = 1) {
  const load = vi.fn(() => Promise.resolve(alts))
  render(
    <StayRangePicker
      product={stay}
      operatorTimezone={OPERATOR_TZ}
      onConfirm={vi.fn()}
      loadAvailability={() => Promise.resolve(nights())}
      loadLinkedAlternatives={load}
      onLeaveTo={onLeaveTo}
      partySize={partySize}
    />,
  )
  return { load, onLeaveTo }
}

describe('StayRangePicker linked-account suggestions', () => {
  it('keeps a taken night disabled even when a linked stay is free (landr-smp08)', async () => {
    const { load } = renderPicker([linked('bouganville', [3, 4, 5])], vi.fn(), 2)
    await waitFor(() => expect(dayButton(addDays(TODAY, 3))).not.toBeNull(), SLOW)
    await waitFor(() => expect(load).toHaveBeenCalled(), SLOW)
    await waitFor(() => expect(dayButton(addDays(TODAY, 4))).toBeDisabled(), SLOW)
    expect(dayButton(addDays(TODAY, 4))?.dataset.altOnly).toBeUndefined()
    expect(screen.queryByTestId('linked-night-legend')).toBeNull()
    expect(load).toHaveBeenCalledWith('p-rustico', expect.any(String), expect.any(String), 2)
  })

  it('without linked stays a taken night stays disabled and no panel shows', async () => {
    renderPicker([])
    await waitFor(() => expect(dayButton(addDays(TODAY, 4))).not.toBeNull(), SLOW)
    expect(dayButton(addDays(TODAY, 4))).toBeDisabled()
    expect(screen.queryByTestId('linked-stay-panel')).toBeNull()
  })

  it('offers the first tier for a taken range and hides the fallback', async () => {
    renderPicker([linked('bouganville', [2, 3, 4, 5, 6]), linked('cortili', [2, 3, 4, 5, 6], true)])
    await waitFor(() => expect(dayButton(addDays(TODAY, 2))).not.toBeDisabled(), SLOW)
    await clickDay(addDays(TODAY, 2))
    await clickDay(addDays(TODAY, 7))
    expect(await screen.findByTestId('linked-stay-panel', undefined, SLOW)).toBeInTheDocument()
    expect(screen.getByTestId('linked-stay-bouganville')).toBeInTheDocument()
    expect(screen.queryByTestId('linked-stay-cortili')).toBeNull()
    expect(screen.getByTestId('stay-picker-submit')).toBeDisabled()
  })

  it('offers the fallback once the first tier is taken too, and leaves with the range', async () => {
    const onLeaveTo = vi.fn()
    renderPicker([linked('bouganville', [3]), linked('cortili', [2, 3, 4, 5, 6], true)], onLeaveTo)
    await waitFor(() => expect(dayButton(addDays(TODAY, 2))).not.toBeDisabled(), SLOW)
    await clickDay(addDays(TODAY, 2))
    await clickDay(addDays(TODAY, 7))
    fireEvent.click(await screen.findByTestId('linked-stay-cortili', undefined, SLOW))
    expect(screen.queryByTestId('linked-stay-bouganville')).toBeNull()
    expect(onLeaveTo).toHaveBeenCalledTimes(1)
    const url = new URL(onLeaveTo.mock.calls[0][0] as string)
    expect(url.searchParams.get('w')).toBe('tok-cortili')
    expect(url.searchParams.get('product')).toBe('cortili-slug')
    expect(url.searchParams.get('start')).toBe('dates')
    expect(url.searchParams.get('date')).toBe(addDays(TODAY, 2))
    expect(url.searchParams.get('checkout')).toBe(addDays(TODAY, 7))
  })

  it('a failing suggestions call leaves the picker as it was', async () => {
    render(
      <StayRangePicker
        product={stay}
        operatorTimezone={OPERATOR_TZ}
        onConfirm={vi.fn()}
        loadAvailability={() => Promise.resolve(nights())}
        loadLinkedAlternatives={() => Promise.reject(new Error('boom'))}
      />,
    )
    await waitFor(() => expect(dayButton(addDays(TODAY, 4))).not.toBeNull(), SLOW)
    expect(dayButton(addDays(TODAY, 4))).toBeDisabled()
  })
})
