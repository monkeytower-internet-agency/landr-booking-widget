/**
 * landr-yzx6h: the estimate's 422 `product_not_eligible` (the party or dates do not fit the
 * product's rules). The price panel shows the reason instead of a stale price.
 */
import { HttpError } from '@/api/client'
import type { EligibilityReasonParams } from '@/api/types'

export interface EligibilityRefusal {
  reasonKey: string | null
  reasonParams: EligibilityReasonParams | null
}

export function eligibilityRefusal(err: unknown): EligibilityRefusal | null {
  if (!(err instanceof HttpError) || err.status !== 422) return null
  const d = err.detail
  if (!d || typeof d !== 'object' || (d as { error?: unknown }).error !== 'product_not_eligible') return null
  const { reason_key: key, reason_params: params } = d as { reason_key?: unknown; reason_params?: unknown }
  return {
    reasonKey: typeof key === 'string' ? key : null,
    reasonParams: params && typeof params === 'object' ? (params as EligibilityReasonParams) : null,
  }
}

export function isProductNotEligible(err: unknown): boolean {
  return eligibilityRefusal(err) !== null
}
