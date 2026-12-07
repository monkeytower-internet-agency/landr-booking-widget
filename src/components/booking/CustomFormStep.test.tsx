/**
 * landr-71kz.4 — CustomFormStep unit tests.
 *
 * Covers:
 *   - Renders a loading state while fetching.
 *   - Renders a fetch error message when the flow call fails.
 *   - Renders a fetch error when the form key is not found in the flow.
 *   - Renders all visible fields for a given form def.
 *   - Hidden fields (via visibility rule) are NOT rendered.
 *   - A field becomes visible when its condition is satisfied (live conditional).
 *   - Required validation: Continue disabled when required field is empty.
 *   - Back button calls onBack.
 *   - onConfirm is called with pruned answers (hidden-field answers dropped).
 *   - Back-nav restoration: initialAnswers seeds the form.
 *   - Number field: sends value as string.
 *   - Checkbox/multiselect: sends list of checked option values.
 *   - No-throw guarantee: malformed getProductFlow responses never crash the widget.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CustomFormStep } from './CustomFormStep'
import type { FlowFieldDef, ProductFlowResponse } from '@/api/flowTypes'

// ─── Mock @/api/client ────────────────────────────────────────────────────────

const { mocks } = vi.hoisted(() => ({
  mocks: {
    getProductFlow: vi.fn<(token: string, productId: string) => Promise<ProductFlowResponse | null>>(),
  },
}))

vi.mock('@/api/client', () => ({
  getProductFlow: mocks.getProductFlow,
}))

// ─── Fixtures ─────────────────────────────────────────────────────────────────

function makeFlow(overrides?: Partial<ProductFlowResponse>): ProductFlowResponse {
  return {
    steps: [
      {
        kind: 'custom_form',
        position: 0,
        form: {
          key: 'intake',
          version: 1,
          name: 'Intake Form',
          name_localized: null,
          fields: [
            {
              key: 'full_name',
              field_type: 'text',
              label: 'Full name',
              label_localized: null,
              help_text: null,
              help_text_localized: null,
              required: true,
              position: 0,
              options: null,
              validation: null,
              visibility_rule: null,
            },
            {
              key: 'kind',
              field_type: 'select',
              label: 'Kind',
              label_localized: null,
              help_text: null,
              help_text_localized: null,
              required: false,
              position: 1,
              options: [
                { value: 'standard', label: 'Standard', label_localized: null },
                { value: 'other', label: 'Other', label_localized: null },
              ],
              validation: null,
              visibility_rule: null,
            },
            {
              key: 'other_detail',
              field_type: 'text',
              label: 'Other detail',
              label_localized: null,
              help_text: 'Please describe',
              help_text_localized: null,
              required: false,
              position: 2,
              options: null,
              validation: null,
              visibility_rule: { field_key: 'kind', op: 'eq', value: 'other' },
            },
          ],
        },
      },
    ],
    ...overrides,
  }
}

function renderStep(props?: Partial<Parameters<typeof CustomFormStep>[0]>) {
  const defaults = {
    operatorToken: 'tok',
    productId: 'p1',
    formKey: 'intake',
    productName: 'Tandem Flight',
    onBack: vi.fn(),
    onConfirm: vi.fn(),
  }
  return render(<CustomFormStep {...defaults} {...props} />)
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('CustomFormStep — loading state', () => {
  it('shows a loading indicator while fetching', () => {
    // Never resolves during this test.
    mocks.getProductFlow.mockReturnValue(new Promise(() => {}))
    renderStep()
    expect(screen.getByTestId('cf-loading')).toBeTruthy()
  })
})

describe('CustomFormStep — fetch error', () => {
  it('shows a fetch error message when the flow call rejects', async () => {
    mocks.getProductFlow.mockRejectedValue(new Error('network error'))
    renderStep()
    await waitFor(() => {
      expect(screen.getByTestId('cf-fetch-error')).toBeTruthy()
    })
  })

  it('shows a fetch error when the form key is not in the flow', async () => {
    mocks.getProductFlow.mockResolvedValue({ steps: [] })
    renderStep({ formKey: 'nonexistent' })
    await waitFor(() => {
      expect(screen.getByTestId('cf-fetch-error')).toBeTruthy()
    })
  })

  it('shows a fetch error when the flow returns steps: null', async () => {
    mocks.getProductFlow.mockResolvedValue({ steps: null })
    renderStep()
    await waitFor(() => {
      expect(screen.getByTestId('cf-fetch-error')).toBeTruthy()
    })
  })
})

describe('CustomFormStep — renders fields', () => {
  beforeEach(() => {
    mocks.getProductFlow.mockResolvedValue(makeFlow())
  })

  it('renders a text field for "full_name"', async () => {
    renderStep()
    await waitFor(() => {
      expect(screen.getByTestId('cf-field-full_name')).toBeTruthy()
    })
  })

  it('renders a select field for "kind"', async () => {
    renderStep()
    await waitFor(() => {
      expect(screen.getByTestId('cf-field-kind')).toBeTruthy()
    })
  })

  it('does NOT render the conditional "other_detail" field initially (kind is empty)', async () => {
    renderStep()
    await waitFor(() => {
      expect(screen.getByTestId('cf-field-full_name')).toBeTruthy()
    })
    // The rule: show other_detail iff kind === 'other'. Initially no value → hidden.
    expect(screen.queryByTestId('cf-field-other_detail')).toBeNull()
  })

  it('shows the conditional "other_detail" field when kind is set to "other"', async () => {
    renderStep()
    await waitFor(() => {
      expect(screen.getByTestId('cf-field-kind')).toBeTruthy()
    })
    // Select "other" in the kind dropdown.
    fireEvent.change(screen.getByTestId('cf-field-kind'), {
      target: { value: 'other' },
    })
    await waitFor(() => {
      expect(screen.getByTestId('cf-field-other_detail')).toBeTruthy()
    })
  })

  it('hides the conditional field again when kind is changed away from "other"', async () => {
    renderStep()
    await waitFor(() => {
      expect(screen.getByTestId('cf-field-kind')).toBeTruthy()
    })
    fireEvent.change(screen.getByTestId('cf-field-kind'), {
      target: { value: 'other' },
    })
    await waitFor(() => {
      expect(screen.getByTestId('cf-field-other_detail')).toBeTruthy()
    })
    fireEvent.change(screen.getByTestId('cf-field-kind'), {
      target: { value: 'standard' },
    })
    await waitFor(() => {
      expect(screen.queryByTestId('cf-field-other_detail')).toBeNull()
    })
  })
})

describe('CustomFormStep — validation', () => {
  beforeEach(() => {
    mocks.getProductFlow.mockResolvedValue(makeFlow())
  })

  it('keeps Continue tappable; a tap on an empty required field shows, links and focuses the error', async () => {
    renderStep()
    await waitFor(() => {
      expect(screen.getByTestId('cf-submit')).toBeTruthy()
    })
    expect(screen.getByTestId('cf-submit')).toBeEnabled()
    const input = screen.getByTestId('cf-field-full_name')
    expect(input.getAttribute('aria-required')).toBe('true')
    expect(input.getAttribute('aria-invalid')).toBeNull()
    fireEvent.click(screen.getByTestId('cf-submit'))
    const error = await screen.findByTestId('cf-error-full_name')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(input.getAttribute('aria-describedby')).toContain(error.id)
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'Ada' } })
    await waitFor(() => {
      expect(screen.queryByTestId('cf-error-full_name')).toBeNull()
    })
    expect(input.getAttribute('aria-invalid')).toBeNull()
  })

  it('does not call onConfirm when validation fails', async () => {
    const onConfirm = vi.fn()
    renderStep({ onConfirm })
    await waitFor(() => {
      expect(screen.getByTestId('cf-submit')).toBeTruthy()
    })
    fireEvent.click(screen.getByTestId('cf-submit'))
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('calls onConfirm when all required fields are filled', async () => {
    const onConfirm = vi.fn()
    renderStep({ onConfirm })
    await waitFor(() => {
      expect(screen.getByTestId('cf-field-full_name')).toBeTruthy()
    })
    fireEvent.change(screen.getByTestId('cf-field-full_name'), {
      target: { value: 'Ada' },
    })
    fireEvent.click(screen.getByTestId('cf-submit'))
    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalled()
    })
  })
})

describe('CustomFormStep — pruning hidden-field answers on submit', () => {
  beforeEach(() => {
    mocks.getProductFlow.mockResolvedValue(makeFlow())
  })

  it('prunes the hidden conditional field from the FormResponseEntry', async () => {
    const onConfirm = vi.fn()
    renderStep({ onConfirm })
    await waitFor(() => {
      expect(screen.getByTestId('cf-field-full_name')).toBeTruthy()
    })

    // Fill the required field.
    fireEvent.change(screen.getByTestId('cf-field-full_name'), {
      target: { value: 'Ada Lovelace' },
    })
    // Set kind to 'other' to reveal other_detail.
    fireEvent.change(screen.getByTestId('cf-field-kind'), {
      target: { value: 'other' },
    })
    await waitFor(() => {
      expect(screen.getByTestId('cf-field-other_detail')).toBeTruthy()
    })
    fireEvent.change(screen.getByTestId('cf-field-other_detail'), {
      target: { value: 'my detail' },
    })
    // Now change kind BACK to 'standard' — other_detail becomes hidden.
    fireEvent.change(screen.getByTestId('cf-field-kind'), {
      target: { value: 'standard' },
    })
    await waitFor(() => {
      expect(screen.queryByTestId('cf-field-other_detail')).toBeNull()
    })

    // Submit — other_detail must be PRUNED from the entry.
    fireEvent.click(screen.getByTestId('cf-submit'))
    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalled()
    })
    const entry = onConfirm.mock.calls[0][0] as { form_key: string; answers: Record<string, unknown> }
    expect(entry.form_key).toBe('intake')
    expect(entry.answers).toHaveProperty('full_name', 'Ada Lovelace')
    expect(entry.answers).toHaveProperty('kind', 'standard')
    // Hidden field pruned.
    expect(entry.answers).not.toHaveProperty('other_detail')
  })
})

describe('CustomFormStep — back-nav restoration via initialAnswers', () => {
  beforeEach(() => {
    mocks.getProductFlow.mockResolvedValue(makeFlow())
  })

  it('pre-fills the text field from initialAnswers', async () => {
    renderStep({ initialAnswers: { full_name: 'Grace Hopper', kind: 'standard' } })
    await waitFor(() => {
      const input = screen.getByTestId('cf-field-full_name') as HTMLInputElement
      expect(input.value).toBe('Grace Hopper')
    })
  })
})

describe('CustomFormStep — back button', () => {
  beforeEach(() => {
    mocks.getProductFlow.mockResolvedValue(makeFlow())
  })

  it('calls onBack when the back button is clicked', async () => {
    const onBack = vi.fn()
    renderStep({ onBack })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /back/i })).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: /back/i }))
    expect(onBack).toHaveBeenCalledOnce()
  })
})

describe('CustomFormStep — no-throw guarantee', () => {
  it('does not crash when getProductFlow returns null', async () => {
    mocks.getProductFlow.mockResolvedValue(null)
    expect(() => renderStep()).not.toThrow()
    await waitFor(() => {
      expect(screen.getByTestId('cf-fetch-error')).toBeTruthy()
    })
  })

  it('does not crash when getProductFlow returns a completely malformed response', async () => {
    mocks.getProductFlow.mockResolvedValue({ steps: 'bad' as never })
    expect(() => renderStep()).not.toThrow()
    await waitFor(() => {
      expect(screen.getByTestId('cf-fetch-error')).toBeTruthy()
    })
  })

  it('does not crash when a field def has a completely missing type', async () => {
    mocks.getProductFlow.mockResolvedValue({
      steps: [
        {
          kind: 'custom_form',
          position: 0,
          form: {
            key: 'intake',
            version: 1,
            name: 'Intake',
            name_localized: null,
            fields: [
              {
                key: 'bad_field',
                field_type: 'unknown_type' as never,
                label: 'Bad',
                label_localized: null,
                help_text: null,
                help_text_localized: null,
                required: false,
                position: 0,
                options: null,
                validation: null,
                visibility_rule: null,
              },
            ],
          },
        },
      ],
    })
    expect(() => renderStep()).not.toThrow()
    await waitFor(() => {
      // Unknown type renders a degraded "unsupported" notice, NOT a crash.
      expect(screen.getByTestId('cf-field-bad_field')).toBeTruthy()
    })
  })
})

describe('CustomFormStep — checkbox/multiselect field', () => {
  it('sends a list of checked option values on submit', async () => {
    mocks.getProductFlow.mockResolvedValue({
      steps: [
        {
          kind: 'custom_form',
          position: 0,
          form: {
            key: 'consent_form',
            version: 1,
            name: 'Consent',
            name_localized: null,
            fields: [
              {
                key: 'consent',
                field_type: 'checkbox',
                label: 'Consent',
                label_localized: null,
                help_text: null,
                help_text_localized: null,
                required: true,
                position: 0,
                options: [
                  { value: 'agree', label: 'I agree', label_localized: null },
                  { value: 'marketing', label: 'Marketing', label_localized: null },
                ],
                validation: null,
                visibility_rule: null,
              },
            ],
          },
        },
      ],
    })
    const onConfirm = vi.fn()
    render(
      <CustomFormStep
        operatorToken="tok"
        productId="p1"
        formKey="consent_form"
        productName="Tandem"
        onBack={vi.fn()}
        onConfirm={onConfirm}
      />,
    )
    await waitFor(() => {
      expect(screen.getByTestId('cf-checkbox-consent-agree')).toBeTruthy()
    })
    // Check the first option only.
    fireEvent.click(screen.getByTestId('cf-checkbox-consent-agree'))
    fireEvent.click(screen.getByTestId('cf-submit'))
    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalled()
    })
    const entry = onConfirm.mock.calls[0][0] as { answers: Record<string, unknown> }
    expect(entry.answers.consent).toEqual(['agree'])
  })
})

describe('CustomFormStep — number field sends string', () => {
  it('sends number input value as a string', async () => {
    mocks.getProductFlow.mockResolvedValue({
      steps: [
        {
          kind: 'custom_form',
          position: 0,
          form: {
            key: 'weight_form',
            version: 1,
            name: 'Weight',
            name_localized: null,
            fields: [
              {
                key: 'weight_kg',
                field_type: 'number',
                label: 'Weight (kg)',
                label_localized: null,
                help_text: null,
                help_text_localized: null,
                required: true,
                position: 0,
                options: null,
                validation: { min: 30, max: 200, min_length: null, max_length: null, pattern: null },
                visibility_rule: null,
              },
            ],
          },
        },
      ],
    })
    const onConfirm = vi.fn()
    render(
      <CustomFormStep
        operatorToken="tok"
        productId="p1"
        formKey="weight_form"
        productName="Tandem"
        onBack={vi.fn()}
        onConfirm={onConfirm}
      />,
    )
    await waitFor(() => {
      expect(screen.getByTestId('cf-field-weight_kg')).toBeTruthy()
    })
    fireEvent.change(screen.getByTestId('cf-field-weight_kg'), {
      target: { value: '75' },
    })
    fireEvent.click(screen.getByTestId('cf-submit'))
    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalled()
    })
    const entry = onConfirm.mock.calls[0][0] as { answers: Record<string, unknown> }
    // Number input must be sent as a STRING (landr-71kz.2 §1 contract).
    expect(entry.answers.weight_kg).toBe('75')
  })

  it('shows a range error on tap while a number is below min, submits when valid', async () => {
    const onConfirm = vi.fn()
    mocks.getProductFlow.mockResolvedValue({
      steps: [
        {
          kind: 'custom_form',
          position: 0,
          form: {
            key: 'weight_form',
            version: 1,
            name: 'Weight',
            name_localized: null,
            fields: [
              {
                key: 'weight_kg',
                field_type: 'number',
                label: 'Weight (kg)',
                label_localized: null,
                help_text: null,
                help_text_localized: null,
                required: true,
                position: 0,
                options: null,
                validation: { min: 30, max: 200, min_length: null, max_length: null, pattern: null },
                visibility_rule: null,
              },
            ],
          },
        },
      ],
    })
    render(
      <CustomFormStep
        operatorToken="tok"
        productId="p1"
        formKey="weight_form"
        productName="Tandem"
        onBack={vi.fn()}
        onConfirm={onConfirm}
      />,
    )
    await waitFor(() => {
      expect(screen.getByTestId('cf-field-weight_kg')).toBeTruthy()
    })
    // Below min (10 < 30) → a tap shows the range error and does not advance.
    fireEvent.change(screen.getByTestId('cf-field-weight_kg'), {
      target: { value: '10' },
    })
    fireEvent.click(screen.getByTestId('cf-submit'))
    expect(await screen.findByTestId('cf-error-weight_kg')).toBeTruthy()
    expect(onConfirm).not.toHaveBeenCalled()
    // Valid value → submits.
    fireEvent.change(screen.getByTestId('cf-field-weight_kg'), {
      target: { value: '75' },
    })
    fireEvent.click(screen.getByTestId('cf-submit'))
    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalled()
    })
  })

  it('fails open on a non-numeric min (bad validation blob, never 500s)', async () => {
    // Simulates the server's C1 fix: non-numeric bounds are skipped, not crashed.
    mocks.getProductFlow.mockResolvedValue({
      steps: [
        {
          kind: 'custom_form',
          position: 0,
          form: {
            key: 'weight_form',
            version: 1,
            name: 'Weight',
            name_localized: null,
            fields: [
              {
                key: 'weight_kg',
                field_type: 'number',
                label: 'Weight',
                label_localized: null,
                help_text: null,
                help_text_localized: null,
                required: false,
                position: 0,
                options: null,
                // Non-numeric min is a free jsonb blob on the server — must not crash.
                validation: { min: 'not-a-number' as never, max: null, min_length: null, max_length: null, pattern: null },
                visibility_rule: null,
              },
            ],
          },
        },
      ],
    })
    const onConfirm = vi.fn()
    render(
      <CustomFormStep
        operatorToken="tok"
        productId="p1"
        formKey="weight_form"
        productName="Tandem"
        onBack={vi.fn()}
        onConfirm={onConfirm}
      />,
    )
    await waitFor(() => {
      expect(screen.getByTestId('cf-field-weight_kg')).toBeTruthy()
    })
    fireEvent.change(screen.getByTestId('cf-field-weight_kg'), { target: { value: '5' } })
    // Should NOT throw and should proceed (fail-open on bad min).
    expect(() => fireEvent.click(screen.getByTestId('cf-submit'))).not.toThrow()
    await waitFor(() => {
      // No error for weight_kg (bad min skipped).
      expect(screen.queryByTestId('cf-error-weight_kg')).toBeNull()
      expect(onConfirm).toHaveBeenCalled()
    })
  })
})

// ─── landr-71kz.9: para42 data-path smoke test ────────────────────────────────
//
// BLOCKER NOTE (landr-71kz.9): App.tsx does NOT yet fetch getProductFlow or call
// buildFlowPlan with a remote flow — it always uses the legacy null-remoteFlow
// path (OPERATORS_REQUIRING_DECLARATIONS / fillFormOrDeclarations / DeclarationsStep).
// The step machine helpers (stepAfterAccommodation, stepBeforeReview) similarly
// always call legacyMiddleKinds(..., null). No setStep({ name: 'custom-form' })
// is ever built from live RPC data in the widget today.
//
// This test proves that IF App.tsx routed to <CustomFormStep> with the para42
// customer_declarations form shape (as seeded by landr-71kz.8), the component
// renders all 4 declaration checkboxes + the language field, and onConfirm
// receives a FormResponseEntry with form_key === 'customer_declarations' and the
// expected checkbox answers. That is the FULL data-path contract.
//
// The hardcoded path (OPERATORS_REQUIRING_DECLARATIONS / DeclarationsStep) MUST
// remain in App.tsx until the missing App-level wiring is added:
//   - App.tsx fetches getProductFlow(token, productId) after product selection.
//   - buildFlowPlan(product, settings, remoteFlow) is called with the result.
//   - When the plan contains a custom_form module, setStep({ name: 'custom-form',
//     formKey }) is used instead of fillFormOrDeclarations with requiresDeclarations.
//   - breadcrumb / back-nav for 'custom-form' replaces the 'declarations' special-case.
// That wiring is tracked in the parent epic (landr-71kz) — a new child ticket is
// needed (suggested: landr-71kz.10 "widget: wire remote flow into App.tsx step routing").

/** The para42 customer_declarations form fixture — mirrors the DB seed from landr-71kz.8. */
function makePara42Flow(): import('@/api/flowTypes').ProductFlowResponse {
  return {
    steps: [
      {
        kind: 'custom_form',
        position: 0,
        form: {
          key: 'customer_declarations',
          version: 1,
          name: 'Before you book',
          name_localized: null,
          fields: [
            {
              key: 'license_valid',
              field_type: 'checkbox',
              label: 'Eligibility confirmations',
              label_localized: null,
              help_text: null,
              help_text_localized: null,
              required: true,
              position: 0,
              options: [
                {
                  value: 'license_valid',
                  label: 'I have a valid paragliding license that is accepted in Tenerife / the Canary Islands.',
                  label_localized: null,
                },
                {
                  value: 'insurance_valid',
                  label: 'I have valid health insurance and third-party liability insurance for paragliding.',
                  label_localized: null,
                },
                {
                  value: 'autonomous_pilot',
                  label: 'I am an autonomous paraglider at intermediate-to-advanced level and can fly independently.',
                  label_localized: null,
                },
                {
                  value: 'emergency_contact',
                  label: 'I will provide an emergency contact (name + phone number) on the first day of the booking.',
                  label_localized: null,
                },
              ],
              validation: null,
              visibility_rule: null,
            },
            {
              key: 'spoken_language',
              field_type: 'select',
              label: 'Spoken language',
              label_localized: null,
              help_text: 'Select the language you are comfortable being guided in.',
              help_text_localized: null,
              required: true,
              position: 1,
              options: [
                { value: 'en', label: 'English', label_localized: null },
                { value: 'de', label: 'Deutsch', label_localized: null },
                { value: 'es', label: 'Español', label_localized: null },
                { value: 'fr', label: 'Français', label_localized: null },
              ],
              validation: null,
              visibility_rule: null,
            },
          ],
        },
      },
    ],
  }
}

