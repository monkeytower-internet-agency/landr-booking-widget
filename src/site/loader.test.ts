import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { boot, modules, readCode, widgetOrigin } from './boot'
import type { SiteModule } from './boot'
import { STORAGE_KEY } from './storage'

const SITE = 'a'.repeat(32)
const LINK = `s1.notes_link.${SITE}.0.1.abcdefghijklmnopqrstuv`
const OPEN = `s1.notes_open.${SITE}.1797170000.1.abcdefghijklmnopqrstuv`
const PLAY = `s1.playground.${SITE}.0.1.abcdefghijklmnopqrstuv`

function setUrl(url: string) {
  window.history.replaceState(null, '', url)
}

describe('site loader', () => {
  const original = { ...modules }
  let start: ReturnType<typeof vi.fn>

  beforeEach(() => {
    sessionStorage.clear()
    setUrl('/tours/')
    start = vi.fn()
    const fake: SiteModule = { start: start as unknown as SiteModule['start'] }
    modules.notes_link = fake
    modules.notes_open = fake
    modules.notes_session = fake
    document.documentElement.setAttribute('lang', 'en')
  })

  afterEach(() => {
    Object.assign(modules, original)
    document.querySelectorAll('script[data-test]').forEach((s) => s.remove())
  })

  it('AC-01: a page without a code starts nothing, adds nothing and requests nothing', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const before = document.documentElement.innerHTML
    expect(boot('https://bw.example')).toBeNull()
    expect(start).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(document.documentElement.innerHTML).toBe(before)
    expect(document.querySelector('iframe')).toBeNull()
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull()
    fetchSpy.mockRestore()
  })

  it('reads #landr=<t>~<code>, strips it from the address bar and keeps <t>~<code> for the tab', () => {
    setUrl(`/tours/?x=1#landr=d~${LINK}`)
    expect(readCode()).toBe(LINK)
    expect(window.location.hash).toBe('')
    expect(window.location.pathname + window.location.search).toBe('/tours/?x=1')
    expect(sessionStorage.getItem(STORAGE_KEY)).toBe(`d~${LINK}`)
  })

  it('keeps other hash parts when stripping', () => {
    setUrl(`/tours/#top&landr=p~${LINK}`)
    expect(readCode()).toBe(LINK)
    expect(window.location.hash).toBe('#top')
  })

  it('starts from sessionStorage alone (later pages of the visit)', () => {
    sessionStorage.setItem(STORAGE_KEY, `s~${OPEN}`)
    expect(boot('https://bw.example')).toBe('notes_open')
    expect(start).toHaveBeenCalledWith({ code: OPEN, widgetOrigin: 'https://bw.example', lang: 'en' })
  })

  it('ignores a letter that does not fit this build (no check against the tier)', () => {
    setUrl(`/#landr=x~${LINK}`)
    expect(boot('https://bw.example')).toBe('notes_link')
  })

  it('a malformed value (no ~) loads nothing, from the hash or from storage', () => {
    setUrl(`/#landr=${LINK}`)
    expect(boot('https://bw.example')).toBeNull()
    expect(window.location.hash).toBe('')
    sessionStorage.setItem(STORAGE_KEY, LINK)
    expect(boot('https://bw.example')).toBeNull()
    expect(start).not.toHaveBeenCalled()
  })

  it('passes only <code> on and dispatches on the purpose inside it', () => {
    setUrl(`/#landr=d~${LINK}`)
    expect(boot('https://bw.example')).toBe('notes_link')
    expect(start).toHaveBeenCalledTimes(1)
    expect(start.mock.calls[0]![0].code).toBe(LINK)
  })

  it('a purpose with no module yet (playground) starts nothing', () => {
    setUrl(`/#landr=d~${PLAY}`)
    expect(boot('https://bw.example')).toBeNull()
    expect(start).not.toHaveBeenCalled()
  })

  it('page language falls back to de', () => {
    document.documentElement.setAttribute('lang', 'it')
    setUrl(`/#landr=d~${LINK}`)
    boot('https://bw.example')
    expect(start.mock.calls[0]![0].lang).toBe('de')
  })

  it('finds the widget origin from the site.js script tag', () => {
    const s = document.createElement('script')
    s.src = 'https://bw-dev.example/site.js'
    s.setAttribute('data-test', '')
    document.head.append(s)
    expect(widgetOrigin()).toBe('https://bw-dev.example')
  })
})
