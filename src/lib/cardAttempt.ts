/**
 * What the booking owed when the guest left for the card page, kept for the
 * return. A deposit never brings the balance to zero, so "did this payment
 * arrive" is read from the server's balance having dropped by the amount, with
 * the price unchanged. The web address proves nothing.
 */

export interface CardAttempt {
  /** Balance owed when the checkout was started. */
  due: number
  /** Booking total then; a changed price makes the balance say nothing. */
  gross: number
  /** What the checkout charges, when the API said. */
  amount: number | null
  /** ISO date the rest is due by, null = paid on site. */
  restBy: string | null
}

const key = (token: string) => `landr.cardAttempt.${token}`

export function saveCardAttempt(token: string, attempt: CardAttempt): void {
  try {
    window.sessionStorage.setItem(key(token), JSON.stringify(attempt))
  } catch {
    // storage blocked: the return page then waits for a zero balance
  }
}

export function readCardAttempt(token: string): CardAttempt | null {
  try {
    const raw = window.sessionStorage.getItem(key(token))
    if (!raw) return null
    const parsed = JSON.parse(raw) as CardAttempt
    return typeof parsed?.due === 'number' && typeof parsed.gross === 'number' ? parsed : null
  } catch {
    return null
  }
}

/** The amount the server shows as arrived since `attempt`, else null. */
export function arrivedSince(
  attempt: CardAttempt,
  now: { due: number; gross: number },
): number | null {
  if (Math.abs(now.gross - attempt.gross) >= 0.005) return null
  const drop = attempt.due - now.due
  if (drop < 0.005) return null
  if (attempt.amount != null && drop < attempt.amount - 0.005) return null
  return attempt.amount ?? drop
}
