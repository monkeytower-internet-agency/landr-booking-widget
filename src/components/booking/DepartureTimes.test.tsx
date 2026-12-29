/**
 * Departures with a minimum number of guests and a boarding time: the time
 * step, the review step and the success screen. Without the three slot fields
 * all three render as before.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { getAvailability } from '@/api/client'
import type { AvailabilitySlot, Product, SubmitBookingResponse } from '@/api/types'
import { departuresOf, minimumHint, startLabel, unmetMinimum } from '@/lib/departure'
import { loadAllUiCatalogs } from '@/lib/strings'
import { useState } from 'react'
import { AvailabilityPicker } from './AvailabilityPicker'
import { BookingForm } from './BookingForm'
import { Confirmation } from './Confirmation'
import { DepartureTimes } from './DepartureTimes'
import type { BookerDetails } from './detailsTypes'
import type { ExtraLine } from './crossSell'

vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/client')>()),
  getAvailability: vi.fn(),
  getProductAlternatives: vi.fn().mockResolvedValue([]),
  getOffers: vi.fn().mockResolvedValue({ offers: [] }),
  listProducts: vi.fn().mockResolvedValue([]),
}))

const PRODUCT: Product = {
  product_id: 'p-tour',
  slug: 'river-tour',
  name: 'River tour',
  name_localized: null,
  short_description: null,
  short_description_localized: null,
  description: null,
  product_kind: 'service',
  service_time_shape: 'time_slot',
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
  daily_start_times: ['06:00'],
}

const PLAIN: AvailabilitySlot = {
  availability_id: 'a-1',
  date: '2026-05-16',
  start_time: '06:00:00',
  end_time: null,
  capacity: 10,
  capacity_reserved: 0,
  available_seats: 10,
  status: 'open',
}
const NULLS: AvailabilitySlot = {
  ...PLAIN,
  min_participants: null,
  booked: null,
  boarding_time: null,
}
const TIMED: AvailabilitySlot = {
  ...PLAIN,
  min_participants: 4,
  booked: 0,
  boarding_time: '05:45',
}

const BOOKER: BookerDetails = {
  first_name: 'Ada',
  last_name: 'Lovelace',
  email: 'ada@example.com',
  phone: '+34 600 000 000',
  billing: {
    address_line1: 'Calle Mayor 1', address_line2: '', postal_code: '28013',
    city: 'Madrid', region: '', country: 'ES', company: '', tax_id: '', name: '',
  },
}

const RESPONSE: SubmitBookingResponse = {
  booking_id: '00000000-0000-0000-0000-0000000000bb',
  semantic_state: 'pending',
} as SubmitBookingResponse

const LANGUAGES = [
  {
    lang: 'en-GB', from: 'from 4 people', more: '2 more needed', start: 'Start',
    notice: 'River tour runs with 4 or more guests.',
  },
  {
    lang: 'de-DE', from: 'ab 4 Personen', more: 'noch 2 gesucht', start: 'Start',
    notice: 'River tour findet ab 4 Gästen statt.',
  },
  {
    lang: 'es-ES', from: 'desde 4 personas', more: 'faltan 2', start: 'Inicio',
    notice: 'River tour sale a partir de 4 personas.',
  },
  {
    lang: 'fr-FR', from: 'à partir de 4 personnes', more: 'encore 2 à réunir', start: 'Départ',
    notice: 'River tour a lieu à partir de 4 personnes.',
  },
]

function speak(language: string) {
  vi.stubGlobal('navigator', { ...navigator, language, languages: [language] })
}

beforeAll(() => loadAllUiCatalogs())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function dayButton(): HTMLButtonElement {
  return Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-day]')).find(
    (b) => new Date(b.dataset.day!).getDate() === 16 && !b.disabled,
  )!
}

async function pickDay(slot: AvailabilitySlot) {
  vi.mocked(getAvailability).mockResolvedValue([slot])
  render(<AvailabilityPicker product={PRODUCT} onBack={vi.fn()} onConfirm={vi.fn()} />)
  await waitFor(() => expect(screen.queryByTestId('availability-loading')).toBeNull())
  fireEvent.click(dayButton())
  return screen.getByTestId('start-time-option')
}

describe('time step', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-05-15T12:00:00Z'))
  })

  it.each(LANGUAGES)('says the minimum at the start time ($lang)', async ({ lang, from, more }) => {
    speak(lang)
    const option = await pickDay(TIMED)
    expect(option).toHaveTextContent('06:00')
    expect(screen.getByTestId('slot-minimum').textContent).toBe(from)
    expect(option).not.toHaveTextContent(more)
  })

  it.each(LANGUAGES)('adds what is missing once somebody booked ($lang)', async ({ lang, from, more }) => {
    speak(lang)
    await pickDay({ ...TIMED, booked: 2 })
    expect(screen.getByTestId('slot-minimum').textContent).toBe(`${from} · ${more}`)
  })

  it.each([['absent', PLAIN], ['null', NULLS]])('is unchanged with the fields %s', async (_, slot) => {
    const option = await pickDay(slot)
    expect(option.textContent).toBe('06:00')
    expect(option.className).not.toContain('flex-wrap')
    expect(screen.queryByTestId('slot-minimum')).toBeNull()
  })

  it('drops the missing count once the minimum is reached', () => {
    expect(minimumHint({ ...TIMED, booked: 4 }, 'en')).toBe('from 4 people')
    expect(unmetMinimum({ ...TIMED, booked: 3 }, 1)).toBeNull()
  })
})

function review(slot: AvailabilitySlot) {
  return render(
    <BookingForm
      widgetToken="token"
      product={PRODUCT}
      selection={{ kind: 'slot', slot }}
      booker={BOOKER}
      participants={[
        { first_name: 'Ada', last_name: 'Lovelace', email: '', phone: '', service_role_code: '' },
      ]}
      pickupLocationId={null}
      onBack={vi.fn()}
      onConfirmed={vi.fn()}
    />,
  )
}

function success(slot: AvailabilitySlot) {
  return render(
    <Confirmation
      response={RESPONSE}
      onRestart={vi.fn()}
      departures={[{ key: 'main', slot, partySize: 1, tourName: 'River tour' }]}
    />,
  )
}

describe.each([['review step', review], ['success screen', success]])('%s', (_, show) => {
  it.each(LANGUAGES)('shows boarding, start and the notice ($lang)', ({ lang, start, notice }) => {
    speak(lang)
    show(TIMED)
    const block = screen.getByTestId('departure-times')
    expect(block).toHaveTextContent('Boarding')
    expect(block).toHaveTextContent(start)
    expect(screen.getByTestId('departure-boarding').textContent).toBe('05:45')
    expect(screen.getByTestId('departure-start').textContent).toBe('06:00')
    expect(screen.getByTestId('departure-minimum-notice')).toHaveTextContent(notice)
  })

  it('keeps the times and drops the notice when this party fills the minimum', () => {
    show({ ...TIMED, booked: 3 })
    expect(screen.getByTestId('departure-boarding')).toBeInTheDocument()
    expect(screen.queryByTestId('departure-minimum-notice')).toBeNull()
  })

  it.each([['absent', PLAIN], ['null', NULLS]])('is unchanged with the fields %s', (_, slot) => {
    show(slot)
    expect(screen.queryByTestId('departure-times')).toBeNull()
  })
})

/** The start follows on the day of the tour: before and after it is set. */
const AROUND: AvailabilitySlot = {
  ...PLAIN,
  start_time: '20:00:00',
  start_time_follows: true,
  boarding_time: null,
  final_start_time: null,
}
const FINAL: AvailabilitySlot = { ...AROUND, boarding_time: '19:15', final_start_time: '19:30' }
const FOLLOWS = [
  { lang: 'en-GB', about: 'around 20:00', follows: 'the exact time follows on the day of the tour' },
  { lang: 'de-DE', about: 'gegen 20:00', follows: 'die genaue Uhrzeit folgt am Tag der Tour' },
  { lang: 'es-ES', about: 'sobre las 20:00', follows: 'la hora exacta se comunica el día del tour' },
  { lang: 'fr-FR', about: 'vers 20:00', follows: "l'heure exacte vous sera communiquée le jour de la sortie" },
]

