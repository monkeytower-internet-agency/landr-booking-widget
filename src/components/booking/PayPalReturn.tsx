import { useEffect, useState } from 'react'

import { capturePayPalPayment, type CapturePaymentResponse, type PaymentWay } from '@/api/client'
import { restDueLabel } from '@/lib/chargePlan'
import { paidSince, readAttempt } from '@/lib/checkoutAttempt'
import { pickBundle, type Bundle } from '@/lib/strings'
import { formatCurrency } from './accommodationCalc'
import { formatDayLabel } from './dateLabel'
import { AmountRow, CleanPageButton, ResultCard } from './PaymentResult'
import { PayWays } from './PayWays'
import { usePaymentPoll } from './usePaymentPoll'

/**
 * The guest is back from PayPal. The page asks the server to take the money
 * and shows the state of that one payment; "paid" is only ever the server's
 * word, never the web address's.
 */

/** The booking as it is now: what can be paid, and what is still owed. */
export interface WaysNow {
  card: boolean
  paypal: boolean
  /** What a card payment would charge. */
  cardAmount: number | null
  currency: string
  /** Balance still owed; null when the server does not say. */
  due: number | null
  /** Booking total; null where the page is not told (the QR page). */
  gross: number | null
}

export interface PayPalReturnProps<W extends WaysNow> {
  token: string
  paymentId: string
  locale: string | undefined
  /** The page behind the QR code: what is left is paid here, not later. */
  onSite?: boolean
  loadWays: () => Promise<W>
  /** `shown` is the amount on the button that was clicked. */
  onPay: (way: PaymentWay, shown: number | null, ways: W) => void
  busy: boolean
  /**
   * Nothing can be paid from here any more: the page shows what the server
   * reports instead. Without it a "Continue" button leads there.
   */
  onNoWay?: () => void
}

/** Reasons after which paying again from this screen makes no sense. */
const NO_RETRY = ['booking_not_live', 'hotel_step_pending', 'hotel_declined', 'offer_not_accepted']

function nothingTakenBody(t: Bundle, reason: string | null | undefined): string {
  switch (reason) {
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

/** "Pay on site" / "Rest by <date>", and on the QR page "Still to pay". */
function restLabel(
  locale: string | undefined,
  onSite: boolean,
  restBy: string | null | undefined,
): string {
  if (onSite) return pickBundle(locale).stillToPayLabel
  return restDueLabel(restBy ? formatDayLabel(restBy, locale) : null, locale)
}

export function PayPalReturn<W extends WaysNow>(props: PayPalReturnProps<W>) {
  const { token, paymentId, locale, onSite = false } = props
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
  if (!data) return <Confirming locale={locale} />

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
            <AmountRow
              label={restLabel(locale, onSite, data.balance_due_date)}
              value={money(rest)}
              testId="pay-result-rest"
            />
          )}
        </div>
        <p>{t.receiptByEmail}</p>
        {onSite && rest > 0 && <Retry {...props} paypalAmount={data.rest_amount} optional />}
      </ResultCard>
    )
  }

  if (data.state === 'declined') {
    return <Declined {...props} paypalAmount={data.new_amount ?? null} />
  }

  // Nothing taken.
  if (data.reason === 'paid_by_card') return <PaidByCard {...props} answer={data} />
  if (data.reason === 'amount_changed') return <AmountChanged {...props} answer={data} />
  const retry = data.new_amount != null && !NO_RETRY.includes(data.reason ?? '')
  return (
    <ResultCard
      testId="pay-nothing-taken"
      icon="no"
      title={t.nothingTakenTitle}
      description={nothingTakenBody(t, data.reason)}
    >
      {retry ? (
        <Retry {...props} paypalAmount={data.new_amount ?? null} />
      ) : (
        <CleanPageButton label={t.continueLabel} />
      )}
    </ResultCard>
  )
}

