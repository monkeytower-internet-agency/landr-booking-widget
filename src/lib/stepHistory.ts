/**
 * Browser Back = one step back.
 *
 * The step machine (App.tsx `step`) is plain React state, so Android Back or
 * an iOS swipe-back used to leave the host page from any late step. This
 * module gives every forward step its own history entry (pushState) and maps
 * popstate to the snapshot of the step that entry stood for. Standalone and
 * inside an iframe alike (an iframe's pushState joins the host tab's history,
 * which is what makes Back work there too).
 *
 * Snapshots live in memory only. sessionStorage gets just step NAMES and the
 * current index (no personal data), so after a reload the entries still line
 * up with the browser's; their data is rebuilt from the progress blob
 * (bookingPersistence), which holds the current step only. Entries without a
 * snapshot fall back to the nearest known step below, else the entry step.
 */
import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import type { Step } from '@/appStepMachine'
import { STEP_HISTORY_STORAGE_KEY, hasUnsentEntries } from '@/bookingPersistence'

const STATE_KEY = 'landrStep'

export interface HistoryEntry {
  name: string
  step: Step | null
}

export interface StepHistory {
  entries: HistoryEntry[]
  idx: number
}

export type HistoryAction = 'push' | 'replace' | 'pop' | 'none'

export function initialHistory(step: Step): StepHistory {
  return { entries: [{ name: step.name, step }], idx: 0 }
}

/**
 * Fold the current step into the history. A different step NAME is a forward
 * move (new entry, forward entries dropped); the same name with new content
 * updates the current entry in place. `confirmed` is terminal: the booking is
 * sent, so it replaces the stack and Back can never re-enter an earlier step.
 * Moving to the step of the entry just below is the widget's own Back button:
 * a `pop` (the browser goes back too) instead of a push, so the next browser
 * Back does not reopen the step the guest just left.
 */
export function recordStep(
  h: StepHistory,
  step: Step,
): { history: StepHistory; action: HistoryAction } {
  const current = h.entries[h.idx]
  if (current && step === current.step) return { history: h, action: 'none' }
  if (step.name === 'confirmed') {
    return { history: initialHistory(step), action: 'replace' }
  }
  if (current && step.name === current.name) {
    const entries = h.entries.slice()
    entries[h.idx] = { name: step.name, step }
    return { history: { entries, idx: h.idx }, action: 'replace' }
  }
  const below = h.idx > 0 ? h.entries[h.idx - 1] : undefined
  if (below && step.name === below.name) {
    const entries = h.entries.slice()
    entries[h.idx - 1] = { name: step.name, step }
    return { history: { entries, idx: h.idx - 1 }, action: 'pop' }
  }
  const entries = [...h.entries.slice(0, h.idx + 1), { name: step.name, step }]
  return { history: { entries, idx: entries.length - 1 }, action: 'push' }
}

/** Keep the current entry's snapshot fresh (e.g. details typed since the push). */
export function refreshCurrent(h: StepHistory, step: Step): StepHistory {
  const current = h.entries[h.idx]
  if (!current || current.name !== step.name || current.step === step) return h
  const entries = h.entries.slice()
  entries[h.idx] = { name: step.name, step }
  return { entries, idx: h.idx }
}

export type PopResolution =
  /** Show this step; the browser sits on entry `idx`. */
  | { kind: 'step'; step: Step; idx: number }
  /** Confirmation screen: push the entry again so Back stays here. */
  | { kind: 'stay' }
  | { kind: 'ignore' }

/**
 * What a popstate to entry `target` means. Unknown targets (not a number, past
 * the stack, or no snapshot after a reload) resolve to the nearest known step
 * below, else a fresh `pick-product`; on the confirmation screen they keep the
 * guest there instead.
 */
export function resolvePop(h: StepHistory, target: unknown): PopResolution {
  if (typeof target !== 'number' || !Number.isInteger(target) || target < 0) {
    return { kind: 'ignore' }
  }
  const current = h.entries[h.idx]
  if (current?.name === 'confirmed' && target !== h.idx) return { kind: 'stay' }
  const exact = h.entries[target]?.step
  if (exact) return { kind: 'step', step: exact, idx: target }
  for (let i = Math.min(target, h.entries.length - 1); i >= 0; i--) {
    const step = h.entries[i]?.step
    if (step) return { kind: 'step', step, idx: i }
  }
  return { kind: 'step', step: { name: 'pick-product' }, idx: 0 }
}

