import { useEffect, useState } from 'react'
import { Check, ChevronDown, MapPin } from 'lucide-react'
import { listPickupLocationsForOperator } from '@/api/client'
import type { Location } from '@/api/types'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { browserLocale, pickLocalized } from '@/lib/locale'
import { hasPlaceDetails, placeDetails, telHref } from '@/lib/placeDetails'
import { tr } from '@/lib/strings'
import { useVariant } from '@/lib/variant'
import { cn } from '@/lib/utils'
import { ContinueAction } from './ContinueAction'
import { CustomerCommentField } from './CustomerCommentField'
import { NextAction } from './NextAction'
import { StepBackButton } from './StepBackButton'

interface Props {
  operatorToken: string
  productName: string
  /**
   * landr-yf0n: when the customer hits Back from fill-form, App.tsx
   * threads the previously confirmed pickup location id back so the
   * radio re-mounts with the prior choice already selected (instead of
   * the radio list being empty + Continue disabled).
   */
  initialLocationId?: string | null
  /**
   * landr-n6ii3: current value of the "Anything we should know?" comment,
   * read straight off App.tsx's bookingDraft.customerComment. Optional
   * (defaults to '' / a no-op) so existing tests need no change.
   */
  customerComment?: string
  onCustomerCommentChange?: (comment: string) => void
  /** Absent -> no back button (the picker is embedded in another screen). */
  onBack?: () => void
  /** Embedded in the review step for an added product: no back, no comment field, "Save". */
  embedded?: boolean
  onConfirm: (locationId: string) => void
}

/**
 * Pickup location picker.
 *
 * landr-ulc2 fix: the previous version used a Radix `<Label>` *inside*
 * an HTML `<label>` and keyed/checked on `loc.location_id`. When the
 * public locations RPC was returning `id` (now renamed to
 * `location_id` per landr-vyaz), every row read undefined for its key
 * — React collapsed mounts onto a single key, the last row's input
 * won the rendered state, and the Continue button never enabled
 * because `selected === undefined` failed. The fix has two parts:
 *
 *   1. The API-side rename to `location_id` aligns the wire with the
 *      widget's Location TS type — see the companion landr-api PR.
 *   2. Drop the nested `<Label>` inside `<label>` (invalid HTML,
 *      contributed to the duplicate-onChange-fires-for-last-row
 *      symptom) and use a span instead. Per-row handlers stay scoped
 *      to `loc.location_id` so there's no shared-closure surface.
 */