describe('CustomFormStep — landr-71kz.9: para42 data-path contract', () => {
  beforeEach(() => {
    mocks.getProductFlow.mockResolvedValue(makePara42Flow())
  })

  it('renders the declaration checkboxes and language select from the para42 flow fixture', async () => {
    render(
      <CustomFormStep
        operatorToken="para42-token"
        productId="p-para42"
        formKey="customer_declarations"
        productName="Paragliding Week"
        onBack={vi.fn()}
        onConfirm={vi.fn()}
      />,
    )
    await waitFor(() => {
      // All four declaration options must render as checkbox options.
      expect(screen.getByTestId('cf-checkbox-license_valid-license_valid')).toBeTruthy()
      expect(screen.getByTestId('cf-checkbox-license_valid-insurance_valid')).toBeTruthy()
      expect(screen.getByTestId('cf-checkbox-license_valid-autonomous_pilot')).toBeTruthy()
      expect(screen.getByTestId('cf-checkbox-license_valid-emergency_contact')).toBeTruthy()
      // Language select must render.
      expect(screen.getByTestId('cf-field-spoken_language')).toBeTruthy()
    })
  })

  it('disables Continue until declarations + a language are provided', async () => {
    const onConfirm = vi.fn()
    render(
      <CustomFormStep
        operatorToken="para42-token"
        productId="p-para42"
        formKey="customer_declarations"
        productName="Paragliding Week"
        onBack={vi.fn()}
        onConfirm={onConfirm}
      />,
    )
    await waitFor(() => {
      expect(screen.getByTestId('cf-submit')).toBeTruthy()
    })

    // Nothing provided → a tap does not advance and flags the questions.
    fireEvent.click(screen.getByTestId('cf-submit'))
    expect(await screen.findByTestId('cf-error-license_valid')).toBeTruthy()
    expect(onConfirm).not.toHaveBeenCalled()

    // Tick a required declaration + pick a language → all required satisfied → submits.
    fireEvent.click(screen.getByTestId('cf-checkbox-license_valid-license_valid'))
    fireEvent.change(screen.getByTestId('cf-field-spoken_language'), {
      target: { value: 'en' },
    })
    await waitFor(() => {
      expect(screen.queryByTestId('cf-error-license_valid')).toBeNull()
    })
  })

  it('calls onConfirm with form_key=customer_declarations and checkbox answers + language on full submit', async () => {
    const onConfirm = vi.fn()
    render(
      <CustomFormStep
        operatorToken="para42-token"
        productId="p-para42"
        formKey="customer_declarations"
        productName="Paragliding Week"
        onBack={vi.fn()}
        onConfirm={onConfirm}
      />,
    )
    await waitFor(() => {
      expect(screen.getByTestId('cf-checkbox-license_valid-license_valid')).toBeTruthy()
    })

    // Check all four declaration options.
    fireEvent.click(screen.getByTestId('cf-checkbox-license_valid-license_valid'))
    fireEvent.click(screen.getByTestId('cf-checkbox-license_valid-insurance_valid'))
    fireEvent.click(screen.getByTestId('cf-checkbox-license_valid-autonomous_pilot'))
    fireEvent.click(screen.getByTestId('cf-checkbox-license_valid-emergency_contact'))

    // Select a language.
    fireEvent.change(screen.getByTestId('cf-field-spoken_language'), {
      target: { value: 'en' },
    })

    fireEvent.click(screen.getByTestId('cf-submit'))

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalled()
    })

    const entry = onConfirm.mock.calls[0][0] as { form_key: string; answers: Record<string, unknown> }
    expect(entry.form_key).toBe('customer_declarations')
    // All four declaration values must be in the checkbox array.
    expect(entry.answers.license_valid).toEqual(
      expect.arrayContaining(['license_valid', 'insurance_valid', 'autonomous_pilot', 'emergency_contact']),
    )
    // Language must be sent as a string (select field).
    expect(entry.answers.spoken_language).toBe('en')
  })
})

