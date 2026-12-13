import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PageToPanel, SiteNote } from '../../../contracts/site-notes-protocol'
import { encodeAnchor } from './resolve'
import { UNDO_MS, createNotesUi } from './ui'
import type { NotesUi } from './ui'

let ui: NotesUi
let posted: PageToPanel[]
let reconnect: ReturnType<typeof vi.fn>

const q = <E extends Element = HTMLElement>(sel: string) => ui.root.querySelector<E>(sel)
const qa = (sel: string) => Array.from(ui.root.querySelectorAll<HTMLElement>(sel))
const button = (text: string) => qa('button').find((b) => b.textContent?.trim().startsWith(text)) as HTMLButtonElement | undefined
const text = () => ui.root.textContent ?? ''
const lastOf = <T extends PageToPanel['t']>(t: T) =>
  posted.filter((m) => m.t === t).pop() as Extract<PageToPanel, { t: T }> | undefined

function note(over: Partial<SiteNote> = {}): SiteNote {
  return {
    id: over.id ?? crypto.randomUUID(),
    state: 'draft',
    kind: 'text',
    page_path: '/',
    page_url: 'http://localhost/',
    locale: 'de',
    anchor: encodeAnchor({ id: 'home:intro' }, 390),
    anchor_label: 'Intro',
    target_media: '',
    body: 'Bitte kürzer',
    files: [],
    ...over,
  }
}

function start(notes: SiteNote[] = []) {
  ui = createNotesUi({ lang: 'de', post: (m) => posted.push(m), reconnect: reconnect as unknown as () => void })
  ui.handle({ t: 'ready', site: { name: 'Demo' }, notes, limits: { max_body: 4000 } })
}

function typeInto(area: HTMLTextAreaElement, value: string) {
  area.value = value
  area.dispatchEvent(new Event('input', { bubbles: true }))
}

beforeEach(() => {
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
  posted = []
  reconnect = vi.fn()
  document.body.innerHTML = `
    <section data-landr-id="home:intro"><p>Intro text</p></section>
    <a id="link" href="/elsewhere"><p id="in-link">Linked paragraph</p></a>
    <header><nav><a id="menu" href="/touren/">Touren</a><button id="burger" type="button">Menü</button></nav></header>
    <a id="marked-link" href="/x" data-landr-id="home:teaser"><span id="marked-text">Teaser</span></a>
    <footer><p id="foot-plain">Impressum</p><p id="foot-marked" data-landr-id="home:footer.text">Kontakt</p></footer>
    <figure data-landr-media="boat.jpg"><img id="boat" src="/boat.jpg" alt="Boat"></figure>`
  let n = 0
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => `blob:test-${++n}`), revokeObjectURL: vi.fn() }))
})

afterEach(() => {
  ui?.dispose()
  vi.useRealTimers()
})

