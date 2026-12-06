import { ArrowRightIcon } from 'lucide-react'
import type { LinkedAlternative } from '@/api/types'
import { MaxGuestsChip } from '@/components/booking/browse/MaxGuestsChip'
import { stayMaxGuests } from '@/components/booking/browse/productCapacity'
import { formatMoney } from '@/components/booking/priceSidebarHelpers'
import { browserLocale, pickLocalized } from '@/lib/locale'
import { tr } from '@/lib/strings'
import { useVariant } from '@/lib/variant'
import { cn } from '@/lib/utils'

interface Props {
  choices: LinkedAlternative[]
  onChoose: (alternative: LinkedAlternative) => void
}

/**
 * landr-08ckd: "Free on your dates" under the stay picker — stays of linked
 * accounts (same hosts, another Landr account) that are free for the whole
 * range the guest picked. A tap continues on that account's own widget.
 */
export function LinkedStayPanel({ choices, onChoose }: Props) {
  const { tokens } = useVariant()
  const locale = browserLocale()
  if (choices.length === 0) return null
  return (
    <section className="flex flex-col gap-2" data-testid="linked-stay-panel">
      <h3 className="text-sm font-semibold">{tr('linkedStayHeading', locale)}</h3>
      <p className="text-xs text-muted-foreground">{tr('linkedStayHint', locale)}</p>
      <ul className="flex flex-col gap-2">
        {choices.map((alt) => {
          const name = pickLocalized(
            alt.name,
            alt.name_localized as Record<string, string> | null | undefined,
            locale,
          )
          const price =
            alt.price_from && alt.currency
              ? tr('priceFromTemplate', locale).replace(
                  '{price}',
                  formatMoney(alt.price_from, alt.currency, locale),
                )
              : null
          const maxGuests = stayMaxGuests(alt)
          const action = tr('linkedStayContinue', locale).replace('{name}', name)
          return (
            <li key={alt.product_id}>
              <button
                type="button"
                aria-label={[action, price].filter(Boolean).join(', ')}
                data-testid={`linked-stay-${alt.product_id}`}
                onClick={() => onChoose(alt)}
                className={cn(
                  'tap-44 flex w-full items-center gap-3 border border-border bg-surface-raised p-2 text-left transition-colors hover:border-primary/40',
                  tokens.optionCardRadius,
                  tokens.focusRing,
                )}
              >
                {alt.thumb_url ? (
                  <img
                    src={alt.thumb_url}
                    alt=""
                    loading="lazy"
                    className="size-12 shrink-0 rounded-md object-cover"
                  />
                ) : null}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">{name}</span>
                  {maxGuests !== null ? (
                    <span className="mt-0.5">
                      <MaxGuestsChip max={maxGuests} locale={locale} />
                    </span>
                  ) : null}
                  <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary">
                    {action}
                    <ArrowRightIcon className="size-3" aria-hidden />
                  </span>
                </span>
                {price ? (
                  <span className="shrink-0 text-sm text-muted-foreground">{price}</span>
                ) : null}
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
