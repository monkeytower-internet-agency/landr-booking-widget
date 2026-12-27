/**
 * The operator's payment terms as the guest sees them BEFORE booking:
 * "30% deposit today (non-refundable), the rest by <date>."
 *
 * The due date mirrors the API rule: first booked day minus N days, never
 * before today (a booking made later is due in full at once). Every field
 * is optional on the wire; with the defaults (refundable, no due date) or an
 * older API nothing is returned and the summary looks as before.
 */
import { formatDayLabel } from '@/components/booking/dateLabel'
import { showChargeSplit } from '@/lib/chargePlan'
import { fmt, pickBundle } from '@/lib/strings'
import type { PaymentMethod } from '@/lib/paymentMode'

export interface CheckoutPaymentTerms {
  payment_methods?: readonly PaymentMethod[] | null
  deposit_percent?: number | null
  deposit_refundable?: boolean | null
  balance_due_days_before_arrival?: number | null
  /** Smart deposit (landr-5h28p): a minimum deposit and/or a round step. */
  deposit_min_amount?: number | string | null
  deposit_round_step?: number | null
}

/** Local-clock today as YYYY-MM-DD (never toISOString: that is UTC). */
export function localTodayIso(now: Date = new Date()): string {
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${m}-${d}`
}

function minusDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - days)
  return d.toISOString().slice(0, 10)
}

export function checkoutPaymentTermsNote(
  terms: CheckoutPaymentTerms | null | undefined,
  selectedDays: readonly string[],
  locale?: string,
  today: string = localTodayIso(),
  omitPercent = false,
): string | null {
  if (!terms) return null
  const methods = terms.payment_methods ?? []
  const upfront = methods.includes('online') || methods.includes('bank_transfer')
  const percent = terms.deposit_percent
  if (!upfront || percent == null) return null
  const t = pickBundle(locale)
  const nonRefundable = terms.deposit_refundable === false
  // landr-5h28p.3: the pay-now / rest block states the amounts, so the percent sentence
  // (which no longer matches after rounding or a minimum) is left out.
  if (omitPercent) return nonRefundable ? t.depositNonRefundable : null
  const days = terms.balance_due_days_before_arrival
  const first = [...selectedDays].filter(Boolean).sort()[0]
  if (days != null && first) {
    const due = minusDays(first, days)
    if (due > today) {
      return fmt(nonRefundable ? t.depositTodayNonRefundableRestBy : t.depositTodayRestBy, {
        percent,
        date: formatDayLabel(due, locale),
      })
    }
    // Due at once: the whole amount is asked for now.
    return nonRefundable ? fmt(t.depositPercentNonRefundable, { percent }) : null
  }
  return nonRefundable ? fmt(t.depositTodayNonRefundable, { percent }) : null
}

/**
 * What is left of the operator's deposit once a credit voucher paid its part:
 * 'none' (the whole rest is asked now), 'exact' (the plain percentage is still
 * the deposit) or 'adjusted' (a deposit remains, moved by the minimum or the
 * round step, so no percentage describes it).
 */
export type VoucherDeposit = 'none' | 'exact' | 'adjusted'

/**
 * The deposit of a cart with added products, which no estimate returns a plan
 * for. Same rules and order as the API: percentage of the full total, at least
 * the minimum, the rest rounded down to the step; no deposit when it is not
 * less than what is still to pay.
 */
export function cartVoucherDeposit(
  terms: CheckoutPaymentTerms | null | undefined,
  total: string,
  toPay: string,
): VoucherDeposit {
  const percent = terms?.deposit_percent
  if (percent == null) return 'none'
  const toPayCents = Math.round(Number(toPay) * 100)
  const plain = Math.round((Math.round(Number(total) * 100) * percent) / 100)
  const minimum = Math.round(Number(terms?.deposit_min_amount ?? 0) * 100)
  const deposit = Math.max(plain, minimum)
  if (!(deposit > 0 && deposit < toPayCents)) return 'none'
  const step = (terms?.deposit_round_step ?? 0) * 100
  let rounded = deposit
  if (step > 0) {
    const rest = Math.floor((toPayCents - deposit) / step) * step
    if (rest <= 0) return 'none'
    rounded = toPayCents - rest
  }
  return minimum > plain || rounded !== deposit ? 'adjusted' : 'exact'
}

/**
 * The payment terms sentence while a credit voucher pays part of the total: the
 * percentage and the due date only when a deposit really remains. The refund
 * rule is stated either way.
 */
export function voucherPaymentTermsNote(
  terms: CheckoutPaymentTerms | null | undefined,
  selectedDays: readonly string[],
  deposit: VoucherDeposit,
  hasPlanLines: boolean,
  locale?: string,
  today: string = localTodayIso(),
): string | null {
  const methods = terms?.payment_methods ?? []
  const upfront = methods.includes('online') || methods.includes('bank_transfer')
  if (!terms || !upfront || terms.deposit_percent == null) return null
  if (deposit === 'none' || hasPlanLines) {
    return checkoutPaymentTermsNote(terms, selectedDays, locale, today, true)
  }
  const t = pickBundle(locale)
  if (deposit === 'exact') {
    const note = checkoutPaymentTermsNote(terms, selectedDays, locale, today)
    // Refundable and no due date: the pay-now / rest lines would have said it,
    // so it is said in words.
    if (note || !showChargeSplit(terms)) return note
    return fmt(t.depositTodayRestOnSite, { percent: terms.deposit_percent })
  }
  const { restByDate } = restCollection(terms, selectedDays, locale, today)
  const sentence = restByDate
    ? fmt(t.depositPartRestBy, { date: restByDate })
    : t.depositPartRestOnSite
  return terms.deposit_refundable === false ? `${sentence} ${t.depositNonRefundable}` : sentence
}

/**
 * Where the rest of a deposit is collected, for the "Rest by <date>" / "Pay on
 * site" label: the formatted due date when the operator collects the rest
 * before arrival, null when it is paid on site. `atOnce` is true when that due
 * date is today or past (a late booking): the whole amount is asked now, so
 * there is no deposit split to show.
 */
export function restCollection(
  terms: CheckoutPaymentTerms | null | undefined,
  selectedDays: readonly string[],
  locale?: string,
  today: string = localTodayIso(),
): { restByDate: string | null; atOnce: boolean } {
  const days = terms?.balance_due_days_before_arrival
  const first = [...selectedDays].filter(Boolean).sort()[0]
  if (days == null || !first) return { restByDate: null, atOnce: false }
  const due = minusDays(first, days)
  if (due > today) return { restByDate: formatDayLabel(due, locale), atOnce: false }
  return { restByDate: null, atOnce: true }
}
