import { Button } from '@/components/ui/button'
import type { WaysProduct } from '@/lib/cartWays'
import { pickLocalized } from '@/lib/locale'
import { fmt, pickBundle } from '@/lib/strings'
import { waysText } from '@/lib/waysText'
import { separateTitle } from './paymentConflictText'

/**
 * The cart's products have no way to pay in common: which they are, with what
 * each can be paid, and a button to take one out.
 */
export function PaymentConflict({
  products,
  removalOf,
  locale,
}: {
  products: readonly WaysProduct[]
  removalOf: (productId: string) => (() => void) | undefined
  locale: string
}) {
  const t = pickBundle(locale)
  const rows = products.map((p) => ({
    ...p,
    label: pickLocalized(p.name, p.nameLocalized ?? null, locale),
    remove: removalOf(p.productId),
  }))
  const removable = rows.filter((r) => r.remove)
  return (
    <div
      role="alert"
      className="flex flex-col gap-2.5 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-600 dark:bg-amber-950/40 dark:text-amber-100"
      data-testid="review-ways-conflict"
    >
      <p>
        <strong className="block">{separateTitle(products, locale)}</strong>
        {t.waysSeparateIntro}
      </p>
      <ul className="list-disc space-y-0.5 pl-5">
        {rows.map((r) => (
          <li key={r.productId}>
            <strong>{r.label}</strong>: {waysText(r.ways, locale)}
          </li>
        ))}
      </ul>
      <p>{removable.length > 0 ? t.waysSeparateThen : t.waysSeparateAsk}</p>
      {removable.length > 0 ? (
        <div className="flex flex-col gap-2">
          {removable.map((r) => (
            <Button
              key={r.productId}
              type="button"
              variant="outline"
              className="h-auto min-h-10 w-full whitespace-normal text-foreground"
              onClick={r.remove}
              data-testid={`remove-product-${r.productId}`}
            >
              {fmt(t.waysRemoveTemplate, { product: r.label })}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
