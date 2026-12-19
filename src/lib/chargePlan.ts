/**
 * The guest-facing split of a deposit (Smart deposit): what is paid now and
 * what is left, plus one short reason when the minimum or the round-rest rule
 * moved the amount. The amounts always come from the API (`charge_plan` on the
 * estimate, the submit response and the /pay response); nothing here computes
 * money.
 *
 * The label of the second amount follows how the rest is collected: a balance
 * due date means "Rest by <date>", otherwise "Pay on site".
 */
import { formatCurrency } from '@/components/booking/accommodationCalc'
import type { ChargePlan } from '@/api/types'
import { fmt, pickBundle } from '@/lib/strings'

export type { ChargePlan }

export interface ChargePlanLines {
  nowLabel: string
  nowAmount: string
  restLabel: string
  restAmount: string
  /** One short line, only when a rule changed the amount. */
  reason: string | null
}

/** "Rest by <date>" when the rest is collected before arrival, else "Pay on site". */
export function restDueLabel(restByDate: string | null | undefined, locale?: string): string {
  const t = pickBundle(locale)
  return restByDate ? fmt(t.chargeRestBy, { date: restByDate }) : t.chargePayOnSite
}

/** Smart deposit is in use when the operator has a minimum or a round step. */
export function smartDepositOn(
  terms: { deposit_min_amount?: number | string | null; deposit_round_step?: number | null } | null | undefined,
): boolean {
  if (!terms) return false
  return terms.deposit_min_amount != null || terms.deposit_round_step != null
}

/**
 * The deposit split (pay now / rest) shows when the operator has Smart deposit
 * rules, or takes a plain percent deposit online (landr-kcly2). A bank-transfer-only
 * operator keeps the bank-transfer wording: "pay now" is card language.
 */
export function showChargeSplit(
  terms:
    | {
        payment_methods?: readonly string[] | null
        deposit_percent?: number | null
        deposit_min_amount?: number | string | null
        deposit_round_step?: number | null
      }
    | null
    | undefined,
): boolean {
  if (!terms) return false
  if (smartDepositOn(terms)) return true
  const pct = terms.deposit_percent
  return !!terms.payment_methods?.includes('online') && pct != null && pct > 0 && pct < 100
}

export interface ChargePlanOptions {
  /** True when the operator has the Smart deposit rules (see smartDepositOn). */
  smartOn: boolean
  /** Formatted date the rest is collected by, or null when it is paid on site. */
  restByDate?: string | null
  locale?: string
}

/**
 * Lines for a deposit plan, or null when the guest sees today's wording: no
 * plan, no deposit, or no Smart deposit rule involved.
 */
export function chargePlanLines(
  plan: ChargePlan | null | undefined,
  opts: ChargePlanOptions,
): ChargePlanLines | null {
  if (!plan || !plan.is_deposit) return null
  const adjusted = plan.adjusted ?? 'none'
  if (!opts.smartOn && adjusted === 'none') return null
  const now = Number(plan.amount_now)
  const rest = Number(plan.rest_amount)
  if (!Number.isFinite(now) || !Number.isFinite(rest)) return null
  const t = pickBundle(opts.locale)
  const money = (n: number) => formatCurrency(n, plan.currency, opts.locale)
  const beforeArrival = !!opts.restByDate
  let reason: string | null = null
  if (adjusted === 'rounding' || adjusted === 'both') {
    reason = beforeArrival ? t.chargeRoundedRemaining : t.chargeRoundedOnSite
  } else if (adjusted === 'minimum') {
    reason = fmt(t.chargeMinimumDeposit, { amount: money(now) })
  }
  return {
    nowLabel: t.chargePayNow,
    nowAmount: money(now),
    restLabel: restDueLabel(opts.restByDate, opts.locale),
    restAmount: money(rest),
    reason,
  }
}
