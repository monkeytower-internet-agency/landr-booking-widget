import { describe, expect, it } from 'vitest'
import type { Step } from '@/appStepMachine'
import { initialHistory, recordStep, snapshotAt } from './stepHistory'

const s = (name: string, extra: Record<string, unknown> = {}) => ({ name, ...extra }) as unknown as Step

describe('recordStep', () => {
  it('pushes one entry per forward step', () => {
    let h = initialHistory(s('pick-product'))
    const steps = [s('product-detail'), s('pick-selection'), s('details')]
    for (const step of steps) {
      const r = recordStep(h, step)
      expect(r.action).toBe('push')
      h = r.history
    }
    expect(h.idx).toBe(3)
    expect(h.stack.map((x) => x.name)).toEqual(['pick-product', 'product-detail', 'pick-selection', 'details'])
  })

  it('does nothing for the step already on top (popstate restore)', () => {
    const top = s('details')
    const h = { stack: [s('pick-product'), top], idx: 1 }
    expect(recordStep(h, top).action).toBe('none')
  })

  it('updates in place when the same step changes content', () => {
    const h = initialHistory(s('pick-selection', { v: 1 }))
    const next = s('pick-selection', { v: 2 })
    const r = recordStep(h, next)
    expect(r.action).toBe('replace')
    expect(r.history.stack).toHaveLength(1)
    expect(r.history.stack[0]).toBe(next)
  })

  it('drops forward entries when moving on after a Back', () => {
    const h = { stack: [s('pick-product'), s('product-detail'), s('details')], idx: 1 }
    const r = recordStep(h, s('pick-selection'))
    expect(r.action).toBe('push')
    expect(r.history.stack.map((x) => x.name)).toEqual(['pick-product', 'product-detail', 'pick-selection'])
    expect(r.history.idx).toBe(2)
  })

  it('confirmed is terminal: earlier steps are unreachable', () => {
    const h = { stack: [s('pick-product'), s('details'), s('fill-form')], idx: 2 }
    const r = recordStep(h, s('confirmed'))
    expect(r.action).toBe('replace')
    expect(r.history.stack).toHaveLength(1)
    expect(snapshotAt(r.history, 1)).toBeNull()
  })
})

describe('snapshotAt', () => {
  it('resolves known indexes and rejects the rest', () => {
    const h = { stack: [s('a'), s('b')], idx: 1 }
    expect(snapshotAt(h, 0)?.name).toBe('a')
    expect(snapshotAt(h, 5)).toBeNull()
    expect(snapshotAt(h, undefined)).toBeNull()
    expect(snapshotAt(h, '1')).toBeNull()
  })
})
