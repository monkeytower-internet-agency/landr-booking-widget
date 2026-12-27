/**
 * Shared "Subtotal → surcharge rows → savings rows → Amount due" block
 * (landr-nva1a.4; surcharges landr-fcoh2).
 * Renders the customer-facing savings breakdown that every price surface
 * in the widget now shows (PriceSidebar's operator well, and the
 * Confirmation success screen's price breakdown) — the SAME shape the
 * booking_confirmation/booking_received/booking_payment_link emails
 * render, computed once server-side (booking_savings.py) so nothing here
 * re-derives a saving; this component only formats and lays out rows the
 * API already gave it.
 *
 * No-savings degrade (older API deploy, or a booking with nothing to
 * discount): `subtotalBeforeSavings`/`savings` are absent or empty, and
 * the component renders ONLY the total row — no "Subtotal" line, no
 * empty savings list. `amountDue` is required and is always the row
 * shown last, regardless of whether savings rendered above it.
 *
 * Sibling .tsx file — single component export keeps
 * react-refresh/only-export-components happy (see PriceSidebar/DayChips
 * for the same convention).
 */
import type { ReactNode } from 'react'
import type { SavingLine, SurchargeLine } from '@/api/types'
import { browserLocale } from '@/lib/locale'
import { tr } from '@/lib/strings'
import { cn } from '@/lib/utils'
import { DescribedLabel } from './DescribedLabel'
import { formatMoney } from './priceSidebarHelpers'
import { savingLabel } from './savingRows'

export interface PriceBreakdownProps {
  /** Decimal string. Omit/null when there's nothing to break down. */
  subtotalBeforeSavings?: string | null
  savings?: SavingLine[] | null
  /**
   * landr-fcoh2: "+ label" rows (weekend / time-slot surcharge). When present
   * the Subtotal row shows `subtotalBeforeSurcharges` so the rows add up.
   */
  surcharges?: SurchargeLine[] | null
  subtotalBeforeSurcharges?: string | null
  /** Decimal string. Always shown, as the last row. */
  amountDue: string
  currency: string
  /** Defaults to "Amount due". */
  totalLabel?: string
  /** Extra classes on the total row (e.g. the sidebar's recessed well). */
  totalClassName?: string
  /**
   * A credit voucher pays part of the total. The full price is then labelled
   * "Total", followed by the voucher row and "To pay", which takes the
   * emphasis (`totalClassName`).
   */
  voucher?: { amount_applied: string; amount_to_pay: string } | null
  /** Classes of the full-price and voucher rows while `voucher` is set. */
  voucherRowsClassName?: string
  /** Prefixes every data-testid so the two call sites stay distinguishable. */
  testIdPrefix: string
  className?: string
  /**
   * landr-8sk6l: rendered after the savings rows (or after nothing, when
   * there are none) and before the total — the sidebar puts its
   * "Multi-day rate applied" explanation here so it reads as one block with
   * the saving it explains.
   */
  details?: ReactNode
}

export function PriceBreakdown({
  subtotalBeforeSavings,
  savings,
  surcharges,
  subtotalBeforeSurcharges,
  amountDue,
  currency,
  totalLabel,
  totalClassName,
  voucher,
  voucherRowsClassName,
  testIdPrefix,
  className,
  details,
}: PriceBreakdownProps) {
  const locale = browserLocale()
  const resolvedTotalLabel = voucher
    ? tr('offerTotalLabel', locale)
    : (totalLabel ?? tr('amountDueLabel', locale))
  const rows = savings ?? []
  const hasSavings = rows.length > 0 && Boolean(subtotalBeforeSavings)
  const surchargeRows = surcharges ?? []
  const hasSurcharges = surchargeRows.length > 0 && Boolean(subtotalBeforeSurcharges)
  const subtotal = hasSurcharges ? subtotalBeforeSurcharges : subtotalBeforeSavings
  const fullPriceRow = (
    <div
      className={cn('flex items-baseline justify-between', voucher ? 'text-sm' : totalClassName)}
      data-testid={`${testIdPrefix}-amount-due`}
    >
      <span className={voucher ? undefined : 'font-semibold'}>{resolvedTotalLabel}</span>
      <span className={cn('tabular-nums', !voucher && 'font-semibold')}>
        {formatMoney(amountDue, currency, locale)}
      </span>
    </div>
  )

  return (
    <div className={cn('space-y-1', className)}>
      {hasSavings || hasSurcharges ? (
        <div
          className="flex items-baseline justify-between text-sm"
          data-testid={`${testIdPrefix}-subtotal`}
        >
          <span className="text-muted-foreground">{tr('offerSubtotalLabel', locale)}</span>
          <span className="tabular-nums text-muted-foreground">
            {formatMoney(subtotal as string, currency, locale)}
          </span>
        </div>
      ) : null}
      {hasSurcharges ? (
        <ul className="space-y-1" data-testid={`${testIdPrefix}-surcharges`}>
          {surchargeRows.map((surcharge, idx) => (
            <li
              key={`${surcharge.label}-${idx}`}
              className="flex items-baseline justify-between gap-2 text-sm"
              data-testid={`${testIdPrefix}-surcharge`}
            >
              <DescribedLabel
                prefix="+ "
                text={surcharge.label}
                description={surcharge.description}
                testId={`${testIdPrefix}-surcharge-label`}
              />
              <span className="tabular-nums">
                +{formatMoney(surcharge.amount, currency, locale)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {hasSavings ? (
        <>
          <ul className="space-y-1" data-testid={`${testIdPrefix}-savings`}>
            {rows.map((saving, idx) => (
              <li
                key={`${saving.kind}-${idx}`}
                className="flex items-baseline justify-between gap-2 text-sm text-emerald-700 dark:text-emerald-400"
                data-testid={`${testIdPrefix}-saving`}
              >
                <DescribedLabel
                  prefix="− "
                  text={savingLabel(saving, locale)}
                  description={saving.description}
                  testId={`${testIdPrefix}-saving-label`}
                />
                <span className="tabular-nums">
                  −{formatMoney(saving.amount, currency, locale)}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {details}
      {voucher ? (
        <div className={cn('space-y-1', voucherRowsClassName)}>
          {fullPriceRow}
          <div
            className="flex items-baseline justify-between gap-2 text-sm text-emerald-700 dark:text-emerald-400"
            data-testid={`${testIdPrefix}-voucher-credit`}
          >
            <span>{tr('voucherRowLabel', locale)}</span>
            <span className="tabular-nums" data-testid={`${testIdPrefix}-voucher-amount`}>
              −{formatMoney(voucher.amount_applied, currency, locale)}
            </span>
          </div>
        </div>
      ) : (
        fullPriceRow
      )}
      {voucher ? (
        <div
          className={cn('flex items-baseline justify-between', totalClassName)}
          data-testid={`${testIdPrefix}-voucher-to-pay`}
        >
          <span className="font-semibold">{tr('voucherToPayLabel', locale)}</span>
          <span className="font-semibold tabular-nums">
            {formatMoney(voucher.amount_to_pay, currency, locale)}
          </span>
        </div>
      ) : null}
    </div>
  )
}

export default PriceBreakdown
