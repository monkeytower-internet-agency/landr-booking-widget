/**
 * "Show more" for clamped descriptions on product rows and category tiles/rows.
 * jsdom has no layout, so overflow is simulated via scrollHeight/clientHeight.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Product, ProductGroup } from '@/api/types'
import { ProductRow } from './browse/ProductRow'
import { CategoryTile } from './category/CategoryTile'
import { CategoryTileRow } from './category/CategoryTileRow'

function mockLayout(overflowing: boolean) {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(overflowing ? 120 : 40)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40)
}

afterEach(() => vi.restoreAllMocks())

const product = {
  product_id: 'p-1',
  slug: 'sunset',
  name: 'Sunset Tour',
  name_localized: null,
  short_description: 'A very long description.',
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
} as unknown as Product

const group: ProductGroup = {
  id: 'g-1',
  slug: 'tandem',
  name: 'Tandem Flights',
  name_localized: null,
  description: 'A very long description.',
  description_localized: null,
  image_url: null,
  sort_order: 10,
  parent_id: null,
  product_count: 4,
}

describe('ProductRow show more', () => {
  it('toggles expanded/collapsed with aria wiring and does not select the row', () => {
    mockLayout(true)
    const onSelect = vi.fn()
    render(<ProductRow product={product} locale="en" showDateModel={false} onSelect={onSelect} />)
    const toggle = screen.getByTestId('show-more-toggle')
    const text = screen.getByText('A very long description.')
    expect(toggle).toHaveTextContent('Show more')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(toggle).toHaveAttribute('aria-controls', text.id)
    expect(text.className).toContain('line-clamp-2')

    fireEvent.click(toggle)
    expect(toggle).toHaveTextContent('Show less')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(text.className).not.toContain('line-clamp-2')

    fireEvent.click(toggle)
    expect(toggle).toHaveTextContent('Show more')
    expect(text.className).toContain('line-clamp-2')
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('has no toggle when the text fits', () => {
    mockLayout(false)
    render(<ProductRow product={product} locale="en" showDateModel={false} onSelect={vi.fn()} />)
    expect(screen.queryByTestId('show-more-toggle')).not.toBeInTheDocument()
  })

  it('translates the toggle', () => {
    mockLayout(true)
    render(<ProductRow product={product} locale="de" showDateModel={false} onSelect={vi.fn()} />)
    expect(screen.getByTestId('show-more-toggle')).toHaveTextContent('Mehr anzeigen')
  })
})

describe('CategoryTile show more', () => {
  it('toggle is a sibling of the tile button, expands, and never picks the tile', () => {
    mockLayout(true)
    const onPick = vi.fn()
    render(<CategoryTile group={group} locale="en" onPick={onPick} />)
    const tile = screen.getByTestId('category-btn-tandem')
    const toggle = screen.getByTestId('show-more-toggle')
    expect(tile.contains(toggle)).toBe(false)

    fireEvent.click(toggle)
    expect(toggle).toHaveTextContent('Show less')
    expect(screen.getByText('A very long description.').className).not.toContain('line-clamp-2')
    expect(onPick).not.toHaveBeenCalled()

    fireEvent.click(tile)
    expect(onPick).toHaveBeenCalledWith(group)
  })

  it('has no toggle when the text fits, and none on a sold-out tile', () => {
    mockLayout(false)
    const { unmount } = render(<CategoryTile group={group} locale="en" onPick={vi.fn()} />)
    expect(screen.queryByTestId('show-more-toggle')).not.toBeInTheDocument()
    unmount()
    mockLayout(true)
    render(
      <CategoryTile group={{ ...group, bookable_count: 0 }} locale="en" onPick={vi.fn()} />,
    )
    expect(screen.queryByTestId('show-more-toggle')).not.toBeInTheDocument()
  })
})

describe('CategoryTileRow show more', () => {
  it('toggle is a sibling of the row button, expands, and never picks the row', () => {
    mockLayout(true)
    const onPick = vi.fn()
    render(<CategoryTileRow group={group} locale="es" onPick={onPick} />)
    const row = screen.getByTestId('category-row-tandem')
    const toggle = screen.getByTestId('show-more-toggle')
    expect(row.contains(toggle)).toBe(false)
    expect(toggle).toHaveTextContent('Ver más')

    fireEvent.click(toggle)
    expect(toggle).toHaveTextContent('Ver menos')
    expect(onPick).not.toHaveBeenCalled()

    fireEvent.click(row)
    expect(onPick).toHaveBeenCalledWith(group)
  })

  it('has no toggle when the text fits', () => {
    mockLayout(false)
    render(<CategoryTileRow group={group} locale="en" onPick={vi.fn()} />)
    expect(screen.queryByTestId('show-more-toggle')).not.toBeInTheDocument()
  })
})
