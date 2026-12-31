/**
 * What the booking owed when the guest left for a checkout, kept for the
 * return. A deposit never brings the balance to zero, so "did a payment
 * arrive" is read from the server's balance having dropped, with the price
 * unchanged. The web address proves nothing.
 */
import type { PaymentWay } from '@/api/client'

export interface CheckoutAttempt {
  way: PaymentWay
  /** Balance owed when the checkout was started. */
  due: number
  /** Booking total then, null where the page is not told (the QR page). */
  gross: number | null
  /** What the checkout charges, when the API said. */
  amount: number | null
  /** ISO date the rest is due by, null = paid on site. */
  restBy: string | null
}

const key = (token: string, way: PaymentWay) => `landr.checkout.${way}.${token}`

export function saveAttempt(token: string, attempt: CheckoutAttempt): void {
  try {
    window.sessionStorage.setItem(key(token, attempt.way), JSON.stringify(attempt))
  } catch {
    // storage blocked: the return page then only trusts a zero balance
  }
}

export function readAttempt(token: string, way: PaymentWay): CheckoutAttempt | null {
  try {
    const raw = window.sessionStorage.getItem(key(token, way))
    if (!raw) return null
    const parsed = JSON.parse(raw) as CheckoutAttempt
    return typeof parsed?.due === 'number' ? parsed : null
  } catch {
    return null
  }
}

/** True when the balance is lower than at the start and the price is the same. */
export function paidSince(
  attempt: CheckoutAttempt,
  now: { due: number; gross: number | null },
): boolean {
  if (attempt.gross == null || now.gross == null) return false
  return Math.abs(now.gross - attempt.gross) < 0.005 && attempt.due - now.due >= 0.005
}

/** The amount the server shows as arrived for this checkout, else null. */
export function arrivedSince(
  attempt: CheckoutAttempt,
  now: { due: number; gross: number },
): number | null {
  if (!paidSince(attempt, now)) return null
  const drop = attempt.due - now.due
  if (attempt.amount != null && drop < attempt.amount - 0.005) return null
  return attempt.amount ?? drop
}
