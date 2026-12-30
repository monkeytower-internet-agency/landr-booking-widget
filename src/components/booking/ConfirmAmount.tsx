import type { PaymentWay } from '@/api/client'
import { Button } from '@/components/ui/button'
import { restDueLabel } from '@/lib/chargePlan'
import { pickBundle } from '@/lib/strings'
import { formatCurrency } from './accommodationCalc'
import { formatDayLabel } from './dateLabel'
import { AmountRow } from './PaymentResult'

/**
 * The checkout would charge another figure than the button said (PayPal takes
 * no decimals in a few currencies, or the balance just moved): show it, and
 * go on only with a second click.
 */
export interface Confirm {
  way: PaymentWay
  amount: number
  rest: number
  /** ISO date; null = the rest is paid on site. */
  restBy: string | null
  currency: string
  url: string
}

export function ConfirmAmount({
  confirm,
  locale,
  onContinue,
}: {
  confirm: Confirm
  locale: string | undefined
  onContinue: () => void
}) {
  const t = pickBundle(locale)
  const money = (value: number) => formatCurrency(value, confirm.currency, locale)
  return (
    <div className="flex flex-col gap-2 text-sm" data-testid="pay-confirm-amount">
      <AmountRow label={t.chargePayNow} value={money(confirm.amount)} strong />
      {confirm.rest >= 0.005 && (
        <AmountRow
          label={restDueLabel(
            confirm.restBy ? formatDayLabel(confirm.restBy, locale) : null,
            locale,
          )}
          value={money(confirm.rest)}
        />
      )}
      <Button type="button" className="w-full" onClick={onContinue} data-testid="pay-confirm-btn">
        {confirm.way === 'paypal' ? t.continueToPaypalLabel : t.continueToStripeLabel}
      </Button>
    </div>
  )
}
