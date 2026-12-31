import type { WaysProduct } from '@/lib/cartWays'
import { pickBundle } from '@/lib/strings'

export function separateTitle(products: readonly WaysProduct[], locale?: string): string {
  const t = pickBundle(locale)
  return products.length === 2 ? t.waysSeparateTwoTitle : t.waysSeparateTitle
}
