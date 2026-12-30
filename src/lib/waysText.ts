import type { ShownWay } from '@/lib/paymentMode'
import { fmt, pickBundle } from '@/lib/strings'

/** "card, PayPal or on site" in the guest's language. */
export function waysText(ways: readonly ShownWay[], locale?: string): string {
  const t = pickBundle(locale)
  const word: Record<ShownWay, string> = {
    online: t.wayOnline,
    card: t.wayCard,
    paypal: t.wayPaypal,
    bank_transfer: t.wayBankTransfer,
    on_site: t.wayOnSite,
  }
  const words = ways.map((way) => word[way])
  const last = words.pop() ?? t.wayAskOrganiser
  return words.length > 0 ? fmt(t.waysOrTemplate, { first: words.join(', '), last }) : last
}

/** "Ways to pay: …", or whom to ask when none works right now. */
export function waysToPayLine(
  ways: readonly ShownWay[],
  locale?: string,
  operatorName?: string | null,
): string {
  const t = pickBundle(locale)
  if (ways.length > 0) return fmt(t.waysToPayTemplate, { ways: waysText(ways, locale) })
  const operator = operatorName?.trim()
  return operator ? fmt(t.waysContactTemplate, { operator }) : t.waysContactOrganiser
}
