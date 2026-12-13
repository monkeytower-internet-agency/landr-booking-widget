/**
 * Website notes, page side UI: the "Wünsche" pill, notes mode, the bottom
 * sheet (bar, note card, list), numbered markers, picture previews in place
 * and the cards for the link and connection states.
 *
 * Everything lives in a shadow root (site CSS cannot reach it) on one host
 * element. Text is only ever set through textContent. The UI talks to the
 * panel through `post` and hears it through `handle`; the bridge does the
 * postMessage part.
 */
import { normaliseNote } from '../../../contracts/site-notes-protocol'
import type {
  AnchorTarget,
  LimitKind,
  Limits,
  NoteKind,
  PageToPanel,
  PanelToPage,
  SaveState,
  SiteNote,
  UiLang,
} from '../../../contracts/site-notes-protocol'
import { storeMode, storedMode } from '../storage'
import { installCapture } from './capture'
import type { Capture } from './capture'
import * as preview from './preview'
import { decodeAnchor, describe, encodeAnchor, find, labelOf, mediaName, pictureOf } from './resolve'
import { fill, pageStrings } from './strings'
import type { PageStrings } from './strings'
import { STYLE } from './style'

export const UNDO_MS = 6000
/** A menu tap with unsaved changes waits this long for the panel, then navigates anyway. */
export const LEAVE_WAIT_MS = 3000
const DEFAULT_MAX_BODY = 4000

type Sheet = 'closed' | 'bar' | 'card' | 'list'
type Status =
  | { k: 'gone' }
  | { k: 'unreachable' }
  | { k: 'busy' }
  | { k: 'sent'; n: number }
  | { k: 'limit'; kind: LimitKind }
  | null

interface PreviewTile {
  state: 'loading' | 'ready' | 'failed'
  name: string
  url?: string
}

export interface NotesUiOptions {
  doc?: Document
  win?: Window
  lang: UiLang
  /** Sends a message to the panel. */
  post: (msg: PageToPanel) => void
  /** Reconnect the panel (reload it and say hello again). */
  reconnect: () => void
  /** Leave the page for `url` (tests replace it). */
  navigate?: (url: string) => void
  /** Panel URL for the iframe; omitted in tests (no iframe then). */
  panelUrl?: string
}

export interface NotesUi {
  handle(msg: PanelToPage): void
  /** The shadow host (tests and the bridge use it). */
  host: HTMLElement
  root: ShadowRoot
  iframe: HTMLIFrameElement | null
  dispose(): void
}

type Child = Node | string | null | false | undefined