describe('notes mode', () => {
  it('AC-02: a tap on a linked text opens the note there and never follows the link', () => {
    start()
    const linkClick = vi.fn()
    document.getElementById('link')!.addEventListener('click', linkClick)
    button('Wünsche')!.click()
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true })
    document.getElementById('in-link')!.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
    expect(linkClick).not.toHaveBeenCalled()
    expect(q('[data-card="text"]')).not.toBeNull()
    expect(q('.quote')!.textContent).toBe('Linked paragraph')
  })

  it('AC-02: the site menu keeps working in notes mode (nav links, menu button, footer)', () => {
    start()
    button('Wünsche')!.click()
    for (const id of ['menu', 'burger', 'foot-plain']) {
      const ev = new MouseEvent('click', { bubbles: true, cancelable: true })
      document.getElementById(id)!.dispatchEvent(ev)
      expect(ev.defaultPrevented).toBe(false)
    }
    expect(q('[data-card]')).toBeNull()
  })

  it('AC-02: a link inside a marked block is not followed and opens its card, also in the footer', () => {
    start()
    button('Wünsche')!.click()
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true })
    document.getElementById('marked-text')!.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
    expect(q('[data-card="text"]')).not.toBeNull()
    button('Fertig')!.click()
    const foot = new MouseEvent('click', { bubbles: true, cancelable: true })
    document.getElementById('foot-marked')!.dispatchEvent(foot)
    expect(foot.defaultPrevented).toBe(true)
    expect(q('[data-card="text"]')).not.toBeNull()
  })

  it('notes mode survives a page change (flag in sessionStorage next to landr.site)', () => {
    start()
    button('Wünsche')!.click()
    expect(sessionStorage.getItem('landr.site.mode')).toBe('notes')
    ui.dispose()
    start()
    expect(q('.sheet')!.getAttribute('data-sheet')).toBe('bar')
    expect(q('.pill')!.hidden).toBe(false)
    expect(q('.pill')!.getAttribute('aria-pressed')).toBe('true')
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true })
    document.getElementById('in-link')!.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
    // The pill switches the mode off again, for this and the next pages.
    q<HTMLButtonElement>('.pill')!.click()
    expect(sessionStorage.getItem('landr.site.mode')).toBeNull()
  })

  it('the whole-page card says that menu wishes go there', () => {
    start()
    button('Wünsche')!.click()
    button('Ganze Seite')!.click()
    expect(q('[data-menu-hint]')!.textContent).toContain('Wünsche zum Menü')
  })

  it('outside notes mode the page works as usual', () => {
    start()
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true })
    document.getElementById('in-link')!.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(false)
    expect(q('[data-card]')).toBeNull()
  })

  it('AC-02: notes get numbered markers and are sent to the panel as drafts', () => {
    start()
    button('Wünsche')!.click()
    document.querySelector('#in-link')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    typeInto(q<HTMLTextAreaElement>('textarea')!, 'Neuer Text')
    const up = lastOf('upsert')!
    expect(up.note).toMatchObject({ kind: 'text', state: 'draft', body: 'Neuer Text', page_path: '/', locale: 'de' })
    expect(JSON.parse(up.note.anchor)).toMatchObject({ css: '#in-link', text: 'Linked paragraph', v: 1 })
    button('Fertig')!.click()
    document.querySelector('section p')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    typeInto(q<HTMLTextAreaElement>('textarea')!, 'Zweiter')
    button('Fertig')!.click()
    expect(qa('[data-marker]').map((m) => m.textContent)).toEqual(['1', '2'])
  })

  it('AC-02: one note for the whole page, with a page-level marker', () => {
    start()
    button('Wünsche')!.click()
    button('Ganze Seite')!.click()
    expect(q('[data-card="page"]')).not.toBeNull()
    typeInto(q<HTMLTextAreaElement>('textarea')!, 'Mehr Farbe')
    expect(lastOf('upsert')!.note.kind).toBe('page')
    expect(lastOf('focus')!.note?.kind).toBe('page')
    button('Fertig')!.click()
    button('Ganze Seite')!.click()
    expect(q<HTMLTextAreaElement>('textarea')!.value).toBe('Mehr Farbe')
    expect(q('[data-page-markers] [data-marker="1"]')).not.toBeNull()
  })

  it('an empty card creates no draft', () => {
    start()
    button('Wünsche')!.click()
    document.querySelector('section p')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    button('Fertig')!.click()
    expect(lastOf('upsert')).toBeUndefined()
    expect(qa('[data-marker]')).toHaveLength(0)
  })

  it('Escape closes the card and keeps focus inside an open card on Tab', () => {
    start()
    button('Wünsche')!.click()
    document.querySelector('section p')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    const area = q<HTMLTextAreaElement>('textarea')!
    const done = button('Fertig')!
    done.focus()
    q('.sheet')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, composed: true, cancelable: true }))
    expect(ui.root.activeElement).toBe(area)
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }))
    expect(q('[data-card]')).toBeNull()
    expect(q('.sheet')!.getAttribute('data-sheet')).toBe('bar')
  })
})

