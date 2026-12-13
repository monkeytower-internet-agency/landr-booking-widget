/**
 * Pure helpers for PriceSidebar (landr-qez0). Kept in a sibling .ts
 * file so the react-refresh/only-export-components ESLint rule stays
 * happy — see accommodationCalc.ts / dateLabel.ts for the same pattern.
 */
import type {
  EstimateAddonLine,
  EstimateAppliedRule,
  EstimateLineItem,
} from '@/api/types'
import { plural, tr } from '@/lib/strings'
import { browserLocale } from '@/lib/locale'
import type { RoomSelection } from './accommodationCalc'

/**
 * The estimate's add-on lines: one line per booked room type (`line_id`
 * `r-<productId>` when offers hang off it) followed by the offer
 * lines (offerCart.ts toEstimateLines). Rooms and offers are equivalent on
 * the wire -- extra booking_products rows of the same booking.
 *
 * Filters out qty <= 0 (the FastAPI request schema rejects qty < 1, and the
 * route would 400 the entire estimate if even one line had qty=0).
 */
export function buildAddonLines(
  rooms: RoomSelection[],
  offerLines: readonly EstimateAddonLine[] = [],
): EstimateAddonLine[] {
  const lines: EstimateAddonLine[] = []
  const parents = new Set(offerLines.map((l) => l.parent_line_id))
  for (const room of rooms) {
    if (room.quantity > 0) {
      const id = `r-${room.productId}`
      // The id only matters as the parent of that room's offer lines.
      lines.push({
        product_id: room.productId,
        qty: room.quantity,
        ...(parents.has(id) ? { line_id: id } : {}),
      })
    }
  }
  for (const l of offerLines) if (l.qty > 0) lines.push(l)
  return lines
}

/**
 * Format a decimal-string amount (e.g. "180.00") as a currency string
 * (e.g. "€180.00"). The estimate endpoint returns line totals + grand
 * totals as decimal strings to avoid float precision drift; the
 * sidebar converts them for display only. Falls back to "{amount} {ccy}"
 * when Intl.NumberFormat can't handle the currency code (never throws).
 *
 * landr-5aih0.9: `locale` was previously always omitted (`undefined` →
 * Intl.NumberFormat's raw browser/OS locale), bypassing the widget's
 * resolved customer_languages/whitelist locale entirely — a German
 * customer's price breakdown could still render "€1,234.00" (US grouping)
 * instead of "1.234,00 €". Threaded through now; still optional so an
 * un-migrated caller keeps its previous behaviour.
 */
export function formatMoney(amount: string, currency: string, locale?: string): string {
  const n = Number(amount)
  if (!Number.isFinite(n)) return `${amount} ${currency}`
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(n)
  } catch {
    return `${n.toFixed(2)} ${currency}`
  }
}

/**
 * landr-zenj.1: shown instead of a price breakdown whenever the API flags
 * un_priceable=true — an operator price-list misconfiguration (a tier gap,
 * a scheme with no active rules, a deleted-in-use scheme), NOT a real €0
 * price. Shared verbatim between PriceSidebar (pre-emptive block on the
 * estimate) and BookingForm (defensive mapping of the submit endpoint's
 * 422 {"error":"un_priceable"}, for the rare case an estimate goes stale)
 * so the customer sees identical wording whichever path catches it.
 */
export function unPriceableMessage(): string {
  return tr('unPriceableMessage', browserLocale())
}

/**
 * Partition the line items by who the customer pays: the operator at
 * checkout, the hotel at check-in, or the performer (pilot / guide) on the
 * day (landr-hzovu.5). An unknown / missing `paid_to` (older API) counts as
 * operator-paid, as before.
 */
export function splitLineItems(items: EstimateLineItem[]): {
  operator: EstimateLineItem[]
  hotel: EstimateLineItem[]
  performer: EstimateLineItem[]
  /** Offer lines paid on arrival (collection = on_site): never in amount_due. */
  onSite: EstimateLineItem[]
} {
  const operator: EstimateLineItem[] = []
  const hotel: EstimateLineItem[] = []
  const performer: EstimateLineItem[] = []
  const onSite: EstimateLineItem[] = []
  for (const li of items) {
    if (li.collection === 'on_site') onSite.push(li)
    else if (li.paid_to === 'hotel') hotel.push(li)
    else if (li.paid_to === 'performer') performer.push(li)
    else operator.push(li)
  }
  return { operator, hotel, performer, onSite }
}