describe('a start that follows on the day', () => {
  describe('time step', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-05-15T12:00:00Z'))
    })

    it.each(FOLLOWS)('says about when, without a boarding time ($lang)', async ({ lang, about, follows }) => {
      speak(lang)
      expect((await pickDay(AROUND)).textContent).toBe(about)
      expect(screen.getByTestId('start-follows').textContent?.toLowerCase()).toBe(
        `${follows.toLowerCase()}.`,
      )
      expect(document.body).not.toHaveTextContent('Boarding')
    })

    it('shows the final start and boarding once they are set', async () => {
      const option = await pickDay({ ...FINAL, min_participants: 4, booked: 0 })
      expect(option).toHaveTextContent(/^19:30/)
      expect(screen.getByTestId('slot-minimum').textContent).toBe('Boarding 19:15 · from 4 people')
      expect(screen.queryByTestId('start-follows')).toBeNull()
      expect(document.body).not.toHaveTextContent('20:00')
    })

    it('books the start it was offered at', async () => {
      vi.mocked(getAvailability).mockResolvedValue([FINAL])
      const onConfirm = vi.fn()
      render(<AvailabilityPicker product={PRODUCT} onBack={vi.fn()} onConfirm={onConfirm} />)
      await waitFor(() => expect(screen.queryByTestId('availability-loading')).toBeNull())
      fireEvent.click(dayButton())
      fireEvent.click(screen.getByTestId('start-time-option'))
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))
      expect(onConfirm.mock.calls[0]![0]).toMatchObject({ start_time: '20:00:00' })
    })
  })

  describe.each([['review step', review], ['success screen', success]])('%s', (_, show) => {
    it.each(FOLLOWS)('says about when, without a boarding time ($lang)', ({ lang, about, follows }) => {
      speak(lang)
      show(AROUND)
      expect(screen.getByTestId('departure-start').textContent).toBe(`${about}, ${follows}`)
      expect(screen.queryByTestId('departure-boarding')).toBeNull()
      expect(document.body).not.toHaveTextContent('Boarding')
    })

    it('shows the final times once they are set', () => {
      show(FINAL)
      expect(screen.getByTestId('departure-boarding').textContent).toBe('19:15')
      expect(screen.getByTestId('departure-start').textContent).toBe('19:30')
      expect(document.body).not.toHaveTextContent('20:00')
    })

    it('shows the final start alone for a tour without boarding', () => {
      show({ ...FINAL, boarding_time: null })
      expect(screen.getByTestId('departure-start').textContent).toBe('19:30')
      expect(screen.queryByTestId('departure-boarding')).toBeNull()
    })
  })

  it('writes the hour like mail and guest page, and leaves other tours alone', () => {
    expect(startLabel({ ...AROUND, start_time: '06:00:00' }, 'en')).toBe('around 6:00')
    expect(startLabel({ ...PLAIN, start_time_follows: false }, 'en')).toBe('06:00')
  })
})

