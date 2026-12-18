import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { Product } from '@/api/types'
import { FixedDateWindowPicker } from './FixedDateWindowPicker'
import { MembershipCheckoutStep } from './MembershipCheckoutStep'
import { PassCheckoutStep } from './PassCheckoutStep'
import { ShopComingSoonStub } from './ShopComingSoonStub'
import { SingleDatePicker } from './SingleDatePicker'

vi.mock('@/lib/locale', async (orig) => ({
  ...(await orig<typeof import('@/lib/locale')>()),
  browserLocale: () => 'en',
}))
// Never-resolving fetches keep each step in its loading state, where the
// product name is already rendered in the header.
vi.mock('@/api/client', async (orig) => {
  const pending = () => new Promise(() => {})
  return {
    ...(await orig<typeof import('@/api/client')>()),
    getAvailability: pending,
    getFixedDateWindows: pending,
    getStaffFixedDateWindows: pending,
  }
})

// Public API: `name` is the base language (Spanish here), `name_localized`
// carries the visitor's language.
const product = {
  product_id: 'p-1',
  slug: 'kurs',
  name: 'Curso de buceo',
  name_localized: { en: 'Diving course', de: 'Tauchkurs' },
  product_kind: 'service',
  sport_subcategory_codes: [],
  location_ids: [],
} as unknown as Product

function expectLocalized() {
  expect(screen.getAllByText(/Diving course/).length).toBeGreaterThan(0)
  expect(screen.queryByText(/Curso de buceo/)).toBeNull()
}

describe('product name follows the visitor language', () => {
  it('ShopComingSoonStub', () => {
    render(<ShopComingSoonStub product={product} />)
    expectLocalized()
  })
  it('MembershipCheckoutStep', () => {
    render(<MembershipCheckoutStep product={product} widgetToken="t" />)
    expectLocalized()
  })
  it('SingleDatePicker', () => {
    render(<SingleDatePicker product={product} onConfirm={() => {}} />)
    expectLocalized()
  })
  it('FixedDateWindowPicker', () => {
    render(<FixedDateWindowPicker product={product} onConfirm={() => {}} />)
    expectLocalized()
  })
  it('PassCheckoutStep', () => {
    render(
      <PassCheckoutStep
        product={product}
        widgetToken="t"
        serviceRoles={[]}
        onConfirmed={() => {}}
      />,
    )
    expectLocalized()
  })
})
