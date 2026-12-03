import { describe, expect, it } from 'vitest'

import {
  deepLinkCheckout,
  deepLinkDate,
  deepLinkGuests,
  detectRoute,
  invitePathToken,
  shortLinkCode,
  startsAtDates,
} from './detectRoute'

/**
 * Path-based route detection (landr-sgnd). The widget is otherwise a
 * single-screen SPA so the routing surface is intentionally tiny — a
 * regex inside detectRoute.ts — but we still cover the edges so adding
 * new paths later doesn't accidentally regress cancel/offer-link handling.
 *
 * landr-sbhz.4: detectRoute moved out of App.tsx into its own module so
 * App.tsx only exports a React component (react-refresh ESLint gate).
 *
 * landr-uvfg.4b: added /offer/{token} tests.
 *
 * landr-em0r.9: added /reply/{token}/{intent} tests. The intent segment is
 * optional and a pre-selection only, so both /reply/{token} and
 * /reply/{token}/{yes|no|changes} are valid routes.
 *
 * landr-esd3: added /pay/{token} tests for the booking_payment_link route.
 */
describe('detectRoute', () => {
  // landr-5aih0.7: the cancel link carries the signed booking token
  // `{booking_hex}.{expiry}.{base64url sig}`.
  const CANCEL_TOKEN =
    '11111111111111111111111111111111.1790000000.Ab_c-D12xyzXYZ0987654321abcdefABCDEF_-0'

  it('returns cancel for /cancel/{signed token}', () => {
    expect(detectRoute(`/cancel/${CANCEL_TOKEN}`)).toEqual({
      kind: 'cancel',
      token: CANCEL_TOKEN,
    })
  })

  it('returns cancel even with a trailing slash', () => {
    expect(detectRoute(`/cancel/${CANCEL_TOKEN}/`)).toEqual({
      kind: 'cancel',
      token: CANCEL_TOKEN,
    })
  })

  it('still routes an old /cancel/{uuid} link to the cancel page', () => {
    // The page's preview call 401s and it shows the "link no longer valid"
    // state instead of silently starting a new booking.
    expect(
      detectRoute('/cancel/11111111-1111-1111-1111-111111111111'),
    ).toEqual({
      kind: 'cancel',
      token: '11111111-1111-1111-1111-111111111111',
    })
  })

  it('returns offer for /offer/{token}', () => {
    expect(detectRoute('/offer/abc123XYZ-tok')).toEqual({
      kind: 'offer',
      token: 'abc123XYZ-tok',
    })
  })

  it('returns offer for /offer/{token} with trailing slash', () => {
    expect(detectRoute('/offer/mytoken/')).toEqual({
      kind: 'offer',
      token: 'mytoken',
    })
  })

  it('returns offer for /offer/{long-hmac-token}', () => {
    const hmac = 'abc123_-ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghij'
    expect(detectRoute(`/offer/${hmac}`)).toEqual({
      kind: 'offer',
      token: hmac,
    })
  })

  it('returns booking for /offer without a token', () => {
    expect(detectRoute('/offer')).toEqual({ kind: 'booking' })
    expect(detectRoute('/offer/')).toEqual({ kind: 'booking' })
  })

  it('returns booking for the root path', () => {
    expect(detectRoute('/')).toEqual({ kind: 'booking' })
  })

  it('returns booking for /cancel without an id (the API would 404 anyway)', () => {
    expect(detectRoute('/cancel')).toEqual({ kind: 'booking' })
    expect(detectRoute('/cancel/')).toEqual({ kind: 'booking' })
  })

  it('returns booking for /cancel/{garbage} (characters no token has)', () => {
    expect(detectRoute('/cancel/not-a-valid-token$$$')).toEqual({
      kind: 'booking',
    })
    expect(detectRoute('/cancel/a/b')).toEqual({ kind: 'booking' })
  })

  it('returns booking for unrelated paths', () => {
    expect(detectRoute('/booking/abc')).toEqual({ kind: 'booking' })
    expect(detectRoute('/anything/else')).toEqual({ kind: 'booking' })
  })

  // ── landr-em0r.9: /reply/{token}/{intent} ──────────────────────────────
  it('returns reply with intent for /reply/{token}/yes', () => {
    expect(detectRoute('/reply/abc123/yes')).toEqual({
      kind: 'reply',
      token: 'abc123',
      intent: 'yes',
    })
  })

  it('returns reply with intent for /reply/{token}/no', () => {
    expect(detectRoute('/reply/abc123/no')).toEqual({
      kind: 'reply',
      token: 'abc123',
      intent: 'no',
    })
  })

  it('returns reply with intent for /reply/{token}/changes', () => {
    expect(detectRoute('/reply/abc123/changes')).toEqual({
      kind: 'reply',
      token: 'abc123',
      intent: 'changes',
    })
  })

  it('returns reply with no intent for /reply/{token}', () => {
    expect(detectRoute('/reply/abc123')).toEqual({
      kind: 'reply',
      token: 'abc123',
    })
  })

  it('returns reply with a trailing slash on the intent-less form', () => {
    expect(detectRoute('/reply/abc123/')).toEqual({
      kind: 'reply',
      token: 'abc123',
    })
  })

  it('returns reply with a trailing slash on each intent', () => {
    expect(detectRoute('/reply/abc123/yes/')).toEqual({
      kind: 'reply',
      token: 'abc123',
      intent: 'yes',
    })
    expect(detectRoute('/reply/abc123/no/')).toEqual({
      kind: 'reply',
      token: 'abc123',
      intent: 'no',
    })
    expect(detectRoute('/reply/abc123/changes/')).toEqual({
      kind: 'reply',
      token: 'abc123',
      intent: 'changes',
    })
  })

  it('returns booking for /reply/ without a token', () => {
    expect(detectRoute('/reply/')).toEqual({ kind: 'booking' })
    expect(detectRoute('/reply')).toEqual({ kind: 'booking' })
  })

  it('returns booking for /reply/{token}/{bogus intent}', () => {
    expect(detectRoute('/reply/abc/bogus')).toEqual({ kind: 'booking' })
  })

  it('accepts a realistic opaque 192-bit reply token', () => {
    const token = 'Qh3zK9pL2mN7vR4tYw8sXb1cJd6fGa5e_-AbCdEfGh'
    expect(detectRoute(`/reply/${token}/yes`)).toEqual({
      kind: 'reply',
      token,
      intent: 'yes',
    })
  })

  // ── landr-esd3: /pay/{token} ───────────────────────────────────────────
  it('returns pay for /pay/{token}', () => {
    expect(detectRoute('/pay/abc.123.def')).toEqual({
      kind: 'pay',
      token: 'abc.123.def',
    })
  })

  it('returns pay for /pay/{token} with trailing slash', () => {
    expect(detectRoute('/pay/abc.123.def/')).toEqual({
      kind: 'pay',
      token: 'abc.123.def',
    })
  })

  it('returns booking for /pay without a token', () => {
    expect(detectRoute('/pay')).toEqual({ kind: 'booking' })
  })

  it('returns booking for /paying (prefix collision)', () => {
    expect(detectRoute('/paying')).toEqual({ kind: 'booking' })
  })

  // ── landr-kcxx5.4: /details/{token} ────────────────────────────────────
  it('returns details for /details/{token}, with or without trailing slash', () => {
    expect(detectRoute('/details/abc.123.def')).toEqual({ kind: 'details', token: 'abc.123.def' })
    expect(detectRoute('/details/abc.123.def/')).toEqual({ kind: 'details', token: 'abc.123.def' })
  })

  it('returns booking for /details without a token and for /detailsx', () => {
    expect(detectRoute('/details')).toEqual({ kind: 'booking' })
    expect(detectRoute('/detailsx/abc')).toEqual({ kind: 'booking' })
  })

  it('does not regress /cancel/{token} or /offer/{token} routing', () => {
    expect(detectRoute('/cancel/abc.123.sig_-X')).toEqual({
      kind: 'cancel',
      token: 'abc.123.sig_-X',
    })
    expect(detectRoute('/offer/abc123XYZ-tok')).toEqual({
      kind: 'offer',
      token: 'abc123XYZ-tok',
    })
  })


  // landr-5lrov: the short invite link. `/i/{token}` stays a BOOKING route —
  // it is the ordinary flow entered through an invite — and the token is read
  // by invitePathToken, not by detectRoute.
  describe('invitePathToken (/i/{token})', () => {
    it('reads the token out of /i/{token}', () => {
      expect(invitePathToken('/i/abc123XYZ-tok_9')).toBe('abc123XYZ-tok_9')
    })

    it('tolerates a trailing slash and percent-encoding', () => {
      expect(invitePathToken('/i/abc123/')).toBe('abc123')
      expect(invitePathToken('/i/a%2Bb')).toBe('a+b')
    })

    it('is null for every other path, including prefix collisions', () => {
      expect(invitePathToken('/')).toBeNull()
      expect(invitePathToken('/i')).toBeNull()
      expect(invitePathToken('/i/')).toBeNull()
      expect(invitePathToken('/invite/abc')).toBeNull()
      expect(invitePathToken('/i/abc/def')).toBeNull()
    })

    it('leaves /i/{token} on the booking route', () => {
      expect(detectRoute('/i/abc123')).toEqual({ kind: 'booking' })
    })
  })
})