describe('boarding the evening before', () => {
  it('names the day', () => {
    render(
      <DepartureTimes
        slot={{ ...TIMED, start_time: '00:15:00', boarding_time: '23:45' }}
        partySize={4}
        tourName="River tour"
      />,
    )
    expect(screen.getByTestId('departure-boarding').textContent).toContain('15')
    expect(screen.getByTestId('departure-boarding').textContent).toMatch(/^23:45 \(/)
  })
})

describe('a second timed tour added on the review step', () => {
  const CAVE: Product = { ...PRODUCT, product_id: 'p-cave', slug: 'cave-tour', name: 'Cave tour' }
  const ADDED: ExtraLine = {
    key: 'x-o1',
    product: CAVE,
    mode: 'slot',
    days: ['2026-05-16'],
    slot: null,
    windowId: null,
    quantity: 1,
    unavailableDays: [],
    checking: true,
  }

  function Review() {
    const [lines, setLines] = useState<ExtraLine[]>([ADDED])
    return (
      <BookingForm
        widgetToken="token"
        product={PRODUCT}
        selection={{ kind: 'days', selectedDays: ['2026-05-16'] }}
        booker={BOOKER}
        participants={[
          { first_name: 'Ada', last_name: 'Lovelace', email: '', phone: '', service_role_code: '' },
        ]}
        pickupLocationId={null}
        extraLines={lines}
        onExtraLinesChange={setLines}
        onBack={vi.fn()}
        onConfirmed={vi.fn()}
      />
    )
  }

  async function pickTime(slot: AvailabilitySlot) {
    vi.mocked(getAvailability).mockResolvedValue([slot])
    render(<Review />)
    const time = await screen.findByRole('button', { name: /^06:00/ })
    fireEvent.click(time)
    await waitFor(() => expect(time).toHaveAttribute('aria-pressed', 'true'))
    return time
  }

  it('says the minimum at its time and shows its boarding, start and notice', async () => {
    await pickTime({ ...TIMED, booked: 2 })
    expect(screen.getByTestId('slot-minimum').textContent).toBe('from 4 people · 2 more needed')
    const block = screen.getByTestId('departure-times')
    expect(block).toHaveTextContent('Cave tour')
    expect(screen.getByTestId('departure-boarding').textContent).toBe('05:45')
    expect(screen.getByTestId('departure-start').textContent).toBe('06:00')
    expect(screen.getByTestId('departure-minimum-notice')).toHaveTextContent(
      'Cave tour runs with 4 or more guests.',
    )
  })

  it('says about when it starts while the exact time follows', async () => {
    vi.mocked(getAvailability).mockResolvedValue([AROUND])
    render(<Review />)
    fireEvent.click(await screen.findByRole('button', { name: 'around 20:00' }))
    expect(await screen.findByTestId('departure-start')).toHaveTextContent(
      'around 20:00, the exact time follows on the day of the tour',
    )
    expect(screen.queryByTestId('departure-boarding')).toBeNull()
  })

  it('is unchanged without the fields', async () => {
    const time = await pickTime(PLAIN)
    expect(time.textContent).toBe('06:00')
    expect(screen.queryByTestId('slot-minimum')).toBeNull()
    expect(screen.queryByTestId('departure-times')).toBeNull()
  })

  it('reaches the success screen beside the main tour, each under its name', () => {
    render(
      <Confirmation
        response={RESPONSE}
        onRestart={vi.fn()}
        departures={departuresOf(
          { slot: TIMED, name: 'River tour' },
          [{ ...ADDED, slot: TIMED, checking: false }],
          1,
          'en',
        )}
      />,
    )
    const [main, added] = screen.getAllByTestId('departure-times')
    expect(main).toHaveTextContent('River tour')
    expect(added).toHaveTextContent('Cave tour')
  })
})
