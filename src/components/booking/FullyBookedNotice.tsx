import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { StepBackButton } from '@/components/booking/StepBackButton'
import { useBreadcrumbNav } from '@/components/booking/breadcrumbNav'
import {
  AlternativesSection,
  type AlternativeSelectHandler,
} from '@/components/booking/AlternativesPanel'
import { browserLocale } from '@/lib/locale'
import { fmt, tr } from '@/lib/strings'

/**
 * landr-7jgo: informational "Fully booked" state for a product that has no
 * upcoming bookable dates (bookable === false). Deliberately carries NO date
 * picker and NO "Select" CTA — there is nothing to book.
 *
 * Two render contexts share this component:
 *   1. Inline card inside the catalogue overview (compact), shown only when
 *      an embed opts into `show_sold_out=true`. No back button there.
 *   2. Standalone page for a single-product deep link (?product=<slug>) that
 *      resolved to a sold-out product — the product is ALWAYS rendered, just
 *      as "Fully booked". A back button is shown when onBack is provided.
 */
interface Props {
  name: string
  /** Optional short description, rendered under the title when present. */
  description?: string | null
  /** When provided, renders a back affordance (deep-link standalone page). */
  onBack?: () => void
  /** Compact variant for the catalogue grid (no min-height, tighter copy). */
  compact?: boolean
  /** Product id; when given (standalone page only) alternatives are listed. */
  productId?: string
  onSelectAlternative?: AlternativeSelectHandler
  /** Operator IANA zone; the alternatives range starts at the operator's today. */
  operatorTimezone?: string | null
  /** landr-f210e.5: reached from a cross-sell hint -- say it is also booked on the carried days. */
  hintNotice?: boolean
  /** u2byj: operator contact email (OperatorSettings.contact_email); shown as a mailto link when set. */
  contactEmail?: string | null
}

// Exported (landr-872c) so the Categories layout's disabled category tiles
// (CategoryTile/CategoryTileRow, via categoryCopy.ts) can reuse the exact
// same "fully booked" copy instead of inventing a second set of strings for
// the same concept at the category level. English-fallback constants kept
// for callers outside a component render (categoryCopy.ts's offerCountLabel
// is locale-agnostic pure data); the component itself resolves the live
// locale via tr() below.
export const FULLY_BOOKED_LABEL = 'Next dates coming soon'
export const FULLY_BOOKED_BLURB =
  'New dates are not open yet. Please check back soon.'

export function FullyBookedNotice({
  name,
  description,
  onBack,
  compact,
  productId,
  onSelectAlternative,
  operatorTimezone,
  hintNotice,
  contactEmail,
}: Props) {
  const locale = browserLocale()
  const detour = useBreadcrumbNav()?.detourBack
  return (
    <Card className={compact ? 'flex flex-col opacity-75' : 'flex flex-col'}>
      {onBack || detour ? <StepBackButton onBack={onBack} /> : null}
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <CardTitle>{name}</CardTitle>
          <span
            className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground"
            data-testid="fully-booked-badge"
          >
            {tr('fullyBookedLabel', locale)}
          </span>
        </div>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        <p data-testid="fully-booked-blurb">
          {hintNotice
            ? fmt(tr('crossSellHintFullyBooked', locale), { product: name })
            : tr('fullyBookedBlurb', locale)}
        </p>
        {!hintNotice && contactEmail?.trim() ? (
          <p className="mt-2" data-testid="fully-booked-contact">
            {tr('fullyBookedContact', locale)}{' '}
            <a className="underline break-all" href={`mailto:${contactEmail.trim()}`}>
              {contactEmail.trim()}
            </a>
          </p>
        ) : null}
        {productId && !compact ? (
          <div className="mt-4 text-foreground">
            <AlternativesSection
              productId={productId}
              anyOpen
              onSelectAlternative={onSelectAlternative}
              operatorTimezone={operatorTimezone}
            />
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