/** The key lines are folded on (see mergeSameLines); also a stable React key. */
export function lineMergeKey(li: EstimateLineItem): string {
  return [li.product_id, li.label, li.unit_price, li.units, li.price_unit ?? '', li.paid_to].join('|')
}

const addMoney = (a: string, b: string): string =>
  ((Math.round(Number(a) * 100) + Math.round(Number(b) * 100)) / 100).toFixed(2)

/**
 * Fold the lines of one product that read the same (label, unit price, units)
 * into one: a per-guest extra (Breakfast, one estimate line per guest) lists
 * as "Breakfast 2 × 7 nights €168.00", not once per guest. First-seen order;
 * qty and line_total add up, so the section's subtotal still matches.
 */
export function mergeSameLines(items: readonly EstimateLineItem[]): EstimateLineItem[] {
  const out: EstimateLineItem[] = []
  const byKey = new Map<string, number>()
  for (const li of items) {
    const key = lineMergeKey(li)
    const at = byKey.get(key)
    if (at === undefined) {
      byKey.set(key, out.length)
      out.push(li)
      continue
    }
    const prev = out[at]!
    out[at] = {
      ...prev,
      qty: prev.qty + li.qty,
      line_total: addMoney(prev.line_total, li.line_total),
      // An on-site (pay on arrival) line lists collection_amount, so it adds up too.
      ...(prev.collection_amount != null || li.collection_amount != null
        ? { collection_amount: addMoney(prev.collection_amount ?? '0', li.collection_amount ?? '0') }
        : {}),
      participant_ids:
        prev.participant_ids || li.participant_ids
          ? [...(prev.participant_ids ?? []), ...(li.participant_ids ?? [])]
          : prev.participant_ids,
    }
  }
  return out
}

/** One "paid to your {payee}" block: the performer lines sharing a payee label. */
export interface PerformerGroup {
  /** Bare noun ("Tandem pilot"); null on an older API (callers fall back). */
  payeeLabel: string | null
  /** Operator override replacing the standard caveat, when set on any line. */
  paymentNote: string | null
  lines: EstimateLineItem[]
  /** Decimal string, the sum of the lines' totals. */
  total: string
}

/**
 * Group performer lines by payee label (a booking can hold a pilot line and
 * a photographer line; each is paid to someone different, so each gets its
 * own heading + subtotal). First-seen order.
 */
export function groupPerformerLines(lines: EstimateLineItem[]): PerformerGroup[] {
  const groups = new Map<string, PerformerGroup>()
  for (const li of lines) {
    const label = li.payee_label?.trim() || null
    const key = label ?? ''
    let g = groups.get(key)
    if (!g) {
      g = { payeeLabel: label, paymentNote: null, lines: [], total: '0.00' }
      groups.set(key, g)
    }
    g.lines.push(li)
    if (!g.paymentNote && li.payment_note?.trim()) g.paymentNote = li.payment_note.trim()
    g.total = (Number(g.total) + (Number(li.line_total) || 0)).toFixed(2)
  }
  return [...groups.values()]
}

/** rule kinds that the sidebar surfaces as little discount tags. */
const DISCOUNT_RULE_KINDS = new Set([
  'per_total_days_tier',
  'per_streak_tier',
  'voucher_percent',
  'voucher_fixed',
])

/**
 * True when this applied_rules entry should render as a sidebar tag.
 * landr-r2hml: a multi-day tier is a DISCOUNT only when the matched rate is below the
 * base (1-day) rate the API reports in `detail.base_tier`. A flat price list (one tier,
 * or a minimum stay with the same rate) is just the price, not a discount. Without
 * `detail` the old behaviour (tag shown) is kept.
 */
export function isDiscountRule(kind: string, detail?: Record<string, unknown>): boolean {
  if (!DISCOUNT_RULE_KINDS.has(kind)) return false
  if (!detail) return true
  const base = (detail.base_tier as { amount_per_unit?: number } | undefined)?.amount_per_unit
  if (kind === 'per_streak_tier') {
    if (typeof base !== 'number') return true
    const streaks = (detail.streaks as unknown[] | undefined) ?? []
    return streaks.some((s) => Array.isArray(s) && Number(s[1]) < base)
  }
  if (kind === 'per_total_days_tier') {
    // The API omits base_tier when the matched tier IS the base: no saving by construction.
    return typeof base === 'number'
  }
  return true
}

