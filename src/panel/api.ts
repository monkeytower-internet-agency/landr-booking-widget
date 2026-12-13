/**
 * Website notes panel: the public site-notes API client. Base URL is the
 * build's tier (VITE_API_BASE_URL), as the booking widget does. Every call
 * answers a result instead of throwing.
 */
import { isNoteFile, isSiteNote, normaliseNote } from '../../contracts/site-notes-protocol'
import type { FileResponse, NoteFields, SendResponse, SessionResponse } from '../../contracts/site-notes-protocol'

export type ApiFail = 'unreachable' | 'gone' | 'tooLarge' | 'tooMany' | 'conflict' | 'wrongType' | 'other'

export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; fail: ApiFail; code?: string }

export function classify(status: number): ApiFail {
  if (status === 0 || status >= 500) return 'unreachable'
  if (status === 404 || status === 401 || status === 403) return 'gone'
  if (status === 413) return 'tooLarge'
  if (status === 429) return 'tooMany'
  if (status === 409) return 'conflict'
  if (status === 415) return 'wrongType'
  return 'other'
}

export interface Api {
  session(code: string, origin: string): Promise<ApiResult<SessionResponse>>
  /** keepalive: the request may outlive the page (sent on page leave). */
  putNote(id: string, fields: NoteFields, opts?: { keepalive?: boolean }): Promise<ApiResult<unknown>>
  deleteNote(id: string): Promise<ApiResult<unknown>>
  uploadFile(noteId: string, file: Blob, name: string): Promise<ApiResult<FileResponse>>
  deleteFile(noteId: string, fileId: string): Promise<ApiResult<unknown>>
  getFile(fileId: string): Promise<ApiResult<Blob>>
  send(): Promise<ApiResult<SendResponse>>
}

export interface ApiOptions {
  base: string
  fetchImpl?: typeof fetch
  token: () => string | null
}

export function apiBase(): string {
  return (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '')
}

export function toFields(n: NoteFields): NoteFields {
  return {
    kind: n.kind,
    page_path: n.page_path,
    page_url: n.page_url,
    locale: n.locale,
    anchor: n.anchor,
    anchor_label: n.anchor_label,
    target_media: n.target_media,
    body: n.body,
  }
}

export function createApi(o: ApiOptions): Api {
  const root = `${o.base.replace(/\/+$/, '')}/api/public/site-notes`
  const doFetch = o.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args))

  async function call<T>(
    method: string,
    path: string,
    init: { json?: unknown; body?: Blob; contentType?: string; auth?: boolean; keepalive?: boolean } = {},
    read: (res: Response) => Promise<T | null> = async (res) => (await res.json().catch(() => null)) as T | null,
  ): Promise<ApiResult<T>> {
    const headers: Record<string, string> = {}
    if (init.auth !== false) {
      const tok = o.token()
      if (!tok) return { ok: false, status: 404, fail: 'gone' }
      headers.authorization = `Bearer ${tok}`
    }
    let body: BodyInit | undefined
    if (init.json !== undefined) {
      headers['content-type'] = 'application/json'
      body = JSON.stringify(init.json)
    } else if (init.body) {
      headers['content-type'] = init.contentType || 'application/octet-stream'
      body = init.body
    }
    let res: Response
    try {
      const req: RequestInit = { method, headers, body, credentials: 'omit', cache: 'no-store' }
      if (init.keepalive) req.keepalive = true
      res = await doFetch(root + path, req)
    } catch {
      return { ok: false, status: 0, fail: 'unreachable' }
    }
    if (!res.ok) {
      let code: string | undefined
      try {
        const j = (await res.json()) as { error?: unknown }
        if (typeof j?.error === 'string') code = j.error
      } catch {
        code = undefined
      }
      return { ok: false, status: res.status, fail: classify(res.status), code }
    }
    let data: T | null
    try {
      data = await read(res)
    } catch {
      data = null
    }
    if (data === null) return { ok: false, status: res.status, fail: 'other' }
    return { ok: true, status: res.status, data }
  }

  const empty = async () => ({}) as unknown

  return {
    async session(code, origin) {
      const r = await call<SessionResponse>('POST', '/session', { json: { code, origin }, auth: false })
      if (!r.ok) return r
      const d = r.data as Partial<SessionResponse>
      if (typeof d.session !== 'string' || !d.session) return { ok: false, status: r.status, fail: 'other' }
      return {
        ok: true,
        status: r.status,
        data: {
          session: d.session,
          site: { name: typeof d.site?.name === 'string' ? d.site.name : '' },
          notes: (Array.isArray(d.notes) ? d.notes : []).filter(isSiteNote).map(normaliseNote),
          limits: d.limits && typeof d.limits === 'object' ? d.limits : {},
        },
      }
    },
    putNote: (id, fields, opts) =>
      call('PUT', `/notes/${encodeURIComponent(id)}`, { json: toFields(fields), keepalive: opts?.keepalive }, empty),
    deleteNote: (id) => call('DELETE', `/notes/${encodeURIComponent(id)}`, {}, empty),
    async uploadFile(noteId, file, name) {
      const q = `?name=${encodeURIComponent(name.slice(0, 200))}`
      const r = await call<FileResponse>('POST', `/notes/${encodeURIComponent(noteId)}/files${q}`, { body: file, contentType: file.type })
      if (r.ok && !isNoteFile(r.data?.file)) return { ok: false, status: r.status, fail: 'other' }
      return r
    },
    deleteFile: (noteId, fileId) =>
      call('DELETE', `/notes/${encodeURIComponent(noteId)}/files/${encodeURIComponent(fileId)}`, {}, empty),
    getFile: (fileId) => call('GET', `/files/${encodeURIComponent(fileId)}`, {}, (res) => res.blob()),
    async send() {
      const r = await call<SendResponse>('POST', '/send')
      if (r.ok && typeof r.data?.sent !== 'number') return { ok: true, status: r.status, data: { sent: 0 } }
      return r
    },
  }
}
