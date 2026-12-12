import type { ChargePlanLines } from '@/lib/chargePlan'

/**
 * "Pay now <amount>" / "Pay on site <amount>" (or "Rest by <date> <amount>")
 * and, only when a rule changed the amount, one short reason line. Presentational:
 * the amounts and the wording come from lib/chargePlan.
 */
export function ChargePlanBlock({
  lines,
  testId,
  className = '',
}: {
  lines: ChargePlanLines
  testId: string
  className?: string
}) {
  return (
    <div className={`space-y-0.5 text-sm ${className}`} data-testid={testId}>
      <p className="flex items-baseline justify-between gap-4 font-medium">
        <span>{lines.nowLabel}</span>
        <span className="tabular-nums" data-testid={`${testId}-now`}>{lines.nowAmount}</span>
      </p>
      <p className="flex items-baseline justify-between gap-4">
        <span>{lines.restLabel}</span>
        <span className="tabular-nums" data-testid={`${testId}-rest`}>{lines.restAmount}</span>
      </p>
      {lines.reason ? (
        <p className="text-xs text-muted-foreground" data-testid={`${testId}-reason`}>
          {lines.reason}
        </p>
      ) : null}
    </div>
  )
}
