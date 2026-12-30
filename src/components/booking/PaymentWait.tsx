import { useEffect, useRef, useState } from 'react'

import {
  capturePayPalPayment,
  getBookingByToken,
  getOnSitePaymentPage,
  type OnSitePaymentPage,
  type PublicBookingOffer,
} from '@/api/client'
import { restDueLabel } from '@/lib/chargePlan'
import { pickBundle } from '@/lib/strings'
import { formatCurrency } from './accommodationCalc'
import { formatDayLabel } from './dateLabel'
import { AmountRow, CleanPageButton, ResultCard } from './PaymentResult'
import { usePaymentPoll } from './usePaymentPoll'

/**
 * A start was refused because a payment is being checked (payment_in_progress):
 * a claimed PayPal payment, or a card page that is paid and not booked yet.
 * The page keeps asking and moves on by itself.
 */

function CheckingCard({ locale }: { locale: string | undefined }) {
  const t = pickBundle(locale)
  return (
    <ResultCard
      testId="pay-checking"
      icon="wait"
      title={t.paymentCheckingTitle}
      description={t.bookingStaysReserved}
    >
      <p>{t.paymentCheckingBody}</p>
      <CleanPageButton label={t.checkAgain} />
    </ResultCard>
  )
}

type Look = { paypalPayment: string } | { offer: PublicBookingOffer }

export interface Owed {
  due: number
  gross: number
}

const owed = (offer: PublicBookingOffer): Owed => ({
  due: offer.totals.balance_due ?? offer.totals.gross_total,
  gross: offer.totals.gross_total,
})

export function BookingPaymentWait({
  token,
  locale,
  from,
  renderPayPal,
  onRepriced,
}: {
  token: string
  locale: string | undefined
  /** What was owed when the start was refused. */
  from: Owed
  /** The screen of the PayPal payment that is being checked. */
  renderPayPal: (paymentId: string) => React.ReactNode
  /** The price changed meanwhile: back to the page with the new figures. */
  onRepriced: (offer: PublicBookingOffer) => void
}) {
  const t = pickBundle(locale)
  const asked = useRef(false)
  const moved = (now: Owed) =>
    now.due < 0.005 ||
    Math.abs(now.due - from.due) >= 0.005 ||
    Math.abs(now.gross - from.gross) >= 0.005

  const { data } = usePaymentPoll<Look>(
    async () => {
      // Once: is it a PayPal payment? Then it has a state of its own to follow
      // (also "declined", which the booking never shows). The API answers
      // "checking" for a claimed payment without touching it.
      if (!asked.current) {
        asked.current = true
        try {
          const answer = await capturePayPalPayment(token)
          if (answer.state === 'checking') return { paypalPayment: answer.payment_id }
        } catch {
          // no PayPal payment: the booking is what changes
        }
      }
      return { offer: await getBookingByToken(token) }
    },
    (look) => 'offer' in look && !moved(owed(look.offer)),
  )

  const offer = data && 'offer' in data ? data.offer : null
  const now = offer ? owed(offer) : null
  const repriced =
    now != null && now.due >= 0.005 && (now.gross !== from.gross || now.due > from.due)
  const told = useRef(false)
  useEffect(() => {
    if (!repriced || told.current) return
    told.current = true
    onRepriced(offer!)
  }, [repriced, offer, onRepriced])

  if (data && 'paypalPayment' in data) return renderPayPal(data.paypalPayment)
  if (!offer || !now || !moved(now) || repriced) return <CheckingCard locale={locale} />

  if (now.due < 0.005) {
    return (
      <ResultCard
        testId="offer-paid"
        icon="ok"
        title={t.paymentComplete}
        description={t.yourBookingIsConfirmed}
      >
        <p>{t.receiptByEmail}</p>
      </ResultCard>
    )
  }
  return (
    <ResultCard
      testId="pay-deposit-received"
      icon="ok"
      title={t.paymentReceivedTitle}
      description={t.yourBookingIsConfirmed}
    >
      <AmountRow
        label={restDueLabel(
          offer.balance_due_date ? formatDayLabel(offer.balance_due_date, locale) : null,
          locale,
        )}
        value={formatCurrency(now.due, offer.totals.currency, locale)}
        testId="pay-result-rest"
      />
      <p>{t.receiptByEmail}</p>
      <CleanPageButton label={t.continueLabel} />
    </ResultCard>
  )
}

export function OnSitePaymentWait({
  token,
  locale,
  amount,
  onSettled,
}: {
  token: string
  locale: string | undefined
  /** The amount on the button that was refused. */
  amount: number | null
  /** Show what the server says now; `received` = less is owed than before. */
  onSettled: (received: boolean) => void
}) {
  const sawChecking = useRef(false)
  const before = useRef(amount)
  const settled = (page: OnSitePaymentPage) => {
    if (page.state === 'checking') {
      sawChecking.current = true
      return false
    }
    if (page.state !== 'open') return true
    // Still "open" right after the refusal: the card money is not booked yet.
    before.current ??= Number(page.amount)
    return sawChecking.current || Math.abs(Number(page.amount) - before.current) >= 0.005
  }
  const [result, setResult] = useState<{ received: boolean } | null>(null)
  const { error } = usePaymentPoll<OnSitePaymentPage>(
    () => getOnSitePaymentPage(token),
    (page) => {
      if (!settled(page)) return true
      setResult({
        received:
          page.state === 'open' && before.current != null && Number(page.amount) < before.current,
      })
      return false
    },
  )

  const failed = error != null
  useEffect(() => {
    if (result) onSettled(result.received)
    else if (failed) onSettled(false)
  }, [result, failed, onSettled])

  return <CheckingCard locale={locale} />
}