function newId(win: Window): string {
  const c = win.crypto
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  const b = new Uint8Array(16)
  c.getRandomValues(b)
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x40
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function createNotesUi(opts: NotesUiOptions): NotesUi {
  const doc = opts.doc ?? document
  const win = opts.win ?? window
  const t: PageStrings = pageStrings(opts.lang)

  // ---------------------------------------------------------------- state
  let ready = false
  let gone = false
  let sheet: Sheet = 'closed'
  let status: Status = null
  let notes: SiteNote[] = []
  let limits: Limits = {}
  let editing: SiteNote | null = null
  let sending = false
  /** Drafts handed to the panel by Absenden: read-only until the answer. */
  let sendingIds: Set<string> | null = null
  const uploads = new Set<string>()
  const held = new Map<string, LimitKind>()
  let flushWaiters: (() => void)[] = []
  let panelHeight = 0
  let hovered: Element | null = null
  let markersKey = ''
  let undo: { note: SiteNote; index: number; timer: ReturnType<typeof setTimeout> } | null = null
  const saveStates = new Map<string, SaveState>()
  const tiles = new Map<string, PreviewTile>()
  const swapped = new Map<string, HTMLImageElement>()
  const choice = new Map<string, 'before' | 'after' | null>()

  const path = () => win.location.pathname
  const pageUrl = () => win.location.origin + win.location.pathname
  const viewport = () => win.innerWidth || doc.documentElement.clientWidth || 0
  const maxBody = () => limits.max_body ?? DEFAULT_MAX_BODY

  // ---------------------------------------------------------------- DOM
  const host = doc.createElement('div')
  host.setAttribute('data-landr-notes', '')
  host.style.cssText = 'all:initial;position:absolute;top:0;left:0;width:0;height:0;z-index:2147483647;'
  const root = host.attachShadow({ mode: 'open' })

  function h<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: {
      class?: string
      text?: string
      attrs?: Record<string, string>
      on?: Partial<Record<'click' | 'input' | 'keydown', (e: Event) => void>>
    } = {},
    children: Child[] = [],
  ): HTMLElementTagNameMap[K] {
    const el = doc.createElement(tag)
    if (props.class) el.className = props.class
    if (props.text !== undefined) el.textContent = props.text
    for (const [k, v] of Object.entries(props.attrs ?? {})) el.setAttribute(k, v)
    for (const [k, fn] of Object.entries(props.on ?? {})) if (fn) el.addEventListener(k, fn)
    for (const c of children) {
      if (c === null || c === false || c === undefined) continue
      el.append(typeof c === 'string' ? doc.createTextNode(c) : c)
    }
    return el
  }

  const style = h('style', { text: STYLE })
  const layer = h('div', { class: 'layer' })
  const outline = h('div', { class: 'outline', attrs: { 'aria-hidden': 'true' } })
  const spacer = h('div', { class: 'spacer', attrs: { 'aria-hidden': 'true' } })
  // The pill stays visible in notes mode (above the bar) and switches the mode on and off.
  const pill = h('button', {
    class: 'pill',
    attrs: { type: 'button', 'aria-pressed': 'false' },
    on: { click: () => (sheet === 'closed' ? openBar() : closeAll()) },
  })
  const content = h('div', { class: 'content' })
  const slot = h('div', { class: 'slot' })
  const footer = h('div', { class: 'footer' })
  const live = h('div', { class: 'sr', attrs: { 'aria-live': 'polite' } })
  const panel = h('div', { class: 'sheet', attrs: { role: 'dialog', 'aria-modal': 'false', 'aria-label': t.pill } }, [content, slot, footer])
  let iframe: HTMLIFrameElement | null = null
  if (opts.panelUrl) {
    iframe = h('iframe', { attrs: { title: t.pill, allow: '' } })
    slot.append(iframe)
  }
  root.append(style, spacer, layer, outline, pill, panel, live)
  doc.body.append(host)

  // ---------------------------------------------------------------- helpers
  const visibleNotes = () => notes.filter((n) => n.page_path === path())
  const drafts = () => notes.filter((n) => n.state === 'draft')
  const isOpen = (n: SiteNote) => n.state === 'draft' && !gone
  const editable = (n: SiteNote) => isOpen(n) && !sendingIds?.has(n.id)
  const numberOf = (n: SiteNote) => visibleNotes().indexOf(n) + 1

  function targetFor(n: SiteNote): Element | null {
    const a = decodeAnchor(n.anchor)
    if (!a || 'page' in a) return null
    const target: AnchorTarget = 'media' in a ? { media: a.media } : 'id' in a ? { id: a.id } : { css: a.css, text: a.text }
    return find(target, doc)
  }

  function upsert(n: SiteNote) {
    if (!editable(n)) return
    held.delete(n.id)
    saveStates.set(n.id, 'saving')
    opts.post({ t: 'upsert', note: n })
  }

  function ensureListed(n: SiteNote) {
    if (!notes.some((x) => x.id === n.id)) notes.push(n)
  }

  function announce(text: string) {
    live.textContent = text
  }

  // ---------------------------------------------------------------- capture
  const capture: Capture = installCapture(
    doc,
    host,
    (el) => openCardFor(el),
    (el) => {
      hovered = el
      placeOutline()
    },
    (a) => leaveVia(a),
  )

  // ---------------------------------------------------------------- leaving the page
  /** Unsaved text, a save being retried, a removal not yet handed over, or an upload running. */
  function hasPending(): boolean {
    if (undo || uploads.size > 0) return true
    for (const n of notes) {
      if (n.state !== 'draft' || held.has(n.id)) continue
      const st = saveStates.get(n.id)
      if (st === 'saving' || st === 'retrying') return true
    }
    return false
  }

  /** Ask the panel to save everything now; resolves on `flushed` or after LEAVE_WAIT_MS. */
  function flushPanel(): Promise<void> {
    commitUndo()
    return new Promise((resolve) => {
      const timer = setTimeout(done, LEAVE_WAIT_MS)
      function done() {
        clearTimeout(timer)
        flushWaiters = flushWaiters.filter((w) => w !== done)
        resolve()
      }
      flushWaiters.push(done)
      opts.post({ t: 'flush' })
    })
  }

  /**
   * A menu link tapped in notes mode. With nothing waiting it navigates as
   * usual (returns false). Otherwise the tap is held, the panel saves, and
   * then (or after 3 s) the page goes to the link.
   */
  function leaveVia(a: HTMLAnchorElement): boolean {
    if (!ready || gone || !hasPending()) return false
    let url: URL
    try {
      url = new URL(a.href, doc.baseURI)
    } catch {
      return false
    }
    const here = win.location
    if (url.origin === here.origin && url.pathname === here.pathname && url.search === here.search && url.hash) return false
    const go = opts.navigate ?? ((u: string) => win.location.assign(u))
    void flushPanel().then(() => go(url.href))
    return true
  }

  const onPageHide = () => {
    if (!ready || gone) return
    commitUndo()
    opts.post({ t: 'flush' })
  }
  const onVisibility = () => {
    if (doc.visibilityState === 'hidden') onPageHide()
  }
  win.addEventListener('pagehide', onPageHide)
  doc.addEventListener('visibilitychange', onVisibility)

  function syncCapture() {
    capture.setActive(ready && !gone && (sheet === 'bar' || sheet === 'card'))
  }

  // ---------------------------------------------------------------- actions
  function openBar() {
    if (sheet === 'closed') status = status?.k === 'sent' ? null : status
    sheet = 'bar'
    storeMode(true)
    render()
  }

  function closeAll() {
    storeMode(false)
    focusPanel(null)
    editing = null
    sheet = 'closed'
    render()
    pill.focus()
  }

  function openList() {
    focusPanel(null)
    editing = null
    sheet = 'list'
    render()
  }

  function newNote(kind: NoteKind, anchor: string, label: string, media: string): SiteNote {
    return {
      id: newId(win),
      state: 'draft',
      kind,
      page_path: path(),
      page_url: pageUrl(),
      locale: opts.lang,
      anchor,
      anchor_label: label.slice(0, 200),
      target_media: media.slice(0, 500),
      body: '',
      files: [],
    }
  }

  function openCardFor(el: Element) {
    if (!ready || gone) return
    const pic = pictureOf(el)
    const target = describe(el)
    const anchor = encodeAnchor(target, viewport())
    const existing = visibleNotes().find((n) => {
      const found = targetFor(n)
      return found !== null && found === (pic ?? el)
    })
    const n = existing ?? newNote(pic ? 'picture' : 'text', anchor, labelOf(el), pic ? mediaName(pic) : '')
    openCard(n)
  }

  function openPageNote() {
    if (!ready || gone) return
    const existing = visibleNotes().find((n) => n.kind === 'page')
    openCard(existing ?? newNote('page', encodeAnchor({ page: true }, viewport()), t.pageNote, ''))
  }

  function openCard(n: SiteNote) {
    editing = n
    sheet = 'card'
    status = status?.k === 'sent' ? null : status
    focusPanel(n)
    render()
    // Bring the spot to the top of the screen, above the card, so she sees it
    // (and a picture preview) while writing. The spacer lets short pages scroll that far.
    const target = targetFor(n)
    if (target) {
      const top = target.getBoundingClientRect().top + win.scrollY - 12
      if (typeof win.scrollTo === 'function') win.scrollTo({ top: Math.max(0, top), behavior: 'instant' as ScrollBehavior })
    }
    const area = content.querySelector('textarea')
    area?.focus({ preventScroll: true })
  }

  function focusPanel(n: SiteNote | null) {
    opts.post({ t: 'focus', note: n && n.kind !== 'text' && isOpen(n) ? n : null })
  }

  function closeCard() {
    focusPanel(null)
    editing = null
    sheet = 'bar'
    render()
  }

  function removeNote(n: SiteNote) {
    commitUndo()
    const index = notes.indexOf(n)
    if (index < 0) {
      closeCard()
      return
    }
    notes.splice(index, 1)
    const img = swapped.get(n.id)
    if (img) preview.restore(img)
    swapped.delete(n.id)
    const timer = setTimeout(commitUndo, UNDO_MS)
    undo = { note: n, index, timer }
    if (editing === n) {
      focusPanel(null)
      editing = null
      sheet = sheet === 'card' ? 'bar' : sheet
    }
    announce(t.removed)
    render()
  }

  function commitUndo() {
    if (!undo) return
    clearTimeout(undo.timer)
    const { note } = undo
    undo = null
    opts.post({ t: 'remove', id: note.id })
    for (const f of note.files ?? []) {
      const tile = tiles.get(f.id)
      if (tile?.url) URL.revokeObjectURL(tile.url)
      tiles.delete(f.id)
    }
    render()
  }

  function undoRemove() {
    if (!undo) return
    clearTimeout(undo.timer)
    const { note, index } = undo
    undo = null
    notes.splice(Math.min(index, notes.length), 0, note)
    applySwap(note)
    render()
  }

  function removeFile(n: SiteNote, fileId: string) {
    n.files = (n.files ?? []).filter((f) => f.id !== fileId)
    const tile = tiles.get(fileId)
    if (tile?.url) URL.revokeObjectURL(tile.url)
    tiles.delete(fileId)
    const img = swapped.get(n.id)
    if (img && n.kind === 'picture') {
      preview.restore(img)
      swapped.delete(n.id)
      applySwap(n)
    }
    opts.post({ t: 'removeFile', noteId: n.id, fileId })
    render()
  }

  function send() {
    if (sending || gone || drafts().length === 0) return
    commitUndo()
    sending = true
    sendingIds = new Set(drafts().map((n) => n.id))
    opts.post({ t: 'send' })
    render()
  }

  /** Show the newest ready preview of a picture note in place of its picture. */
  function applySwap(n: SiteNote) {
    if (n.kind !== 'picture') return
    const files = n.files ?? []
    for (let i = files.length - 1; i >= 0; i -= 1) {
      const tile = tiles.get(files[i]!.id)
      if (tile?.state !== 'ready' || !tile.url) continue
      const el = targetFor(n)
      const img = el ? pictureOf(el) : null
      if (!img) return
      preview.swap(img, tile.url)
      swapped.set(n.id, img)
      const c = choice.get(n.id) ?? 'after'
      preview.show(img, c === 'before' ? 'before' : 'after')
      return
    }
  }

  function setChoice(n: SiteNote, value: 'before' | 'after') {
    // Radio-like: a second click on the picked chip un-picks it (back to the suggestion).
    const next = choice.get(n.id) === value ? null : value
    choice.set(n.id, next)
    const img = swapped.get(n.id)
    if (img) preview.show(img, next === 'before' ? 'before' : 'after')
    render()
  }

  // ---------------------------------------------------------------- panel messages
  function handle(msg: PanelToPage) {
    switch (msg.t) {
      case 'ready': {
        ready = true
        markersKey = ''
        if (status?.k === 'unreachable' || status?.k === 'busy') status = null
        limits = msg.limits
        const server = msg.notes.map(normaliseNote)
        const ids = new Set(server.map((n) => n.id))
        const localOnly = notes.filter((n) => !ids.has(n.id) && n.state === 'draft')
        notes = [...server, ...localOnly]
        for (const n of server) {
          for (const f of n.files ?? []) if (!tiles.has(f.id)) tiles.set(f.id, { state: 'loading', name: f.original_name ?? '' })
        }
        // Drafts kept on the page while the panel was away go back to it.
        for (const n of localOnly) upsert(n)
        // Notes mode stays on across the pages of the visit.
        if (sheet === 'closed' && storedMode()) sheet = 'bar'
        break
      }
      case 'session':
        break
      case 'saveState':
        saveStates.set(msg.noteId, msg.state)
        break
      case 'file': {
        const n = notes.find((x) => x.id === msg.noteId) ?? (editing?.id === msg.noteId ? editing : null)
        if (!n) return
        ensureListed(n)
        const old = n.kind === 'picture' ? (n.files ?? []).filter((f) => f.id !== msg.file.id) : []
        n.files = [...(n.files ?? []).filter((f) => f.id !== msg.file.id), msg.file]
        if (!tiles.has(msg.file.id)) tiles.set(msg.file.id, { state: 'loading', name: msg.file.original_name ?? '' })
        // A picture note shows one suggestion: a newer pick replaces the older one.
        for (const f of old) removeFile(n, f.id)
        break
      }
      case 'preview': {
        const prev = tiles.get(msg.fileId)
        if (prev?.url) URL.revokeObjectURL(prev.url)
        tiles.set(msg.fileId, { state: 'ready', name: msg.name, url: URL.createObjectURL(msg.blob) })
        const n = notes.find((x) => x.id === msg.noteId)
        if (n) applySwap(n)
        break
      }
      case 'previewFailed':
        tiles.set(msg.fileId, { state: 'failed', name: msg.name })
        break
      case 'sent': {
        sending = false
        sendingIds = null
        // Only what the panel reports as handed in; held drafts and drafts made meanwhile stay drafts.
        const ids = new Set(msg.ids)
        for (const n of notes) if (n.state === 'draft' && ids.has(n.id)) n.state = 'sent'
        if (msg.count > 0) {
          status = { k: 'sent', n: msg.count }
          announce(fill(t.sentDone, { n: msg.count }))
        }
        if (sheet === 'closed') sheet = 'list'
        break
      }
      case 'flushed': {
        const waiting = flushWaiters
        flushWaiters = []
        waiting.forEach((w) => w())
        break
      }
      case 'uploading':
        if (msg.running) uploads.add(msg.noteId)
        else uploads.delete(msg.noteId)
        break
      case 'gone':
        gone = true
        sending = false
        sendingIds = null
        status = { k: 'gone' }
        focusPanel(null)
        editing = null
        sheet = 'list'
        break
      case 'unreachable':
        sending = false
        sendingIds = null
        status = { k: 'unreachable' }
        if (sheet === 'closed') sheet = 'bar'
        break
      case 'busy':
        sending = false
        sendingIds = null
        status = { k: 'busy' }
        if (sheet === 'closed') sheet = 'bar'
        break
      case 'limit':
        status = { k: 'limit', kind: msg.kind }
        if (msg.noteId) held.set(msg.noteId, msg.kind)
        break
      case 'size':
        panelHeight = msg.height
        break
    }
    render()
  }

  // ---------------------------------------------------------------- rendering
  function btn(text: string, onClick: () => void, cls = 'btn', attrs: Record<string, string> = {}) {
    return h('button', { class: cls, text, attrs: { type: 'button', ...attrs }, on: { click: onClick } })
  }

  function statusView(): HTMLElement | null {
    if (!status) return null
    switch (status.k) {
      case 'gone':
        return h('div', { class: 'status', attrs: { role: 'status', 'data-status': 'gone' } }, [
          h('strong', { text: t.goneTitle }),
          h('p', { text: t.goneBody }),
        ])
      case 'unreachable':
        return h('div', { class: 'status', attrs: { role: 'status', 'data-status': 'unreachable' } }, [
          h('strong', { text: t.unreachableTitle }),
          h('p', { text: t.unreachableBody }),
          btn(t.reconnect, () => {
            status = null
            ready = false
            render()
            opts.reconnect()
          }, 'btn primary'),
        ])
      case 'busy':
        return h('div', { class: 'status', attrs: { role: 'status', 'data-status': 'busy' } }, [
          h('strong', { text: t.busyTitle }),
          h('p', { text: t.busyBody }),
          btn(t.again, () => {
            status = null
            ready = false
            render()
            opts.reconnect()
          }, 'btn primary'),
        ])
      case 'sent':
        return h('div', { class: 'status ok', attrs: { role: 'status', 'data-status': 'sent' } }, [
          h('strong', { text: fill(t.sentDone, { n: status.n }) }),
        ])
      case 'limit':
        return h('div', { class: 'status', attrs: { role: 'status', 'data-status': 'limit' } }, [
          h('p', { text: status.kind === 'tooLarge' ? fill(t.tooLarge, { max: maxBody() }) : t.tooMany }),
        ])
    }
  }

  function undoView(): HTMLElement | null {
    if (!undo) return null
    return h('div', { class: 'undo', attrs: { 'data-undo': '' } }, [h('span', { text: t.removed }), btn(t.undo, undoRemove, 'btn link')])
  }

  function saveLabel(n: SiteNote): string {
    if (n.state !== 'draft') return t.sentLabel
    const h = held.get(n.id)
    if (h) return h === 'tooLarge' ? t.heldTooLarge : t.heldTooMany
    if (sendingIds?.has(n.id)) return t.sending
    const s = saveStates.get(n.id)
    if (s === 'saving') return t.saving
    if (s === 'retrying') return t.retrying
    if (s === 'saved') return t.saved
    return ''
  }

  function tileView(n: SiteNote, fileId: string): HTMLElement {
    const tile = tiles.get(fileId) ?? { state: 'loading' as const, name: '' }
    const img =
      tile.state === 'ready' && tile.url
        ? h('img', { attrs: { src: tile.url, alt: tile.name } })
        : h('span', { class: tile.state === 'loading' ? 'skeleton' : 'placeholder', text: tile.state === 'loading' ? t.previewLoading : fill(t.previewSaved, { name: tile.name }) })
    return h('div', { class: 'tile', attrs: { 'data-tile': tile.state } }, [
      img,
      isOpen(n) ? btn(t.removeFile, () => removeFile(n, fileId), 'btn link small') : null,
    ])
  }

  function cardView(n: SiteNote): Child[] {
    const title = n.kind === 'page' ? t.cardPage : n.kind === 'picture' ? t.cardPicture : t.cardText
    const id = `landr-body-${n.id}`
    const area = h('textarea', {
      attrs: { id, rows: '4', maxlength: String(maxBody()), placeholder: t.bodyPlaceholder },
      on: {
        input: (e) => {
          const v = (e.target as HTMLTextAreaElement).value
          n.body = v
          if (v.trim() || (n.files ?? []).length) ensureListed(n)
          if (notes.includes(n)) upsert(n)
          renderMarkers()
          saveLine.textContent = saveLabel(n)
          renderFooter()
        },
      },
    })
    area.value = n.body
    if (!editable(n)) area.readOnly = true
    const saveLine = h('span', { class: 'save', attrs: { 'data-save': '' }, text: saveLabel(n) })
    const files = n.files ?? []
    const num = notes.includes(n) ? numberOf(n) : visibleNotes().length + 1
    const choiceNow = choice.get(n.id) ?? 'after'
    return [
      h('div', { class: 'card', attrs: { 'data-card': n.kind } }, [
        h('div', { class: 'card-head' }, [
          h('span', { class: 'num', text: String(num) }),
          h('h2', { text: title }),
        ]),
        n.anchor_label && n.kind !== 'page' ? h('p', { class: 'quote', text: n.anchor_label }) : null,
        h('label', { class: 'label', text: t.bodyLabel, attrs: { for: id } }),
        area,
        n.kind === 'picture' && isOpen(n) && files.length === 0 ? h('p', { class: 'hint', text: t.pictureHint }) : null,
        n.kind === 'page' && isOpen(n) ? h('p', { class: 'hint', attrs: { 'data-menu-hint': '' }, text: t.menuHint }) : null,
        n.kind === 'page' && isOpen(n) ? h('p', { class: 'hint', text: t.pageFilesHint }) : null,
        n.kind === 'picture' && swapped.has(n.id)
          ? h('div', { class: 'chips', attrs: { role: 'group', 'aria-label': t.suggestion } }, [
              btn(t.before, () => setChoice(n, 'before'), 'chip', { 'aria-pressed': String(choiceNow === 'before') }),
              btn(t.after, () => setChoice(n, 'after'), 'chip', { 'aria-pressed': String(choiceNow === 'after') }),
            ])
          : null,
        files.length ? h('div', { class: 'tiles' }, files.map((f) => tileView(n, f.id))) : null,
        saveLine,
      ]),
    ]
  }

  function noteRow(n: SiteNote): HTMLElement {
    const notFound = n.kind !== 'page' && targetFor(n) === null
    const label = n.kind === 'page' ? t.pageNote : n.anchor_label || (n.kind === 'picture' ? t.picture : '')
    return h('li', { class: 'row', attrs: { 'data-note': n.id, 'data-state': n.state } }, [
      h('span', { class: `num${n.state === 'draft' ? '' : ' muted'}`, text: String(numberOf(n)) }),
      h('div', { class: 'row-main' }, [
        h('span', { class: 'row-label', text: label }),
        n.body ? h('span', { class: 'row-body', text: n.body }) : null,
        notFound ? h('span', { class: 'tag', text: t.notFound }) : null,
        h('span', { class: 'save', text: saveLabel(n) }),
      ]),
      editable(n)
        ? h('div', { class: 'row-actions' }, [
            btn(t.edit, () => openCard(n), 'btn link small'),
            btn(t.remove, () => removeNote(n), 'btn link small'),
          ])
        : null,
    ])
  }

  function listView(): Child[] {
    const mine = visibleNotes()
    const open = mine.filter((n) => n.state === 'draft')
    const done = mine.filter((n) => n.state !== 'draft')
    const elsewhere = notes.filter((n) => n.page_path !== path() && n.state === 'draft').length
    return [
      h('h2', { text: t.listTitle }),
      open.length === 0 && done.length === 0 && !gone ? h('p', { class: 'hint', text: t.listEmpty }) : null,
      open.length ? h('ol', { class: 'rows' }, open.map(noteRow)) : null,
      done.length ? h('ol', { class: 'rows sent' }, done.map(noteRow)) : null,
      elsewhere ? h('p', { class: 'hint', attrs: { 'data-elsewhere': '' }, text: fill(t.otherPages, { n: elsewhere }) }) : null,
    ]
  }

  function renderFooter() {
    const buttons: HTMLElement[] = []
    if (sheet === 'bar') {
      if (ready && !gone) {
        buttons.push(btn(t.wholePage, openPageNote))
        buttons.push(btn(`${t.list} (${drafts().length})`, openList))
      }
      buttons.push(btn(t.done, closeAll, 'btn primary'))
    } else if (sheet === 'card' && editing) {
      const n = editing
      if (notes.includes(n) && editable(n)) buttons.push(btn(t.remove, () => removeNote(n)))
      buttons.push(btn(t.done, closeCard, 'btn primary'))
    } else if (sheet === 'list') {
      const sendBtn = btn(sending ? t.sending : t.send, send, 'btn primary', { 'data-send': '' })
      if (sending || gone || drafts().length === 0) sendBtn.setAttribute('disabled', '')
      buttons.push(btn(t.close, ready && !gone ? () => {
        sheet = 'bar'
        render()
      } : closeAll))
      buttons.push(sendBtn)
    }
    footer.replaceChildren(...buttons)
  }

  function renderContent() {
    const parts: Child[] = [statusView(), undoView()]
    if (sheet === 'bar') {
      parts.push(h('p', { class: 'hint lead', text: ready ? t.hint : gone ? '' : t.connecting }))
      if (ready && !gone) parts.push(h('p', { class: 'hint', text: t.modeOn }))
    } else if (sheet === 'card' && editing) {
      parts.push(...cardView(editing))
    } else if (sheet === 'list') {
      parts.push(...listView())
    }
    content.replaceChildren(...parts.filter((p): p is Node => p instanceof Node))
  }

  function placeOutline() {
    const el = sheet === 'card' && editing ? targetFor(editing) : capture.isActive() ? hovered : null
    if (!el) {
      outline.style.display = 'none'
      return
    }
    const r = el.getBoundingClientRect()
    outline.style.display = 'block'
    outline.style.transform = `translate(${r.left + win.scrollX - 3}px, ${r.top + win.scrollY - 3}px)`
    outline.style.width = `${r.width + 6}px`
    outline.style.height = `${r.height + 6}px`
  }

  function renderMarkers() {
    const items: HTMLElement[] = []
    const pageLevel: HTMLElement[] = []
    for (const n of visibleNotes()) {
      const num = numberOf(n)
      const marker = btn(String(num), () => (isOpen(n) ? openCard(n) : openList()), `marker${n.state === 'draft' ? '' : ' muted'}`, {
        'aria-label': fill(t.markerLabel, { n: num }),
        'data-marker': String(num),
      })
      const el = n.kind === 'page' ? null : targetFor(n)
      if (!el) {
        if (n.kind !== 'page') marker.setAttribute('data-not-found', '')
        pageLevel.push(marker)
        continue
      }
      const r = el.getBoundingClientRect()
      marker.style.transform = `translate(${Math.max(0, r.left + win.scrollX - 10)}px, ${Math.max(0, r.top + win.scrollY - 10)}px)`
      items.push(marker)
      const img = swapped.get(n.id)
      if (img && img === el) {
        const c = choice.get(n.id) ?? 'after'
        const badge = h('div', { class: 'badge', attrs: { 'data-badge': '' } }, [
          h('span', { class: 'badge-label', text: t.suggestion }),
          btn(t.before, () => setChoice(n, 'before'), 'chip', { 'aria-pressed': String(c === 'before') }),
          btn(t.after, () => setChoice(n, 'after'), 'chip', { 'aria-pressed': String(c === 'after') }),
        ])
        badge.style.transform = `translate(${r.left + win.scrollX + 22}px, ${r.top + win.scrollY + 6}px)`
        items.push(badge)
      }
    }
    if (pageLevel.length) {
      const strip = h('div', { class: 'page-markers', attrs: { 'data-page-markers': '' } }, pageLevel)
      strip.style.transform = `translate(${win.scrollX + 8}px, ${win.scrollY + 8}px)`
      items.push(strip)
    }
    // Skip the DOM swap when nothing moved or changed: relayouts (resize, image
    // loads) would otherwise replace the buttons under the customer's finger.
    const key = items.map((el) => el.outerHTML).join('')
    if (key !== markersKey) {
      markersKey = key
      layer.replaceChildren(...items)
    }
    placeOutline()
  }

  /** Room below the page's end while the sheet is open, so any spot can scroll above it. */
  function placeSpacer() {
    const open = sheet !== 'closed'
    const bottom = doc.body.getBoundingClientRect().bottom + win.scrollY
    spacer.style.transform = `translateY(${Math.max(0, bottom)}px)`
    spacer.style.height = open ? `${Math.ceil(panel.getBoundingClientRect().height)}px` : '0px'
  }

  function render() {
    const count = drafts().length
    pill.replaceChildren(h('span', { text: t.pill }), ...(count ? [h('span', { class: 'count', text: String(count) })] : []))
    pill.hidden = sheet !== 'closed' && sheet !== 'bar'
    pill.setAttribute('aria-pressed', String(sheet === 'bar'))
    panel.setAttribute('data-sheet', sheet)
    panel.setAttribute('aria-modal', String(sheet === 'card' || sheet === 'list'))
    const showSlot = sheet === 'card' && !!editing && editing.kind !== 'text' && isOpen(editing) && ready
    slot.style.height = showSlot ? `${panelHeight || 56}px` : '0px'
    slot.style.visibility = showSlot ? 'visible' : 'hidden'
    renderContent()
    renderFooter()
    renderMarkers()
    placeSpacer()
    // In notes mode the pill sits just above the bar.
    pill.style.bottom = sheet === 'bar' ? `${Math.ceil(panel.getBoundingClientRect().height) + 12}px` : ''
    syncCapture()
  }

  // ---------------------------------------------------------------- keyboard + layout
  function focusables(): HTMLElement[] {
    const inside = Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]), textarea, input, [tabindex]:not([tabindex="-1"])'))
    if (iframe && slot.style.visibility === 'visible') {
      // Keep document order: content, then the panel iframe, then the footer.
      const footerFirst = inside.findIndex((el) => footer.contains(el))
      inside.splice(footerFirst < 0 ? inside.length : footerFirst, 0, iframe)
    }
    return inside
  }

  const onKey = (e: KeyboardEvent) => {
    if (sheet === 'closed') return
    if (e.key === 'Escape') {
      e.preventDefault()
      if (sheet === 'card') closeCard()
      else if (sheet === 'list' && ready && !gone) {
        sheet = 'bar'
        render()
      } else closeAll()
      return
    }
    if (e.key !== 'Tab' || (sheet !== 'card' && sheet !== 'list')) return
    const items = focusables()
    if (!items.length) return
    const first = items[0]!
    const last = items[items.length - 1]!
    const active = root.activeElement
    if (e.shiftKey && (active === first || !panel.contains(active))) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && (active === last || !panel.contains(active))) {
      e.preventDefault()
      first.focus()
    }
  }
  root.addEventListener('keydown', onKey as EventListener)

  const vv = win.visualViewport
  const onViewport = () => {
    if (!vv) return
    const covered = Math.max(0, win.innerHeight - vv.height - vv.offsetTop)
    panel.style.bottom = `${covered}px`
  }
  vv?.addEventListener('resize', onViewport)
  vv?.addEventListener('scroll', onViewport)

  let raf = 0
  const relayout = () => {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(() => renderMarkers())
  }
  win.addEventListener('resize', relayout)
  win.addEventListener('load', relayout)
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(relayout) : null
  ro?.observe(doc.body)

  render()

  return {
    handle,
    host,
    root,
    iframe,
    dispose() {
      capture.dispose()
      root.removeEventListener('keydown', onKey as EventListener)
      vv?.removeEventListener('resize', onViewport)
      vv?.removeEventListener('scroll', onViewport)
      win.removeEventListener('resize', relayout)
      win.removeEventListener('load', relayout)
      win.removeEventListener('pagehide', onPageHide)
      doc.removeEventListener('visibilitychange', onVisibility)
      ro?.disconnect()
      if (undo) clearTimeout(undo.timer)
      host.remove()
    },
  }
}
