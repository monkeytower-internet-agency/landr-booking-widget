/**
 * The hand-written voucher part of the estimate matches the generated API
 * contract. Fails `tsc -b` when the two drift.
 */
import { describe, expect, it } from 'vitest'

import type { components } from '@/types/api.gen'
import type { EstimateResponse, EstimateVoucherCredit, VoucherStatus } from '@/api/types'

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false
type Expect<T extends true> = T

type GenEstimate = components['schemas']['EstimateResponse']

export type _VoucherCreditMatches = Expect<
  Equal<EstimateVoucherCredit, components['schemas']['EstimateVoucherCredit']>
>
export type _VoucherStatusMatches = Expect<
  Equal<NonNullable<GenEstimate['voucher_status']>, VoucherStatus>
>

const genVoucher = {
  voucher_status: 'applied',
  voucher_credit: {
    available: '40.00',
    amount_applied: '40.00',
    remaining_after: '0.00',
    amount_to_pay: '60.00',
    currency: 'EUR',
  },
} as const satisfies Partial<GenEstimate>
export const _estimateMatches: Pick<EstimateResponse, 'voucher_status' | 'voucher_credit'> =
  genVoucher

describe('estimate voucher types contract', () => {
  it('is enforced at compile time (see the type assertions above)', () => {
    expect(_estimateMatches.voucher_credit?.amount_to_pay).toBe('60.00')
  })
})
