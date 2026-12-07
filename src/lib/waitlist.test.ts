import { describe, expect, it } from 'vitest'
import { waitlistEmailFor } from './waitlist'

describe('waitlistEmailFor', () => {
  const settings = { waitlist_email: 'wait@example.com', waitlist_product_ids: ['p1'] }
  it('returns the address for a listed product', () => {
    expect(waitlistEmailFor(settings, 'p1')).toBe('wait@example.com')
  })
  it('returns null for a product that did not switch it on', () => {
    expect(waitlistEmailFor(settings, 'p2')).toBeNull()
  })
  it('returns null when the list is absent or empty', () => {
    expect(waitlistEmailFor({ waitlist_email: 'wait@example.com' }, 'p1')).toBeNull()
    expect(waitlistEmailFor({ waitlist_email: 'wait@example.com', waitlist_product_ids: [] }, 'p1')).toBeNull()
  })
})
