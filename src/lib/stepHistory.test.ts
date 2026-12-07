import { afterEach, describe, expect, it } from 'vitest'
import { renderHook } from '@testing-library/react'
import type { Step } from '@/appStepMachine'
import {
  STEP_HISTORY_STORAGE_KEY,
  clearStoredProgress,
  consumeFreshStartParam,
  writeStoredProgress,
} from '@/bookingPersistence'
import {
  allowUnload,
  initialHistory,
  recordStep,
  refreshCurrent,
  resolvePop,
  useLeaveGuard,
  type StepHistory,
} from './stepHistory'

const s = (name: string, extra: Record<string, unknown> = {}) => ({ name, ...extra }) as unknown as Step
const hist = (steps: Step[], idx = steps.length - 1): StepHistory => ({
  entries: steps.map((step) => ({ name: step.name, step })),
  idx,
})

afterEach(() => window.sessionStorage.clear())

describe('recordStep', () => {
  it('pushes one entry per forward step', () => {
    let h = initialHistory(s('pick-product'))
    for (const step of [s('product-detail'), s('pick-selection'), s('details')]) {
      const r = recordStep(h, step)
      expect(r.action).toBe('push')
      h = r.history
    }
    expect(h.idx).toBe(3)
    expect(h.entries.map((x) => x.name)).toEqual(['pick-product', 'product-detail', 'pick-selection', 'details'])
  })

  it('does nothing for the step already on top (popstate restore)', () => {
    const top = s('details')
    expect(recordStep(hist([s('pick-product'), top]), top).action).toBe('none')
  })

  it('updates in place when the same step changes content', () => {
    const next = s('pick-selection', { v: 2 })
    const r = recordStep(initialHistory(s('pick-selection', { v: 1 })), next)
    expect(r.action).toBe('replace')
    expect(r.history.entries).toHaveLength(1)
    expect(r.history.entries[0].step).toBe(next)
  })

  it('drops forward entries when moving on after a Back', () => {
    const r = recordStep(hist([s('pick-product'), s('product-detail'), s('details')], 1), s('pick-selection'))
    expect(r.action).toBe('push')
    expect(r.history.entries.map((x) => x.name)).toEqual(['pick-product', 'product-detail', 'pick-selection'])
    expect(r.history.idx).toBe(2)
  })

  it('in-app Back to the step below pops instead of pushing', () => {
    const back = s('pick-selection', { v: 2 })
    const h = hist([s('pick-product'), s('product-detail'), s('pick-selection', { v: 1 }), s('details')])
    const r = recordStep(h, back)
    expect(r.action).toBe('pop')
    expect(r.history.idx).toBe(2)
    expect(r.history.entries).toHaveLength(4)
    expect(r.history.entries[2].step).toBe(back)
    // the popstate restore of that entry is then a no-op
    expect(recordStep(r.history, back).action).toBe('none')
  })

  it('confirmed is terminal: earlier steps are dropped', () => {
    const r = recordStep(hist([s('pick-product'), s('details'), s('fill-form')]), s('confirmed'))
    expect(r.action).toBe('replace')
    expect(r.history.entries).toHaveLength(1)
  })
})

describe('resolvePop', () => {
  it('resolves known entries and ignores junk targets', () => {
    const h = hist([s('a'), s('b')])
    expect(resolvePop(h, 0)).toMatchObject({ kind: 'step', idx: 0 })
    expect(resolvePop(h, undefined)).toEqual({ kind: 'ignore' })
    expect(resolvePop(h, '1')).toEqual({ kind: 'ignore' })
  })

  it('on the confirmation screen an unknown entry keeps the guest there', () => {
    const h = initialHistory(s('confirmed'))
    expect(resolvePop(h, 3)).toEqual({ kind: 'stay' })
    expect(resolvePop(h, 0)).toMatchObject({ kind: 'step' })
  })

  it('falls back to the nearest known step below, else pick-product', () => {
    const known = s('details')
    const h: StepHistory = {
      entries: [
        { name: 'pick-product', step: null },
        { name: 'pick-selection', step: null },
        { name: 'details', step: known },
        { name: 'billing-address', step: null },
      ],
      idx: 3,
    }
    expect(resolvePop(h, 3)).toMatchObject({ kind: 'step', step: known, idx: 2 })
    expect(resolvePop(h, 1)).toMatchObject({ kind: 'step', step: { name: 'pick-product' }, idx: 0 })
    expect(resolvePop(h, 9)).toMatchObject({ kind: 'step', step: known, idx: 2 })
  })
})

describe('refreshCurrent', () => {
  it('Back then Forward keeps what was typed since the push', () => {
    const pushed = s('details', { booker: undefined })
    const typed = s('details', { booker: { first_name: 'Ada' } })
    const h = refreshCurrent(hist([s('pick-selection'), pushed]), typed)
    expect(resolvePop(h, 1)).toMatchObject({ step: typed })
  })

  it('ignores a different step', () => {
    const h = hist([s('details')])
    expect(refreshCurrent(h, s('billing-address'))).toBe(h)
  })
})

describe('leave guard', () => {
  const fire = () => {
    const e = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(e)
    return e.defaultPrevented
  }

  it('prompts while armed and not after allowUnload (checkout redirect)', () => {
    const { unmount } = renderHook(() => useLeaveGuard(true))
    expect(fire()).toBe(true)
    allowUnload()
    expect(fire()).toBe(false)
    unmount()
  })

  it('stays quiet when not armed', () => {
    renderHook(() => useLeaveGuard(false))
    expect(fire()).toBe(false)
  })
})

describe('history key leaves no trace on a clean start', () => {
  const seed = () => window.sessionStorage.setItem(STEP_HISTORY_STORAGE_KEY, '{"names":["a"],"idx":0}')

  it('start over (clearStoredProgress) removes it', () => {
    seed()
    clearStoredProgress()
    expect(window.sessionStorage.getItem(STEP_HISTORY_STORAGE_KEY)).toBeNull()
  })

  it('a non-restorable step write removes it', () => {
    seed()
    writeStoredProgress({ step: s('pick-product'), bookingDraft: {} })
    expect(window.sessionStorage.getItem(STEP_HISTORY_STORAGE_KEY)).toBeNull()
  })

  it('?fresh=1 removes it', () => {
    seed()
    window.history.replaceState({}, '', '/?w=t&fresh=1')
    expect(consumeFreshStartParam()).toBe(true)
    expect(window.sessionStorage.getItem(STEP_HISTORY_STORAGE_KEY)).toBeNull()
  })
})
