import { describe, expect, it } from 'vitest'

import { PROTOCOL_V, isPageToPanel, isPanelToPage, purposeOf, resolveUiLang } from '../../contracts/site-notes-protocol'
import { LINK, OPEN, SESSION, draft } from './testkit'

describe('site-notes protocol guards', () => {
  it('reads the purpose from the code', () => {
    expect(purposeOf(LINK)).toBe('notes_link')
    expect(purposeOf(OPEN)).toBe('notes_open')
    expect(purposeOf(SESSION)).toBe('notes_session')
    expect(purposeOf('s1.unknown.' + 'a'.repeat(32) + '.0.1.abcdefghijklmnop')).toBeNull()
    expect(purposeOf('d~' + LINK)).toBeNull()
    expect(purposeOf('nonsense')).toBeNull()
  })

  it('accepts the page messages and refuses lookalikes', () => {
    const page = { path: '/', url: 'https://a.example/', viewport: 390 }
    expect(isPageToPanel({ t: 'hello', v: PROTOCOL_V, code: LINK, lang: 'de', page })).toBe(true)
    expect(isPageToPanel({ t: 'hello', v: PROTOCOL_V, code: LINK, lang: 'it', page })).toBe(false)
    expect(isPageToPanel({ t: 'hello', v: 2, code: LINK, lang: 'de', page })).toBe(false)
    expect(isPageToPanel({ t: 'upsert', note: draft() })).toBe(true)
    expect(isPageToPanel({ t: 'upsert', note: { ...draft(), kind: 'video' } })).toBe(false)
    expect(isPageToPanel({ t: 'upsert', note: { ...draft(), body: 'x'.repeat(4001) } })).toBe(false)
    expect(isPageToPanel({ t: 'remove', id: '../x' })).toBe(false)
    expect(isPageToPanel({ t: 'focus', note: null })).toBe(true)
    expect(isPageToPanel({ t: 'nope' })).toBe(false)
    expect(isPageToPanel(null)).toBe(false)
  })

  it('accepts the panel messages and refuses lookalikes', () => {
    expect(isPanelToPage({ t: 'ready', site: { name: 'x' }, notes: [draft()], limits: {} })).toBe(true)
    expect(isPanelToPage({ t: 'ready', site: { name: 'x' }, notes: [{}], limits: {} })).toBe(false)
    expect(isPanelToPage({ t: 'session', code: SESSION })).toBe(true)
    expect(isPanelToPage({ t: 'session', code: 'x' })).toBe(false)
    expect(isPanelToPage({ t: 'preview', noteId: 'n', fileId: 'f', name: 'a', blob: new Blob() })).toBe(true)
    expect(isPanelToPage({ t: 'preview', noteId: 'n', fileId: 'f', name: 'a', blob: 'data:x' })).toBe(false)
    expect(isPanelToPage({ t: 'limit', kind: 'huge' })).toBe(false)
    expect(isPanelToPage({ t: 'gone' })).toBe(true)
  })

  it('page language falls back to de', () => {
    expect(resolveUiLang('de-AT')).toBe('de')
    expect(resolveUiLang('pt')).toBe('de')
    expect(resolveUiLang(null)).toBe('de')
  })
})
