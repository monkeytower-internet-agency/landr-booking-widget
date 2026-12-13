/**
 * Website notes panel controller. Holds the session and talks to the API.
 *
 * Origin rule: the panel locks onto the origin of the first valid `hello`
 * whose source is its parent window, sends exactly that origin to
 * POST /session (the API checks it against the site's addresses), and from
 * then on ignores every message from any other origin or window. It posts only
 * to that origin, never to '*'.
 */
import { isPageToPanel, purposeOf } from '../../contracts/site-notes-protocol'
import type { Limits, NoteFields, PageToPanel, PanelToPage, SiteNote, UiLang } from '../../contracts/site-notes-protocol'
import { createApi } from './api'
import type { Api } from './api'
import { createAutosave } from './autosave'
import { createSender } from './send'
import { createUploader } from './upload'
import type { UploadOutcome } from './upload'

export interface PanelDeps {
  /** Where messages arrive (the panel's own window). */
  win: Pick<Window, 'addEventListener' | 'removeEventListener'>
  /** The panel's document (its own page-leave signal); optional in tests. */
  doc?: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'>
  /** The page that opened the panel (window.parent). */
  parent: Pick<Window, 'postMessage'>
  apiBase: string
  fetchImpl?: typeof fetch
  /** The open card changed (null: no card with a file button). */
  onFocus?(note: SiteNote | null, lang: UiLang): void
  sleep?: (ms: number) => Promise<void>
}

export interface Panel {
  /** Locked page origin, null before the first valid hello. */
  origin(): string | null
  lang(): UiLang
  /** Upload a picked file for the focused note. */
  pick(file: File): Promise<UploadOutcome | null>
  dispose(): void
}

