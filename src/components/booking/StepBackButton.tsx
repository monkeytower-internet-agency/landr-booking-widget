import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { BreadcrumbItem } from '@/appStepMachine'
import { browserLocale } from '@/lib/locale'
import type { ProductKind } from '@/api/types'
import { fmt, isPartyKey, partyTr, tr, type Bundle } from '@/lib/strings'
import { useBreadcrumbNav } from './breadcrumbNav'

interface Props {
  /**
   * Absent → no single back button (landr-6eita.1: a start=dates product's
   * date step has nothing to go back to). A breadcrumb trail still renders.
   */
  onBack?: () => void
  /**
   * Accessible label; also used as the visible text. Defaults to "Back" but
   * callers can pass a more specific label (e.g. "Back to products" for the
   * ShopComingSoonStub).
   */
  label?: string
}

/**
 * Top-left navigation affordance shared by every booking step (landr-8yaz).
 *
 * Two modes, chosen automatically:
 *  - When a BreadcrumbNav context is present with ≥2 crumbs (the integrated
 *    booking flow), it renders the full breadcrumb trail: every prior step is a
 *    clickable crumb that jumps back with its state restored, and the current
 *    step is the bold, non-clickable tail. The crumb immediately before the
 *    current one carries `data-testid="step-back-button"`, so a single "go
 *    back" is exactly the previous crumb (and existing back-nav tests keep
 *    working unchanged).
 *  - Otherwise (isolated component tests, catalog / non-funnel steps), it falls
 *    back to the original single back button — or renders nothing when there
 *    is no `onBack` (landr-6eita.1: the first step of a start=dates embed).
 *
 * The ghost/small styling keeps the affordance light so it doesn't compete with
 * the step's title.
 */
export function StepBackButton({ onBack, label = tr('backLabel', browserLocale()) }: Props) {
  const nav = useBreadcrumbNav()
  if (nav?.detourBack) {
    return (
      <div className="mb-2 px-6 pt-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={nav.detourBack.onBack}
          data-testid="step-back-button"
          className="-ml-2 h-11 sm:h-8 gap-1 px-2 text-muted-foreground hover:text-foreground"
        >
          <ChevronLeftIcon className="size-4" aria-hidden />
          {nav.detourBack.label}
        </Button>
      </div>
    )
  }
  if (nav && nav.items.length > 1) {
    return (
      <StepBreadcrumb
        items={nav.items}
        progress={nav.progress}
        onNavigate={nav.onNavigate}
        productKind={nav.productKind}
      />
    )
  }
  if (!onBack) return null
  return (
    <div className="mb-2 px-6 pt-2">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onBack}
        data-testid="step-back-button"
        className="-ml-2 h-11 sm:h-8 gap-1 px-2 text-muted-foreground hover:text-foreground"
      >
        <ChevronLeftIcon className="size-4" aria-hidden />
        {label}
      </Button>
    </div>
  )
}

/**
 * The breadcrumb trail. Past steps are buttons; the active step is a bold,
 * non-clickable label. The penultimate crumb (one step back) doubles as the
 * canonical back affordance via the `step-back-button` testid.
 */
const CRUMB_KEYS: Partial<Record<BreadcrumbItem['name'], keyof Bundle>> = {
  'product-detail': 'crumbOverview',
  'pick-selection': 'crumbDates',
  details: 'crumbParticipants',
  'pick-accommodation': 'crumbAccommodation',
  'pick-pickup': 'crumbPickup',
  'custom-form': 'crumbDetails',
  'assign-languages': 'crumbLanguage',
  'billing-address': 'crumbAddress',
  'fill-form': 'crumbReview',
}

/** Translated crumb text; the product crumb keeps the product's own name. */
function crumbLabel(item: BreadcrumbItem, productKind?: ProductKind | null): string {
  const key = CRUMB_KEYS[item.name]
  if (!key || (item.name === 'product-detail' && item.label !== 'Overview')) return item.label
  // landr-3knn9: the participants crumb reads "Guests" on a stay product.
  return isPartyKey(key)
    ? partyTr(key, browserLocale(), productKind)
    : tr(key, browserLocale())
}

function StepBreadcrumb({
  items,
  progress,
  onNavigate,
  productKind,
}: {
  items: BreadcrumbItem[]
  progress?: { step: number; total: number } | null
  onNavigate: (target: NonNullable<BreadcrumbItem['target']>) => void
  productKind?: ProductKind | null
}) {
  // Index of the crumb immediately before the current step.
  const backIndex = items.length - 2
  return (
    <nav
      aria-label={tr('bookingStepsAriaLabel', browserLocale())}
      data-testid="step-breadcrumb"
      className="mb-2 px-6 pt-2"
    >
      {progress && progress.total > 1 ? (
        <p className="sr-only" data-testid="step-progress">
          {fmt(tr('stepOfTotal', browserLocale()), {
            n: progress.step,
            m: progress.total,
          })}
        </p>
      ) : null}
      <ol className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-sm">
        {items.map((item, i) => (
          <li key={`${item.name}-${i}`} className="flex items-center gap-1">
            {i > 0 ? (
              <ChevronRightIcon
                className="size-3.5 shrink-0 text-muted-foreground/50"
                aria-hidden
              />
            ) : null}
            {item.current || !item.target ? (
              <span
                aria-current="step"
                className="font-semibold text-foreground"
              >
                {crumbLabel(item, productKind)}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => item.target && onNavigate(item.target)}
                data-testid={
                  i === backIndex
                    ? 'step-back-button'
                    : `breadcrumb-${item.name}`
                }
                className="inline-flex min-h-11 items-center rounded-sm px-1 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-6"
              >
                {crumbLabel(item, productKind)}
              </button>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}
