import { useEffect, useState } from 'react'

import { capturePayPalPayment, type CapturePaymentResponse, type PaymentWay } from '@/api/client'
import { Button } from '@/components/ui/button'
import { restDueLabel } from '@/lib/chargePlan'
import { allowUnload } from '@/lib/stepHistory'
import { pickBundle, type Bundle } from '@/lib/strings'
import { formatCurrency } from './accommodationCalc'
import { formatDayLabel } from './dateLabel'
import { AmountRow, ResultCard } from './PaymentResult'
import { PayWays } from './PayWays'
import { usePaymentPoll } from './usePaymentPoll'

/**
 * The guest is back from PayPal. The page asks the server to take the money
 * and shows the state of that one payment; "paid" is only ever the server's
 * word, never the web address's.
 */

/** What can be paid right now, for the retry buttons. */
export interface WaysNow {
  card: boolean
  paypal: boolean
  /** What a card payment would charge. */
  cardAmount: number | null
  currency: string
}

/** Reasons after which paying again from this screen makes no sense. */
const NO_RETRY = ['booking_not_live', 'hotel_step_pending', 'hotel_declined', 'offer_not_accepted']

function nothingTakenBody(t: Bundle, reason: string | null | undefined): string {
  switch (reason) {
    case 'paid_by_card':
      return t.paypalPaidByCardBody
    case 'booking_not_live':
      return t.bookingNotPayableBody
    case 'paypal_unavailable':
    case 'account_changed':
      return `${t.paypalUnavailableNote} ${t.yourBookingHasNotBeenCharged}`
    case 'hotel_step_pending':
    case 'hotel_declined':
    case 'offer_not_accepted':
      return t.yourBookingHasNotBeenCharged
    default:
      return t.paypalNotCompletedBody
  }
}

export function PayPalReturn<W extends WaysNow>({
  token,
  paymentId,
  locale,
  onSite = false,
  loadWays,
  onPay,
  busy,
}: {
  token: string
  paymentId: string
  locale: string | undefined
  /** The page behind the QR code: what is left is paid here, not later. */
  onSite?: boolean
  loadWays: () => Promise<W>
  /** `shown` is the amount on the button that was clicked. */
  onPay: (way: PaymentWay, shown: number | null, ways: W) => void
  busy: boolean
}) {
  const t = pickBundle(locale)
  const { data, error } = usePaymentPoll<CapturePaymentResponse>(
    () => capturePayPalPayment(token, paymentId),
    (answer) => answer.state === 'checking',
  )

  if (error != null) {
    return (
      <ResultCard testId="offer-payment-unknown" title={t.couldNotCheckPaymentStatusTitle}>
        <p>{t.paymentUnknownBody}</p>
      </ResultCard>
    )
  }
  if (!data) {
    return (
      <ResultCard
        testId="offer-payment-verifying"
        title={t.confirmingYourPayment}
        description={t.usuallyTakesAFewSeconds}
      >
        <p className="text-muted-foreground">{t.pleaseWaitConfirmingPayment}</p>
      </ResultCard>
    )
  }

  const money = (value: string | number) => formatCurrency(Number(value), data.currency, locale)

  if (data.state === 'checking') {
    return (
      <ResultCard
        testId="pay-checking"
        icon="wait"
        title={t.paypalCheckingTitle}
        description={t.bookingStaysReserved}
      >
        <AmountRow label={t.withPaypalLabel} value={money(data.amount)} strong />
        <p>{onSite ? t.paymentCheckingBody : t.paypalCheckingBody}</p>
      </ResultCard>
    )
  }

  const restLabel = onSite
    ? t.stillToPayLabel
    : restDueLabel(
        data.balance_due_date ? formatDayLabel(data.balance_due_date, locale) : null,
        locale,
      )

  if (data.state === 'received') {
    const rest = Number(data.rest_amount)
    const title =
      rest > 0
        ? data.deposit
          ? t.depositReceivedTitle
          : t.paymentReceivedTitle
        : t.paymentComplete
    return (
      <ResultCard
        testId={rest > 0 ? 'pay-deposit-received' : 'offer-paid'}
        icon="ok"
        title={title}
        description={t.yourBookingIsConfirmed}
      >
        <div className="flex flex-col gap-1">
          <AmountRow label={t.paidWithPaypalLabel} value={money(data.amount)} strong />
          {rest > 0 && (
            <AmountRow label={restLabel} value={money(rest)} testId="pay-result-rest" />
          )}
        </div>
        <p>{t.receiptByEmail}</p>
        {onSite && rest > 0 && (
          <Retry
            locale={locale}
            loadWays={loadWays}
            onPay={onPay}
            busy={busy}
            paypalAmount={data.rest_amount}
          />
        )}
      </ResultCard>
    )
  }

  if (data.state === 'declined') {
    return (
      <Declined
        locale={locale}
        loadWays={loadWays}
        onPay={onPay}
        busy={busy}
        paypalAmount={data.new_amount ?? null}
      />
    )
  }

  // Nothing taken.
  const changed = data.reason === 'amount_changed' && data.new_amount != null
  const retry = data.new_amount != null && !NO_RETRY.includes(data.reason ?? '')
  const newRest = changed ? Number(data.rest_amount) - Number(data.new_amount) : 0
  return (
    <ResultCard
      testId={changed ? 'pay-amount-changed' : 'pay-nothing-taken'}
      icon={changed ? 'changed' : 'no'}
      title={changed ? t.newAmountTitle : t.nothingTakenTitle}
      description={changed ? t.newAmountBody : nothingTakenBody(t, data.reason)}
    >
      {changed && (
        <div className="flex flex-col gap-1">
          <AmountRow label={t.amountBeforeLabel} value={money(data.amount)} struck />
          <AmountRow label={t.chargePayNow} value={money(data.new_amount!)} strong />
          {newRest >= 0.005 && <AmountRow label={restLabel} value={money(newRest)} />}
        </div>
      )}
      {retry ? (
        <Retry
          locale={locale}
          loadWays={loadWays}
          onPay={onPay}
          busy={busy}
          paypalAmount={data.new_amount ?? null}
        />
      ) : (
        // Back to the page itself, which says what can be done now.
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            allowUnload()
            window.location.href = `${window.location.origin}${window.location.pathname}`
          }}
        >
          {t.continueLabel}
        </Button>
      )}
    </ResultCard>
  )
}

