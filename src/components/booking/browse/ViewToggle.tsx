/**
 * landr-d8rg.6: grid/list view toggle — an icon segmented control for the
 * product catalogue. Two icon buttons in a single bordered group; the active
 * one is highlighted. Variant-aware corner radius (token-level, not forked).
 *
 * Accessible: a `radiogroup` of two `radio` buttons (aria-checked) with
 * aria-labels, so screen readers announce "Grid view / List view" and the
 * active state. data-testids let the tests assert the active layout.
 */
import { LayoutGrid, LayoutList } from 'lucide-react'
import { browserLocale } from '@/lib/locale'
import { tr } from '@/lib/strings'
import { cn } from '@/lib/utils'
import { useVariant } from '@/lib/variant'
import type { ViewMode } from './useViewMode'

interface Props {
  value: ViewMode
  onChange: (mode: ViewMode) => void
}

const OPTIONS: { mode: ViewMode; labelKey: 'gridViewLabel' | 'listViewLabel'; Icon: typeof LayoutGrid }[] = [
  { mode: 'grid', labelKey: 'gridViewLabel', Icon: LayoutGrid },
  { mode: 'list', labelKey: 'listViewLabel', Icon: LayoutList },
]

export function ViewToggle({ value, onChange }: Props) {
  const { tokens } = useVariant()
  const locale = browserLocale()
  return (
    <div
      role="radiogroup"
      aria-label={tr('catalogueLayoutAria', locale)}
      className={cn(
        'inline-flex items-center gap-0.5 border border-border bg-card p-0.5',
        tokens.cardRadius,
      )}
      data-testid="view-toggle"
    >
      {OPTIONS.map(({ mode, labelKey, Icon }) => {
        const label = tr(labelKey, locale)
        const active = value === mode
        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={label}
            tabIndex={active ? 0 : -1}
            onKeyDown={(e) => {
              // Radio-group keyboard model: arrows move AND select.
              const step =
                e.key === 'ArrowRight' || e.key === 'ArrowDown'
                  ? 1
                  : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
                    ? -1
                    : 0
              if (!step) return
              e.preventDefault()
              const idx = OPTIONS.findIndex((o) => o.mode === mode)
              const next = OPTIONS[(idx + step + OPTIONS.length) % OPTIONS.length]
              onChange(next.mode)
              const sibs = e.currentTarget.parentElement?.querySelectorAll('button')
              sibs?.[OPTIONS.indexOf(next)]?.focus()
            }}
            data-testid={`view-toggle-${mode}`}
            data-active={active ? 'true' : 'false'}
            onClick={() => onChange(mode)}
            className={cn(
              // landr-d8rg.8: shared focus-ring token (was ring-[2px]/50) +
              // a ≥40px tap target (was size-8 / 32px — under the mobile
              // touch-target floor).
              'inline-flex size-11 sm:size-10 items-center justify-center rounded-[inherit] transition-colors',
              tokens.focusRing,
              active
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
          </button>
        )
      })}
    </div>
  )
}