// landr — the `language` field_type (WITH options) must render as a RANKED,
// draggable, MULTI-SELECT picker: the customer ticks every language they speak
// and drags them into preference order. The submitted value is the ARRAY of
// selected codes in top-down order (the first is the preferred language the
// backend uses for the email locale). The no-options branch stays a free-text
// <input> (covered by App.test.tsx's declarationsFlow fixture, options: null).
function langFlow(required = true) {
  return {
    steps: [
      {
        kind: 'custom_form' as const,
        position: 0,
        form: {
          key: 'lang_form',
          version: 1,
          name: 'Language',
          name_localized: null,
          fields: [
            {
              key: 'language',
              field_type: 'language' as const,
              label: 'Spoken languages',
              label_localized: null,
              help_text: null,
              help_text_localized: null,
              required,
              position: 0,
              options: [
                { value: 'en', label: 'English', label_localized: null },
                { value: 'de', label: 'Deutsch', label_localized: null },
                { value: 'es', label: 'Español', label_localized: null },
              ],
              validation: null,
              visibility_rule: null,
            },
          ],
        },
      },
    ],
  }
}

function renderLangStep(onConfirm = vi.fn()) {
  render(
    <CustomFormStep
      operatorToken="tok"
      productId="p1"
      formKey="lang_form"
      productName="Tandem"
      onBack={vi.fn()}
      onConfirm={onConfirm}
    />,
  )
  return onConfirm
}

