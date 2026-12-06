/**
 * landr-4a5j: expanded catalog — operator-configurable alternative to the
 * category-tile entrance (CategoryStep). Instead of drilling into a category
 * to see its products, the first step lists ALL products grouped under
 * category headers ("Guiding → Guided paragliding day, Tandem intro flight",
 * "Travels → Denmark paragliding trip [date chips]", …) so the customer
 * picks a product directly.
 *
 * Selected via ?catalog=expanded / operatorSettings.widget_catalog_layout —
 * App.tsx renders this INSTEAD of CategoryStep when in expanded mode, on the
 * same 'pick-category' step (mode: 'expanded'); it never changes the step
 * machine's shape, so back-nav / breadcrumb / sidebar logic in
 * appStepMachine.ts needs no changes.
 *
 * Data: ONE unscoped listProducts(token) call (no per-group N+1 — Product
 * already carries group_slug/group_name, so grouping happens client-side).
 * `groups` is the SAME array App already fetched for CategoryStep (via
 * listProductGroups at boot) — passed in rather than re-fetched. Per-product
 * fixed-date windows (the full chip row, same data as the "Dates" tab) are
 * fetched by FixedDateWindowChips itself, gated on next_window_start/end
 * being present — bounded to only the fixed_window products with an
 * upcoming date, not every product in the catalogue.
 *
 * REUSES ProductCard/ProductRow (browse/) for the actual product tile so the
 * expanded layout stays visually consistent with the scoped list, and the
 * bookable/sold-out split from ProductList.tsx (bookable always shown;
 * sold-out shown as informational FullyBookedNotice cards only when
 * showSoldOut is true, split within each category section) — EXCEPT for a
 * FULLY SOLD-OUT category, which is always fully shown; see the contract
 * table below (landr-872c).
 *
 * === landr-872c CONTRACT: show_sold_out (PER-PRODUCT) vs bookable_count
 * (PER-CATEGORY) — two flags, two scopes, decided in bd landr-872c ===
 *
 *   MIXED category (some bookable, some not):
 *     show_sold_out=false -> sold-out products hidden (unchanged)
 *     show_sold_out=true  -> sold-out products as FullyBookedNotice cards
 *                            (unchanged)
 *   FULLY SOLD-OUT category (product_count > 0, bookable_count = 0):
 *     BOTH states -> section RENDERS, every product as a FullyBookedNotice
 *                    card. This is the ONE behaviour change — the
 *                    alternative (hiding the section) is a dead end
 *                    identical to what CategoryStep used to render.
 *   EMPTY category (product_count = 0, e.g. staging's 'siv'):
 *     BOTH states -> stays HIDDEN, unchanged. SCOPE GUARD: do not start
 *                    rendering empty categories.
 */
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
import { isBookable, isCategoryFullySoldOut } from '@/components/booking/bookability'
import { FixedDateWindowChips } from '@/components/booking/FixedDateWindowChips'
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
  /** landr-7zc5.3: operator preview token — includes drafts when present. */
  previewToken?: string
  /** The operator's product groups (already fetched by App at boot). */
  groups: ProductGroup[]
  /**
   * landr-7jgo: when true, sold-out products render as informational
   * "Fully booked" cards within their category section instead of being
   * hidden. Mirrors ProductList's showSoldOut contract exactly.
   */
  showSoldOut?: boolean
  /** Operator's expose_seats_to_customer flag — passed through to the
   * per-product date-window chips (mirrors FixedDateWindowPicker). */
  exposeSeats?: boolean
  onSelect: (product: Product) => void
  /**
   * landr-tkgx8.1: called once the initial fetch settles (data or error), so
   * the boot splash can stay up until this step has something to show.
   */
  onLoaded?: () => void
}

/**
 * A single group's products, split bookable-first then sold-out.
 *
 * landr-872c: a FULLY SOLD-OUT group (isCategoryFullySoldOut — product_count
 * > 0, bookable_count === 0) always returns EVERY product in the group, in
 * BOTH show_sold_out states — see the contract table above. Every one of
 * them will render as a FullyBookedNotice card below (none pass isBookable).
 * A MIXED group keeps the existing bookable-always / sold-out-when-opted-in
 * split.
 */