export function createPanel(d: PanelDeps): Panel {
  let origin: string | null = null
  let code = ''
  let token: string | null = null
  let lang: UiLang = 'de'
  let started = false
  let limits: Limits = {}
  let focused: SiteNote | null = null
  const notes = new Map<string, SiteNote>()
  const removals = new Set<Promise<void>>()
  const uploads = new Set<Promise<unknown>>()

  const api: Api = createApi({ base: d.apiBase, fetchImpl: d.fetchImpl, token: () => token })

  const post = (msg: PanelToPage) => {
    if (origin) d.parent.postMessage(msg, origin)
  }

  const autosave = createAutosave(api, {
    onState: (noteId, state) => post({ t: 'saveState', noteId, state }),
    onGone: () => post({ t: 'gone' }),
    onLimit: (kind, noteId) => post({ t: 'limit', kind, noteId }),
  })

  async function refetch(): Promise<SiteNote[] | null> {
    if (!token || !origin) return null
    const r = await api.session(token, origin)
    if (!r.ok) return null
    if (r.data.session !== token) {
      token = r.data.session
      post({ t: 'session', code: token })
    }
    return r.data.notes
  }

  const sender = createSender({
    api,
    autosave,
    // Drafts held back by a limit are not on the server: they are not sent and not counted.
    draftIds: () =>
      Array.from(notes.values())
        .filter((n) => n.state === 'draft' && !autosave.isHeld(n.id))
        .map((n) => n.id),
    settleRemovals: async () => {
      await Promise.all(Array.from(removals))
    },
    refetch,
    onSent: (count, ids) => {
      for (const id of ids) {
        const n = notes.get(id)
        if (n) n.state = 'sent'
      }
      post({ t: 'sent', count, ids })
    },
    onGone: () => post({ t: 'gone' }),
    onBusy: () => post({ t: 'busy' }),
    sleep: d.sleep,
  })

  const uploader = createUploader({
    api,
    refetch,
    maxBytes: () => limits.max_file_bytes,
    ensureNote: async (noteId) => {
      const n = notes.get(noteId) ?? (focused?.id === noteId ? focused : null)
      if (!n) return false
      notes.set(noteId, n)
      if (!autosave.known(noteId)) autosave.schedule(noteId, n)
      return autosave.flush(noteId)
    },
  })

  async function loadPreviews(list: SiteNote[]) {
    for (const n of list) {
      for (const f of n.files ?? []) {
        const name = f.original_name ?? ''
        const r = await api.getFile(f.id)
        if (r.ok) post({ t: 'preview', noteId: n.id, fileId: f.id, name, blob: r.data })
        else post({ t: 'previewFailed', noteId: n.id, fileId: f.id, name })
      }
    }
  }

  async function startSession() {
    const r = await api.session(code, origin ?? '')
    if (!r.ok) {
      if (r.fail === 'gone') post({ t: 'gone' })
      else if (r.fail === 'tooMany') post({ t: 'busy' })
      else post({ t: 'unreachable' })
      return
    }
    token = r.data.session
    // A fixed link stays the tab's code; an open code is swapped for the session it bought.
    if (purposeOf(code) !== 'notes_link') post({ t: 'session', code: token })
    limits = r.data.limits
    for (const n of r.data.notes) {
      notes.set(n.id, n)
      autosave.markKnown(n.id)
    }
    post({ t: 'ready', site: r.data.site, notes: r.data.notes, limits })
    await loadPreviews(r.data.notes)
  }

  const fields = (n: SiteNote): NoteFields => n

  /** Send every waiting save now (keepalive: it may outlive the page) and wait for running uploads. */
  async function flushAll(): Promise<void> {
    if (!token) return
    await Promise.all([autosave.flush(undefined, { keepalive: true }), ...Array.from(uploads)])
  }

  // The panel is unloaded together with the page: save on its own page-leave signals too.
  const onLeave = () => void flushAll()
  const onVisibility = () => {
    if (d.doc?.visibilityState === 'hidden') void flushAll()
  }

  function onPageMessage(msg: PageToPanel) {
    switch (msg.t) {
      case 'hello':
        if (started) return
        started = true
        code = msg.code
        lang = msg.lang
        void startSession()
        return
      case 'upsert': {
        if (!token || msg.note.state !== 'draft') return
        const prev = notes.get(msg.note.id)
        const n = { ...msg.note, files: prev?.files ?? msg.note.files ?? [] }
        notes.set(n.id, n)
        if (focused?.id === n.id) focused = n
        autosave.schedule(n.id, fields(n))
        return
      }
      case 'remove': {
        const id = msg.id
        const job = (async () => {
          await autosave.cancel(id)
          if (autosave.known(id)) await api.deleteNote(id)
          notes.delete(id)
        })()
        removals.add(job)
        void job.finally(() => removals.delete(job))
        return
      }
      case 'removeFile': {
        const n = notes.get(msg.noteId)
        if (n) n.files = (n.files ?? []).filter((f) => f.id !== msg.fileId)
        void api.deleteFile(msg.noteId, msg.fileId)
        return
      }
      case 'send':
        if (token) void sender.send()
        return
      case 'flush':
        void flushAll().then(() => post({ t: 'flushed' }))
        return
      case 'focus':
        focused = msg.note ? (notes.get(msg.note.id) ?? msg.note) : null
        if (focused && msg.note) focused = { ...focused, ...msg.note, files: focused.files ?? msg.note.files ?? [] }
        d.onFocus?.(focused, lang)
        return
    }
  }

  const onMessage = (e: MessageEvent) => {
    if (e.source !== (d.parent as unknown)) return
    if (!isPageToPanel(e.data)) return
    if (origin === null) {
      if (e.data.t !== 'hello') return
      if (!/^https?:\/\/[^/]+$/.test(e.origin)) return
      origin = e.origin
    } else if (e.origin !== origin) {
      return
    }
    onPageMessage(e.data)
  }

  d.win.addEventListener('message', onMessage as EventListener)
  d.win.addEventListener('pagehide', onLeave)
  d.doc?.addEventListener('visibilitychange', onVisibility)

  return {
    origin: () => origin,
    lang: () => lang,
    async pick(file) {
      const n = focused
      if (!n || !token) return null
      post({ t: 'uploading', noteId: n.id, running: true })
      const job = uploader.upload(n.id, file)
      uploads.add(job)
      let out: UploadOutcome
      try {
        out = await job
      } finally {
        uploads.delete(job)
        post({ t: 'uploading', noteId: n.id, running: false })
      }
      if (out.ok) {
        const cur = notes.get(n.id) ?? n
        cur.files = [...(cur.files ?? []).filter((f) => f.id !== out.file.id), out.file]
        notes.set(n.id, cur)
        post({ t: 'file', noteId: n.id, file: out.file })
        post({ t: 'preview', noteId: n.id, fileId: out.file.id, name: out.file.original_name ?? file.name, blob: file })
      } else if (out.reason === 'gone') {
        post({ t: 'gone' })
      }
      return out
    },
    dispose() {
      autosave.stop()
      d.win.removeEventListener('message', onMessage as EventListener)
      d.win.removeEventListener('pagehide', onLeave)
      d.doc?.removeEventListener('visibilitychange', onVisibility)
    },
  }
}