interface RetryProps<W extends WaysNow> {
  locale: string | undefined
  loadWays: () => Promise<W>
  onPay: (way: PaymentWay, shown: number | null, ways: W) => void
  busy: boolean
  paypalAmount: string | null
  /** PayPal declined: its button says "Try again". */
  declined?: boolean
  onLoaded?: (ways: W) => void
}

/** The ways to pay as they are NOW: asked again, they can have changed. */
function Retry<W extends WaysNow>({
  locale,
  loadWays,
  onPay,
  busy,
  paypalAmount,
  declined = false,
  onLoaded,
}: RetryProps<W>) {
  const t = pickBundle(locale)
  const [ways, setWays] = useState<W | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    void loadWays().then(
      (next) => {
        if (cancelled) return
        setWays(next)
        onLoaded?.(next)
      },
      () => {
        if (!cancelled) setFailed(true)
      },
    )
    return () => {
      cancelled = true
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- asked once when the result screen appears
  }, [])

  if (failed) return <p>{t.somethingWentWrongRetry}</p>
  if (!ways) return <p className="text-muted-foreground">{t.pleaseWait}</p>
  const money = (value: number | string | null) =>
    value == null ? null : formatCurrency(Number(value), ways.currency, locale)
  return (
    <PayWays
      card={ways.card}
      paypal={ways.paypal}
      cardAmount={money(ways.cardAmount)}
      paypalAmount={money(paypalAmount)}
      retryPaypal={declined}
      locale={locale}
      busy={busy}
      onPay={(way) =>
        onPay(
          way,
          way === 'card' ? ways.cardAmount : paypalAmount == null ? null : Number(paypalAmount),
          ways,
        )
      }
    />
  )
}

function Declined<W extends WaysNow>(props: Omit<RetryProps<W>, 'declined' | 'onLoaded'>) {
  const t = pickBundle(props.locale)
  // The sentence names card only once we know card is still offered.
  const [hasCard, setHasCard] = useState(false)
  return (
    <ResultCard
      testId="pay-declined"
      icon="no"
      title={t.paypalDeclinedTitle}
      description={t.notChargedStillReserved}
    >
      <p>{hasCard ? t.paypalDeclinedBody : t.paypalDeclinedBodyNoCard}</p>
      <Retry {...props} declined onLoaded={(ways) => setHasCard(ways.card)} />
    </ResultCard>
  )
}