// landr-6eita.1: ?start=dates is only meaningful together with ?product=.
describe('startsAtDates', () => {
  it('is true for start=dates with a product slug', () => {
    expect(startsAtDates('?w=tok&product=guided-day&start=dates')).toBe(true)
  })

  it('is false without ?product= (or with an empty one)', () => {
    expect(startsAtDates('?w=tok&start=dates')).toBe(false)
    expect(startsAtDates('?w=tok&product=&start=dates')).toBe(false)
  })

  it('is false when start is absent or any other value', () => {
    expect(startsAtDates('?w=tok&product=guided-day')).toBe(false)
    expect(startsAtDates('?w=tok&product=guided-day&start=overview')).toBe(false)
    expect(startsAtDates('?w=tok&product=guided-day&start=')).toBe(false)
  })
})

describe('shortLinkCode (/s/{code})', () => {
  it('extracts the code', () => {
    expect(shortLinkCode('/s/k3m9xq')).toBe('k3m9xq')
    expect(shortLinkCode('/s/k3m9xq/')).toBe('k3m9xq')
  })
  it('returns null for other paths', () => {
    expect(shortLinkCode('/')).toBeNull()
    expect(shortLinkCode('/s')).toBeNull()
    expect(shortLinkCode('/s/')).toBeNull()
    expect(shortLinkCode('/i/abc')).toBeNull()
    expect(shortLinkCode('/s/a/b')).toBeNull()
  })
})