describe('list, remove and undo', () => {
  it('remove has undo; the panel hears the removal only after the undo time', () => {
    vi.useFakeTimers()
    const n = note()
    start([n])
    button('Wünsche')!.click()
    button('Liste')!.click()
    button('Entfernen')!.click()
    expect(q(`[data-note="${n.id}"]`)).toBeNull()
    expect(q('[data-undo]')).not.toBeNull()
    button('Rückgängig')!.click()
    expect(q(`[data-note="${n.id}"]`)).not.toBeNull()
    expect(lastOf('remove')).toBeUndefined()
    button('Entfernen')!.click()
    vi.advanceTimersByTime(UNDO_MS + 10)
    expect(lastOf('remove')).toEqual({ t: 'remove', id: n.id })
  })

  it('shows customer text as text, never as markup', () => {
    start([note({ body: '<img src=x onerror="window.__pwned=1">', anchor_label: '<b>label</b>' })])
    button('Wünsche')!.click()
    button('Liste')!.click()
    expect(text()).toContain('<img src=x onerror="window.__pwned=1">')
    expect(ui.root.querySelector('.rows img')).toBeNull()
    expect(ui.root.querySelector('.rows b')).toBeNull()
  })

  it('a note whose spot is gone stays listed as "Stelle nicht gefunden" with a page-level marker', () => {
    start([note({ anchor: encodeAnchor({ id: 'home:removed' }, 390) })])
    button('Wünsche')!.click()
    button('Liste')!.click()
    expect(text()).toContain('Stelle nicht gefunden')
    expect(q('[data-page-markers] [data-marker="1"][data-not-found]')).not.toBeNull()
  })

  it('shows only this page\'s notes and counts the rest', () => {
    start([note({ body: 'hier' }), note({ page_path: '/touren/', body: 'dort' }), note({ page_path: '/kontakt/', body: 'da' })])
    button('Wünsche')!.click()
    button('Liste')!.click()
    expect(qa('[data-note]')).toHaveLength(1)
    expect(text()).toContain('2 weitere auf anderen Seiten')
    expect(qa('[data-marker]')).toHaveLength(1)
  })

  it('sent notes are read-only and shown as "gesendet"', () => {
    start([note({ state: 'sent', body: 'alt' })])
    button('Wünsche')!.click()
    button('Liste')!.click()
    expect(q('[data-state="sent"]')!.textContent).toContain('gesendet')
    expect(button('Bearbeiten')).toBeUndefined()
  })
})

describe('send flow', () => {
  it('Absenden is disabled with no drafts, sends once, then shows the success text and an empty list', () => {
    start()
    button('Wünsche')!.click()
    button('Liste')!.click()
    expect(q<HTMLButtonElement>('[data-send]')!.disabled).toBe(true)
    ui.handle({ t: 'ready', site: { name: 'Demo' }, notes: [note()], limits: {} })
    expect(q<HTMLButtonElement>('[data-send]')!.disabled).toBe(false)
    q<HTMLButtonElement>('[data-send]')!.click()
    q<HTMLButtonElement>('[data-send]')!.click()
    expect(posted.filter((m) => m.t === 'send')).toHaveLength(1)
    ui.handle({ t: 'sent', count: 1 })
    expect(text()).toContain('Eure 1 Wünsche sind bei uns')
    expect(q('.rows:not(.sent)')).toBeNull()
    expect(q('[data-state="sent"]')).not.toBeNull()
    expect(q<HTMLButtonElement>('[data-send]')!.disabled).toBe(true)
  })

  it('shows the save state, including the retry text', () => {
    const n = note()
    start([n])
    button('Wünsche')!.click()
    button('Liste')!.click()
    ui.handle({ t: 'saveState', noteId: n.id, state: 'retrying' })
    expect(text()).toContain('noch nicht gespeichert, wir versuchen es erneut')
    ui.handle({ t: 'saveState', noteId: n.id, state: 'saved' })
    expect(text()).toContain('gespeichert')
  })

  it('413 / 429 become next-step texts', () => {
    start()
    ui.handle({ t: 'limit', kind: 'tooLarge' })
    button('Wünsche')!.click()
    expect(text()).toContain('Bitte kürzt den Text auf höchstens 4000 Zeichen')
    ui.handle({ t: 'limit', kind: 'tooMany' })
    expect(text()).toContain('Für heute sind genug Wünsche da')
  })
})

