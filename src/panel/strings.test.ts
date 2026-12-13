import { describe, expect, it } from 'vitest'

import { PAGE_STRINGS, pageStrings } from '../site/notes/strings'
import { PANEL_STRINGS, panelStrings } from './strings'

const FORBIDDEN = /fehler|problem|error|erreur|falló|fallo|échec|nicht gefunden|not found|introuvable|no encontrado/i

describe.each([
  ['page', PAGE_STRINGS, pageStrings],
  ['panel', PANEL_STRINGS, panelStrings],
] as const)('%s strings', (_name, table, pick) => {
  it('every language has the same keys, none empty', () => {
    const keys = Object.keys(table.de).sort()
    for (const lang of ['en', 'es', 'fr'] as const) {
      expect(Object.keys(table[lang]).sort()).toEqual(keys)
      for (const v of Object.values(table[lang])) expect(String(v).trim()).not.toBe('')
    }
  })

  it('positive wording: no "Fehler", "Problem" or "error"', () => {
    for (const lang of ['de', 'en', 'es', 'fr'] as const) {
      for (const [k, v] of Object.entries(table[lang])) expect(`${k}: ${v}`).not.toMatch(new RegExp(`: .*(${FORBIDDEN.source})`, 'i'))
    }
  })

  it('picks by page language, de for anything else or nothing', () => {
    expect(pick('fr-CA')).toBe(table.fr)
    expect(pick('ES')).toBe(table.es)
    expect(pick('en')).toBe(table.en)
    expect(pick('xx')).toBe(table.de)
    expect(pick(undefined)).toBe(table.de)
    expect(pick('')).toBe(table.de)
  })
})
