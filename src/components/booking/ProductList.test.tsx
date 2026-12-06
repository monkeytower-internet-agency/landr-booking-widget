/**
 * landr-7jgo: ProductList visibility + "Fully booked" + date-model gate tests.
 *
 * Covers:
 *  - non-bookable (bookable=false) products HIDDEN by default
 *  - bookable products always shown
 *  - absent `bookable` treated as bookable (fail-open / back-compat)
 *  - showSoldOut=true renders sold-out products as "Fully booked" cards
 *    (badge present, no Select CTA)
 *  - a deep-link to a SOLD-OUT product calls onPreselectSoldOut, not onSelect
 *  - a deep-link to a BOOKABLE product calls onSelect (existing behaviour)
 *  - the date-model chip is gated by showDateModelDetail()
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Product, ProductGroup } from '@/api/types'
import { ProductList } from './ProductList'
import { VIEW_MODE_STORAGE_KEY } from './browse/useViewMode'

const { mocks } = vi.hoisted(() => ({
  mocks: {
    listProducts: vi.fn<() => Promise<Product[]>>(),
    showDateModelDetail: vi.fn<() => boolean>(),
  },
}))

vi.mock('@/api/client', () => ({
  listProducts: mocks.listProducts,
}))

vi.mock('@/lib/tier', () => ({
  showDateModelDetail: mocks.showDateModelDetail,
}))

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    product_id: 'p-1',
    slug: 'p-1',
    name: 'Test Product',
    name_localized: null,
    short_description: null,
    short_description_localized: null,
    description: null,
    product_kind: 'service',
    service_time_shape: 'time_slot',
    is_contiguous: false,
    duration_minutes: 30,
    fixed_start_date: null,
    fixed_end_date: null,
    product_group_id: null,
    group_slug: null,
    group_name: null,
    sort_order: 0,
    sport_subcategory_codes: [],
    location_ids: [],
    needs_pickup: false,
    ...overrides,
  }
}

describe('ProductList — bookability visibility (landr-7jgo)', () => {
  beforeEach(() => {
    // Default: prod-like (no date-model chip) unless a test overrides.
    mocks.showDateModelDetail.mockReturnValue(false)
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('hides non-bookable products by default', async () => {
    mocks.listProducts.mockResolvedValue([
      makeProduct({ product_id: 'a', name: 'Open Product', bookable: true }),
      makeProduct({ product_id: 'b', name: 'Sold Out Product', bookable: false }),
    ])
    render(<ProductList operatorToken="tok" onSelect={vi.fn()} />)
    await waitFor(() =>
      expect(screen.getByText('Open Product')).toBeInTheDocument(),
    )
    expect(screen.queryByText('Sold Out Product')).not.toBeInTheDocument()
    expect(screen.queryByTestId('fully-booked-badge')).not.toBeInTheDocument()
  })

  it('treats an absent bookable flag as bookable (back-compat)', async () => {
    const onSelect = vi.fn()
    mocks.listProducts.mockResolvedValue([
      makeProduct({ product_id: 'a', name: 'Legacy Product' }), // no bookable
    ])
    render(<ProductList operatorToken="tok" onSelect={onSelect} />)
    await waitFor(() =>
      expect(screen.getByText('Legacy Product')).toBeInTheDocument(),
    )
    // landr-d8rg.6 / qhv5k.23: the whole card is the selectable affordance via
    // a stretched title button INSIDE the h2, so the heading survives for
    // screen readers and the button's name is exactly the product name.
    expect(
      screen.getByRole('heading', { level: 2, name: 'Legacy Product' }),
    ).toBeInTheDocument()
    const card = screen.getByRole('button', { name: 'Legacy Product' })
    expect(card).toBeInTheDocument()
    card.click()
    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it('shows sold-out products as "Fully booked" (no Select) when showSoldOut=true', async () => {
    mocks.listProducts.mockResolvedValue([
      makeProduct({ product_id: 'a', name: 'Open Product', bookable: true }),
      makeProduct({ product_id: 'b', name: 'Sold Out Product', bookable: false }),
    ])
    render(
      <ProductList operatorToken="tok" showSoldOut onSelect={vi.fn()} />,
    )
    await waitFor(() =>
      expect(screen.getByText('Sold Out Product')).toBeInTheDocument(),
    )
    expect(screen.getByTestId('fully-booked-badge')).toHaveTextContent(
      /next dates coming soon/i,
    )
    // landr-d8rg.6: the bookable product renders a selectable card (title button
    // named exactly by the product name); the sold-out one renders a FullyBookedNotice with
    // NO selectable card. So exactly the bookable product is clickable.
    expect(
      screen.getByRole('button', { name: 'Open Product' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Sold Out Product' }),
    ).not.toBeInTheDocument()
  })

  it('landr-872c: renders every product as "Fully booked" (not the empty-state dead end) when every product is sold out, even with showSoldOut off', async () => {
    // Supersedes the pre-landr-872c behaviour (dead-end "No products in this
    // category" copy for a fully sold-out fetch) — that was the exact bug
    // this ticket fixes for a ?group=<slug> deep link into a fully sold-out
    // category: the category itself is real (products exist), just sold out.
    mocks.listProducts.mockResolvedValue([
      makeProduct({ product_id: 'a', name: 'Sold Out A', bookable: false }),
      makeProduct({ product_id: 'b', name: 'Sold Out B', bookable: false }),
    ])
    render(<ProductList operatorToken="tok" onSelect={vi.fn()} />)
    await waitFor(() =>
      expect(screen.getByText('Sold Out A')).toBeInTheDocument(),
    )
    expect(screen.getByText('Sold Out B')).toBeInTheDocument()
    expect(screen.getAllByTestId('fully-booked-badge')).toHaveLength(2)
    expect(
      screen.queryByText('No products in this category.'),
    ).not.toBeInTheDocument()
  })

  it('keeps the dead-end empty-state for a genuinely EMPTY group (no products fetched at all)', async () => {
    mocks.listProducts.mockResolvedValue([])
    render(<ProductList operatorToken="tok" onSelect={vi.fn()} />)
    await waitFor(() =>
      expect(
        screen.getByText(/No products in this category/i),
      ).toBeInTheDocument(),
    )
  })
})

describe('ProductList — deep-link preselect (landr-7jgo)', () => {
  beforeEach(() => {
    mocks.showDateModelDetail.mockReturnValue(false)
  })
  afterEach(() => vi.clearAllMocks())

  it('calls onSelect for a bookable deep-linked product', async () => {
    const onSelect = vi.fn()
    const onPreselectSoldOut = vi.fn()
    mocks.listProducts.mockResolvedValue([
      makeProduct({ product_id: 'a', slug: 'tandem', name: 'Tandem', bookable: true }),
    ])
    render(
      <ProductList
        operatorToken="tok"
        preselectSlug="tandem"
        onSelect={onSelect}
        onPreselectSoldOut={onPreselectSoldOut}
      />,
    )
    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1))
    expect(onPreselectSoldOut).not.toHaveBeenCalled()
  })

  it('calls onPreselectSoldOut (not onSelect) for a sold-out deep-linked product', async () => {
    const onSelect = vi.fn()
    const onPreselectSoldOut = vi.fn()
    mocks.listProducts.mockResolvedValue([
      makeProduct({
        product_id: 'a',
        slug: 'tandem',
        name: 'Tandem',
        bookable: false,
      }),
    ])
    render(
      <ProductList
        operatorToken="tok"
        preselectSlug="tandem"
        onSelect={onSelect}
        onPreselectSoldOut={onPreselectSoldOut}
      />,
    )
    await waitFor(() => expect(onPreselectSoldOut).toHaveBeenCalledTimes(1))
    expect(onSelect).not.toHaveBeenCalled()
  })
})

describe('ProductList — date-model chip env gate (landr-7jgo)', () => {
  afterEach(() => vi.clearAllMocks())

  it('shows the service_time_shape chip in dev/staging (showDateModelDetail=true)', async () => {
    mocks.showDateModelDetail.mockReturnValue(true)
    mocks.listProducts.mockResolvedValue([
      makeProduct({
        product_id: 'a',
        name: 'Course',
        bookable: true,
        duration_minutes: null,
        service_time_shape: 'days_range',
      }),
    ])
    render(<ProductList operatorToken="tok" onSelect={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Course')).toBeInTheDocument())
    expect(screen.getByText('days range')).toBeInTheDocument()
  })

  it('hides the service_time_shape chip in production (showDateModelDetail=false)', async () => {
    mocks.showDateModelDetail.mockReturnValue(false)
    mocks.listProducts.mockResolvedValue([
      makeProduct({
        product_id: 'a',
        name: 'Course',
        bookable: true,
        duration_minutes: null,
        service_time_shape: 'days_range',
      }),
    ])
    render(<ProductList operatorToken="tok" onSelect={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Course')).toBeInTheDocument())
    expect(screen.queryByText('days range')).not.toBeInTheDocument()
    // Falls back to the generic 'service' label instead of the date-model chip.
    expect(screen.getByText('service')).toBeInTheDocument()
  })
})

describe('ProductList — grid/list toggle (landr-d8rg.6)', () => {
  beforeEach(() => {
    mocks.showDateModelDetail.mockReturnValue(false)
    // jsdom has no matchMedia ⇒ default view resolves to grid.
    window.localStorage.clear()
  })
  afterEach(() => {
    vi.clearAllMocks()
    window.localStorage.clear()
  })

  it('switches layout when the toggle is used and persists the choice', async () => {
    mocks.listProducts.mockResolvedValue([
      makeProduct({ product_id: 'a', slug: 'open', name: 'Open Product', bookable: true }),
    ])
    const { unmount } = render(
      <ProductList operatorToken="tok" onSelect={vi.fn()} />,
    )
    // Default (no stored pref, no matchMedia) is grid.
    await waitFor(() =>
      expect(screen.getByTestId('product-grid')).toBeInTheDocument(),
    )
    expect(screen.queryByTestId('product-list')).not.toBeInTheDocument()

    // Flip to list.
    fireEvent.click(screen.getByTestId('view-toggle-list'))
    expect(screen.getByTestId('product-list')).toBeInTheDocument()
    expect(screen.queryByTestId('product-grid')).not.toBeInTheDocument()
    // Persisted to localStorage under the contract key.
    expect(window.localStorage.getItem(VIEW_MODE_STORAGE_KEY)).toBe('list')

    // A fresh mount reads the persisted preference (list), not the default.
    unmount()
    render(<ProductList operatorToken="tok" onSelect={vi.fn()} />)
    await waitFor(() =>
      expect(screen.getByTestId('product-list')).toBeInTheDocument(),
    )
    expect(screen.queryByTestId('product-grid')).not.toBeInTheDocument()
  })
})

describe('ProductList — card content (landr-d8rg.6)', () => {
  beforeEach(() => {
    mocks.showDateModelDetail.mockReturnValue(false)
    window.localStorage.clear()
  })
  afterEach(() => {
    vi.clearAllMocks()
    window.localStorage.clear()
  })

  it('renders a "from €X" price when price_from is set', async () => {
    mocks.listProducts.mockResolvedValue([
      makeProduct({
        product_id: 'a',
        slug: 'priced',
        name: 'Priced',
        bookable: true,
        price_from: '59.00',
        currency: 'EUR',
      }),
    ])
    render(<ProductList operatorToken="tok" onSelect={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Priced')).toBeInTheDocument())
    expect(screen.getByText(/from .*59/)).toBeInTheDocument()
  })

  it('hides the price when price_from is null', async () => {
    mocks.listProducts.mockResolvedValue([
      makeProduct({
        product_id: 'a',
        slug: 'free',
        name: 'No Price',
        bookable: true,
        price_from: null,
        currency: 'EUR',
      }),
    ])
    render(<ProductList operatorToken="tok" onSelect={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('No Price')).toBeInTheDocument())
    expect(screen.queryByText(/from/i)).not.toBeInTheDocument()
  })

  it('hides the price when price_from is undefined (rolling deploy)', async () => {
    mocks.listProducts.mockResolvedValue([
      // price_from omitted entirely (pre-d8rg.1 API).
      makeProduct({ product_id: 'a', slug: 'legacy', name: 'Legacy', bookable: true }),
    ])
    render(<ProductList operatorToken="tok" onSelect={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Legacy')).toBeInTheDocument())
    expect(screen.queryByText(/from/i)).not.toBeInTheDocument()
  })

  it('renders the uploaded thumbnail when thumb_url is set', async () => {
    mocks.listProducts.mockResolvedValue([
      makeProduct({
        product_id: 'a',
        slug: 'with-img',
        name: 'With Image',
        bookable: true,
        thumb_url: 'https://cdn.example/thumb.webp',
        images: [
          {
            thumb_url: 'https://cdn.example/thumb.webp',
            hero_url: 'https://cdn.example/hero.webp',
            alt: 'A lovely flight',
          },
        ],
      }),
    ])
    render(<ProductList operatorToken="tok" onSelect={vi.fn()} />)
    await waitFor(() =>
      expect(screen.getByText('With Image')).toBeInTheDocument(),
    )
    const img = screen.getByAltText('A lovely flight')
    expect(img).toHaveAttribute('src', 'https://cdn.example/thumb.webp')
  })

  it('falls back to the designed ProductArt when no thumb_url (no <img>)', async () => {
    mocks.listProducts.mockResolvedValue([
      makeProduct({
        product_id: 'a',
        slug: 'no-img',
        name: 'No Image',
        bookable: true,
        thumb_url: null,
        images: [],
      }),
    ])
    const { container } = render(
      <ProductList operatorToken="tok" onSelect={vi.fn()} />,
    )
    await waitFor(() => expect(screen.getByText('No Image')).toBeInTheDocument())
    // No <img> tag — the SVG ProductArt fallback is used instead.
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('svg')).not.toBeNull()
  })
})

describe('ProductList — sold-out across layouts (landr-d8rg.6)', () => {
  beforeEach(() => {
    mocks.showDateModelDetail.mockReturnValue(false)
    window.localStorage.clear()
  })
  afterEach(() => {
    vi.clearAllMocks()
    window.localStorage.clear()
  })

  function soldOutFixture() {
    return [
      makeProduct({ product_id: 'a', slug: 'open', name: 'Open Product', bookable: true }),
      makeProduct({ product_id: 'b', slug: 'gone', name: 'Sold Out Product', bookable: false }),
    ]
  }

  it('renders the "Fully booked" card in GRID layout', async () => {
    // Default layout is grid (no stored pref, no matchMedia).
    mocks.listProducts.mockResolvedValue(soldOutFixture())
    render(<ProductList operatorToken="tok" showSoldOut onSelect={vi.fn()} />)
    await waitFor(() =>
      expect(screen.getByTestId('product-grid')).toBeInTheDocument(),
    )
    expect(screen.getByTestId('fully-booked-badge')).toHaveTextContent(
      /next dates coming soon/i,
    )
    // Sold-out has no selectable card; the bookable one does.
    expect(
      screen.getByRole('button', { name: 'Open Product' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Sold Out Product' }),
    ).not.toBeInTheDocument()
  })

  it('renders the "Fully booked" card in LIST layout', async () => {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, 'list')
    mocks.listProducts.mockResolvedValue(soldOutFixture())
    render(<ProductList operatorToken="tok" showSoldOut onSelect={vi.fn()} />)
    await waitFor(() =>
      expect(screen.getByTestId('product-list')).toBeInTheDocument(),
    )
    expect(screen.getByTestId('fully-booked-badge')).toHaveTextContent(
      /next dates coming soon/i,
    )
    expect(
      screen.getByRole('button', { name: 'Open Product' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Sold Out Product' }),
    ).not.toBeInTheDocument()
  })
})

describe('ProductList — languages chip (landr-pv2r1)', () => {
  beforeEach(() => {
    mocks.showDateModelDetail.mockReturnValue(false)
    window.localStorage.clear()
  })
  afterEach(() => {
    vi.clearAllMocks()
    window.localStorage.clear()
  })

  const products = () => [
    makeProduct({ product_id: 'a', slug: 'two', name: 'Two', bookable: true, guide_languages: ['de', 'en'] }),
    makeProduct({ product_id: 'b', slug: 'any', name: 'Any', bookable: true, guide_languages: [] }),
    makeProduct({
      product_id: 'c',
      slug: 'many',
      name: 'Many',
      bookable: true,
      guide_languages: ['en', 'de', 'es', 'fr', 'it', 'nl', 'pt'],
    }),
  ]

  it.each(['grid', 'list'] as const)('renders the chip on %s cards, not on any-language ones', async (mode) => {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode)
    mocks.listProducts.mockResolvedValue(products())
    render(<ProductList operatorToken="tok" onSelect={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Two')).toBeInTheDocument())

    const two = screen.getByTestId(mode === 'grid' ? 'product-card-two' : 'product-row-two')
    const chip = within(two).getByTestId('product-languages-chip')
    expect(chip).toHaveAttribute('title', 'Offered in German and English')
    expect(chip).toHaveAttribute('aria-label', 'Offered in German and English')
    expect(chip).toHaveTextContent('🇩🇪 🇬🇧')

    const anyCard = screen.getByTestId(mode === 'grid' ? 'product-card-any' : 'product-row-any')
    expect(within(anyCard).queryByTestId('product-languages-chip')).not.toBeInTheDocument()

    const many = screen.getByTestId(mode === 'grid' ? 'product-card-many' : 'product-row-many')
    expect(within(many).getByTestId('product-languages-chip')).toHaveTextContent('+2')
  })
})

describe('ProductList — heading + short button name (qhv5k.23)', () => {
  beforeEach(() => {
    mocks.showDateModelDetail.mockReturnValue(false)
    window.localStorage.clear()
  })
  afterEach(() => {
    vi.clearAllMocks()
    window.localStorage.clear()
  })

  it.each(['grid', 'list'] as const)('keeps the h2 and names the single button by the title only (%s)', async (mode) => {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode)
    const onSelect = vi.fn()
    mocks.listProducts.mockResolvedValue([
      makeProduct({ product_id: 'a', slug: 'x', name: 'Sunset Tour', bookable: true, guide_languages: ['de', 'en'] }),
    ])
    render(<ProductList operatorToken="tok" onSelect={onSelect} />)
    await waitFor(() => expect(screen.getByText('Sunset Tour')).toBeInTheDocument())

    const heading = screen.getByRole('heading', { level: 2, name: 'Sunset Tour' })
    const button = screen.getByRole('button', { name: 'Sunset Tour' })
    expect(heading).toContainElement(button)
    const card = screen.getByTestId(mode === 'grid' ? 'product-card-x' : 'product-row-x')
    expect(within(card).getAllByRole('button')).toHaveLength(1)
    // Clicking anywhere on the card (stretched target) selects exactly once.
    card.click()
    button.click()
    expect(onSelect).toHaveBeenCalledTimes(2)
  })
})

describe('ProductList — next action + zen (landr-80ubl.2)', () => {
  beforeEach(() => {
    mocks.showDateModelDetail.mockReturnValue(false)
  })
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('exactly one NextAction is active: the whole list until a card is picked', async () => {
    mocks.listProducts.mockResolvedValue([
      makeProduct({ product_id: 'a', name: 'Open Product', bookable: true }),
    ])
    render(<ProductList operatorToken="tok" onSelect={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Open Product')).toBeInTheDocument())
    expect(
      document.querySelectorAll('[data-next-action="active"]'),
    ).toHaveLength(1)
    expect(screen.getByTestId('next-action-cue')).toHaveTextContent(
      'Next: choose a product',
    )
  })
})

describe('ProductList — visible loading state (landr-wwoap)', () => {
  beforeEach(() => {
    mocks.showDateModelDetail.mockReturnValue(false)
    // Never resolves: keeps the list in its loading state.
    mocks.listProducts.mockReturnValue(new Promise<Product[]>(() => {}))
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('shows a visible "Loading products…" label over the catalogue skeleton', () => {
    render(<ProductList operatorToken="tok" onSelect={vi.fn()} />)
    const label = screen.getByTestId('loading-label')
    expect(label).toHaveTextContent('Loading products…')
    expect(label).not.toHaveClass('sr-only')
  })

  it('renders list rows with the caller label while a deep link resolves', () => {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, 'grid')
    render(
      <ProductList
        operatorToken="tok"
        preselectSlug="low-air-timers"
        preselectLoadingLabel="Loading available dates…"
        onSelect={vi.fn()}
      />,
    )
    expect(screen.getByTestId('loading-label')).toHaveTextContent(
      'Loading available dates…',
    )
    expect(screen.getByTestId('product-skeleton')).toHaveClass('flex-col')
    window.localStorage.removeItem(VIEW_MODE_STORAGE_KEY)
  })
})

describe('ProductList — max guests chip + dimming (landr-kb7mh)', () => {
  beforeEach(() => {
    mocks.showDateModelDetail.mockReturnValue(false)
    mocks.listProducts.mockResolvedValue([
      makeProduct({ product_id: 's2', slug: 's2', name: 'Studio', product_kind: 'stay', capacity_per_unit: 2 }),
      makeProduct({ product_id: 's5', slug: 's5', name: 'Family', product_kind: 'stay', capacity_per_unit: 5 }),
      makeProduct({ product_id: 'h6', slug: 'h6', name: 'Suite', product_kind: 'hotel_room', capacity_per_unit: 6, max_party_size: 4 }),
      makeProduct({ product_id: 'sv', slug: 'sv', name: 'Tour', product_kind: 'service', capacity_per_unit: 2 }),
      makeProduct({ product_id: 'nc', slug: 'nc', name: 'Unknown', product_kind: 'stay', capacity_per_unit: null }),
    ])
  })
  afterEach(() => vi.clearAllMocks())

  it('shows the chip on stay/hotel_room with capacity only, min with max_party_size', async () => {
    render(<ProductList operatorToken="tok" onSelect={vi.fn()} />)
    await screen.findByText('Studio')
    const chips = screen.getAllByTestId('max-guests-chip').map((c) => c.textContent)
    expect(chips).toEqual(['max. 2 guests', 'max. 5 guests', 'max. 4 guests'])
    expect(screen.queryByTestId('too-small-hint')).not.toBeInTheDocument()
  })

  it('dims too-small stays at party 3 but keeps them tappable', async () => {
    const onSelect = vi.fn()
    render(<ProductList operatorToken="tok" partySize={3} onSelect={onSelect} />)
    await screen.findByText('Studio')
    expect(screen.getAllByTestId('too-small-hint')).toHaveLength(1)
    const cardOf = (name: string) =>
      screen.getByRole('button', { name }).closest('[data-testid^="product-"]')
    const card = cardOf('Studio')
    expect(card).toHaveClass('opacity-60')
    fireEvent.click(screen.getByRole('button', { name: 'Studio' }))
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(cardOf('Family')).not.toHaveClass('opacity-60')
  })

  it('dims against max_party_size when lower than capacity (party 5, list view)', async () => {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, 'list')
    render(<ProductList operatorToken="tok" partySize={5} onSelect={vi.fn()} />)
    await screen.findByText('Studio')
    const cardOf = (name: string) =>
      screen.getByRole('button', { name }).closest('[data-testid^="product-"]')
    expect(cardOf('Suite')).toHaveClass('opacity-60')
    expect(cardOf('Family')).not.toHaveClass('opacity-60')
    window.localStorage.removeItem(VIEW_MODE_STORAGE_KEY)
  })
  it('a failed catalogue load shows a translated alert (no raw error) and Retry reloads', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.listProducts.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    mocks.listProducts.mockResolvedValueOnce([makeProduct({ name: 'Tandem flight' })])
    render(<ProductList operatorToken="tok" onSelect={vi.fn()} />)
    const alert = await screen.findByTestId('products-load-failed')
    expect(alert).toHaveAttribute('role', 'alert')
    expect(alert.textContent ?? '').not.toMatch(/fetch|CORS|host|booking service/i)
    fireEvent.click(within(alert).getByRole('button', { name: /try again/i }))
    await screen.findByText('Tandem flight')
    expect(mocks.listProducts).toHaveBeenCalledTimes(2)
    consoleSpy.mockRestore()
  })
  it('shows the picked group description above the list', async () => {
    mocks.listProducts.mockResolvedValueOnce([makeProduct({ name: 'Tandem flight' })])
    const group = {
      id: 'g1',
      slug: 'flights',
      name: 'Flights',
      name_localized: null,
      description: 'Everything that flies, from tandems to courses.',
      description_localized: null,
      image_url: null,
      sort_order: 0,
      parent_id: null,
      product_count: 1,
    } as ProductGroup
    render(<ProductList operatorToken="tok" productGroup="flights" group={group} onSelect={vi.fn()} />)
    await screen.findByText('Tandem flight')
    expect(screen.getByTestId('group-description')).toHaveTextContent(
      'Everything that flies, from tandems to courses.',
    )
  })

  it('offers the operator contact email on a sold-out card', async () => {
    mocks.listProducts.mockResolvedValueOnce([
      makeProduct({ product_id: 'a', slug: 'a', name: 'Sold out trip', bookable: false }),
      makeProduct({ product_id: 'b', slug: 'b', name: 'Open trip' }),
    ])
    render(
      <ProductList operatorToken="tok" showSoldOut contactEmail="hi@example.test" onSelect={vi.fn()} />,
    )
    await screen.findByText('Sold out trip')
    expect(screen.getByRole('link', { name: 'hi@example.test' })).toHaveAttribute(
      'href',
      'mailto:hi@example.test',
    )
  })
})
