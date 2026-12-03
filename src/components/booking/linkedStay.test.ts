import { describe, expect, it } from 'vitest'
import type { LinkedAlternative } from '@/api/types'
import {
  linkedChoicesForRange,
  linkedFreeNights,
  linkedStayFits,
  linkedStayUrl,
} from './linkedStay'

const TODAY = '2031-03-01'

function alt(id: string, free: string[], extra: Partial<LinkedAlternative> = {}): LinkedAlternative {
  return {
    product_id: id,
    slug: `${id}-slug`,
    name: id,
    product_kind: 'stay',
    min_nights: 2,
    max_nights: null,
    fallback: false,
    widget_token: `tok-${id}`,
    free_nights: free,
    ...extra,
  }
}

const nights = (free: string[]) => ({
  free: new Set(free),
  closed: new Set<string>(),
  taken: new Set<string>(),
})

describe('linkedFreeNights', () => {
  it('marks only nights free elsewhere but not here, from today on', () => {
    const out = linkedFreeNights(
      [alt('b', ['2031-02-28', '2031-03-02', '2031-03-03'])],
      nights(['2031-03-03']),
      TODAY,
    )
    expect([...out]).toEqual(['2031-03-02'])
  })

  it('is empty before the suggestions are in', () => {
    expect(linkedFreeNights(null, nights([]), TODAY).size).toBe(0)
  })
})

describe('linkedStayFits', () => {
  const range = { checkIn: '2031-03-05', checkOut: '2031-03-08' }
  it('needs every night free', () => {
    expect(linkedStayFits(alt('b', ['2031-03-05', '2031-03-06', '2031-03-07']), range, TODAY)).toBe(true)
    expect(linkedStayFits(alt('b', ['2031-03-05', '2031-03-07']), range, TODAY)).toBe(false)
  })
  it('respects the target stay’s own min and max nights', () => {
    const free = ['2031-03-05', '2031-03-06', '2031-03-07']
    expect(linkedStayFits(alt('b', free, { min_nights: 4 }), range, TODAY)).toBe(false)
    expect(linkedStayFits(alt('b', free, { max_nights: 2 }), range, TODAY)).toBe(false)
  })
})

describe('linkedChoicesForRange', () => {
  const range = { checkIn: '2031-03-05', checkOut: '2031-03-07' }
  const both = ['2031-03-05', '2031-03-06']
  it('offers the first tier and hides the fallback while one fits', () => {
    const choices = linkedChoicesForRange(
      [alt('b', both), alt('c', both, { fallback: true })],
      range,
      TODAY,
    )
    expect(choices.map((c) => c.product_id)).toEqual(['b'])
  })
  it('offers the fallback once no first-tier stay fits', () => {
    const choices = linkedChoicesForRange(
      [alt('b', ['2031-03-05']), alt('c', both, { fallback: true })],
      range,
      TODAY,
    )
    expect(choices.map((c) => c.product_id)).toEqual(['c'])
  })
  it('offers nothing for an incomplete range', () => {
    expect(linkedChoicesForRange([alt('b', both)], { checkIn: '2031-03-05', checkOut: null }, TODAY)).toEqual([])
  })
})

describe('linkedStayUrl', () => {
  it('opens the target widget on its stay picker with the range and carried params', () => {
    const url = new URL(
      linkedStayUrl({
        alternative: alt('b', []),
        range: { checkIn: '2031-03-05', checkOut: '2031-03-08' },
        party: 3,
        current: {
          origin: 'https://book.example',
          search: '?w=tok-a&product=a-slug&lang=de&theme=dark&voucher=X&invite=Y',
        },
      }),
    )
    expect(url.origin + url.pathname).toBe('https://book.example/')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      w: 'tok-b',
      product: 'b-slug',
      start: 'dates',
      date: '2031-03-05',
      checkout: '2031-03-08',
      guests: '3',
      lang: 'de',
      theme: 'dark',
    })
  })
  it('sends no guest count for a party of one', () => {
    const url = linkedStayUrl({
      alternative: alt('b', []),
      range: { checkIn: '2031-03-05', checkOut: '2031-03-08' },
      party: 1,
      current: { origin: 'https://book.example', search: '' },
    })
    expect(new URL(url).searchParams.has('guests')).toBe(false)
  })
})
