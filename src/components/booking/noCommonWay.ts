import { HttpError } from '@/api/client'
import { serverWaysProduct, type WaysProduct } from '@/lib/cartWays'
import type { components } from '@/types/api.gen'

/**
 * The products of a submit refused with 409 `no_common_payment_method`; null
 * for every other failure.
 */
export function noCommonWayProducts(err: unknown): WaysProduct[] | null {
  if (!(err instanceof HttpError) || err.status !== 409) return null
  const detail = err.detail as {
    error?: unknown
    products?: components['schemas']['ProductWaysOut'][]
  } | null
  if (detail?.error !== 'no_common_payment_method' || !Array.isArray(detail.products)) return null
  return detail.products.map(serverWaysProduct)
}
