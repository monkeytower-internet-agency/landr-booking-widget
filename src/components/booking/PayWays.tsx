import type { ReactNode } from 'react'

import type { PaymentWay } from '@/api/client'
import paypalLogo from '@/assets/payment/paypal.svg'
import visaLogo from '@/assets/payment/visa.png'
import { Button } from '@/components/ui/button'
import { fmt, pickBundle } from '@/lib/strings'

/**
 * Card on top, PayPal below. The marks are files of this app: nothing is
 * loaded from PayPal or a card scheme.
 */

const BUTTON =
  'h-auto min-h-[46px] w-full flex-wrap justify-between gap-x-2 gap-y-1 whitespace-normal px-3.5 py-1.5 text-left max-sm:px-2.5 sm:h-auto'

/** The marks sit on white so they stay legible on any theme colour. */
function Mark({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-6 items-center rounded bg-white px-1.5 ring-1 max-sm:px-1 ring-black/10">
      {children}
    </span>
  )
}

/** A label with the PayPal mark where the language puts it (`{logo}`). */
function PaypalText({ template }: { template: string }) {
  const [before = '', after = ''] = template.split('{logo}')
  const logo = (
    <Mark>
      <img src={paypalLogo} alt="PayPal" className="h-3.5 w-auto" />
    </Mark>
  )
  // Logo last (most languages): text left, mark right. Otherwise one phrase.
  if (!after.trim()) {
    return (
      <>
        <span>{before.trim()}</span> {logo}
      </>
    )
  }
  return (
    <span className="mx-auto flex flex-wrap items-center justify-center gap-1.5">
      {before.trim() && <span>{before.trim()}</span>} {logo} <span>{after.trim()}</span>
    </span>
  )
}

export function PayWays({
  card,
  paypal,
  cardAmount,
  paypalAmount,
  locale,
  onPay,
  busy,
  accept = false,
  retryPaypal = false,
}: {
  card: boolean
  paypal: boolean
  /** Formatted; null when the API did not say what would be charged. */
  cardAmount: string | null
  paypalAmount: string | null
  locale: string | undefined
  onPay: (way: PaymentWay) => void
  busy: boolean
  /** The click also accepts a custom offer. */
  accept?: boolean
  /** PayPal just declined: its button says "Try again". */
  retryPaypal?: boolean
}) {
  const t = pickBundle(locale)
  const cardText = cardAmount
    ? fmt(accept ? t.acceptPayByCardTemplate : t.payByCardTemplate, { amount: cardAmount })
    : accept
      ? t.acceptPayByCard
      : t.payByCard
  const paypalText = retryPaypal
    ? t.tryAgainWith
    : paypalAmount
      ? fmt(accept ? t.acceptPayWithTemplate : t.payWithTemplate, { amount: paypalAmount })
      : accept
        ? t.acceptPayWith
        : t.payWith

  return (
    <div className="flex flex-col gap-2.5" data-testid="pay-ways">
      {card && (
        <Button
          type="button"
          className={BUTTON}
          onClick={() => onPay('card')}
          disabled={busy}
          data-testid="pay-way-card"
        >
          <span>{cardText}</span>{' '}
          <span className="flex gap-1.5 max-sm:gap-1">
            <Mark>
              <img src={visaLogo} alt="Visa" className="h-3 w-auto" />
            </Mark>{' '}
            {/* No official Mastercard file yet: a plain word mark. */}
            <Mark>
              <span className="text-xs font-bold text-neutral-900 max-sm:text-[11px]">Mastercard</span>
            </Mark>
          </span>
        </Button>
      )}
      {paypal && (
        <Button
          type="button"
          variant="outline"
          className={`${BUTTON} border-muted-foreground`}
          onClick={() => onPay('paypal')}
          disabled={busy}
          data-testid="pay-way-paypal"
        >
          <PaypalText template={paypalText} />
        </Button>
      )}
      {busy && (
        <p className="text-xs text-muted-foreground" role="status">
          {t.redirectingToPaymentEllipsis}
        </p>
      )}
    </div>
  )
}
