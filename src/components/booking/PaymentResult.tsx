import type { ReactNode } from 'react'
import { CircleCheck, Clock, RefreshCw, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { allowUnload } from '@/lib/stepHistory'

/** The card a guest sees after paying: an icon, what happened, the amounts. */

const ICONS = {
  ok: { Icon: CircleCheck, tone: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400' },
  wait: { Icon: Clock, tone: 'bg-muted text-muted-foreground' },
  no: { Icon: X, tone: 'bg-muted text-muted-foreground' },
  changed: { Icon: RefreshCw, tone: 'bg-muted text-muted-foreground' },
} as const

export function ResultCard({
  icon,
  title,
  description,
  testId,
  children,
}: {
  icon?: keyof typeof ICONS
  title: string
  description?: string
  testId: string
  children?: ReactNode
}) {
  const mark = icon ? ICONS[icon] : null
  return (
    <Card data-testid={testId}>
      <CardHeader>
        {mark && (
          <span
            aria-hidden="true"
            className={`mb-1 grid size-9 place-items-center rounded-full ${mark.tone}`}
          >
            <mark.Icon className="size-5" />
          </span>
        )}
        <CardTitle as="h1">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      {children && <CardContent className="flex flex-col gap-3 text-sm">{children}</CardContent>}
    </Card>
  )
}

export function AmountRow({
  label,
  value,
  strong = false,
  struck = false,
  testId,
}: {
  label: string
  value: string
  strong?: boolean
  struck?: boolean
  testId?: string
}) {
  return (
    <p className={`flex justify-between gap-4 ${strong ? 'font-semibold' : ''}`} data-testid={testId}>
      <span>{label}</span>
      <span
        className={`whitespace-nowrap tabular-nums ${struck ? 'text-muted-foreground line-through' : ''}`}
      >
        {value}
      </span>
    </p>
  )
}

/** Back to the page itself (no return address), which says what can be done now. */
export function CleanPageButton({ label, testId }: { label: string; testId?: string }) {
  return (
    <Button
      type="button"
      variant="outline"
      data-testid={testId}
      onClick={() => {
        allowUnload()
        window.location.href = `${window.location.origin}${window.location.pathname}`
      }}
    >
      {label}
    </Button>
  )
}
