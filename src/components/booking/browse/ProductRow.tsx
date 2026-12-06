/**
 * landr-d8rg.6: list-view catalogue row for a single BOOKABLE product. Same
 * data as the grid card, denser: a small 16:10 thumb on the left, the text
 * block in the middle, the price on the right. The WHOLE row is the click
 * target (stretched-link pattern: the title button inside the h2 covers the card, so the heading stays in the accessibility tree) and routes to the product detail page.
 *
 * Sold-out products are NOT rendered here — ProductList delegates those to
 * FullyBookedNotice (preserving the landr-7jgo "Fully booked" contract).
 */
import type { ReactNode } from 'react'
import type { Product } from '@/api/types'
import { browserLocale } from '@/lib/locale'
import { tr } from '@/lib/strings'
import { cn } from '@/lib/utils'
import { useVariant } from '@/lib/variant'
import { ProductArt } from '@/components/booking/art/ProductArt'
import { ShowMoreToggle } from '@/components/booking/ShowMoreToggle'
import { useClampToggle } from '@/components/booking/useClampToggle'
import {
  hasThumb,
  productKindBadge,
  productLanguagesChip,
  productMetaChip,
  productName,
  productPriceLabel,
  productShortDescription,
  thumbAlt,
} from './productCardData'
import { LanguagesChip } from './LanguagesChip'
import { MaxGuestsChip } from './MaxGuestsChip'
import { stayMaxGuests, tooSmallForParty } from './productCapacity'

interface Props {
  product: Product
  locale: string
  showDateModel: boolean
  /** Party size once known; too-small stays are dimmed (still tappable). */
  party?: number
  onSelect: (product: Product) => void
}

function Chip({ children, radius }: { children: ReactNode; radius: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground',
        radius,
      )}
    >
      {children}
    </span>
  )
}

export function ProductRow({ product, locale, showDateModel, party, onSelect }: Props) {
  const { tokens } = useVariant()
  const name = productName(product, locale)
  const description = productShortDescription(product, locale)
  const meta = productMetaChip(product, showDateModel, locale)
  const kind = productKindBadge(product, locale)
  // landr-pv2r1: guide-languages chip (null for any-language / unset).
  const languages = productLanguagesChip(product, locale)
  const price = productPriceLabel(product, locale)
  const maxGuests = stayMaxGuests(product)
  const tooSmall = tooSmallForParty(product, party)
  const isDraft = product.is_publicly_listed === false

  const activate = () => onSelect(product)
  const { textId, measureRef, expanded, overflows, toggle } = useClampToggle()

  return (
    <div
      data-testid={`product-row-${product.slug}`}
      onClick={activate}
      className={cn(
        'group relative flex cursor-pointer items-center gap-4 border border-border bg-card p-3 text-left transition-all',
        // landr-d8rg.8: shared focus-ring token (was an ad-hoc ring-[2px]/50).
        'hover:shadow-md',
        'outline-none has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background',
        tokens.cardRadius,
        tokens.cardShadow,
        tooSmall && 'opacity-60',
      )}
    >
      {/* 16:10 small thumb: uploaded image, else designed ProductArt fallback. */}
      <div className="relative aspect-[16/10] w-24 shrink-0 overflow-hidden rounded bg-muted sm:w-32">
        {hasThumb(product) ? (
          <img
            src={product.thumb_url ?? undefined}
            alt={thumbAlt(product, name)}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <ProductArt
            seed={product.slug}
            kind={product.name}
            aspect="16:9"
            className="h-full w-full"
          />
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-2">
          <h2 className={cn('min-w-0 break-words leading-snug', tokens.typeAccent)}>
            <button type="button" className="max-w-full break-words text-left focus-visible:outline-none after:absolute after:inset-0 after:content-['']">
              {name}
            </button>
          </h2>
          {isDraft ? (
            <span
              className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800"
              data-testid="draft-badge"
            >
              {tr('draftPreviewBadge', browserLocale())}
            </span>
          ) : null}
        </div>

        {description ? (
          <p
            id={textId}
            ref={measureRef}
            className={cn('text-sm text-muted-foreground', !expanded && 'line-clamp-2')}
          >
            {description}
          </p>
        ) : null}
        {description && overflows ? (
          <ShowMoreToggle
            locale={locale}
            expanded={expanded}
            controls={textId}
            label={name}
            onToggle={toggle}
            className="relative z-10 text-muted-foreground"
          />
        ) : null}

        {meta || kind || languages || maxGuests !== null ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {meta ? <Chip radius={tokens.chipRadius}>{meta}</Chip> : null}
            {kind ? <Chip radius={tokens.chipRadius}>{kind}</Chip> : null}
            {maxGuests !== null ? (
              <MaxGuestsChip max={maxGuests} locale={locale} radius={tokens.chipRadius} />
            ) : null}
            {languages ? (
              <LanguagesChip chip={languages} radius={tokens.chipRadius} />
            ) : null}
          </div>
        ) : null}
        {tooSmall ? (
          <p
            className="text-xs font-medium text-muted-foreground"
            data-testid="too-small-hint"
          >
            {tr('tooSmallForParty', locale).replace('{n}', String(party))}
          </p>
        ) : null}
      </div>

      {price ? (
        <p className="shrink-0 self-center text-sm font-semibold text-foreground">
          {price}
        </p>
      ) : null}
    </div>
  )
}