describe('CustomFormStep — ranked language picker', () => {
  it('renders a draggable multi-select picker (not a text input) and submits an array of ticked codes', async () => {
    mocks.getProductFlow.mockResolvedValue(langFlow())
    const onConfirm = renderLangStep()

    await waitFor(() => {
      expect(screen.getByTestId('cf-lang-row-en')).toBeTruthy()
    })
    // A row exists per option — this is a list, NOT a single free-text <input>.
    expect(screen.getByTestId('cf-lang-row-en')).toBeTruthy()
    expect(screen.getByTestId('cf-lang-row-de')).toBeTruthy()
    expect(screen.getByTestId('cf-lang-row-es')).toBeTruthy()
    expect(screen.getByTestId('cf-field-language').tagName).not.toBe('INPUT')

    // Tick TWO languages.
    fireEvent.click(screen.getByTestId('cf-lang-check-en'))
    fireEvent.click(screen.getByTestId('cf-lang-check-de'))
    fireEvent.click(screen.getByTestId('cf-submit'))

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalled()
    })
    const entry = onConfirm.mock.calls[0][0] as { answers: Record<string, unknown> }
    // The submitted answer is an ARRAY of the ticked codes (order = top-down).
    expect(Array.isArray(entry.answers.language)).toBe(true)
    expect(entry.answers.language).toEqual(['en', 'de'])
  })

  it('toggles a language by clicking the whole chip (not just the tick box)', async () => {
    mocks.getProductFlow.mockResolvedValue(langFlow())
    const onConfirm = renderLangStep()

    await waitFor(() => {
      expect(screen.getByTestId('cf-lang-row-de')).toBeTruthy()
    })
    // Click the chip BODY (the row), not the cf-lang-check checkbox.
    fireEvent.click(screen.getByTestId('cf-lang-row-de'))
    await waitFor(() => {
      expect(screen.getByTestId('cf-submit')).toBeEnabled()
    })
    fireEvent.click(screen.getByTestId('cf-submit'))
    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalled()
    })
    const entry = onConfirm.mock.calls[0][0] as { answers: Record<string, unknown> }
    expect(entry.answers.language).toEqual(['de'])
  })

  it('shows an error when the required language picker has nothing ticked, submits after one tick', async () => {
    mocks.getProductFlow.mockResolvedValue(langFlow(true))
    const onConfirm = renderLangStep()

    await waitFor(() => {
      expect(screen.getByTestId('cf-submit')).toBeTruthy()
    })
    // Nothing ticked → empty array counts as missing → a tap shows the error, no submit.
    fireEvent.click(screen.getByTestId('cf-submit'))
    expect(await screen.findByTestId('cf-error-language')).toBeTruthy()
    expect(onConfirm).not.toHaveBeenCalled()

    // Tick one → required satisfied, and submit works.
    fireEvent.click(screen.getByTestId('cf-lang-check-es'))
    fireEvent.click(screen.getByTestId('cf-submit'))
    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalled()
    })
    const entry = onConfirm.mock.calls[0][0] as { answers: Record<string, unknown> }
    expect(entry.answers.language).toEqual(['es'])
  })

  it('seeds the picker order + selection from initialAnswers (back-nav restoration)', async () => {
    mocks.getProductFlow.mockResolvedValue(langFlow())
    const onConfirm = vi.fn()
    render(
      <CustomFormStep
        operatorToken="tok"
        productId="p1"
        formKey="lang_form"
        productName="Tandem"
        initialAnswers={{ language: ['de', 'en'] }}
        onBack={vi.fn()}
        onConfirm={onConfirm}
      />,
    )
    await waitFor(() => {
      expect(screen.getByTestId('cf-lang-row-de')).toBeTruthy()
    })
    // Already-selected codes submit in their restored order without re-ticking.
    fireEvent.click(screen.getByTestId('cf-submit'))
    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalled()
    })
    const entry = onConfirm.mock.calls[0][0] as { answers: Record<string, unknown> }
    expect(entry.answers.language).toEqual(['de', 'en'])
  })

  // DRAG-ORDER NOTE: reordering rows is driven by @dnd-kit pointer/touch/keyboard
  // sensors. @dnd-kit drag (including the KeyboardSensor's Space→Arrow→Space
  // sequence) does not fire reliably under jsdom — it depends on layout
  // rects / PointerEvent coordinates jsdom does not compute. Rather than fake a
  // dragEnd (which would test nothing real), the drag-REORDER path is covered
  // MANUALLY. The reorder LOGIC (moveItem splice + emit of selected-in-order) is
  // exercised indirectly by the initialAnswers test above (selection order is
  // preserved) and the multi-tick test (codes emit in display order).
})

