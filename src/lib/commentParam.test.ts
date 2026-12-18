import { describe, expect, it } from 'vitest'
import { COMMENT_PARAM_MAX, parseCommentParam, seedCustomerComment } from './commentParam'

describe('parseCommentParam', () => {
  it('reads and trims the value', () => {
    expect(parseCommentParam('  Fishing ')).toBe('Fishing')
  })
  it('returns null when absent or blank', () => {
    expect(parseCommentParam(null)).toBeNull()
    expect(parseCommentParam('   ')).toBeNull()
  })
  it('caps the length', () => {
    expect(parseCommentParam('a'.repeat(500))).toHaveLength(COMMENT_PARAM_MAX)
  })
  it('strips control characters', () => {
    expect(parseCommentParam('a\u0000b\nc')).toBe('a b c')
  })
  it('keeps markup as plain text', () => {
    expect(parseCommentParam('<b>x</b>')).toBe('<b>x</b>')
  })
})

describe('seedCustomerComment', () => {
  it('seeds a fresh draft', () => {
    expect(seedCustomerComment(undefined, 'Fishing')).toEqual({ customerComment: 'Fishing' })
    expect(seedCustomerComment(undefined, null)).toEqual({})
  })
  it('never overrides a restored draft', () => {
    const restored = { customerComment: 'mine' }
    expect(seedCustomerComment(restored, 'Fishing')).toBe(restored)
    const noComment = { partySize: 2 }
    expect(seedCustomerComment(noComment, 'Fishing')).toBe(noComment)
  })
})
