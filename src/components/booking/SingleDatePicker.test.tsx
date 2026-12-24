import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AvailabilitySlot, Product } from '@/api/types'
import { SingleDatePicker } from './SingleDatePicker'

const { mocks } = vi.hoisted(() => ({
  mocks: {
    getAvailability: vi.fn<
      (id: string, from: string, to: string) => Promise<AvailabilitySlot[]>
    >(),
  },
}))

vi.mock('@/api/client', () => ({
  getProductAlternatives: vi.fn().mockResolvedValue([]),
  getAvailability: mocks.getAvailability,
}))

function makeProduct(): Product {
  return {
    product_id: 'p-single',
    slug: 'equipment-rental',
    name: 'Equipment Rental',
    name_localized: null,
    short_description: null,
    short_description_localized: null,
    description: null,
    product_kind: 'service',
    service_time_shape: 'single_date',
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
  }
}

const isoOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`

function dayButton(date: Date): HTMLButtonElement {
  const buttons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('button[data-day]'),
  )
  const match = buttons.find((b) => {
    const raw = b.dataset.day
    if (!raw) return false
    const parsed = new Date(raw)
    return (
      parsed.getFullYear() === date.getFullYear() &&
      parsed.getMonth() === date.getMonth() &&
      parsed.getDate() === date.getDate()
    )
  })
  if (!match) {
    throw new Error(
      `No day button for ${isoOf(date)}; found ${buttons.length} buttons total`,
    )
  }
  return match
}

function makeAvailability(dates: Date[]): AvailabilitySlot[] {
  return dates.map((d) => ({
    availability_id: `slot-${isoOf(d)}`,
    date: isoOf(d),
    start_time: null,
    end_time: null,
    capacity: 5,
    capacity_reserved: 0,
    available_seats: 5,
    status: 'open',
  }))
}

describe('SingleDatePicker (landr-y9k)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Freeze "today" to a stable mid-month date so `tomorrow = today+1` and
    // `twoDaysOut = today+2` stay inside the same calendar month — the picker
    // only renders the current month by default, so without this the tests
    // fail with "No day button for <next-month-date>" whenever the system
    // clock advances past ~the 28th. Only Date is faked; setTimeout etc. stay
    // real so React's waitFor + animations behave normally.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-05-15T12:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders the calendar and the Continue button starts disabled', async () => {
    mocks.getAvailability.mockResolvedValue([])
    render(
      <SingleDatePicker
        product={makeProduct()}
        onBack={() => {}}
        onConfirm={() => {}}
      />,
    )
    await waitFor(() => {
      expect(mocks.getAvailability).toHaveBeenCalledTimes(1)
    })
    const cont = screen.getByRole('button', { name: 'Continue' })
    expect(cont).toBeDisabled()
  })

  it('names the product in the guest language, not the base language (landr-752vu)', async () => {
    const lang = vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('de-DE')
    mocks.getAvailability.mockResolvedValue([])
    render(
      <SingleDatePicker
        product={{ ...makeProduct(), name: 'Tour en canoa', name_localized: { de: 'Kanutour' } }}
        onBack={() => {}}
        onConfirm={() => {}}
      />,
    )
    expect(await screen.findByText(/Kanutour/)).toBeInTheDocument()
    expect(screen.queryByText(/Tour en canoa/)).toBeNull()
    lang.mockRestore()
  })

  it('clicking a day with availability enables Continue and onConfirm commits a one-day selected_days array', async () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    mocks.getAvailability.mockResolvedValue(makeAvailability([tomorrow]))
    const onConfirm = vi.fn()
    render(
      <SingleDatePicker
        product={makeProduct()}
        onBack={() => {}}
        onConfirm={onConfirm}
      />,
    )
    await waitFor(() => expect(mocks.getAvailability).toHaveBeenCalled())
    // Wait for the calendar buttons to render after slots load.
    await waitFor(() => dayButton(tomorrow))
    fireEvent.click(dayButton(tomorrow))
    const cont = screen.getByRole('button', { name: 'Continue' })
    expect(cont).not.toBeDisabled()
    fireEvent.click(cont)
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onConfirm).toHaveBeenCalledWith([isoOf(tomorrow)])
  })

  it('days without availability are disabled', async () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    const twoDaysOut = new Date()
    twoDaysOut.setDate(twoDaysOut.getDate() + 2)
    // Only `tomorrow` has availability — twoDaysOut should render disabled.
    mocks.getAvailability.mockResolvedValue(makeAvailability([tomorrow]))
    render(
      <SingleDatePicker
        product={makeProduct()}
        onBack={() => {}}
        onConfirm={() => {}}
      />,
    )
    await waitFor(() => expect(mocks.getAvailability).toHaveBeenCalled())
    await waitFor(() => dayButton(tomorrow))
    expect(dayButton(tomorrow)).not.toBeDisabled()
    expect(dayButton(twoDaysOut)).toBeDisabled()
  })

  it('a day with activity_bookable=false is disabled even with seats free (landr-t869m.2)', async () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    mocks.getAvailability.mockResolvedValue([
      { ...makeAvailability([tomorrow])[0]!, activity_bookable: false },
    ])
    render(
      <SingleDatePicker
        product={makeProduct()}
        onBack={() => {}}
        onConfirm={() => {}}
      />,
    )
    await waitFor(() => expect(mocks.getAvailability).toHaveBeenCalled())
    await waitFor(() => dayButton(tomorrow))
    expect(dayButton(tomorrow)).toBeDisabled()
  })

  it('renders an error state if the availability fetch fails', async () => {
    mocks.getAvailability.mockRejectedValue(new Error('boom'))
    render(
      <SingleDatePicker
        product={makeProduct()}
        onBack={() => {}}
        onConfirm={() => {}}
      />,
    )
    await waitFor(() =>
      expect(screen.getByText(/couldn't load availability/i)).toBeInTheDocument(),
    )
  })
})

describe('SingleDatePicker — next action + zen (landr-80ubl.2)', () => {
  it('moves the one active NextAction from the calendar to Continue once a date is picked', async () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    mocks.getAvailability.mockResolvedValue(makeAvailability([tomorrow]))
    render(
      <SingleDatePicker
        product={makeProduct()}
        onBack={() => {}}
        onConfirm={() => {}}
      />,
    )
    await waitFor(() => expect(mocks.getAvailability).toHaveBeenCalled())
    await waitFor(() => dayButton(tomorrow))
    expect(
      document.querySelectorAll('[data-next-action="active"]'),
    ).toHaveLength(1)
    expect(screen.getByTestId('next-action-cue')).toHaveTextContent(
      'Next: choose a date',
    )
    fireEvent.click(dayButton(tomorrow))
    expect(
      document.querySelectorAll('[data-next-action="active"]'),
    ).toHaveLength(1)
    expect(screen.getByTestId('next-action-cue')).toHaveTextContent('Next: continue')
  })
})

// landr-k9pji.1 — a booking_mode='on_request' product's days come back from
// the API as SYNTHESISED rows: availability_id === null, no times. The
// picker never reads the id, so such a day must render enabled and commit
// exactly like a real whole-day row.
describe('SingleDatePicker with synthesised on-request days (landr-k9pji.1)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-05-15T12:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('enables a null-id day and commits it as selected_days', async () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    mocks.getAvailability.mockResolvedValue(
      makeAvailability([tomorrow]).map((s) => ({ ...s, availability_id: null })),
    )
    const onConfirm = vi.fn()
    render(
      <SingleDatePicker
        product={makeProduct()}
        onBack={() => {}}
        onConfirm={onConfirm}
      />,
    )
    await waitFor(() => dayButton(tomorrow))
    expect(dayButton(tomorrow)).not.toBeDisabled()
    fireEvent.click(dayButton(tomorrow))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(onConfirm).toHaveBeenCalledWith([isoOf(tomorrow)])
  })
})

describe('SingleDatePicker — group size (landr-rmcsu.5)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-05-15T12:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const at = (n: number) => new Date(2026, 4, n)
  const seats = (d: Date, available: number): AvailabilitySlot => ({
    ...makeAvailability([d])[0]!,
    available_seats: available,
  })

  it('marks a day short for the group and unmarks it when the group shrinks', async () => {
    mocks.getAvailability.mockResolvedValue([seats(at(18), 2), seats(at(19), 5)])
    const onPartySizeChange = vi.fn()
    render(
      <SingleDatePicker
        product={makeProduct()}
        onConfirm={() => {}}
        seatsNeeded={3}
        showPartySizeStepper
        onPartySizeChange={onPartySizeChange}
      />,
    )
    await waitFor(() => expect(dayButton(at(18))).toHaveAttribute('data-short', 'true'))
    expect(dayButton(at(18))).toBeDisabled()
    expect(dayButton(at(18))).toHaveAttribute('title', '2 seats left')
    expect(screen.getByTestId('seat-fit-count')).toHaveTextContent('1 date fits 3 people')
    fireEvent.click(screen.getByRole('button', { name: 'One person fewer' }))
    expect(onPartySizeChange).toHaveBeenLastCalledWith(2)
    expect(dayButton(at(18))).not.toBeDisabled()
    expect(dayButton(at(18))).not.toHaveAttribute('data-short')
  })

  it('a restored pick that no longer fits the group blocks Continue with the reason', async () => {
    mocks.getAvailability.mockResolvedValue([seats(at(18), 1)])
    render(
      <SingleDatePicker
        product={makeProduct()}
        onConfirm={() => {}}
        initialSelectedDays={[isoOf(at(18))]}
        seatsNeeded={2}
      />,
    )
    await waitFor(() =>
      expect(screen.getByText(/Only 1 seat left on .* — you need 2\./)).toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
  })
})
