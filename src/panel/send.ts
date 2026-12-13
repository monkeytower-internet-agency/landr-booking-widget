/**
 * Website notes panel: "Absenden". Waits for every save on its way, then one
 * POST /send (a double click gives one POST). The count shown is the number of
 * drafts the page had when Absenden was pressed. A lost answer (network or 5xx)
 * is retried; before a second POST the panel re-reads /session, and when those
 * drafts are already sent it reports success without posting again.
 */
import type { SiteNote } from '../../contracts/site-notes-protocol'
import type { Api } from './api'
import type { Autosave } from './autosave'
import { backoff } from './autosave'

export interface SenderDeps {
  api: Api
  autosave: Autosave
  /** Ids of the drafts in the panel's list right now. */
  draftIds(): string[]
  /** Waits for removals still on their way (a removed draft must not be sent). */
  settleRemovals(): Promise<void>
  /** Re-read the notes from POST /session; null when that did not go through. */
  refetch(): Promise<SiteNote[] | null>
  onSent(count: number, ids: string[]): void
  onGone(): void
  onBusy(): void
  sleep?: (ms: number) => Promise<void>
}

export interface Sender {
  send(): Promise<void>
}

export function createSender(d: SenderDeps): Sender {
  let running: Promise<void> | null = null
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))

  async function attempt(): Promise<void> {
    await d.settleRemovals()
    const ids = d.draftIds()
    const count = ids.length
    let posted = false
    for (let i = 1; ; i += 1) {
      const saved = await d.autosave.flush()
      if (d.autosave.isStopped()) return
      if (!saved) {
        // A draft is not on the server yet: wait for its retry instead of sending without it.
        await sleep(backoff(i))
        continue
      }
      if (posted) {
        const notes = await d.refetch()
        if (notes) {
          const state = new Map(notes.map((n) => [n.id, n.state]))
          if (ids.length > 0 && ids.every((id) => state.get(id) !== undefined && state.get(id) !== 'draft')) {
            d.onSent(count, ids)
            return
          }
        }
      }
      posted = true
      const r = await d.api.send()
      if (r.ok) {
        d.onSent(count, ids)
        return
      }
      if (r.fail === 'gone') return d.onGone()
      if (r.fail !== 'unreachable') return d.onBusy()
      await sleep(backoff(i))
    }
  }

  return {
    send() {
      if (!running) running = attempt().finally(() => (running = null))
      return running
    },
  }
}
