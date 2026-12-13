/**
 * Website notes panel: "Absenden". Waits for every save on its way, then one
 * POST /send (a double click gives one POST). A lost answer (network or 5xx)
 * is retried; before a second POST the panel re-reads /session, and when the
 * drafts are already sent it reports success without posting again.
 *
 * Which notes count as handed in comes from the server: after the send the
 * panel re-reads /session and reports exactly the local drafts that are no
 * longer drafts there (`sent.ids`). Drafts held back by a 413 / 429 (never
 * saved) and drafts that reached the server only after the send stay drafts.
 * When the re-read does not go through, the drafts saved at the press count.
 */
import type { SiteNote } from '../../contracts/site-notes-protocol'
import type { Api } from './api'
import type { Autosave } from './autosave'
import { backoff } from './autosave'

export interface SenderDeps {
  api: Api
  autosave: Autosave
  /** Ids of the drafts in the panel's list right now (held ones excluded). */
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

  /** The local drafts the server now has as sent. */
  function sentAmong(notes: SiteNote[], candidates: string[]): string[] {
    const state = new Map(notes.map((n) => [n.id, n.state]))
    return candidates.filter((id) => {
      const s = state.get(id)
      return s !== undefined && s !== 'draft'
    })
  }

  async function finish(atPress: string[]): Promise<void> {
    const notes = await d.refetch()
    if (!notes) return d.onSent(atPress.length, atPress)
    const candidates = Array.from(new Set([...atPress, ...d.draftIds()]))
    const ids = sentAmong(notes, candidates)
    d.onSent(ids.length, ids)
  }

  async function attempt(): Promise<void> {
    await d.settleRemovals()
    const atPress = d.draftIds()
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
        if (notes && atPress.length > 0 && sentAmong(notes, atPress).length === atPress.length) {
          const ids = sentAmong(notes, Array.from(new Set([...atPress, ...d.draftIds()])))
          d.onSent(ids.length, ids)
          return
        }
      }
      posted = true
      const r = await d.api.send()
      if (r.ok) return finish(atPress.filter((id) => !d.autosave.isHeld(id)))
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
