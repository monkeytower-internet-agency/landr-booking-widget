import { useCallback, useEffect, useState } from 'react'

import {
  getOnSitePaymentPage,
  initiatePayment,
  paymentErrorCode,
  type OnSitePaymentPage,
  type PaymentWay,
} from '@/api/client'
import { Button } from '@/components/ui/button'
import { browserLocale, configureCustomerLocale } from '@/lib/locale'
import { saveAttempt, type CheckoutAttempt } from '@/lib/checkoutAttempt'
import { allowUnload } from '@/lib/stepHistory'
import { pickBundle } from '@/lib/strings'
import { formatCurrency } from './accommodationCalc'
import { ConfirmAmount, type Confirm } from './ConfirmAmount'
import { AmountRow, ResultCard } from './PaymentResult'
import { PayPalReturn, type WaysNow } from './PayPalReturn'
import { OnSitePaymentWait } from './PaymentWait'
import { PayWays } from './PayWays'
import { usePaymentPoll } from './usePaymentPoll'

/**
 * The page behind the on-site QR code (/pay/{token} with an on-site token):
 * only the amount and the ways to pay. It names nobody and nothing booked, and
 * reads nothing but GET /api/public/payments/on-site/{token}.
 */

type Note =
  | 'paymentReceivedTitle'
  | 'paymentReplacedNote'
  | 'paypalUnavailableNote'
  | 'cardUnavailableNote'
  | 'couldNotStartPayment'

/** Start errors after which the page asks again and says what changed. */
const RELOAD_NOTES: Record<string, Note | null> = {
  amount_changed: null,
  not_payable: null,
  no_way_to_pay: null,
  payment_replaced: 'paymentReplacedNote',
  paypal_unavailable: 'paypalUnavailableNote',
  card_unavailable: 'cardUnavailableNote',
}

interface ReturnAddress {
  paid: string | null
  paypalPayment: string | null
  cardSession: string | null
}

function returnAddress(): ReturnAddress {
  const q = new URLSearchParams(window.location.search)
  return {
    paid: q.get('paid'),
    paypalPayment: q.get('paypal_payment'),
    cardSession: q.get('card_session'),
  }
}

const pageBase = () => `${window.location.origin}${window.location.pathname}`

function reload() {
  allowUnload()
  window.location.href = pageBase()
}

function waysOf(page: OnSitePaymentPage): WaysNow {
  const open = page.state === 'open'
  return {
    card: open && !!page.card,
    paypal: open && !!page.paypal,
    cardAmount: page.amount != null ? Number(page.amount) : null,
    currency: page.currency,
    due:
      page.state === 'nothing_due' ? 0 : open && page.amount != null ? Number(page.amount) : null,
    gross: null,
  }
}

