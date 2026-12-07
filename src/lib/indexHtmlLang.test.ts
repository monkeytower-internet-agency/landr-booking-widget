import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SUPPORTED_UI_LANGUAGES, loadAllUiCatalogs, tr } from './strings'

const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')
const script = /<script id="landr-first-paint-lang">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? ''

function runFirstPaint(): void {
  new Function(script)()
}

describe('index.html first-paint language script', () => {
  beforeEach(() => {
    document.documentElement.lang = 'en'
    document.title = 'Book — LANDR'
    window.sessionStorage.clear()
    window.localStorage.clear()
  })
  afterEach(() => {
    window.history.replaceState(null, '', '/')
    window.sessionStorage.clear()
    window.localStorage.clear()
  })

  it('ships the script', () => {
    expect(script).not.toBe('')
  })

  it('titles match the catalogs for every supported UI language', async () => {
    await loadAllUiCatalogs()
    for (const lang of SUPPORTED_UI_LANGUAGES) {
      window.history.replaceState(null, '', `/?lang=${lang}`)
      runFirstPaint()
      expect(document.documentElement.lang).toBe(lang)
      expect(document.title).toBe(tr('pageTitle', lang))
    }
  })

  it('reads a regional ?lang= before the app mounts', () => {
    window.history.replaceState(null, '', '/?lang=de-DE')
    runFirstPaint()
    expect(document.documentElement.lang).toBe('de')
    expect(document.title).toBe('Buchen — LANDR')
  })

  it('falls back to the stored hint, then the visitor pick', () => {
    window.sessionStorage.setItem('landr.langHint', 'es')
    runFirstPaint()
    expect(document.documentElement.lang).toBe('es')
    window.sessionStorage.clear()
    window.localStorage.setItem('landr.visitorLang', 'fr')
    runFirstPaint()
    expect(document.documentElement.lang).toBe('fr')
  })

  it('keeps English for an unsupported or missing language', () => {
    window.history.replaceState(null, '', '/?lang=xx')
    runFirstPaint()
    expect(document.documentElement.lang).toBe('en')
    expect(document.title).toBe('Book — LANDR')
  })
})
