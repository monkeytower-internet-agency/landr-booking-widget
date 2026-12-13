import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PROTOCOL_V } from '../../contracts/site-notes-protocol'
import type { PageToPanel } from '../../contracts/site-notes-protocol'
import { createPanel } from './session'
import type { Panel } from './session'
import { LINK, OPEN, SESSION, draft } from './testkit'

const PAGE = 'https://site.example'
const API = 'https://api.example'

let parentFrame: HTMLIFrameElement
let otherFrame: HTMLIFrameElement
let parentWin: Window
let postSpy: ReturnType<typeof vi.fn>
let fetchMock: ReturnType<typeof vi.fn>
let routes: Record<string, () => Response | Promise<Response>>
let panel: Panel

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const hello = (code = LINK): PageToPanel => ({
  t: 'hello',
  v: PROTOCOL_V,
  code,
  lang: 'en',
  page: { path: '/', url: `${PAGE}/`, viewport: 390 },
})

function deliver(data: unknown, origin = PAGE, source: Window = parentWin) {
  window.dispatchEvent(new MessageEvent('message', { data, origin, source }))
}

const sentTypes = () => postSpy.mock.calls.map((c) => (c[0] as { t: string }).t)
const calls = (method: string, path: string) =>
  fetchMock.mock.calls.filter(([url, init]) => String(url) === API + '/api/public/site-notes' + path && init.method === method)

beforeEach(() => {
  parentFrame = document.createElement('iframe')
  otherFrame = document.createElement('iframe')
  document.body.append(parentFrame, otherFrame)
  parentWin = parentFrame.contentWindow!
  postSpy = vi.fn()
  parentWin.postMessage = postSpy as unknown as Window['postMessage']
  routes = {
    'POST /session': () => json({ session: SESSION, site: { name: 'Demo' }, notes: [], limits: { max_body: 4000 } }),
  }
  fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    const key = `${init.method} ${String(url).replace(API + '/api/public/site-notes', '').split('?')[0]}`
    const route = routes[key]
    return route ? route() : json({ error: 'not_found' }, 404)
  })
  panel = createPanel({ win: window, parent: parentWin, apiBase: API, fetchImpl: fetchMock as unknown as typeof fetch })
})

afterEach(() => {
  panel.dispose()
  parentFrame.remove()
  otherFrame.remove()
})