/**
 * Human-readable explanation lines for a discount rule (landr-8s6c).
 * The sidebar already renders a terse tag per discount rule (e.g.
 * "Streak discount"); these lines spell out WHY the price dropped —
 * the consecutive-day count and the per-day rate that was applied —
 * so the customer can see the multi-day rate working for them.
 *
 * Returns one string per "reason" (a streak run, or a single
 * total-days tier). An empty array means the rule carried no
 * explainable detail (e.g. a non-matching tier) and the caller
 * should fall back to the bare tag alone.
 *
 * Deliberately does NOT compute savings ("€75/day instead of
 * €90/day"): a single applied_rules entry only carries the tier that
 * matched, not the higher short-stay baseline, so any "instead of"
 * figure would be fabricated. Surfacing the applied per-day rate +
 * the consecutive-days reason is the honest maximum here. (Returning
 * the base tier would need an estimate-endpoint change — see the
 * landr-8s6c follow-up.)
 */
export function buildDiscountExplanation(
  rule: EstimateAppliedRule,
  currency: string,
  locale?: string,
): string[] {
  switch (rule.kind) {
    case 'per_streak_tier':
      return buildStreakTierExplanation(rule.detail, currency, locale)
    case 'per_total_days_tier':
      return buildTotalDaysTierExplanation(rule.detail, currency, locale)
    default:
      return []
  }
}

/**
 * Format a per-day rate ("€75.00/day"). Reuses formatMoney so the
 * currency symbol + decimals match every other figure in the sidebar,
 * then appends the per-unit suffix the multi-day rates are quoted in.
 */
function formatPerDay(amount: number, currency: string, locale?: string): string {
  return `${formatMoney(amount.toFixed(2), currency, locale)}${tr('perDaySuffix', locale)}`
}

/**
 * Append a "× N participants" suffix when the rule priced per head.
 * per_participant rules (Para42 guided-day) multiply the per-day rate
 * by the participant count, so we name that multiplier explicitly.
 */
function withParticipantSuffix(
  line: string,
  perParticipant: boolean,
  participants: number | null,
  locale?: string,
): string {
  if (!perParticipant || !participants || participants < 1) return line
  const template = plural(
    participants,
    tr('participantSuffixSingular', locale),
    tr('participantSuffixPlural', locale),
  )
  return `${line} ${template.replace('{n}', String(participants))}`
}

/**
 * True for the "saves €15.00/day vs standard rate" line the tier builders
 * below append, so the sidebar can colour savings green like the
 * "− Multi-day savings" row. Matches the locale template around {amount}.
 */
export function isSavingsLine(line: string, locale?: string): boolean {
  const [prefix, suffix] = tr('savesVsStandardRate', locale).split('{amount}')
  return line.startsWith(prefix) && line.endsWith(suffix ?? '')
}

/**
 * per_streak_tier detail = { streaks: [[length, perDay], ...],
 * per_participant, participants, base_tier? }. One line per consecutive
 * run, e.g. "3 consecutive days · €75.00/day". When base_tier is present
 * (landr-qj1g), each run line is followed by its own savings line, e.g.
 * "saves €15.00/day vs standard rate" (omitted for a run at the standard
 * rate). A booking with two separate runs (25–27 + 29–30) yields two run
 * lines, each with its own saving.
 */