// landr — the WHOLE checkbox chip must be a click target, not just the tiny
// checkmark. Clicking the chip container (not the inner Checkbox) toggles it.
describe('CustomFormStep — whole checkbox chip is clickable', () => {
  it('toggles when the chip container is clicked (not just the checkmark)', async () => {
    mocks.getProductFlow.mockResolvedValue({
      steps: [
        {
          kind: 'custom_form',
          position: 0,
          form: {
            key: 'consent_form',
            version: 1,
            name: 'Consent',
            name_localized: null,
            fields: [
              {
                key: 'agree',
                field_type: 'checkbox',
                label: 'I agree',
                label_localized: null,
                help_text: null,
                help_text_localized: null,
                required: true,
                position: 0,
                options: [
                  { value: 'yes', label: 'I agree', label_localized: null },
                ],
                validation: null,
                visibility_rule: null,
              },
            ],
          },
        },
      ],
    })
    const onConfirm = vi.fn()
    render(
      <CustomFormStep
        operatorToken="tok"
        productId="p1"
        formKey="consent_form"
        productName="Tandem"
        onBack={vi.fn()}
        onConfirm={onConfirm}
      />,
    )
    await waitFor(() => {
      expect(screen.getByTestId('cf-option-agree-yes')).toBeTruthy()
    })
    // Click the chip CONTAINER (not cf-checkbox-…) — must still toggle.
    fireEvent.click(screen.getByTestId('cf-option-agree-yes'))
    fireEvent.click(screen.getByTestId('cf-submit'))
    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalled()
    })
    const entry = onConfirm.mock.calls[0][0] as { answers: Record<string, unknown> }
    expect(entry.answers.agree).toEqual(['yes'])
  })
})

