/**
 * Website notes panel: drafts save about a second after each change (PUT, the
 * id is made by the page so a repeat is harmless). A save that did not go
 * through is retried after 2, 4, 8, 16 s, then every 30 s; the draft is kept.
 * 404 → the link no longer works; 413 / 429 → a limit text on the page.
 */
import type { LimitKind, NoteFields, SaveState } from '../../contracts/site-notes-protocol'
import type { Api } from './api'

export const DEBOUNCE_MS = 1000
export const BACKOFF_MS = [2000, 4000, 8000, 16000, 30000]

export function backoff(attempt: number): number {
  return BACKOFF_MS[Math.min(Math.max(attempt, 1), BACKOFF_MS.length) - 1]!
}

export interface AutosaveHooks {
  onState(noteId: string, state: SaveState): void
  onGone(): void
  onLimit(kind: LimitKind, noteId: string): void
}

interface Entry {
  fields: NoteFields
  timer?: ReturnType<typeof setTimeout>
  inflight?: Promise<void>
  dirty: boolean
  attempt: number
  /** Last outcome: saved on the server with the current fields. */
  saved: boolean
  /** Held back by a limit; saved again on the next change. */
  held: boolean
}

export interface Autosave {
  /** A change from the page: save it about a second from now. */
  schedule(id: string, fields: NoteFields): void
  /**
   * Save now whatever is waiting (for `id`, or all) and wait for it. True when
   * all of it is on the server. keepalive: the PUTs may outlive the page.
   */
  flush(id?: string, opts?: { keepalive?: boolean }): Promise<boolean>
  /** Held back by a 413 / 429: not on the server with its current text. */
  isHeld(id: string): boolean
  /** Forget a note (it was removed); resolves once a save already on its way has landed. */
  cancel(id: string): Promise<void>
  /** Ever saved, or known from the server: a DELETE makes sense. */
  known(id: string): boolean
  markKnown(id: string): void
  isStopped(): boolean
  stop(): void
}

export function createAutosave(api: Api, hooks: AutosaveHooks): Autosave {
  const entries = new Map<string, Entry>()
  const known = new Set<string>()
  let stopped = false

  function run(id: string, keepalive = false): Promise<void> {
    const e = entries.get(id)
    if (!e || stopped) return Promise.resolve()
    clearTimeout(e.timer)
    e.timer = undefined
    if (e.inflight) {
      e.dirty = true
      return e.inflight
    }
    e.dirty = false
    const fields = e.fields
    hooks.onState(id, 'saving')
    e.inflight = api.putNote(id, fields, keepalive ? { keepalive } : undefined).then((r) => {
      e.inflight = undefined
      if (r.ok) known.add(id)
      if (stopped || entries.get(id) !== e) return
      if (r.ok) {
        e.attempt = 0
        if (e.dirty) return run(id)
        e.saved = true
        hooks.onState(id, 'saved')
        return
      }
      if (r.fail === 'gone') {
        stopped = true
        for (const x of entries.values()) clearTimeout(x.timer)
        hooks.onGone()
        return
      }
      if (r.fail === 'tooLarge' || r.fail === 'tooMany') {
        e.held = true
        hooks.onLimit(r.fail, id)
        return
      }
      if (r.fail === 'conflict') {
        // Already sent: nothing left to save for this one.
        e.saved = true
        hooks.onState(id, 'saved')
        return
      }
      e.attempt += 1
      e.dirty = true
      hooks.onState(id, 'retrying')
      e.timer = setTimeout(() => void run(id), backoff(e.attempt))
    })
    return e.inflight
  }

  return {
    schedule(id, fields) {
      if (stopped) return
      const e = entries.get(id) ?? { fields, dirty: false, attempt: 0, saved: false, held: false }
      e.fields = fields
      e.saved = false
      e.held = false
      e.dirty = true
      entries.set(id, e)
      clearTimeout(e.timer)
      if (e.inflight) return
      e.timer = setTimeout(() => void run(id), DEBOUNCE_MS)
    },
    async flush(id, opts) {
      const keepalive = opts?.keepalive === true
      const ids = id ? [id] : Array.from(entries.keys())
      for (let round = 0; round < 3; round += 1) {
        await Promise.all(
          ids.map((x) => {
            const e = entries.get(x)
            if (!e || e.held) return undefined
            if (e.inflight) return e.inflight
            if (e.dirty || e.timer) return run(x, keepalive)
            return undefined
          }),
        )
        if (stopped) return false
        const waiting = ids.some((x) => {
          const e = entries.get(x)
          return e && !e.held && (e.inflight || (e.dirty && e.attempt === 0))
        })
        if (!waiting) break
      }
      // A note held back by a limit does not hold up the rest.
      return ids.every((x) => {
        const e = entries.get(x)
        return !e || e.saved || e.held
      })
    },
    async cancel(id) {
      const e = entries.get(id)
      if (e) clearTimeout(e.timer)
      entries.delete(id)
      if (e?.inflight) await e.inflight
    },
    known: (id) => known.has(id),
    isHeld: (id) => entries.get(id)?.held === true,
    markKnown: (id) => void known.add(id),
    isStopped: () => stopped,
    stop() {
      stopped = true
      for (const e of entries.values()) clearTimeout(e.timer)
    },
  }
}
