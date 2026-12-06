// Customer-facing failure handling. Raw error text (HTTP status, JSON body,
// host name, browser strings such as "Failed to fetch") is diagnostic detail:
// it goes to the console, never into the UI. Customers see a translated
// message from the strings bundle instead.
import { HttpError } from '@/api/client'

/** Console-only record of a failure whose raw text must not reach the UI. */
export function logCustomerError(scope: string, err: unknown): void {
  console.error(`[booking-widget] ${scope}:`, err)
}

/** A definite error response worth an immediate retry (server-side or throttled). */
export function isRetryableStatus(err: unknown): boolean {
  return (
    err instanceof HttpError &&
    (err.status >= 500 || err.status === 408 || err.status === 429)
  )
}