function buildStreakTierExplanation(
  detail: Record<string, unknown> | undefined,
  currency: string,
  locale?: string,
): string[] {
  if (!detail) return []
  const streaks = detail.streaks
  if (!Array.isArray(streaks)) return []
  const perParticipant = Boolean(detail.per_participant)
  const participants =
    typeof detail.participants === 'number' ? detail.participants : null
  // landr-qj1g: base_tier is the short-stay (standard) bracket. Each run
  // gets its OWN savings line directly under it when its rate beats the
  // standard rate — a booking with a 3-day and a 6-day run saves different
  // amounts per day, so one trailing line (the old behaviour, which only
  // compared the LAST run) left every earlier run without its saving.
  const baseTier =
    detail.base_tier && typeof detail.base_tier === 'object'
      ? (detail.base_tier as Record<string, unknown>)
      : null
  const basePerDay =
    baseTier && typeof baseTier.amount_per_unit === 'number'
      ? baseTier.amount_per_unit
      : null
  const lines: string[] = []
  for (const entry of streaks) {
    if (!Array.isArray(entry) || entry.length < 2) continue
    const length = Number(entry[0])
    const perDay = Number(entry[1])
    if (!Number.isFinite(length) || !Number.isFinite(perDay)) continue
    const dayWord = length === 1 ? tr('daySingular', locale) : tr('consecutiveDayPlural', locale)
    const base = `${length} ${dayWord} · ${formatPerDay(perDay, currency, locale)}`
    lines.push(withParticipantSuffix(base, perParticipant, participants, locale))
    if (basePerDay !== null) {
      const saving = basePerDay - perDay
      if (Number.isFinite(saving) && saving > 0.005) {
        lines.push(
          tr('savesVsStandardRate', locale).replace(
            '{amount}',
            formatPerDay(saving, currency, locale),
          ),
        )
      }
    }
  }
  return lines
}

/**
 * per_total_days_tier detail = { days, matched?, per_participant,
 * participants, tier: { amount_per_unit, amount_total, ... },
 * base_tier?: { threshold_min, amount_per_unit } }. The per-day rate comes
 * from tier.amount_per_unit; if the tier was priced as a flat total
 * (amount_per_unit null) we derive per-day from amount_total / days so the
 * customer still gets a per-day figure. When base_tier is present (landr-qj1g),
 * appends a savings line: "saves €20.00/day vs standard rate".
 * Returns [] when no tier matched (matched === false / no tier).
 */
function buildTotalDaysTierExplanation(
  detail: Record<string, unknown> | undefined,
  currency: string,
  locale?: string,
): string[] {
  if (!detail) return []
  if (detail.matched === false) return []
  const days = Number(detail.days)
  if (!Number.isFinite(days) || days < 1) return []
  const tier =
    detail.tier && typeof detail.tier === 'object'
      ? (detail.tier as Record<string, unknown>)
      : null
  let perDay: number | null = null
  if (tier) {
    if (typeof tier.amount_per_unit === 'number') {
      perDay = tier.amount_per_unit
    } else if (typeof tier.amount_total === 'number') {
      perDay = tier.amount_total / days
    }
  }
  if (perDay === null || !Number.isFinite(perDay)) return []
  const perParticipant = Boolean(detail.per_participant)
  const participants =
    typeof detail.participants === 'number' ? detail.participants : null
  const dayNoun = days === 1 ? tr('daySingular', locale) : tr('dayPlural', locale)
  const base = `${days} ${dayNoun} · ${formatPerDay(perDay, currency, locale)}`
  const lines = [withParticipantSuffix(base, perParticipant, participants, locale)]
  // landr-qj1g: append a savings line when the API returned a base_tier
  // (the short-stay bracket) that is more expensive than the applied rate.
  const baseTier =
    detail.base_tier && typeof detail.base_tier === 'object'
      ? (detail.base_tier as Record<string, unknown>)
      : null
  if (baseTier && typeof baseTier.amount_per_unit === 'number') {
    const basePerDay = baseTier.amount_per_unit
    const saving = basePerDay - perDay
    if (Number.isFinite(saving) && saving > 0.005) {
      lines.push(
        tr('savesVsStandardRate', locale).replace(
          '{amount}',
          formatPerDay(saving, currency, locale),
        ),
      )
    }
  }
  return lines
}

/**
 * landr-qwamg: "+US$ 5 per person" next to a guide language, or null when the
 * product charges nothing extra for it (also for a malformed entry).
 */
export function guideSurchargeLabel(
  surcharge: { amount_cents: number; unit: 'person' | 'booking' } | undefined,
  currency: string,
  locale?: string,
): string | null {
  if (!surcharge || !Number.isFinite(surcharge.amount_cents) || surcharge.amount_cents <= 0) return null
  const amount = (surcharge.amount_cents / 100).toFixed(2)
  const money = formatMoney(amount, currency, locale)
  const key = surcharge.unit === 'booking' ? 'guideSurchargePerBookingTemplate' : 'guideSurchargePerPersonTemplate'
  return tr(key, locale).replace('{amount}', money)
}