export function OnSitePayPage({ token }: { token: string }) {
  // No operator settings on a link page; see OfferPage.
  configureCustomerLocale(null, null)
  const locale = browserLocale()
  const t = pickBundle(locale)
  const [address] = useState(returnAddress)
  const [cancelled, setCancelled] = useState(address.paid === 'cancelled')
  const [starting, setStarting] = useState(false)
  // Bumped to drop the page and ask the server again.
  const [round, setRound] = useState(0)
  const [note, setNote] = useState<Note | null>(null)
  // What a start was refused for, when asking the page again would not show it.
  const [refused, setRefused] = useState<'expired' | 'checking' | null>(null)
  const [refusedAmount, setRefusedAmount] = useState<number | null>(null)
  const [confirm, setConfirm] = useState<(Confirm & { attempt: CheckoutAttempt | null }) | null>(
    null,
  )
  const [fromReturn, setFromReturn] = useState(address.paypalPayment != null)

  const go = (url: string, attempt: CheckoutAttempt | null) => {
    if (attempt) saveAttempt(token, attempt)
    allowUnload()
    window.location.href = url
  }

  const settled = useCallback((received: boolean) => {
    setRefused(null)
    setNote(received ? 'paymentReceivedTitle' : null)
    setRound((n) => n + 1)
  }, [])

  // Nothing can be paid from the PayPal screen: show what the server says.
  const leaveReturn = useCallback(() => setFromReturn(false), [])

  const pay = async (way: PaymentWay, shown: number | null) => {
    setStarting(true)
    setNote(null)
    const base = pageBase()
    try {
      const resp = await initiatePayment({
        booking_token: token,
        way,
        // The API adds paypal_payment / card_session to these.
        return_url: way === 'paypal' ? base : `${base}?paid=1`,
        cancel_url: `${base}?paid=cancelled`,
      })
      const due = resp.balance_due ?? shown
      const attempt: CheckoutAttempt | null =
        due != null
          ? { way, due, gross: null, amount: resp.amount ?? null, restBy: null }
          : null
      if (resp.amount != null && shown != null && Math.abs(resp.amount - shown) >= 0.005) {
        setConfirm({
          way,
          amount: resp.amount,
          rest: Number(resp.rest_amount ?? 0),
          restBy: null,
          currency: resp.currency ?? 'EUR',
          url: resp.checkout_url,
          attempt,
        })
        setFromReturn(false)
        setStarting(false)
        return
      }
      go(resp.checkout_url, attempt)
    } catch (err) {
      console.error('[landr] on-site payment start failed', err)
      const code = paymentErrorCode(err)
      setStarting(false)
      setFromReturn(false)
      if (code === 'link_expired' || code === 'invalid_token') {
        setRefused('expired')
      } else if (code === 'payment_in_progress') {
        setRefusedAmount(shown)
        setRefused('checking')
      } else if (code != null && code in RELOAD_NOTES) {
        setNote(RELOAD_NOTES[code] ?? null)
        setRound((n) => n + 1)
      } else {
        setNote('couldNotStartPayment')
      }
    }
  }

  if (refused === 'expired') return <Expired locale={locale} />
  if (refused === 'checking') {
    return (
      <OnSitePaymentWait
        token={token}
        locale={locale}
        amount={refusedAmount}
        onSettled={settled}
      />
    )
  }

  if (confirm) {
    return (
      <ResultCard testId="onsite-confirm" title={t.paymentPageTitle}>
        <ConfirmAmount
          confirm={confirm}
          locale={locale}
          onContinue={() => go(confirm.url, confirm.attempt)}
        />
      </ResultCard>
    )
  }

  if (fromReturn && address.paypalPayment) {
    return (
      <PayPalReturn
        token={token}
        paymentId={address.paypalPayment}
        locale={locale}
        onSite
        loadWays={async () => waysOf(await getOnSitePaymentPage(token))}
        onPay={(way, shown) => void pay(way, shown)}
        busy={starting}
        onNoWay={leaveReturn}
      />
    )
  }

  if (cancelled) {
    return (
      <ResultCard
        testId="offer-payment-cancelled"
        title={t.paymentCancelledTitle}
        description={t.yourBookingHasNotBeenCharged}
      >
        <Button type="button" onClick={() => setCancelled(false)}>
          {t.tryAgain}
        </Button>
      </ResultCard>
    )
  }

  return (
    <OnSiteState
      key={round}
      token={token}
      cardSession={address.paid === 'cancelled' ? null : address.cardSession}
      locale={locale}
      note={note}
      busy={starting}
      onPay={(way, shown) => void pay(way, shown)}
    />
  )
}

function Expired({ locale }: { locale: string | undefined }) {
  const t = pickBundle(locale)
  return (
    <ResultCard testId="onsite-expired" title={t.onSiteExpiredTitle}>
      <p>{t.onSiteExpiredBody}</p>
    </ResultCard>
  )
}

