import { describe, expect, it } from 'vitest'

import type { Product } from '@/api/types'
import { stepForHintSwitch } from './appStepMachine'

const product = (shape: Product['service_time_shape']) =>
  ({ product_id: shape, product_kind: 'service', service_time_shape: shape }) as Product

describe('stepForHintSwitch', () => {
  it('a fixed-window course opens on the window the guest had picked', () => {
    const target = product('fixed_window')
    expect(
      stepForHintSwitch(target, { days: ['2031-05-04', '2031-05-05'], seats: 1, windowId: 'may' }),
    ).toEqual({
      name: 'pick-selection',
      product: target,
      selection: { kind: 'days', selectedDays: ['2031-05-04'], fixedDateWindowId: 'may' },
    })
  })

  it('a course without a window opens empty', () => {
    const target = product('fixed_window')
    expect(stepForHintSwitch(target, { days: ['2031-03-10'], seats: 1 })).toEqual({
      name: 'pick-selection',
      product: target,
      selection: undefined,
    })
  })

  it('a time-slot product opens on its day and start time', () => {
    const target = product('time_slot')
    expect(
      stepForHintSwitch(target, { days: ['2031-03-12'], seats: 1, startTime: '14:00:00' }),
    ).toMatchObject({ carry: { date: '2031-03-12', startTime: '14:00:00' } })
  })

  it('a day product opens on its days', () => {
    expect(
      stepForHintSwitch(product('days_range'), { days: ['2031-03-12', '2031-03-13'], seats: 1 }),
    ).toMatchObject({ selection: { kind: 'days', selectedDays: ['2031-03-12', '2031-03-13'] } })
  })
})