function Confirming({ locale }: { locale: string | undefined }) {
  const t = pickBundle(locale)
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

/**
 * The card paid this booking while the guest was at PayPal. Never an offer to
 * pay again: the booking is read until the card payment shows in it.
 */
function PaidByCard<W extends WaysNow>({
  token,
  locale,
  onSite = false,
  loadWays,
  answer,
}: PayPalReturnProps<W> & { answer: CapturePaymentResponse }) {
  const t = pickBundle(locale)
  const [attempt] = useState(() => readAttempt(token, 'paypal'))
  const before = attempt?.due ?? Number(answer.rest_amount)
  const booked = (now: WaysNow) =>
    now.due != null && (now.due < 0.005 || now.due < before - 0.005)
  const { data } = usePaymentPoll<W>(loadWays, (now) => !booked(now))
  const due = data && booked(data) ? data.due! : null

  return (
    <ResultCard
      testId="pay-nothing-taken"
      icon="no"
      title={t.nothingTakenTitle}
      description={t.paypalPaidByCardBody}
    >
      {due != null &&
        (due < 0.005 ? (
          <p>{t.onSiteNothingDueTitle}</p>
        ) : (
          <AmountRow
            label={restLabel(locale, onSite, answer.balance_due_date ?? attempt?.restBy)}
            value={formatCurrency(due, answer.currency, locale)}
            testId="pay-result-rest"
          />
        ))}
      <CleanPageButton label={t.continueLabel} />
    </ResultCard>
  )
}

/**
 * The balance moved while the guest was at PayPal. That is a new price, or a
 * payment that arrived another way (a second tab): the booking says which.
 */
function AmountChanged<W extends WaysNow>(
  props: PayPalReturnProps<W> & { answer: CapturePaymentResponse },
) {
  const { token, locale, onSite = false, loadWays, onNoWay, answer } = props
  const t = pickBundle(locale)
  const [attempt] = useState(() => readAttempt(token, 'paypal'))
  const { data, error } = usePaymentPoll<W>(loadWays, () => false)

  const failed = error != null
  useEffect(() => {
    if (failed) onNoWay?.()
  }, [failed, onNoWay])

  if (!data && !failed) return <Confirming locale={locale} />
  // Without the booking nobody can tell which of the two it was.
  if (!data) {
    return (
      <ResultCard testId="offer-payment-unknown" title={t.couldNotCheckPaymentStatusTitle}>
        <p>{t.paymentUnknownBody}</p>
        <CleanPageButton label={t.continueLabel} />
      </ResultCard>
    )
  }

  const money = (value: string | number) =>
    formatCurrency(Number(value), answer.currency, locale)
  const due = data.due
  const alreadyPaid =
    due != null &&
    (due < 0.005 || (attempt != null && paidSince(attempt, { due, gross: data.gross })))

  if (alreadyPaid) {
    return (
      <ResultCard
        testId="pay-already-received"
        icon="ok"
        title={t.paymentAlreadyReceivedTitle}
        description={t.paypalAlreadyReceivedBody}
      >
        {due < 0.005 ? (
          <p>{t.onSiteNothingDueTitle}</p>
        ) : (
          <AmountRow
            label={restLabel(locale, onSite, answer.balance_due_date ?? attempt?.restBy)}
            value={money(due)}
            testId="pay-result-rest"
          />
        )}
        <CleanPageButton label={t.continueLabel} />
      </ResultCard>
    )
  }

  if (answer.new_amount == null) {
    return (
      <ResultCard
        testId="pay-nothing-taken"
        icon="no"
        title={t.nothingTakenTitle}
        description={t.yourBookingHasNotBeenCharged}
      >
        <CleanPageButton label={t.continueLabel} />
      </ResultCard>
    )
  }

  const newRest = Number(answer.rest_amount) - Number(answer.new_amount)
  return (
    <ResultCard
      testId="pay-amount-changed"
      icon="changed"
      title={t.newAmountTitle}
      description={t.newAmountBody}
    >
      <div className="flex flex-col gap-1">
        <AmountRow label={t.amountBeforeLabel} value={money(answer.amount)} struck />
        <AmountRow label={t.chargePayNow} value={money(answer.new_amount)} strong />
        {newRest >= 0.005 && (
          <AmountRow
            label={restLabel(locale, onSite, answer.balance_due_date)}
            value={money(newRest)}
          />
        )}
      </div>
      <Retry {...props} paypalAmount={answer.new_amount} />
    </ResultCard>
  )
}

interface RetryProps<W extends WaysNow> extends PayPalReturnProps<W> {
  paypalAmount: string | null
  /** PayPal declined: its button says "Try again". */
  declined?: boolean
  /** The screen stands without the buttons (a payment was received). */
  optional?: boolean
  onLoaded?: (ways: W) => void
}

/** The ways to pay as they are NOW: asked again, they can have changed. */
function Retry<W extends WaysNow>({
  locale,
  loadWays,
  onPay,
  onNoWay,
  busy,
  paypalAmount,
  declined = false,
  optional = false,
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
        if (!next.card && !next.paypal && !optional) onNoWay?.()
      },
      () => {
        if (cancelled) return
        setFailed(true)
        if (!optional) onNoWay?.()
      },
    )
    return () => {
      cancelled = true
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- asked once when the result screen appears
  }, [])

  if (!ways && !failed) return <p className="text-muted-foreground">{t.pleaseWait}</p>
  if (!ways || (!ways.card && !ways.paypal)) {
    if (optional) return null
    return (
      <>
        {failed && <p>{t.somethingWentWrongRetry}</p>}
        <CleanPageButton label={t.continueLabel} />
      </>
    )
  }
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

function Declined<W extends WaysNow>(
  props: PayPalReturnProps<W> & { paypalAmount: string | null },
) {
  const t = pickBundle(props.locale)
  // The sentence names only what is still offered.
  const [ways, setWays] = useState<W | null>(null)
  return (
    <ResultCard
      testId="pay-declined"
      icon="no"
      title={t.paypalDeclinedTitle}
      description={t.notChargedStillReserved}
    >
      {ways?.paypal && <p>{ways.card ? t.paypalDeclinedBody : t.paypalDeclinedBodyNoCard}</p>}
      <Retry {...props} declined onLoaded={setWays} />
    </ResultCard>
  )
}
