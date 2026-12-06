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
 * The pure bookkeeping (`recordStep`, `snapshotAt`) is separated from the
 * browser wiring so it can be unit-tested without a DOM. The stack is mirrored
 * to sessionStorage so entries created before a reload still resolve to a step
 * afterwards. Storage failures (sandboxed embeds) degrade to in-memory.
 */
import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import type { Step } from '@/appStepMachine'

export const STEP_HISTORY_STORAGE_KEY = 'landr-widget-step-history.v1'
const STATE_KEY = 'landrStep'

export interface StepHistory {
  stack: Step[]
  idx: number
}

export type HistoryAction = 'push' | 'replace' | 'none'

export function initialHistory(step: Step): StepHistory {
  return { stack: [step], idx: 0 }
}

/**
 * Fold the current step into the history. A different step NAME is a forward
 * move (new entry, forward entries dropped); the same name with new content
 * (a selection edit, a restored payload) updates the current entry in place.
 * `confirmed` is terminal: the booking is sent, so it replaces the stack and
 * Back can never re-enter an earlier step of a finished booking.
 */
export function recordStep(
  h: StepHistory,
  step: Step,
): { history: StepHistory; action: HistoryAction } {
  const current = h.stack[h.idx]
  if (step === current) return { history: h, action: 'none' }
  if (step.name === 'confirmed') {
    return { history: initialHistory(step), action: 'replace' }
  }
  if (current && step.name === current.name) {
    const stack = h.stack.slice()
    stack[h.idx] = step
    return { history: { stack, idx: h.idx }, action: 'replace' }
  }
  const stack = [...h.stack.slice(0, h.idx + 1), step]
  return { history: { stack, idx: stack.length - 1 }, action: 'push' }
}

/** The step an entry index stands for, or null when it is unknown. */
export function snapshotAt(h: StepHistory, idx: unknown): Step | null {
  if (typeof idx !== 'number' || !Number.isInteger(idx)) return null
  return h.stack[idx] ?? null
}

function readSaved(): StepHistory | null {
  try {
    const raw = window.sessionStorage.getItem(STEP_HISTORY_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StepHistory>
    if (!parsed || !Array.isArray(parsed.stack) || typeof parsed.idx !== 'number') return null
    return { stack: parsed.stack as Step[], idx: parsed.idx }
  } catch {
    return null
  }
}

function saveHistory(h: StepHistory): void {
  try {
    window.sessionStorage.setItem(STEP_HISTORY_STORAGE_KEY, JSON.stringify(h))
  } catch {
    // sandboxed / blocked storage: in-memory only
  }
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
 * `setStep` of the matching snapshot. Call once, from the component that owns
 * the step state.
 */
export function useStepHistory(step: Step, setStep: Dispatch<SetStateAction<Step>>): void {
  const historyRef = useRef<StepHistory | null>(null)

  // Adopt the saved stack after a reload when it still lines up with the entry
  // the browser restored us to; otherwise start fresh. Runs before the step
  // effect below (declaration order) and only once.
  useEffect(() => {
    if (historyRef.current) return
    const saved = readSaved()
    const entry = currentEntryIdx()
    const adopt =
      saved && entry !== null && saved.stack[entry]?.name === step.name
        ? { stack: saved.stack.slice(), idx: entry }
        : null
    const h = adopt ?? initialHistory(step)
    if (adopt) h.stack[h.idx] = step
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
      else window.history.replaceState(withIdx(next.idx), '')
    } catch {
      // ignore
    }
    saveHistory(next)
  }, [step])

  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const h = historyRef.current
      if (!h) return
      const state = e.state as Record<string, unknown> | null
      const idx = state?.[STATE_KEY]
      const snap = snapshotAt(h, idx)
      if (!snap || typeof idx !== 'number') return
      historyRef.current = { stack: h.stack, idx }
      saveHistory(historyRef.current)
      setStep(snap)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [setStep])
}

/**
 * Ask before the tab is closed, reloaded or navigated away while the booking
 * holds unsent entries. Browsers show their own generic text; some (iOS
 * Safari, in-app browsers) never show it — "where the browser allows".
 */
export function useLeaveGuard(active: boolean): void {
  useEffect(() => {
    if (!active) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [active])
}