describe('panel origin rule (AC-05)', () => {
  it('ignores a hello from a window other than its parent', async () => {
    deliver(hello(), PAGE, otherFrame.contentWindow!)
    await Promise.resolve()
    expect(panel.origin()).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('ignores a payload that is not the protocol', async () => {
    deliver({ t: 'hello', v: 99, code: LINK })
    deliver('hello')
    deliver({ t: 'upsert', note: { id: 'x' } })
    await Promise.resolve()
    expect(panel.origin()).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('locks onto the first hello and sends exactly that origin to POST /session', async () => {
    deliver(hello())
    await vi.waitFor(() => expect(sentTypes()).toContain('ready'))
    expect(panel.origin()).toBe(PAGE)
    const [, init] = calls('POST', '/session')[0]!
    expect(JSON.parse(init.body as string)).toEqual({ code: LINK, origin: PAGE })
    for (const [, target] of postSpy.mock.calls) expect(target).toBe(PAGE)
  })

  it('ignores every message from another origin after the lock, and never posts to "*"', async () => {
    routes['PUT /notes/' + 'n-evil'] = () => json({})
    deliver(hello())
    await vi.waitFor(() => expect(sentTypes()).toContain('ready'))
    deliver({ t: 'upsert', note: draft({ id: 'n-evil' }) }, 'https://evil.example')
    deliver({ t: 'send' }, 'https://evil.example')
    deliver(hello(OPEN), 'https://evil.example')
    await new Promise((r) => setTimeout(r, 1200))
    expect(calls('PUT', '/notes/n-evil')).toHaveLength(0)
    expect(calls('POST', '/send')).toHaveLength(0)
    expect(calls('POST', '/session')).toHaveLength(1)
    expect(postSpy.mock.calls.every(([, target]) => target === PAGE)).toBe(true)
  })

  it('a second hello does not open a second session', async () => {
    deliver(hello())
    deliver(hello())
    await vi.waitFor(() => expect(sentTypes()).toContain('ready'))
    expect(calls('POST', '/session')).toHaveLength(1)
  })

  it('refuses an opaque origin ("null")', async () => {
    deliver(hello(), 'null')
    await Promise.resolve()
    expect(panel.origin()).toBeNull()
  })
})

describe('session exchange', () => {
  it('a fixed link stays the code; an open code is swapped for the session', async () => {
    deliver(hello(LINK))
    await vi.waitFor(() => expect(sentTypes()).toContain('ready'))
    expect(sentTypes()).not.toContain('session')
    panel.dispose()
    postSpy.mockClear()
    panel = createPanel({ win: window, parent: parentWin, apiBase: API, fetchImpl: fetchMock as unknown as typeof fetch })
    deliver(hello(OPEN))
    await vi.waitFor(() => expect(sentTypes()).toContain('ready'))
    expect(postSpy.mock.calls.find((c) => c[0].t === 'session')![0]).toEqual({ t: 'session', code: SESSION })
  })

  it.each([
    ['503', () => json({}, 503), 'unreachable'],
    ['network', () => Promise.reject(new TypeError('Failed to fetch')), 'unreachable'],
    ['429', () => json({ error: 'rate_limited' }, 429), 'busy'],
    ['404 (expired code)', () => json({ error: 'not_found' }, 404), 'gone'],
  ])('POST /session %s → %s', async (_label, route, expected) => {
    routes['POST /session'] = route as () => Response
    deliver(hello())
    await vi.waitFor(() => expect(sentTypes()).toContain(expected))
    expect(sentTypes()).not.toContain('ready')
  })

  it('loads picture previews after ready (GET /files/{fid}), placeholder when that does not work', async () => {
    const withFiles = draft({ id: 'n1', kind: 'picture', files: [{ id: 'f1', original_name: 'a.jpg' }, { id: 'f2', original_name: 'b.jpg' }] })
    routes['POST /session'] = () => json({ session: SESSION, site: { name: 'Demo' }, notes: [withFiles], limits: {} })
    routes['GET /files/f1'] = () => new Response(new Blob(['img'], { type: 'image/webp' }))
    deliver(hello())
    await vi.waitFor(() => expect(sentTypes()).toContain('previewFailed'))
    const preview = postSpy.mock.calls.find((c) => c[0].t === 'preview')![0]
    expect(preview).toMatchObject({ noteId: 'n1', fileId: 'f1', name: 'a.jpg' })
    expect(preview.blob).toBeInstanceOf(Blob)
    const [, init] = calls('GET', '/files/f1')[0]!
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${SESSION}`)
  })

  it('drafts are PUT with the session code and exactly the note fields', async () => {
    routes['PUT /notes/n1'] = () => json({})
    deliver(hello())
    await vi.waitFor(() => expect(sentTypes()).toContain('ready'))
    deliver({ t: 'upsert', note: draft({ id: 'n1', body: 'Neu' }) })
    await vi.waitFor(() => expect(calls('PUT', '/notes/n1')).toHaveLength(1), { timeout: 3000 })
    const [, init] = calls('PUT', '/notes/n1')[0]!
    expect(Object.keys(JSON.parse(init.body as string)).sort()).toEqual(
      ['anchor', 'anchor_label', 'body', 'kind', 'locale', 'page_path', 'page_url', 'target_media'].sort(),
    )
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${SESSION}`)
    await vi.waitFor(() => expect(postSpy.mock.calls.some((c) => c[0].t === 'saveState' && c[0].state === 'saved')).toBe(true))
  })
})

describe('saving before the page is left, and what Absenden hands in', () => {
  async function ready() {
    deliver(hello())
    await vi.waitFor(() => expect(sentTypes()).toContain('ready'))
  }

  it('flush sends a waiting PUT at once with keepalive, then answers flushed', async () => {
    routes['PUT /notes/n1'] = () => json({})
    await ready()
    deliver({ t: 'upsert', note: draft({ id: 'n1', body: 'gerade getippt' }) })
    deliver({ t: 'flush' })
    await vi.waitFor(() => expect(sentTypes()).toContain('flushed'))
    const puts = calls('PUT', '/notes/n1')
    expect(puts).toHaveLength(1)
    expect(puts[0]![1].keepalive).toBe(true)
  })

  it("the panel's own pagehide sends waiting PUTs with keepalive", async () => {
    routes['PUT /notes/n2'] = () => json({})
    await ready()
    deliver({ t: 'upsert', note: draft({ id: 'n2' }) })
    window.dispatchEvent(new Event('pagehide'))
    await vi.waitFor(() => expect(calls('PUT', '/notes/n2')).toHaveLength(1))
    expect(calls('PUT', '/notes/n2')[0]![1].keepalive).toBe(true)
  })

  it('a draft held back by a 413 is not sent and not counted', async () => {
    routes['PUT /notes/ok1'] = () => json({})
    routes['PUT /notes/big1'] = () => json({ error: 'body_too_long' }, 413)
    routes['POST /send'] = () => json({ sent: 1 })
    await ready()
    deliver({ t: 'upsert', note: draft({ id: 'ok1' }) })
    deliver({ t: 'upsert', note: draft({ id: 'big1', body: 'x'.repeat(3000) }) })
    deliver({ t: 'flush' })
    await vi.waitFor(() => expect(postSpy.mock.calls.some((c) => c[0].t === 'limit' && c[0].noteId === 'big1')).toBe(true))
    routes['POST /session'] = () =>
      json({ session: SESSION, site: { name: 'Demo' }, notes: [draft({ id: 'ok1', state: 'sent' })], limits: {} })
    deliver({ t: 'send' })
    await vi.waitFor(() => expect(sentTypes()).toContain('sent'))
    expect(postSpy.mock.calls.find((c) => c[0].t === 'sent')![0]).toEqual({ t: 'sent', count: 1, ids: ['ok1'] })
  })
})

