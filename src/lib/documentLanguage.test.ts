import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { syncDocumentLanguage } from './documentLanguage'
import { loadAllUiCatalogs } from './strings'

describe('syncDocumentLanguage', () => {
  beforeEach(async () => {
    await loadAllUiCatalogs()
    window.sessionStorage.clear()
    const boot = document.createElement('div')
    boot.id = 'landr-boot'
    document.body.appendChild(boot)
  })
  afterEach(() => {
    document.getElementById('landr-boot')?.remove()
    window.history.replaceState(null, '', '/')
    window.sessionStorage.clear()
    document.documentElement.lang = 'en'
  })

  it.each([
    ['de', 'Buchen — LANDR', 'Wird geladen'],
    ['es', 'Reservar — LANDR', 'Cargando'],
    ['tr', 'Rezervasyon — LANDR', 'Yükleniyor'],
  ])('sets lang, title and boot label for ?lang=%s', (lang, title, label) => {
    window.history.replaceState(null, '', `/?lang=${lang}`)
    syncDocumentLanguage({ title: true })
    expect(document.documentElement.lang).toBe(lang)
    expect(document.title).toBe(title)
    expect(document.getElementById('landr-boot')?.getAttribute('aria-label')).toBe(label)
  })

  it('follows a language switch and leaves the title alone when asked', () => {
    window.history.replaceState(null, '', '/?lang=de')
    syncDocumentLanguage({ title: true })
    window.history.replaceState(null, '', '/?lang=tr')
    document.title = 'Own page'
    syncDocumentLanguage({ title: false })
    expect(document.documentElement.lang).toBe('tr')
    expect(document.title).toBe('Own page')
  })
})
