import { describe, expect, it } from 'vitest'

import { cartWays, type WaysGroup } from '@/lib/cartWays'
import type { BookingWay } from '@/lib/paymentMode'
import { waysText, waysToPayLine } from '@/lib/waysText'

function group(
  id: string,
  ways: BookingWay[] | null | undefined,
  over: { total?: string; paidTo?: 'operator' | 'hotel' | 'performer'; limits?: boolean } = {},
): WaysGroup {
  return {
    product: { product_id: id, name: id },
    estimate: {
      ways_to_pay: ways,
      line_items: [
        {
          product_id: id,
          label: id,
          qty: 1,
          units: 1,
          unit_price: over.total ?? '100.00',
          line_total: over.total ?? '100.00',
          paid_to: over.paidTo ?? 'operator',
        },
      ],
    },
    limits: over.limits ?? true,
  }
}

describe('cartWays', () => {
  it('without the field everything is as before', () => {
    expect(cartWays([group('flight', undefined)], ['online'])).toBeNull()
    expect(cartWays([group('flight', null), group('course', null)], ['on_site'])).toBeNull()
    expect(cartWays([], ['on_site'])).toBeNull()
  })

  it('a single product: its own ways', () => {
    expect(cartWays([group('flight', ['on_site'])], ['online'])).toEqual({
      ways: ['on_site'],
      conflict: null,
    })
  })

  it('two products: what both allow', () => {
    expect(
      cartWays([group('flight', ['card', 'on_site']), group('course', ['card', 'paypal'])], ['online']),
    ).toEqual({ ways: ['card'], conflict: null })
  })

  it('nothing in common: names both with their ways', () => {
    expect(
      cartWays([group('flight', ['on_site']), group('course', ['card', 'paypal'])], ['online']),
    ).toEqual({
      ways: [],
      conflict: [
        { productId: 'flight', name: 'flight', nameLocalized: undefined, ways: ['on_site'] },
        { productId: 'course', name: 'course', nameLocalized: undefined, ways: ['card', 'paypal'] },
      ],
    })
  })

  it('a product without its own choice follows the operator setting', () => {
    const result = cartWays([group('flight', null), group('course', ['card'])], ['on_site'])
    expect(result?.conflict?.map((p) => [p.productId, p.ways])).toEqual([
      ['flight', ['on_site']],
      ['course', ['card']],
    ])
    // "Pay online" does not tell card from PayPal.
    expect(cartWays([group('flight', null), group('course', ['card', 'paypal'])], ['online'])).toEqual({
      ways: ['online'],
      conflict: null,
    })
  })

  it('an extra that cannot limit is left out: paid to the pilot, free, or following its parent', () => {
    const flight = group('flight', ['on_site'])
    for (const video of [
      group('video', ['card'], { paidTo: 'performer' }),
      group('video', ['card'], { total: '0.00' }),
      group('video', ['card'], { limits: false }),
    ]) {
      expect(cartWays([flight, video], ['on_site'])).toEqual({ ways: ['on_site'], conflict: null })
    }
  })

  it('takes over the conflict of an estimate, adding the other products', () => {
    const main = group('flight', [])
    main.estimate.payment_conflict = {
      code: 'no_common_payment_method',
      products: [
        { product_id: 'flight', name: 'Flight', ways: ['on_site'] },
        { product_id: 'photo', name: 'Photos', ways: ['paypal'] },
      ],
    }
    const result = cartWays([main, group('course', ['card'])], ['on_site'])
    expect(result?.conflict?.map((p) => p.productId)).toEqual(['flight', 'photo', 'course'])
  })

  it('nothing works right now is not a conflict; nothing owed never is one', () => {
    expect(cartWays([group('flight', [])], ['online'])).toEqual({ ways: [], conflict: null })
    expect(
      cartWays([group('flight', ['on_site']), group('course', ['card'])], ['online'], false),
    ).toEqual({ ways: ['on_site'], conflict: null })
  })

  it('a cart in which nothing costs anything is never a conflict', () => {
    const free = [
      group('walk', ['on_site'], { total: '0.00' }),
      group('talk', ['card'], { total: '0.00' }),
    ]
    expect(cartWays(free, ['online'])).toEqual({ ways: ['on_site'], conflict: null })
  })

  it('words the ways in the guest language', () => {
    expect(waysText(['card', 'paypal', 'on_site'], 'en')).toBe('card, PayPal or on site')
    expect(waysToPayLine(['bank_transfer'], 'en')).toBe('Ways to pay: bank transfer')
    expect(waysToPayLine([], 'en', 'Sky Op')).toBe('Please contact Sky Op to arrange payment.')
    expect(waysToPayLine([], 'en')).toBe('Please contact the organiser to arrange payment.')
  })
})
