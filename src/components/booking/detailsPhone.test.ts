import { describe, expect, it } from 'vitest'

import { isValidPhoneFormat, normalizePhone, phoneForSubmit } from './detailsTypes'

describe('phone normalisation', () => {
  it.each([
    ['+34 600 123 456', '+34600123456'],
    ['+1 (555) 123-4567', '+15551234567'],
    ['+49 (0)170 1234567', '+491701234567'],
    ['+33.6.12.34.56.78', '+33612345678'],
    ['0049 170 1234567', '+491701234567'],
    ['+44 20/7946 0958', '+442079460958'],
  ])('accepts %s as %s', (input, e164) => {
    expect(isValidPhoneFormat(input)).toBe(true)
    expect(normalizePhone(input)).toBe(e164)
  })

  it.each(['0170 1234567', '12345', '+0123456789', 'abc'])('rejects %s', (input) => {
    expect(isValidPhoneFormat(input)).toBe(false)
  })

  it('treats an empty value as valid (required-ness is checked elsewhere)', () => {
    expect(isValidPhoneFormat('  ')).toBe(true)
  })
})

describe('phoneForSubmit', () => {
  it.each(['+49 (0)170 1234567', '0049 170 1234567'])('sends %s as E.164', (input) => {
    expect(phoneForSubmit(input)).toBe('+491701234567')
  })
  it('sends blank as null', () => {
    expect(phoneForSubmit('  ')).toBeNull()
    expect(phoneForSubmit(null)).toBeNull()
  })
})
