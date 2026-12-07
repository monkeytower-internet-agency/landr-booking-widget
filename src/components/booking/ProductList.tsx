import { useEffect, useState } from 'react'
import { listProducts } from '@/api/client'
import { logCustomerError } from '@/lib/customerError'
import { LoadFailed } from './LoadFailed'
import type { Product, ProductGroup } from '@/api/types'
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { browserLocale, pickLocalized } from '@/lib/locale'
import { showDateModelDetail } from '@/lib/tier'
import { isBookable } from '@/components/booking/bookability'
import { FullyBookedNotice } from '@/components/booking/FullyBookedNotice'
import { ProductCard } from '@/components/booking/browse/ProductCard'
import { ProductRow } from '@/components/booking/browse/ProductRow'
import { ProductSkeleton } from '@/components/booking/browse/ProductSkeleton'
import { ViewToggle } from '@/components/booking/browse/ViewToggle'
import { useViewMode } from '@/components/booking/browse/useViewMode'
import { tr } from '@/lib/strings'
import { NextAction } from '@/components/booking/NextAction'
import { useReportLoaded } from '@/lib/bootSplash'

interface Props {
  operatorToken: string
  /**
   * landr-7zc5.3: operator preview token. When present the products
   * fetch requests the preview path so draft products are included.
   * Absent in all normal customer-facing embed URLs.
   */
  previewToken?: string
  productGroup?: string
  /**
   * The product group (category) being browsed, when the caller has it: its
   * description is shown above the list. Absent -> no description (the
   * productGroup slug alone only scopes the fetch).
   */
  group?: ProductGroup | null
  /** Operator contact email (OperatorSettings.contact_email), offered on sold-out cards. */
  contactEmail?: string | null
  preselectSlug?: string
  /**
   * landr-wwoap: visible status text while a preselectSlug deep link
   * resolves — names the step the customer lands on next (e.g. "Loading
   * available dates…" under start=dates). Defaults to "Loading…".
   */
  preselectLoadingLabel?: string
  /**
   * landr-7jgo: when true, sold-out (non-bookable) products are SHOWN in the
   * catalogue overview as informational "Fully booked" cards (no Select CTA)
   * rather than hidden. Default false: sold-out products are hidden entirely.
   * Driven by the embed's `show_sold_out=true` param so an operator can opt a
   * given embed into showing them.
   */
  showSoldOut?: boolean
  /** Party size when already known (party step before product pick, or a changed party). */
  partySize?: number
  onSelect: (product: Product) => void
  /**
   * landr-7jgo: a single-product deep link (?product=<slug>) that resolved to
   * a SOLD-OUT product. We never auto-select it (there's nothing to pick), and
   * we never silently drop it either — the deep-linked product is ALWAYS
   * rendered, just as "Fully booked". App handles that standalone state.
   */
  onPreselectSoldOut?: (product: Product) => void
  /**
   * landr-tkgx8.1: called once the initial fetch settles (data or error), so
   * the boot splash can stay up until this step has something to show.
   */
  onLoaded?: () => void
}