export function PickupLocationPicker({
  operatorToken,
  productName,
  initialLocationId,
  customerComment = '',
  onCustomerCommentChange = () => {},
  onBack,
  embedded = false,
  onConfirm,
}: Props) {
  const [locations, setLocations] = useState<Location[]>([])
  const [selected, setSelected] = useState<string | null>(
    initialLocationId ?? null,
  )
  const [expanded, setExpanded] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const locale = browserLocale()
  const { tokens } = useVariant()

  useEffect(() => {
    let cancelled = false
    listPickupLocationsForOperator(operatorToken)
      .then((locs) => {
        if (!cancelled) setLocations(locs)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [operatorToken])

  return (
    <Card>
      {onBack ? <StepBackButton onBack={onBack} /> : null}
      <CardHeader>
        <CardTitle>{tr('pickupLocationTitle', locale)}</CardTitle>
        <CardDescription>
          {productName} · {tr('chooseWhereWePickYouUp', locale)}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {loading ? (
          <p className="text-sm text-muted-foreground">
            {tr('loadingPickupLocations', locale)}
          </p>
        ) : error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : locations.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {tr('noPickupLocationsConfigured', locale)}
          </p>
        ) : (
          <NextAction active={!selected} cue={tr('pickupLocationCue', locale)}>
            <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">{tr('pickupLocationTitle', locale)}</legend>
            {locations.map((loc) => {
              const name = pickLocalized(loc.name, loc.name_localized, locale)
              const isSelected = selected === loc.location_id
              const details = placeDetails(loc, locale)
              const hasDetails = hasPlaceDetails(details)
              const isOpen = expanded === loc.location_id
              const panelId = `pickup-details-${loc.location_id}`
              const card = (
                // landr-3mo4: pickup locations as option-cards — leading pin
                // tile (check when selected), raised surface, shared brand
                // selected state, ≥44px tap height.
                <label
                  key={loc.location_id}
                  className={cn(
                    'tap-44 flex cursor-pointer items-center gap-3 border p-3 transition-[background-color,border-color,box-shadow]',
                    tokens.optionCardRadius,
                    // focus-visible never matches a <label>; the radio inside takes focus.
                    'outline-none has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background',
                    isSelected
                      ? tokens.optionSelected
                      : cn(
                          'border-border bg-surface-raised hover:border-primary/40',
                          tokens.optionCardShadow,
                        ),
                  )}
                >
                  <input
                    type="radio"
                    name="pickup_location"
                    value={loc.location_id}
                    checked={isSelected}
                    onChange={() => setSelected(loc.location_id)}
                    className="h-4 w-4 accent-primary"
                  />
                  <span
                    className={cn(
                      'flex size-8 shrink-0 items-center justify-center rounded-lg',
                      isSelected
                        ? 'bg-primary/15 text-foreground'
                        : 'bg-surface-well text-muted-foreground',
                    )}
                    aria-hidden
                  >
                    {isSelected ? (
                      <Check className="size-4" />
                    ) : (
                      <MapPin className="size-4" />
                    )}
                  </span>
                  <span className="text-sm">{name}</span>
                </label>
              )
              if (!hasDetails) return card
              // landr-mi9s4.3: the chevron sits OUTSIDE the label so toggling
              // the details never changes the selection.
              return (
                <div key={loc.location_id} className="flex flex-col gap-1">
                  <div className="flex items-stretch gap-1">
                    <div className="min-w-0 flex-1 [&>label]:h-full">{card}</div>
                    <button
                      type="button"
                      className={cn(
                        'tap-44 flex w-11 shrink-0 items-center justify-center border border-border bg-surface-raised text-muted-foreground hover:border-primary/40',
                        tokens.optionCardRadius,
                        tokens.focusRing,
                      )}
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      aria-label={tr(
                        isOpen ? 'pickupDetailsHideTemplate' : 'pickupDetailsShowTemplate',
                        locale,
                      ).replace('{name}', name)}
                      onClick={() => setExpanded(isOpen ? null : loc.location_id)}
                      data-testid={`pickup-details-toggle-${loc.location_id}`}
                    >
                      <ChevronDown
                        className={cn('size-4 transition-transform', isOpen && 'rotate-180')}
                        aria-hidden
                      />
                    </button>
                  </div>
                  {isOpen ? (
                    <div
                      id={panelId}
                      data-testid={`pickup-details-${loc.location_id}`}
                      className="flex flex-col gap-1.5 rounded-lg bg-surface-well p-3 text-sm"
                    >
                      {details.description ? (
                        <p className="whitespace-pre-line">{details.description}</p>
                      ) : null}
                      {details.address ? (
                        <p className="text-muted-foreground">{details.address}</p>
                      ) : null}
                      {details.mapsUrl ? (
                        <a
                          href={details.mapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-fit text-primary underline underline-offset-2"
                        >
                          {tr('pickupOpenInGoogleMaps', locale)}
                        </a>
                      ) : null}
                      {details.phone ? (
                        <a
                          href={telHref(details.phone)}
                          className="w-fit text-primary underline underline-offset-2"
                        >
                          {details.phone}
                        </a>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )
            })}
            </fieldset>
          </NextAction>
        )}

        {/* landr-n6ii3: same field DetailsStep collects, editable here too —
            last field before Continue. */}
        {embedded ? null : (
          <CustomerCommentField
            value={customerComment}
            onChange={onCustomerCommentChange}
            collapsible
          />
        )}

        <ContinueAction
          ready={!!selected && !loading}
          reason={selected ? tr('readyToContinue', locale) : tr('choosePickupLocationToContinue', locale)}
          reasonId="pickup-step-gate"
          {...(embedded ? { label: tr('addMoreModuleSave', locale) } : {})}
          onContinue={() => {
            if (selected) onConfirm(selected)
          }}
          data-testid="pickup-step-submit"
        />
      </CardContent>
    </Card>
  )
}
