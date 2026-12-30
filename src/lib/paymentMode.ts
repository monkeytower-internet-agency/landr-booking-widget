/**
 * Whether guests pay the operator directly instead of online.
 *
 * Derived from the operator's accepted payment methods in the public
 * config, never from a plan or tier name. A missing or empty list (an older
 * API, or no config yet) is "unknown" and returns false, so nothing changes
 * for operators the widget has no information about.
 */
import type { components } from '@/types/api.gen'

export type PaymentMethod = 'online' | 'bank_transfer' | 'on_site'

/** A way to pay one booking. The API answers with these once products decide. */
export type BookingWay = components['schemas']['ProductWaysOut']['ways'][number]

/** A way as it is worded; 'online' = card and/or PayPal, not told apart. */
export type ShownWay = BookingWay | 'online'

/** Ways in the words of the operator setting (card and PayPal are 'online'). */
export function waysAsMethods(ways: readonly ShownWay[]): PaymentMethod[] {
  const found = new Set<PaymentMethod>(
    ways.map((way) => (way === 'card' || way === 'paypal' ? 'online' : way)),
  )
  return (['online', 'bank_transfer', 'on_site'] as const).filter((m) => found.has(m))
}

/**
 * The operator's payment terms as they apply to one booking: its own ways in
 * place of the operator's. Without ways (null) the terms stay as they are.
 */
export function bookingTerms<T extends { payment_methods?: readonly PaymentMethod[] | null }>(
  terms: T,
  ways: readonly ShownWay[] | null | undefined,
): T {
  return ways ? { ...terms, payment_methods: waysAsMethods(ways) } : terms
}

export function paysDirectly(methods: readonly PaymentMethod[] | null | undefined): boolean {
  return Array.isArray(methods) && methods.length > 0 && !methods.includes('online')
}