describe('deepLinkDate', () => {
  it('reads a real calendar day', () => {
    expect(deepLinkDate('?product=x&start=dates&date=2026-12-05')).toBe('2026-12-05')
  })
  it('ignores anything else', () => {
    expect(deepLinkDate('')).toBeNull()
    expect(deepLinkDate('?date=2026-02-30')).toBeNull()
    expect(deepLinkDate('?date=tomorrow')).toBeNull()
    expect(deepLinkDate('?date=2026-1-5')).toBeNull()
  })
})

describe('deepLinkCheckout (landr-08ckd)', () => {
  it('reads a real check-out after the check-in', () => {
    expect(deepLinkCheckout('?date=2026-12-05&checkout=2026-12-08')).toBe('2026-12-08')
  })
  it('ignores it without a check-in, on or before it, or when not a real day', () => {
    expect(deepLinkCheckout('?checkout=2026-12-08')).toBeNull()
    expect(deepLinkCheckout('?date=2026-12-05&checkout=2026-12-05')).toBeNull()
    expect(deepLinkCheckout('?date=2026-12-05&checkout=2026-12-01')).toBeNull()
    expect(deepLinkCheckout('?date=2026-12-05&checkout=2026-02-30')).toBeNull()
  })
})

describe('deepLinkGuests (landr-08ckd)', () => {
  it('reads a small positive count only', () => {
    expect(deepLinkGuests('?guests=3')).toBe(3)
    expect(deepLinkGuests('?guests=0')).toBeNull()
    expect(deepLinkGuests('?guests=-1')).toBeNull()
    expect(deepLinkGuests('?guests=99')).toBeNull()
    expect(deepLinkGuests('?guests=two')).toBeNull()
    expect(deepLinkGuests('')).toBeNull()
  })
})