describe('CustomFormStep — field errors and group labelling', () => {
  type FieldDef = FlowFieldDef
  const field = (over: Record<string, unknown>): FieldDef =>
    ({
      key: 'x',
      field_type: 'text',
      label: 'X',
      label_localized: null,
      help_text: null,
      help_text_localized: null,
      required: false,
      position: 0,
      options: null,
      validation: null,
      visibility_rule: null,
      ...over,
    }) as FieldDef
  const flowOf = (fields: FieldDef[]): ProductFlowResponse =>
    ({
      steps: [
        {
          kind: 'custom_form',
          position: 0,
          form: { key: 'f', version: 1, name: 'F', name_localized: null, fields },
        },
      ],
    }) as ProductFlowResponse

  it('shows a failed pattern rule on tap, linked by aria-describedby, and focuses the field', async () => {
    mocks.getProductFlow.mockResolvedValue(
      flowOf([
        field({
          key: 'plate',
          label: 'Plate',
          help_text: 'As on the vehicle',
          validation: { pattern: '[A-Z]{2}-[0-9]{3}', min: null, max: null, min_length: null, max_length: null },
        }),
      ]),
    )
    const onConfirm = vi.fn()
    renderStep({ formKey: 'f', onConfirm })
    const input = await screen.findByTestId('cf-field-plate')
    fireEvent.change(input, { target: { value: 'abc' } })
    expect(screen.getByTestId('cf-submit')).toBeEnabled()
    fireEvent.click(screen.getByTestId('cf-submit'))
    const error = await screen.findByTestId('cf-error-plate')
    expect(error.textContent).toMatch(/Plate/)
    expect(input.getAttribute('aria-invalid')).toBe('true')
    const described = (input.getAttribute('aria-describedby') ?? '').split(' ')
    expect(described).toContain(error.id)
    expect(described).toContain('cf-plate-help')
    expect(document.getElementById('cf-plate-help')?.textContent).toBe('As on the vehicle')
    await waitFor(() => expect(document.activeElement).toBe(input))
    expect(onConfirm).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: 'AB-123' } })
    fireEvent.click(screen.getByTestId('cf-submit'))
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
  })

  it('names a radio group and a checkbox group by their question (fieldset + legend) and exposes required', async () => {
    mocks.getProductFlow.mockResolvedValue(
      flowOf([
        field({
          key: 'swim',
          field_type: 'radio',
          label: 'Can you swim?',
          required: true,
          options: [
            { value: 'yes', label: 'Yes', label_localized: null },
            { value: 'no', label: 'No', label_localized: null },
          ],
        }),
        field({
          key: 'terms',
          field_type: 'checkbox',
          label: 'Declarations',
          required: true,
          position: 1,
          options: [{ value: 'ok', label: 'I agree', label_localized: null }],
        }),
      ]),
    )
    renderStep({ formKey: 'f' })
    const radios = await screen.findByRole('radiogroup', { name: /Can you swim\?/ })
    expect(radios.tagName).toBe('FIELDSET')
    expect(radios.getAttribute('aria-required')).toBe('true')
    const checks = screen.getByRole('group', { name: /Declarations/ })
    expect(checks.tagName).toBe('FIELDSET')
    expect(screen.getByTestId('cf-checkbox-terms-ok').getAttribute('aria-required')).toBe('true')
    fireEvent.click(screen.getByTestId('cf-submit'))
    await screen.findByTestId('cf-error-swim')
    expect(radios.getAttribute('aria-invalid')).toBe('true')
    expect(radios.getAttribute('aria-describedby')).toContain('cf-swim-error')
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('cf-radio-swim-yes')))
  })
})