function OnSiteState({
  token,
  cardSession,
  locale,
  note,
  busy,
  onPay,
}: {
  token: string
  cardSession: string | null
  locale: string | undefined
  note: Note | null
  busy: boolean
  onPay: (way: PaymentWay, shown: number | null) => void
}) {
  const t = pickBundle(locale)
  const { data, error } = usePaymentPoll<OnSitePaymentPage>(
    () => getOnSitePaymentPage(token, cardSession),
    (page) => page.state === 'checking' || page.payment?.state === 'checking',
  )

  const operatorName = data?.operator_name
  useEffect(() => {
    document.title = operatorName ? `${t.paymentPageTitle} ${operatorName}` : t.paymentPageTitle
  }, [t.paymentPageTitle, operatorName])

  if (error != null) {
    const code = paymentErrorCode(error)
    if (code === 'invalid_token' || code === 'link_expired') return <Expired locale={locale} />
    return (
      <ResultCard testId="offer-payment-unknown" title={t.couldNotCheckPaymentStatusTitle}>
        <p>{cardSession ? t.paymentUnknownBody : t.somethingWentWrongRetry}</p>
        <Button type="button" variant="outline" onClick={reload}>
          {t.tryAgain}
        </Button>
      </ResultCard>
    )
  }
  if (!data) {
    return (
      <ResultCard testId="offer-loading" title={t.paymentPageTitle}>
        <p className="text-muted-foreground">{t.pleaseWait}</p>
      </ResultCard>
    )
  }

  const money = (value: string | number) => formatCurrency(Number(value), data.currency, locale)
  const who = `${data.operator_name} · #${data.booking_reference}`
  const open = data.state === 'open' && data.amount != null && (!!data.card || !!data.paypal)
  const ways = open && (
    <PayWays
      card={!!data.card}
      paypal={!!data.paypal}
      cardAmount={money(data.amount!)}
      paypalAmount={money(data.amount!)}
      locale={locale}
      busy={busy}
      onPay={(way) => onPay(way, Number(data.amount))}
    />
  )
  const noteLine = note && (
    <p className="text-sm font-medium" role="alert" data-testid="onsite-note">
      {t[note]}
    </p>
  )

  // The card payment the guest comes back from comes first.
  if (data.payment?.state === 'received') {
    return (
      <ResultCard
        testId="onsite-received"
        icon="ok"
        title={data.state === 'nothing_due' ? t.paymentComplete : t.paymentReceivedTitle}
        description={who}
      >
        <div className="flex flex-col gap-1">
          <AmountRow label={t.paidByCardLabel} value={money(data.payment.amount)} strong />
          {open && <AmountRow label={t.stillToPayLabel} value={money(data.amount!)} />}
        </div>
        <p>{t.receiptByEmail}</p>
        {noteLine}
        {ways}
      </ResultCard>
    )
  }
  if (data.payment?.state === 'checking' || data.state === 'checking') {
    return (
      <ResultCard
        testId="pay-checking"
        icon="wait"
        title={data.state === 'checking' ? t.paypalCheckingTitle : t.paymentCheckingTitle}
        description={who}
      >
        {data.payment && (
          <AmountRow label={t.amountDueLabel} value={money(data.payment.amount)} strong />
        )}
        <p>{t.paymentCheckingBody}</p>
      </ResultCard>
    )
  }
  if (data.state === 'nothing_due') {
    return (
      <ResultCard
        testId="onsite-nothing-due"
        icon="ok"
        title={t.onSiteNothingDueTitle}
        description={who}
      />
    )
  }
  if (data.state === 'expired') return <Expired locale={locale} />
  if (!open) {
    return (
      <ResultCard testId="onsite-ask-guide" title={t.onSiteAskGuideTitle} description={who}>
        <p>{t.onSiteAskGuideBody}</p>
      </ResultCard>
    )
  }
  return (
    <div
      className="flex flex-col gap-4 rounded-xl border bg-surface-card p-4 shadow-elev-2"
      data-testid="onsite-open"
    >
      <div>
        <p className="text-sm text-muted-foreground">{who}</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight tabular-nums">
          {money(data.amount!)}
        </h1>
        <p className="text-sm text-muted-foreground">{t.amountDueLabel}</p>
      </div>
      {data.payment?.state === 'nothing_taken' && (
        <p className="text-sm">{t.yourBookingHasNotBeenCharged}</p>
      )}
      {noteLine}
      {ways}
    </div>
  )
}