function readSavedNames(): { names: string[]; idx: number } | null {
  try {
    const raw = window.sessionStorage.getItem(STEP_HISTORY_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { names?: unknown; idx?: unknown }
    if (
      !Array.isArray(parsed.names) ||
      !parsed.names.every((n) => typeof n === 'string') ||
      typeof parsed.idx !== 'number'
    ) {
      return null
    }
    return { names: parsed.names as string[], idx: parsed.idx }
  } catch {
    return null
  }
}

/** Names and index only: no personal data ever goes into this key. */
function saveHistory(h: StepHistory): void {
  try {
    const current = h.entries[h.idx]?.step
    if (!current || !hasUnsentEntries(current)) {
      // Nothing restorable here: keep no trace (start-over, fresh start).
      window.sessionStorage.removeItem(STEP_HISTORY_STORAGE_KEY)
      return
    }
    window.sessionStorage.setItem(
      STEP_HISTORY_STORAGE_KEY,
      JSON.stringify({ names: h.entries.map((e) => e.name), idx: h.idx }),
    )
  } catch {
    // sandboxed / blocked storage: in-memory only
  }
}

/**
 * Entry indexes we are about to land on via our own history.back() (several
 * can be in flight when Back is pressed quickly); their popstates must not
 * re-apply a step. Module-level so it survives a remount, and it expires in
 * case the browser never fires the events (e.g. no entry below).
 */
let selfPops: number[] = []
let selfPopTimer: ReturnType<typeof setTimeout> | undefined

function expectSelfPop(idx: number): void {
  selfPops.push(idx)
  clearTimeout(selfPopTimer)
  selfPopTimer = setTimeout(() => {
    selfPops = []
  }, 1000)
}

function currentEntryIdx(): number | null {
  const state = window.history.state as Record<string, unknown> | null
  const v = state?.[STATE_KEY]
  return typeof v === 'number' ? v : null
}

function withIdx(idx: number): Record<string, unknown> {
  const state = window.history.state
  return { ...(state && typeof state === 'object' ? state : {}), [STATE_KEY]: idx }
}

/**
 * Keep the browser history in step with `step`, and turn Back/Forward into
 * `setStep` of the matching snapshot. `latest` is `step` plus anything typed
 * since (it refreshes the current snapshot so Back-then-Forward loses nothing).
 */
export function useStepHistory(
  step: Step,
  setStep: Dispatch<SetStateAction<Step>>,
  latest: Step = step,
): void {
  const historyRef = useRef<StepHistory | null>(null)

  // Adopt the saved entry names after a reload when they still line up with
  // the entry the browser restored us to; otherwise start fresh. Runs before
  // the step effect below (declaration order), once.
  useEffect(() => {
    if (historyRef.current) return
    const saved = readSavedNames()
    const entry = currentEntryIdx()
    const adopt =
      saved && entry !== null && saved.names[entry] === step.name
        ? {
            entries: saved.names.map((name, i): HistoryEntry => ({
              name,
              step: i === entry ? step : null,
            })),
            idx: entry,
          }
        : null
    const h = adopt ?? initialHistory(step)
    historyRef.current = h
    try {
      window.history.replaceState(withIdx(h.idx), '')
    } catch {
      // ignore: history unavailable
    }
    saveHistory(h)
    // Mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only adoption
  }, [])

  useEffect(() => {
    const h = historyRef.current
    if (!h) return
    const { history: next, action } = recordStep(h, step)
    if (action === 'none') return
    historyRef.current = next
    try {
      if (action === 'push') window.history.pushState(withIdx(next.idx), '')
      else if (action === 'pop') {
        expectSelfPop(next.idx)
        window.history.back()
      } else window.history.replaceState(withIdx(next.idx), '')
    } catch {
      // ignore
    }
    saveHistory(next)
  }, [step])

  useEffect(() => {
    const h = historyRef.current
    if (!h) return
    const next = refreshCurrent(h, latest)
    if (next !== h) historyRef.current = next
  }, [latest])

  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const h = historyRef.current
      if (!h) return
      const state = e.state as Record<string, unknown> | null
      if (selfPops.length > 0) {
        const expected = selfPops.shift()
        if (state?.[STATE_KEY] === expected) return
        selfPops = []
      }
      const res = resolvePop(h, state?.[STATE_KEY])
      if (res.kind === 'ignore') return
      if (res.kind === 'stay') {
        try {
          window.history.pushState(withIdx(h.idx), '')
        } catch {
          // ignore
        }
        return
      }
      historyRef.current = { entries: h.entries, idx: res.idx }
      try {
        // Landed on an unknown entry: re-label the browser's entry as the one
        // we actually show, so further Back presses keep making sense.
        if (res.idx !== state?.[STATE_KEY]) window.history.replaceState(withIdx(res.idx), '')
      } catch {
        // ignore
      }
      saveHistory(historyRef.current)
      setStep(res.step)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [setStep])
}

let unloadAllowed = false

/**
 * Call immediately before an intentional navigation (checkout redirect, reload
 * after an error, ...): the leave guard stays quiet for the next few seconds.
 */
export function allowUnload(): void {
  unloadAllowed = true
  setTimeout(() => {
    unloadAllowed = false
  }, 3000)
}

/**
 * Ask before the tab is closed, reloaded or navigated away while the guest has
 * typed entries that were never sent. Browsers show their own generic text;
 * some (iOS Safari, in-app browsers) never show it.
 */
export function useLeaveGuard(active: boolean): void {
  useEffect(() => {
    if (!active) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (unloadAllowed) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [active])
}
