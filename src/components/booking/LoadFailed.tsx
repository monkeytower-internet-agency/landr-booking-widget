import { Button } from '@/components/ui/button'
import { browserLocale } from '@/lib/locale'
import { tr } from '@/lib/strings'

/**
 * A failed load shown to the customer: a translated, announced message plus a
 * Retry button. Raw error text never appears here (see lib/customerError.ts).
 */
export function LoadFailed({
  onRetry,
  message,
  'data-testid': testId = 'load-failed',
}: {
  onRetry: () => void
  message?: string
  'data-testid'?: string
}) {
  const locale = browserLocale()
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2 text-sm text-destructive"
      data-testid={testId}
    >
      <p>{message ?? tr('loadFailedMessage', locale)}</p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        {tr('tryAgain', locale)}
      </Button>
    </div>
  )
}
