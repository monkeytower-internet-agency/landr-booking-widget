/**
 * "Show more" / "Show less" text button for a line-clamped description (see
 * useClampToggle). A sibling of the tile/row's own click target, never nested
 * in it; stops propagation so toggling never selects the tile/row. 44px tall
 * on phones per the tap-target rule.
 */
import type { MouseEvent } from 'react'
import { tr } from '@/lib/strings'
import { cn } from '@/lib/utils'

interface Props {
  locale: string
  expanded: boolean
  controls: string
  onToggle: () => void
  className?: string
}

export function ShowMoreToggle({ locale, expanded, controls, onToggle, className }: Props) {
  return (
    <button
      type="button"
      aria-expanded={expanded}
      aria-controls={controls}
      data-testid="show-more-toggle"
      onClick={(e: MouseEvent) => {
        e.stopPropagation()
        onToggle()
      }}
      className={cn(
        'inline-flex min-h-11 items-center self-start rounded-sm text-xs font-medium underline underline-offset-2 sm:min-h-6 focus-visible:outline-2 focus-visible:outline-ring',
        className,
      )}
    >
      {tr(expanded ? 'showLess' : 'showMore', locale)}
    </button>
  )
}