describe('link and connection states', () => {
  it('AC-06: a link that no longer works shows one card and the unsent notes stay visible', () => {
    const n = note({ body: 'Bleibt sichtbar' })
    start([n])
    ui.handle({ t: 'gone' })
    expect(qa('[data-status]')).toHaveLength(1)
    const card = q('[data-status="gone"]')!
    expect(card.querySelector('strong')!.textContent).toBe('Dieser Link ist abgelaufen.')
    expect(card.querySelector('p')!.textContent).toContain('Bitte fordert bei uns einen neuen Link an.')
    expect(text()).toContain('Bleibt sichtbar')
    expect(qa('[data-marker]')).toHaveLength(1)
    expect(q<HTMLButtonElement>('[data-send]')!.disabled).toBe(true)
    ui.handle({ t: 'gone' })
    expect(qa('[data-status]')).toHaveLength(1)
  })

  it('unreachable: one card with a reconnect button, drafts kept', () => {
    start([note({ body: 'lokal' })])
    ui.handle({ t: 'unreachable' })
    expect(q('[data-status="unreachable"]')!.textContent).toContain('Kurz neu verbinden')
    button('Neu verbinden')!.click()
    expect(reconnect).toHaveBeenCalledTimes(1)
    ui.handle({ t: 'ready', site: { name: 'Demo' }, notes: [], limits: {} })
    expect(q('[data-status]')).toBeNull()
    // The draft the panel did not know is handed back to it.
    expect(lastOf('upsert')!.note.body).toBe('lokal')
  })

  it('busy: its own card', () => {
    start()
    ui.handle({ t: 'busy' })
    expect(q('[data-status="busy"]')!.textContent).toContain('Gleich noch einmal versuchen')
    button('Noch einmal')!.click()
    expect(reconnect).toHaveBeenCalledTimes(1)
  })
})

describe('picture replacement', () => {
  function pictureNote() {
    start()
    button('Wünsche')!.click()
    document.getElementById('boat')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    const focus = lastOf('focus')!
    expect(focus.note).toMatchObject({ kind: 'picture', target_media: 'boat.jpg' })
    return focus.note!
  }

  it('AC-03: the picked picture shows in place, marked "Euer Vorschlag", with Vorher / Nachher', () => {
    const n = pictureNote()
    ui.handle({ t: 'file', noteId: n.id, file: { id: 'f1', original_name: 'neu.jpg' } })
    expect(q('[data-tile="loading"]')).not.toBeNull()
    ui.handle({ t: 'preview', noteId: n.id, fileId: 'f1', name: 'neu.jpg', blob: new Blob(['x'], { type: 'image/jpeg' }) })
    const img = document.getElementById('boat') as HTMLImageElement
    expect(img.getAttribute('src')).toBe('blob:test-1')
    const badge = q('[data-badge]')!
    expect(badge.textContent).toContain('Euer Vorschlag')
    expect(badge.textContent).toContain('Vorher')
    expect(badge.textContent).toContain('Nachher')
  })

  it('Vorher / Nachher chips un-pick on a second click', () => {
    const n = pictureNote()
    ui.handle({ t: 'file', noteId: n.id, file: { id: 'f1', original_name: 'neu.jpg' } })
    ui.handle({ t: 'preview', noteId: n.id, fileId: 'f1', name: 'neu.jpg', blob: new Blob(['x']) })
    const img = document.getElementById('boat') as HTMLImageElement
    const vorher = () => qa('.card .chip').find((b) => b.textContent === 'Vorher')!
    vorher().click()
    expect(vorher().getAttribute('aria-pressed')).toBe('true')
    expect(img.getAttribute('src')).toBe('/boat.jpg')
    vorher().click()
    expect(vorher().getAttribute('aria-pressed')).toBe('false')
    expect(img.getAttribute('src')).toBe('blob:test-1')
  })

  it('removing the note restores the original picture; a failed preview shows a placeholder tile', () => {
    vi.useFakeTimers()
    const n = pictureNote()
    ui.handle({ t: 'file', noteId: n.id, file: { id: 'f1', original_name: 'neu.jpg' } })
    ui.handle({ t: 'previewFailed', noteId: n.id, fileId: 'f1', name: 'neu.jpg' })
    expect(q('[data-tile="failed"]')!.textContent).toContain('neu.jpg')
    ui.handle({ t: 'preview', noteId: n.id, fileId: 'f1', name: 'neu.jpg', blob: new Blob(['x']) })
    const img = document.getElementById('boat') as HTMLImageElement
    expect(img.getAttribute('src')).not.toBe('/boat.jpg')
    button('Entfernen')!.click()
    expect(img.getAttribute('src')).toBe('/boat.jpg')
  })
})
