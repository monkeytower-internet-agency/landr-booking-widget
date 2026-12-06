import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/strings', () => ({
  tr: (key: string) =>
    ({
      dndPickedUp: 'Picked up {name}. Drop target {target}, guests {count}.',
      dndUnknown: 'Keep {unknown} as written.',
    })[key] ?? key,
}))

import { dndText } from './dndA11y'

describe('dndText', () => {
  it('fills placeholders in a single pass', () => {
    expect(dndText('dndPickedUp' as never, { name: 'Ana', target: 'Row 2', count: 3 })).toBe(
      'Picked up Ana. Drop target Row 2, guests 3.',
    )
  })

  it('keeps $& and $\' patterns in a guest name literal', () => {
    expect(
      dndText('dndPickedUp' as never, { name: "A$&B$'C", target: 'x', count: 1 }),
    ).toBe("Picked up A$&B$'C. Drop target x, guests 1.")
  })

  it('does not substitute a later placeholder found inside a value', () => {
    expect(
      dndText('dndPickedUp' as never, { name: 'A$&B {target}', target: 'Row 2', count: 1 }),
    ).toBe('Picked up A$&B {target}. Drop target Row 2, guests 1.')
  })

  it('leaves placeholders without a matching var untouched', () => {
    expect(dndText('dndUnknown' as never, {})).toBe('Keep {unknown} as written.')
  })
})