export function ProductList({
  operatorToken,
  previewToken,
  productGroup,
  group,
  contactEmail,
  preselectSlug,
  preselectLoadingLabel,
  showSoldOut = false,
  partySize,
  onSelect,
  onPreselectSoldOut,
  onLoaded,
}: Props) {
  const [products, setProducts] = useState<Product[] | null>(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useReportLoaded(products !== null || error, onLoaded)
  const [view, setView] = useViewMode()
  const locale = browserLocale()
  const showDateModel = showDateModelDetail()
  const groupDescription = group
    ? pickLocalized(group.description, group.description_localized, locale)
    : ''

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const list = await listProducts(operatorToken, {
          group: productGroup,
          previewToken,
        })
        if (cancelled) return
        setProducts(list)
        if (preselectSlug) {
          const match = list.find((p) => p.slug === preselectSlug)
          if (match) {
            // landr-7jgo: a deep link ALWAYS surfaces its product. When it's
            // bookable we drop straight into the picker (existing behaviour);
            // when it's sold out we hand it to App's "Fully booked" state
            // instead of auto-selecting into a picker with no dates.
            if (isBookable(match)) {
              onSelect(match)
            } else {
              onPreselectSoldOut?.(match)
            }
          }
        }
      } catch (err) {
        if (cancelled) return
        {
          logCustomerError('product list failed to load', err)
          setError(true)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [
    operatorToken,
    previewToken,
    productGroup,
    preselectSlug,
    onSelect,
    onPreselectSoldOut,
    attempt,
  ])

  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{tr('couldNotLoadProducts', locale)}</CardTitle>
          <CardDescription>
            <LoadFailed
              data-testid="products-load-failed"
              onRetry={() => {
                setError(false)
                setProducts(null)
                setAttempt((n) => n + 1)
              }}
            />
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }

  if (!products) {
    // Skeletons matching the active layout while the (unchanged) fetch runs.
    // landr-wwoap: a ?product= deep link never shows the catalogue — it jumps
    // to its product as soon as the list resolves — so a grid of catalogue
    // cards is the wrong silhouette. Show list rows plus the label of where
    // the customer is actually headed (the date list under start=dates).
    if (preselectSlug) {
      return (
        <ProductSkeleton
          view="list"
          count={3}
          label={preselectLoadingLabel ?? tr('loadingEllipsis', locale)}
        />
      )
    }
    return <ProductSkeleton view={view} label={tr('loadingProducts', locale)} />
  }

  // landr-7jgo: split bookable vs sold-out. Bookable products always show.
  // Sold-out products are HIDDEN by default and only rendered (as "Fully
  // booked" cards, no CTA) when the embed opted in via show_sold_out=true.
  const bookable = products.filter((p) => isBookable(p))
  const soldOut = showSoldOut ? products.filter((p) => !isBookable(p)) : []
  let visible = [...bookable, ...soldOut]

  // landr-872c: a FULLY SOLD-OUT category (products exist, none bookable)
  // stays reachable via its ?group=<slug> deep link even though its
  // CategoryTile is disabled — render every product as a FullyBookedNotice
  // card, in BOTH show_sold_out states, instead of the dead-end copy below
  // (mirrors ExpandedCatalog's FULLY SOLD-OUT row, and the existing
  // ?product= deep-link precedent: a resolved product is always rendered).
  // ProductList has no group-level bookable_count to read (it only ever
  // fetches products, never groups) — "fully sold out" is derived straight
  // from the fetched products themselves: some exist, none are bookable.
  // A genuinely EMPTY group (products.length === 0 — unknown slug or no
  // products at all) is NOT this case and keeps the dead-end copy below.
  const fullySoldOut = products.length > 0 && bookable.length === 0
  if (fullySoldOut) {
    visible = products
  }

  if (visible.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{tr('noProductsInCategory', locale)}</CardTitle>
          <CardDescription>{tr('checkBackLater', locale)}</CardDescription>
        </CardHeader>
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {groupDescription ? (
        <p className="text-sm text-muted-foreground" data-testid="group-description">
          {groupDescription}
        </p>
      ) : null}
      <div className="flex items-center justify-end">
        <ViewToggle value={view} onChange={setView} />
      </div>

      {/* landr-80ubl.2: one-next-action rule — selecting a card navigates
          straight into the picker, so the list IS the one pending control. */}
      <NextAction active cue={tr('productListCue', locale)}>
        <div
          className={
            view === 'grid' ? 'grid gap-4 sm:grid-cols-2' : 'flex flex-col gap-3'
          }
          data-testid={`product-${view}`}
        >
          {visible.map((product) => {
            // landr-7jgo: sold-out card — informational only, no picker / CTA.
            // Only reachable here when showSoldOut is true (soldOut is empty
            // otherwise), so we never hide a bookable product behind this branch.
            // Reused in BOTH layouts so the "Fully booked" contract (badge, no
            // Select) holds whether the catalogue is in grid or list view.
            if (!isBookable(product)) {
              const name = pickLocalized(
                product.name,
                product.name_localized,
                locale,
              )
              const description =
                pickLocalized(
                  product.short_description,
                  product.short_description_localized,
                  locale,
                ) || null
              return (
                <FullyBookedNotice
                  key={product.product_id}
                  name={name}
                  description={description}
                  compact
                  contactEmail={contactEmail}
                />
              )
            }

            return view === 'grid' ? (
              <ProductCard
                key={product.product_id}
                product={product}
                locale={locale}
                showDateModel={showDateModel}
                party={partySize}
                onSelect={onSelect}
              />
            ) : (
              <ProductRow
                key={product.product_id}
                product={product}
                locale={locale}
                showDateModel={showDateModel}
                party={partySize}
                onSelect={onSelect}
              />
            )
          })}
        </div>
      </NextAction>
    </div>
  )
}
