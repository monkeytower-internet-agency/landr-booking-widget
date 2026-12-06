/**
 * landr-80ubl.1 — ContinueAction: a step's Continue CTA under the
 * one-next-action rule.
 *
 * Ready → solid accent button inside an ACTIVE NextAction ("Next: continue"),
 * because once the step is satisfied, Continue IS the next action. Not ready
 * → muted (secondary) disabled button with a one-line reason beside it. The
 * reason is a role="status" live region and the button always points at it
 * via aria-describedby, so focusing Continue reads out the gate reason. Pass `active={false}` when another NextAction on the screen still
 * owns the ring (never two at once).
 *
 *   <ContinueAction
 *     ready={complete}
 *     reason={complete ? 'Everyone has a language.' : 'Still waiting on Kay.'}
 *     reasonId="language-step-gate"
 *     onContinue={() => onConfirm(x)}
 *     data-testid="language-step-submit"
 *   />
 */
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { browserLocale } from '@/lib/locale'
import { tr } from '@/lib/strings'
import { cn } from '@/lib/utils'
import { NextAction } from './NextAction'

export interface ContinueActionProps {
  ready: boolean
  /** One-line status beside the button; shown whether ready or not. */
  reason: ReactNode
  /** DOM id for the reason, the disabled button's aria-describedby target. */
  reasonId: string
  /** Extra classes for the reason (e.g. text-destructive once started). */
  reasonClassName?: string
  onContinue: () => void
  /** Defaults to `ready`. */
  active?: boolean
  /**
   * Keep the button muted (secondary) although it is tappable. For steps whose
   * Continue is always pressable (a tap on an incomplete form reveals what is
   * missing): pass `soft={!complete}` so it only looks primary once complete.
   */
  soft?: boolean
  label?: ReactNode
  /** Replaces the box's "Next: continue" label (see NextAction's `label`). */
  cueLabel?: string
  /** Extra controls inside the box, above the reason + button row. */
  above?: ReactNode
  /** Extra controls inside the box, below the reason + button row. */
  below?: ReactNode
  'data-testid'?: string
  /** data-testid for the reason line. */
  reasonTestId?: string
}

export function ContinueAction({
  ready,
  reason,
  reasonId,
  reasonClassName,
  onContinue,
  active = ready,
  soft = false,
  label = tr('continueLabel', browserLocale()),
  cueLabel,
  above,
  below,
  'data-testid': testId,
  reasonTestId,
}: ContinueActionProps) {
  return (
    <NextAction
      active={active}
      cue={tr('continueCue', browserLocale())}
      label={cueLabel}
      className="mt-2"
    >
      {above}
      <div className="flex items-center justify-end gap-3">
        <p
          id={reasonId}
          role="status"
          data-testid={reasonTestId}
          className={cn('min-w-0 flex-1 text-xs text-muted-foreground', reasonClassName)}
        >
          {reason}
        </p>
        <Button
          type="button"
          variant={ready && !soft ? 'default' : 'secondary'}
          onClick={onContinue}
          disabled={!ready}
          aria-describedby={reasonId}
          data-testid={testId}
        >
          {label}
        </Button>
      </div>
      {below}
    </NextAction>
  )
}
