import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { FlowGuestAttribute } from '@/api/flowTypes'
import { GuestAttributesStep } from './GuestAttributesStep'
import type { CompanionDetails, ParticipantDetails } from './detailsTypes'

const ATTRS: FlowGuestAttribute[] = [
  { key: 'age', label: 'Age', value_type: 'integer', unit: 'years' },
  { key: 'clothing_size', label: 'Size', value_type: 'choice', choices: ['S', 'M', 'L'] },
]

const person = (first: string, extra: Partial<ParticipantDetails> = {}): ParticipantDetails => ({
  first_name: first, last_name: '', email: '', phone: '', service_role_code: 'participant', ...extra,
})
const companion = (first: string): CompanionDetails => ({
  first_name: first, last_name: '', email: '', phone: '', companion_kind: 'guest',
})

function renderStep(onConfirm = vi.fn(), onBack = vi.fn()) {
  render(
    <GuestAttributesStep
      productName="Tandem"
      attributes={ATTRS}
      participants={[person('Ada'), person('Kid', { occupant_age_band: 'child', occupant_age: 8 })]}
      companions={[companion('Cleo')]}
      onBack={onBack}
      onConfirm={onConfirm}
    />,
  )
  return { onConfirm, onBack }
}

describe('GuestAttributesStep', () => {
  it('renders one input per guest per attribute, prefilled from the roster age', () => {
    renderStep()
    expect(screen.getAllByTestId(/^guest-attrs-guest-/)).toHaveLength(3)
    expect((screen.getByTestId('guest-attr-1-age') as HTMLInputElement).value).toBe('8')
    expect((screen.getByTestId('guest-attr-0-age') as HTMLInputElement).value).toBe('')
    expect(screen.getByTestId('guest-attr-2-clothing_size').tagName).toBe('SELECT')
    expect(screen.getAllByText('Age (years)')).toHaveLength(3)
  })

  it('blocks Continue until every guest has every answer, then confirms', () => {
    const { onConfirm } = renderStep()
    const submit = screen.getByTestId('guest-attrs-submit') as HTMLButtonElement
    expect(submit.disabled).toBe(false)
    // An incomplete tap does not advance; it flags the blanks and focuses the first.
    fireEvent.click(submit)
    expect(onConfirm).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(screen.getByTestId('guest-attr-0-age'))
    expect(screen.getByTestId('guest-attr-0-age').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByTestId('guest-attr-0-age').getAttribute('aria-describedby')).toBe(
      'guest-attr-0-age-error',
    )
    expect(document.getElementById('guest-attr-0-age-error')?.textContent).toBe('Required')
    fireEvent.change(screen.getByTestId('guest-attr-0-age'), { target: { value: '34' } })
    fireEvent.change(screen.getByTestId('guest-attr-2-age'), { target: { value: '40' } })
    for (const i of [0, 1, 2]) {
      fireEvent.change(screen.getByTestId(`guest-attr-${i}-clothing_size`), { target: { value: 'M' } })
    }
    expect(submit.disabled).toBe(false)
    fireEvent.click(submit)
    expect(onConfirm).toHaveBeenCalledTimes(1)
    const [participants, companions] = onConfirm.mock.calls[0]!
    expect(participants[0].guest_attributes).toEqual({ age: 34, clothing_size: 'M' })
    expect(participants[0].occupant_age).toBe(34)
    expect(participants[1].guest_attributes).toEqual({ age: 8, clothing_size: 'M' })
    expect(participants[1].occupant_age_band).toBe('child')
    expect(companions[0].guest_attributes).toEqual({ age: 40, clothing_size: 'M' })
  })

  it('refuses an out-of-range value and says so', () => {
    const { onConfirm } = renderStep()
    const age = screen.getByTestId('guest-attr-0-age')
    fireEvent.change(age, { target: { value: '200' } })
    // Typing alone never flags: the message waits for blur.
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.blur(age)
    expect(screen.getByRole('alert').textContent).toContain('0-120')
    expect(age.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id)
    fireEvent.click(screen.getByTestId('guest-attrs-submit'))
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('renders a select of the flow ranges and confirms the floor with _inexact (landr-zcb24.7)', () => {
    const onConfirm = vi.fn()
    render(
      <GuestAttributesStep
        productName="Tandem"
        attributes={[
          {
            key: 'weight_kg',
            label: 'Weight',
            value_type: 'number',
            unit: 'kg',
            collect_as: 'ranges',
            ranges: [
              { min: 1, max: 45, label: '<45 kg' },
              { min: 45, max: 80, label: '45-80 kg' },
              { min: 80, max: null, label: '80+ kg' },
            ],
          },
        ]}
        participants={[person('Ada')]}
        companions={[]}
        onConfirm={onConfirm}
      />,
    )
    const select = screen.getByTestId('guest-attr-0-weight_kg')
    expect(select.tagName).toBe('SELECT')
    expect(Array.from(select.querySelectorAll('option')).map((o) => o.textContent)).toEqual([
      'Choose',
      '<45 kg',
      '45-80 kg',
      '80+ kg',
    ])
    const submit = screen.getByTestId('guest-attrs-submit') as HTMLButtonElement
    fireEvent.click(submit)
    expect(onConfirm).not.toHaveBeenCalled()
    fireEvent.change(select, { target: { value: '45' } })
    fireEvent.click(submit)
    expect(onConfirm.mock.calls[0]![0][0].guest_attributes).toEqual({ weight_kg: 45, _inexact: ['weight_kg'] })
  })

  describe('deferred attributes (landr-zcb24.17)', () => {
    const LATER: FlowGuestAttribute[] = [
      { key: 'age', label: 'Age', value_type: 'integer', unit: 'years' },
      { key: 'shoe_size_eu', label: 'Shoe size', value_type: 'integer', required_now: false, deferred: true },
    ]
    const renderLater = (onConfirm = vi.fn()) => {
      render(
        <GuestAttributesStep
          productName="Tandem"
          attributes={LATER}
          participants={[person('Ada')]}
          companions={[]}
          onConfirm={onConfirm}
        />,
      )
      return onConfirm
    }

    it('shows the add-later hint on the deferred attribute only', () => {
      renderLater()
      expect(screen.getByTestId('guest-attr-later-0-shoe_size_eu').textContent).toBe(
        "You can add this later \u2014 we'll ask before your arrival",
      )
      expect(screen.queryByTestId('guest-attr-later-0-age')).toBeNull()
    })

    it('Continue waits only for the required-now attribute and confirms without the deferred one', () => {
      const onConfirm = renderLater()
      const submit = screen.getByTestId('guest-attrs-submit') as HTMLButtonElement
      fireEvent.click(submit)
      expect(onConfirm).not.toHaveBeenCalled()
      fireEvent.change(screen.getByTestId('guest-attr-0-age'), { target: { value: '30' } })
      fireEvent.click(submit)
      expect(onConfirm.mock.calls[0]![0][0].guest_attributes).toEqual({ age: 30 })
    })

    it('keeps a deferred value the guest did fill in', () => {
      const onConfirm = renderLater()
      fireEvent.change(screen.getByTestId('guest-attr-0-age'), { target: { value: '30' } })
      fireEvent.change(screen.getByTestId('guest-attr-0-shoe_size_eu'), { target: { value: '42' } })
      fireEvent.click(screen.getByTestId('guest-attrs-submit'))
      expect(onConfirm.mock.calls[0]![0][0].guest_attributes).toEqual({ age: 30, shoe_size_eu: 42 })
    })

    it('does not block Continue on a bad deferred value, but says so', () => {
      const onConfirm = renderLater()
      fireEvent.change(screen.getByTestId('guest-attr-0-age'), { target: { value: '30' } })
      fireEvent.change(screen.getByTestId('guest-attr-0-shoe_size_eu'), { target: { value: '999' } })
      fireEvent.blur(screen.getByTestId('guest-attr-0-shoe_size_eu'))
      expect(screen.getByRole('alert')).toBeTruthy()
      const submit = screen.getByTestId('guest-attrs-submit') as HTMLButtonElement
      expect(submit.disabled).toBe(false)
      fireEvent.click(submit)
      expect(onConfirm.mock.calls[0]![0][0].guest_attributes).toEqual({ age: 30 })
    })

    it('an all-deferred step lets Continue through straight away', () => {
      const onConfirm = vi.fn()
      render(
        <GuestAttributesStep
          productName="Tandem"
          attributes={[LATER[1]!]}
          participants={[person('Ada')]}
          companions={[]}
          onConfirm={onConfirm}
        />,
      )
      const submit = screen.getByTestId('guest-attrs-submit') as HTMLButtonElement
      expect(submit.disabled).toBe(false)
    })
  })
})
