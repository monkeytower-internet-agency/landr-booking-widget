/**
 * Website notes: the typed message protocol between the page side (site.js,
 * running on the customer's site) and the panel iframe (site-notes.html on the
 * widget host), plus the shapes of the public API the panel talks to.
 *
 * API shapes follow the landr-api public site-notes routes
 * (`/api/public/site-notes/*`, Pydantic models in app/routers/public_site_notes.py).
 * Every optional field is optional here too, so an older or newer API answer
 * never breaks the page.
 *
 * Shared by src/site/** and src/panel/**; imports nothing.
 */

export const PROTOCOL_V = 1

export type UiLang = 'de' | 'en' | 'es' | 'fr'
export const UI_LANGS: readonly UiLang[] = ['de', 'en', 'es', 'fr']

/** `<html lang>` → de/en/es/fr; anything else (or nothing) falls back to de. */
export function resolveUiLang(locale?: string | null): UiLang {
  const base = (locale ?? '').trim().toLowerCase().split(/[-_]/)[0] ?? ''
  return (UI_LANGS as readonly string[]).includes(base) ? (base as UiLang) : 'de'
}

// ---------------------------------------------------------------------------
// Site codes. s1.<purpose>.<site_id_hex>.<expiry|0>.<link_version>.<sig>
// ---------------------------------------------------------------------------

export type SitePurpose = 'notes_link' | 'notes_open' | 'notes_session' | 'playground'
export const SITE_PURPOSES: readonly SitePurpose[] = ['notes_link', 'notes_open', 'notes_session', 'playground']

const CODE_RE = /^s1\.[a-z_]{1,32}\.[0-9a-f]{32}\.\d{1,12}\.\d{1,12}\.[A-Za-z0-9_-]{16,128}$/

/** The purpose inside a site code, or null for anything that is not one. */
export function purposeOf(code: string): SitePurpose | null {
  if (typeof code !== 'string' || !CODE_RE.test(code)) return null
  const purpose = code.split('.')[1] as SitePurpose
  return SITE_PURPOSES.includes(purpose) ? purpose : null
}

// ---------------------------------------------------------------------------
// API shapes (POST /session, PUT /notes/{id}, POST /notes/{id}/files, POST /send)
// ---------------------------------------------------------------------------

export type NoteState = 'draft' | 'sent' | 'done' | 'dropped'
export type NoteKind = 'text' | 'picture' | 'page'

/** One file of a note, as POST /session and POST /notes/{id}/files return it. */
export interface NoteFile {
  id: string
  original_name?: string | null
  width?: number | null
  height?: number | null
  preview_url?: string | null
  /** Size of the original upload; used to reuse a file after a lost upload answer. */
  bytes?: number | null
}

/** The fields the page edits; PUT /notes/{id} takes exactly these (extra=forbid). */
export interface NoteFields {
  kind: NoteKind
  page_path: string
  page_url: string
  locale: string
  /** JSON of {@link Anchor}; opaque to the API, read by staff tooling. */
  anchor: string
  anchor_label: string
  target_media: string
  body: string
}

export interface SiteNote extends NoteFields {
  id: string
  state: NoteState
  files?: NoteFile[]
  created_at?: string | null
  updated_at?: string | null
}

export interface Limits {
  notes_left_today?: number
  files_left_today?: number
  drafts_left?: number
  max_body?: number
  max_file_bytes?: number
}

export interface SessionResponse {
  session: string
  site: { name: string }
  notes: SiteNote[]
  limits: Limits
}

export interface FileResponse {
  file: NoteFile
}

export interface SendResponse {
  sent: number
}

/** `{"error": "<code>"}` bodies of the public routes. */
export type ApiErrorCode =
  | 'not_found'
  | 'note_sent'
  | 'body_too_long'
  | 'too_large'
  | 'unsupported_type'
  | 'drafts_cap'
  | 'notes_cap'
  | 'files_cap'
  | 'rate_limited'

// ---------------------------------------------------------------------------
// Anchor: where on the page a note sits. Stored as JSON in SiteNote.anchor.
// ---------------------------------------------------------------------------

export type AnchorTarget =
  | { id: string }
  | { media: string }
  | { css: string; text: string }
  | { page: true }

/** v = anchor format version, vw = viewport width when the note was made. */
export type Anchor = AnchorTarget & { v: 1; vw: number }

// ---------------------------------------------------------------------------
// Page → panel
// ---------------------------------------------------------------------------

export interface PageInfo {
  path: string
  url: string
  viewport: number
}

export type PageToPanel =
  | { t: 'hello'; v: number; code: string; lang: UiLang; page: PageInfo }
  | { t: 'upsert'; note: SiteNote }
  | { t: 'remove'; id: string }
  | { t: 'removeFile'; noteId: string; fileId: string }
  | { t: 'send' }
  /** The note whose card is open (null: none). The panel shows its file button for picture and page notes. */
  | { t: 'focus'; note: SiteNote | null }
  /** Save everything waiting now (the page is about to be left); answered by `flushed`. */
  | { t: 'flush' }

// ---------------------------------------------------------------------------
// Panel → page
// ---------------------------------------------------------------------------

export type SaveState = 'saving' | 'saved' | 'retrying'
export type LimitKind = 'tooLarge' | 'tooMany'