function visibleForGroup(
  products: Product[],
  group: ProductGroup,
  showSoldOut: boolean,
): Product[] {
  const inGroup = products.filter((p) => p.group_slug === group.slug)
  if (isCategoryFullySoldOut(group)) {
    return inGroup
  }
  const bookable = inGroup.filter((p) => isBookable(p))
  const soldOut = showSoldOut ? inGroup.filter((p) => !isBookable(p)) : []
  return [...bookable, ...soldOut]
}

export function ExpandedCatalog({
  operatorToken,
  previewToken,
  groups,
  showSoldOut = false,
  exposeSeats = true,
  onSelect,
  onLoaded,
}: Props) {
  const [products, setProducts] = useState<Product[] | null>(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useReportLoaded(products !== null || error, onLoaded)
  const [view, setView] = useViewMode()
  const locale = browserLocale()
  const showDateModel = showDateModelDetail()

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        // Unscoped — Product already carries group_slug/group_name, so we
        // group client-side below instead of one fetch per category.
        const list = await listProducts(operatorToken, { previewToken })
        if (!cancelled) setProducts(list)
      } catch (err) {
        if (!cancelled) {
          logCustomerError('product list failed to load', err)
          setError(true)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [operatorToken, previewToken, attempt])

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
    return (
      <div data-testid="expanded-catalog">
        <ProductSkeleton view={view} label={tr('loadingProducts', locale)} />
      </div>
    )
  }

  // Non-empty = has at least one product to actually show. This does NOT
  // mirror CategoryStep's product_count > 0 filter (a prior version of this
  // comment claimed it did — that was wrong; CategoryStep's filter is
  // product_count-only and would keep a fully sold-out group, whereas
  // filtering on `visible` here used to drop it once none of its products
  // passed isBookable). visibleForGroup() now special-cases the FULLY
  // SOLD-OUT case to return every product in the group (see its doc
  // comment), so `visible` is only empty for a genuinely EMPTY group
  // (nothing fetched with that group_slug at all) — exactly the case this
  // filter is meant to hide.
  const sections = groups
    .map((group) => ({
      group,
      visible: visibleForGroup(products, group, showSoldOut),
    }))
    .filter((section) => section.visible.length > 0)

  if (sections.length === 0) {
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
    <div className="flex flex-col gap-8" data-testid="expanded-catalog">
      <div className="flex items-center justify-end">
        <ViewToggle value={view} onChange={setView} />
      </div>

      {/* landr-80ubl.2: one-next-action rule — selecting a card navigates
          straight into the picker, so the whole catalog IS the one pending
          control. One NextAction wraps every section, not one per section —
          the rule is "one per screen", not "one per group". */}
      <NextAction active cue={tr('productListCue', locale)}>
      {sections.map(({ group, visible }) => {
        const groupName = pickLocalized(
          group.name,
          group.name_localized,
          locale,
        )
        return (
          <section key={group.id} data-testid={`catalog-section-${group.slug}`}>
            <h2 className="mb-3 text-lg font-semibold text-foreground">
              {groupName}
            </h2>
            <div
              className={
                view === 'grid'
                  ? 'grid gap-4 sm:grid-cols-2'
                  : 'flex flex-col gap-3'
              }
              data-testid={`catalog-section-products-${group.slug}`}
            >
              {visible.map((product) => {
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
                    />
                  )
                }

                const hasUpcomingWindow =
                  product.next_window_start && product.next_window_end

                return (
                  <div key={product.product_id} className="flex flex-col gap-1">
                    {view === 'grid' ? (
                      <ProductCard
                        product={product}
                        locale={locale}
                        showDateModel={showDateModel}
                        onSelect={onSelect}
                      />
                    ) : (
                      <ProductRow
                        product={product}
                        locale={locale}
                        showDateModel={showDateModel}
                        onSelect={onSelect}
                      />
                    )}
                    {hasUpcomingWindow ? (
                      <FixedDateWindowChips
                        productId={product.product_id}
                        slug={product.slug}
                        exposeSeats={exposeSeats}
                        hotelOffering={product.hotel_offering}
                      />
                    ) : null}
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}
      </NextAction>
    </div>
  )
}
