import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DEBOUNCE_MS, backoff, createAutosave } from './autosave'
import { createSender } from './send'
import type { SiteNote } from '../../contracts/site-notes-protocol'
import { SESSION, draft, fail, fakeApi, ok } from './testkit'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function hooks() {
  return { onState: vi.fn(), onGone: vi.fn(), onLimit: vi.fn() }
}

describe('autosave', () => {
  it('saves about a second after the last change, once', async () => {
    const api = fakeApi()
    const h = hooks()
    const a = createAutosave(api, h)
    const n = draft()
    a.schedule(n.id, { ...n, body: 'a' })
    await vi.advanceTimersByTimeAsync(500)
    a.schedule(n.id, { ...n, body: 'ab' })
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS - 1)
    expect(api.putNote).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(api.putNote).toHaveBeenCalledTimes(1)
    expect(api.putNote.mock.calls[0]![1].body).toBe('ab')
    expect(h.onState).toHaveBeenLastCalledWith(n.id, 'saved')
  })

  it('a save that did not go through is retried and the draft kept (500, then 200)', async () => {
    const api = fakeApi({ putNote: vi.fn().mockResolvedValueOnce(fail(500, 'unreachable')).mockResolvedValue(ok({})) })
    const h = hooks()
    const a = createAutosave(api, h)
    const n = draft()
    a.schedule(n.id, n)
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
    expect(h.onState).toHaveBeenLastCalledWith(n.id, 'retrying')
    await vi.advanceTimersByTimeAsync(backoff(1))
    expect(api.putNote).toHaveBeenCalledTimes(2)
    expect(api.putNote.mock.calls[1]![1]).toEqual(n)
    expect(h.onState).toHaveBeenLastCalledWith(n.id, 'saved')
  })

  it('backs off 2, 4, 8, 16, then 30 s', () => {
    expect([1, 2, 3, 4, 5, 6, 9].map(backoff)).toEqual([2000, 4000, 8000, 16000, 30000, 30000, 30000])
  })

  it('404 (renewed link) → gone, drafts kept, nothing more is sent', async () => {
    const api = fakeApi({ putNote: vi.fn(async () => fail(404, 'gone')) })
    const h = hooks()
    const a = createAutosave(api, h)
    const n = draft()
    a.schedule(n.id, n)
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
    expect(h.onGone).toHaveBeenCalledTimes(1)
    a.schedule(n.id, { ...n, body: 'x' })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(api.putNote).toHaveBeenCalledTimes(1)
  })

  it('413 → tooLarge, 429 → tooMany, no retry loop', async () => {
    const api = fakeApi({ putNote: vi.fn().mockResolvedValueOnce(fail(413, 'tooLarge')).mockResolvedValueOnce(fail(429, 'tooMany')) })
    const h = hooks()
    const a = createAutosave(api, h)
    const n = draft()
    a.schedule(n.id, n)
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
    expect(h.onLimit).toHaveBeenLastCalledWith('tooLarge', n.id)
    a.schedule(n.id, { ...n, body: 'kürzer' })
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
    expect(h.onLimit).toHaveBeenLastCalledWith('tooMany', n.id)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(api.putNote).toHaveBeenCalledTimes(2)
  })
})

describe('send', () => {
  function setup(apiOver = {}, ids = ['n1', 'n2']) {
    const api = fakeApi(apiOver)
    const a = createAutosave(api, hooks())
    const deps = {
      api,
      autosave: a,
      draftIds: () => ids,
      settleRemovals: async () => {},
      refetch: vi.fn(async (): Promise<SiteNote[] | null> => null),
      onSent: vi.fn(),
      onGone: vi.fn(),
      onBusy: vi.fn(),
      sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
    }
    return { api, deps, sender: createSender(deps) }
  }

  it('waits for saves on their way, and a double click makes one POST', async () => {
    const { api, deps, sender } = setup()
    const n = draft({ id: 'n1' })
    deps.autosave.schedule(n.id, n)
    const p1 = sender.send()
    const p2 = sender.send()
    await vi.runAllTimersAsync()
    await Promise.all([p1, p2])
    expect(api.putNote).toHaveBeenCalledTimes(1)
    expect(api.putNote.mock.invocationCallOrder[0]!).toBeLessThan(api.send.mock.invocationCallOrder[0]!)
    expect(api.send).toHaveBeenCalledTimes(1)
  })

  it('the count is the number of local drafts, not the server answer', async () => {
    const { deps, sender } = setup({ send: vi.fn(async () => ok({ sent: 7 })) })
    await sender.send()
    expect(deps.onSent).toHaveBeenCalledWith(2, ['n1', 'n2'])
  })

  it('a lost answer re-reads /session first; drafts already sent → success, no second POST', async () => {
    const { api, deps, sender } = setup({ send: vi.fn(async () => fail(503, 'unreachable')) })
    deps.refetch.mockResolvedValue([draft({ id: 'n1', state: 'sent' }), draft({ id: 'n2', state: 'sent' })])
    const p = sender.send()
    await vi.runAllTimersAsync()
    await p
    expect(api.send).toHaveBeenCalledTimes(1)
    expect(deps.refetch).toHaveBeenCalledTimes(1)
    expect(deps.onSent).toHaveBeenCalledWith(2, ['n1', 'n2'])
  })

  it('a lost answer with drafts still open posts again', async () => {
    const { api, deps, sender } = setup({
      send: vi.fn().mockResolvedValueOnce(fail(0, 'unreachable')).mockResolvedValue(ok({ sent: 2 })),
    })
    deps.refetch.mockResolvedValue([draft({ id: 'n1' }), draft({ id: 'n2' })])
    const p = sender.send()
    await vi.runAllTimersAsync()
    await p
    expect(api.send).toHaveBeenCalledTimes(2)
    expect(deps.onSent).toHaveBeenCalledTimes(1)
  })

  it('404 (ended session) → gone; 429 → busy', async () => {
    const a = setup({ send: vi.fn(async () => fail(404, 'gone')) })
    await a.sender.send()
    expect(a.deps.onGone).toHaveBeenCalled()
    const b = setup({ send: vi.fn(async () => fail(429, 'tooMany')) })
    await b.sender.send()
    expect(b.deps.onBusy).toHaveBeenCalled()
  })

  it('keeps SESSION fixture importable', () => {
    expect(SESSION.startsWith('s1.notes_session.')).toBe(true)
  })
})
