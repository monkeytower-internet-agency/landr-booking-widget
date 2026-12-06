import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { RankedLanguagePicker } from './RankedLanguagePicker'
import type { FlowFieldDef } from '@/api/flowTypes'

const FIELD = {
  key: 'language',
  type: 'language',
  options: [
    { value: 'de', label: 'German' },
    { value: 'en', label: 'English' },
    { value: 'fr', label: 'French' },
  ],
} as unknown as FlowFieldDef

describe('RankedLanguagePicker move buttons (landr-qhv5k.6)', () => {
  it('reorders a selected language with Move up / Move down, no drag needed', () => {
    const onChange = vi.fn()
    render(
      <RankedLanguagePicker field={FIELD} value={['de', 'en']} locale="en" onChange={onChange} />,
    )
    fireEvent.click(screen.getByTestId('cf-lang-down-de'))
    expect(onChange).toHaveBeenLastCalledWith('language', ['en', 'de'])
    const rows = screen.getAllByTestId(/^cf-lang-row-/).map((r) => r.dataset.testid)
    expect(rows).toEqual(['cf-lang-row-en', 'cf-lang-row-de', 'cf-lang-row-fr'])
    fireEvent.click(screen.getByTestId('cf-lang-up-de'))
    expect(onChange).toHaveBeenLastCalledWith('language', ['de', 'en'])
  })

  it('labels the buttons through the catalog and marks the ends aria-disabled', () => {
    render(<RankedLanguagePicker field={FIELD} value={['de']} locale="en" onChange={vi.fn()} />)
    expect(screen.getByLabelText('Move German up')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByLabelText('Move German down')).toHaveAttribute('aria-disabled', 'false')
    expect(screen.getByLabelText('Move French down')).toHaveAttribute('aria-disabled', 'true')
  })
})