export type PanelToPage =
  | { t: 'ready'; site: { name: string }; notes: SiteNote[]; limits: Limits }
  | { t: 'session'; code: string }
  | { t: 'saveState'; noteId: string; state: SaveState }
  | { t: 'preview'; noteId: string; fileId: string; name: string; blob: Blob }
  | { t: 'previewFailed'; noteId: string; fileId: string; name: string }
  /** A file the panel uploaded for a note (so the page lists it before its preview arrives). */
  | { t: 'file'; noteId: string; file: NoteFile }
  /** Absenden went through: exactly these notes are handed in now (count = ids.length). */
  | { t: 'sent'; count: number; ids: string[] }
  /** Everything waiting at the page's `flush` has been sent (or given up on). */
  | { t: 'flushed' }
  /** An upload for a note started (running) or ended. */
  | { t: 'uploading'; noteId: string; running: boolean }
  | { t: 'gone' }
  | { t: 'unreachable' }
  | { t: 'busy' }
  /** A limit answer; noteId names the draft held back by it (it stays a local draft). */
  | { t: 'limit'; kind: LimitKind; noteId?: string }
  /** Height the panel needs inside the card, in CSS px (0 = hide). */
  | { t: 'size'; height: number }

// ---------------------------------------------------------------------------
// Guards (hand-written: no schema library on either side)
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown, max = 4000): v is string => typeof v === 'string' && v.length <= max
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const optStr = (v: unknown, max = 4000) => v === undefined || v === null || isStr(v, max)

const KINDS: readonly string[] = ['text', 'picture', 'page']
const STATES: readonly string[] = ['draft', 'sent', 'done', 'dropped']

export function isNoteFile(v: unknown): v is NoteFile {
  if (!isObj(v) || !isId(v.id)) return false
  return (
    optStr(v.original_name, 500) &&
    optStr(v.preview_url, 2000) &&
    (v.width === undefined || v.width === null || isNum(v.width)) &&
    (v.height === undefined || v.height === null || isNum(v.height)) &&
    (v.bytes === undefined || v.bytes === null || isNum(v.bytes))
  )
}

/** A note from the API or the page. Optional text fields may be null in API answers. */
export function isSiteNote(v: unknown): v is SiteNote {
  if (!isObj(v) || !isId(v.id)) return false
  if (typeof v.kind !== 'string' || !KINDS.includes(v.kind)) return false
  if (typeof v.state !== 'string' || !STATES.includes(v.state)) return false
  if (!optStr(v.page_path, 2000) || !optStr(v.page_url, 2000) || !optStr(v.anchor, 2000)) return false
  if (!optStr(v.locale, 35) || !optStr(v.anchor_label, 200) || !optStr(v.target_media, 500)) return false
  if (!optStr(v.body, 4000)) return false
  if (v.files !== undefined && v.files !== null && !(Array.isArray(v.files) && v.files.every(isNoteFile))) return false
  return true
}

/** Fill null/missing text fields with '' so the rest of the code sees one shape. */
export function normaliseNote(n: SiteNote): SiteNote {
  const s = (v: unknown) => (typeof v === 'string' ? v : '')
  return {
    ...n,
    page_path: s(n.page_path),
    page_url: s(n.page_url),
    locale: s(n.locale),
    anchor: s(n.anchor),
    anchor_label: s(n.anchor_label),
    target_media: s(n.target_media),
    body: s(n.body),
    files: Array.isArray(n.files) ? n.files : [],
  }
}

const isLang = (v: unknown): v is UiLang => typeof v === 'string' && (UI_LANGS as readonly string[]).includes(v)

export function isPageToPanel(v: unknown): v is PageToPanel {
  if (!isObj(v) || typeof v.t !== 'string') return false
  switch (v.t) {
    case 'hello': {
      const p = v.page
      return (
        v.v === PROTOCOL_V &&
        isStr(v.code, 600) &&
        purposeOf(v.code) !== null &&
        isLang(v.lang) &&
        isObj(p) &&
        isStr(p.path, 2000) &&
        isStr(p.url, 2000) &&
        isNum(p.viewport)
      )
    }
    case 'upsert':
      return isSiteNote(v.note)
    case 'remove':
      return isId(v.id)
    case 'removeFile':
      return isId(v.noteId) && isId(v.fileId)
    case 'send':
    case 'flush':
      return true
    case 'focus':
      return v.note === null || isSiteNote(v.note)
    default:
      return false
  }
}

const SAVE_STATES: readonly string[] = ['saving', 'saved', 'retrying']

export function isPanelToPage(v: unknown): v is PanelToPage {
  if (!isObj(v) || typeof v.t !== 'string') return false
  switch (v.t) {
    case 'ready':
      return (
        isObj(v.site) &&
        isStr(v.site.name, 500) &&
        Array.isArray(v.notes) &&
        v.notes.every(isSiteNote) &&
        isObj(v.limits)
      )
    case 'session':
      return isStr(v.code, 600) && purposeOf(v.code) !== null
    case 'saveState':
      return isId(v.noteId) && typeof v.state === 'string' && SAVE_STATES.includes(v.state)
    case 'preview':
      return isId(v.noteId) && isId(v.fileId) && isStr(v.name, 500) && typeof Blob !== 'undefined' && v.blob instanceof Blob
    case 'previewFailed':
      return isId(v.noteId) && isId(v.fileId) && isStr(v.name, 500)
    case 'file':
      return isId(v.noteId) && isNoteFile(v.file)
    case 'sent':
      return isNum(v.count) && v.count >= 0 && Array.isArray(v.ids) && v.ids.length <= 1000 && v.ids.every(isId)
    case 'flushed':
      return true
    case 'uploading':
      return isId(v.noteId) && typeof v.running === 'boolean'
    case 'gone':
    case 'unreachable':
    case 'busy':
      return true
    case 'limit':
      return (v.kind === 'tooLarge' || v.kind === 'tooMany') && (v.noteId === undefined || isId(v.noteId))
    case 'size':
      return isNum(v.height) && v.height >= 0 && v.height <= 2000
    default:
      return false
  }
}
