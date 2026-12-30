/**
 * The ways to pay of a whole cart, and the products that have none in common.
 *
 * The API decides the ways per estimate (`ways_to_pay`, `payment_conflict`).
 * The cart is priced by one estimate per added product, so the answers are
 * put together here. The submit judges the whole cart again and refuses with
 * the same list (409 no_common_payment_method), so whenever the estimates
 * leave a doubt this says "fits" and lets the server answer.
 */
import type { EstimateResponse } from '@/api/types'
import type { BookingWay, PaymentMethod, ShownWay } from '@/lib/paymentMode'

export interface WaysProduct {
  productId: string
  name: string
  nameLocalized?: Record<string, string> | null
  /** With what it can be paid when it is booked on its own. */
  ways: ShownWay[]
}

export interface CartWays {
  /** What the cart can be paid with now; [] = nothing. */
  ways: ShownWay[]
  /** The products without a common way; null = they fit. */
  conflict: WaysProduct[] | null
}

/** One estimate of the cart: the main product's, or an added product's. */
export interface WaysGroup {
  product: { product_id: string; name: string; name_localized?: Record<string, string> | null }
  estimate: Pick<EstimateResponse, 'ways_to_pay' | 'payment_conflict' | 'line_items'>
  /**
   * False for a line that cannot limit the cart: collected on arrival or free,
   * or an added product without its own choice (it follows the line it hangs on).
   */
  limits: boolean
}

const ORDER: readonly ShownWay[] = ['online', 'card', 'paypal', 'bank_transfer', 'on_site']

/** A product the server names, from the estimate or the 409. */
export function serverWaysProduct(p: {
  product_id: string
  name: string
  name_localized?: Record<string, unknown> | null
  ways: BookingWay[]
}): WaysProduct {
  return {
    productId: p.product_id,
    name: p.name,
    nameLocalized: p.name_localized as Record<string, string> | null | undefined,
    ways: p.ways,
  }
}

/** The operator setting as ways. 'online' may be card, PayPal or both. */
function settingWays(methods: readonly PaymentMethod[]): ShownWay[] {
  return methods.flatMap((m): ShownWay[] => (m === 'online' ? ['card', 'paypal'] : [m]))
}

/**
 * Null when no product in the cart has its own choice: everything is then as
 * the operator setting says. `owed` is false when a voucher leaves nothing to
 * pay; a cart in which nothing costs anything owes nothing either.
 */
export function cartWays(
  groups: readonly WaysGroup[],
  operatorMethods: readonly PaymentMethod[] | null | undefined,
  owed = true,
): CartWays | null {
  const decided = groups.filter(
    (g) => g.estimate.ways_to_pay != null || g.estimate.payment_conflict != null,
  )
  if (decided.length === 0) return null

  // Only money collected with the booking limits it (hotel and performer lines do not).
  const collected = groups.filter(
    (g) => g.limits && g.estimate.line_items.some((li) => li.paid_to === 'operator'),
  )
  const charged = collected.filter((g) =>
    g.estimate.line_items.some((li) => li.paid_to === 'operator' && Number(li.line_total) > 0),
  )
  const judged = (charged.length > 0 ? charged : collected).flatMap((g) => {
    const own = g.estimate.ways_to_pay
    if (own != null) return [{ group: g, ways: own as ShownWay[], fromSetting: false }]
    // Without the setting (an older config) such a product cannot be judged.
    if (!operatorMethods?.length) return []
    return [{ group: g, ways: settingWays(operatorMethods), fromSetting: true }]
  })

  let common = ORDER.filter((way) => judged.every((j) => j.ways.includes(way)))
  if (judged.length === 0) common = []
  const serverConflict = decided.some((g) => g.estimate.payment_conflict != null)
  const noneCommon = judged.length > 1 && common.length === 0 && judged.some((j) => j.ways.length > 0)
  const free = charged.length === 0 && noneCommon && !serverConflict

  if (owed && !free && (serverConflict || noneCommon)) {
    const products = new Map<string, WaysProduct>()
    for (const g of decided) {
      for (const p of g.estimate.payment_conflict?.products ?? []) {
        products.set(p.product_id, serverWaysProduct(p))
      }
    }
    for (const j of judged) {
      const id = j.group.product.product_id
      if (products.has(id) || j.group.estimate.payment_conflict) continue
      products.set(id, {
        productId: id,
        name: j.group.product.name,
        nameLocalized: j.group.product.name_localized,
        ways: j.fromSetting ? [...(operatorMethods ?? [])] : j.ways,
      })
    }
    return { ways: [], conflict: [...products.values()] }
  }
  if ((!owed || free) && common.length === 0) return { ways: ['on_site'], conflict: null }
  if (judged.length === 0) return null
  // The setting does not tell card from PayPal: word them as one.
  if (judged.some((j) => j.fromSetting) && common.includes('card') && common.includes('paypal')) {
    common = ['online', ...common.filter((way) => way !== 'card' && way !== 'paypal')]
  }
  return { ways: common, conflict: null }
}
