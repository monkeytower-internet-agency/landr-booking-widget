/** Test helpers for the panel (not shipped: only *.test.ts import this). */
import { vi } from 'vitest'

import type { SiteNote } from '../../contracts/site-notes-protocol'
import type { Api, ApiResult } from './api'

export const SITE = 'b'.repeat(32)
export const LINK = `s1.notes_link.${SITE}.0.1.abcdefghijklmnopqrstuv`
export const OPEN = `s1.notes_open.${SITE}.1797170000.1.abcdefghijklmnopqrstuv`
export const SESSION = `s1.notes_session.${SITE}.1797200000.1.zyxwvutsrqponmlkjihgfe`

export function draft(over: Partial<SiteNote> = {}): SiteNote {
  return {
    id: over.id ?? crypto.randomUUID(),
    state: 'draft',
    kind: 'text',
    page_path: '/',
    page_url: 'https://site.example/',
    locale: 'de',
    anchor: '{"id":"home:intro","v":1,"vw":390}',
    anchor_label: 'Intro',
    target_media: '',
    body: 'Bitte kürzer',
    files: [],
    ...over,
  }
}

export const ok = <T>(data: T, status = 200): ApiResult<T> => ({ ok: true, status, data })
export const fail = (status: number, fail: Extract<ApiResult<unknown>, { ok: false }>['fail']): ApiResult<never> => ({
  ok: false,
  status,
  fail,
})

export function fakeApi(over: Partial<Api> = {}): { [K in keyof Api]: ReturnType<typeof vi.fn> & Api[K] } {
  const api = {
    session: vi.fn(async () => ok({ session: SESSION, site: { name: 'Demo' }, notes: [], limits: {} })),
    putNote: vi.fn(async () => ok({})),
    deleteNote: vi.fn(async () => ok({})),
    uploadFile: vi.fn(async () => ok({ file: { id: 'f1', original_name: 'a.jpg' } })),
    deleteFile: vi.fn(async () => ok({})),
    getFile: vi.fn(async () => ok(new Blob(['x']))),
    send: vi.fn(async () => ok({ sent: 1 })),
    ...over,
  }
  return api as never
}
