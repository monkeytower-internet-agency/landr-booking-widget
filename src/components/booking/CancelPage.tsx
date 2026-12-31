import { useEffect, useState } from 'react'

import {
  cancelBooking,
  getCancelPreview,
  isCancellationDeadlinePassed,
  type CancelBookingResponse,
  type CancelPreview,
  type CancelRefundStatus,
} from '@/api/client'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { setAddressForm } from '@/lib/addressForm'
import { browserLocale } from '@/lib/locale'
import { loadUiCatalog } from '@/lib/strings'
import {
  fmtCancel,
  normalizeCancelLocale,
  pickCancelBundle,
  type CancelBundle,
  type CancelLocale,
} from './cancelStrings'
import { formatCalendarDate } from './dateLabel'

/**
 * Customer self-cancel page (landr-sgnd, token + policy since landr-5aih0.7).
 *
 * Rendered at /cancel/{token}; the link arrives in every booking email. The
 * token is the SIGNED booking token — the bare booking id is no longer
 * accepted by the API.
 *
 * ⚠️ PREFETCHER SAFETY: Outlook Safe Links, Defender and virus scanners GET
 * every URL in an email. The ONE mount-time effect below calls the READ-ONLY
 * cancel-preview; cancelBooking is called from exactly one place, the
 * confirm button's onClick. Do not add an effect that mutates on mount.
 *
 * States:
 *   'loading'    — preview GET in flight
 *   'invalid'    — preview failed (bad/expired token, unknown booking):
 *                  opaque "link no longer valid" copy, no booking details
 *   'ready'      — preview loaded; renders one of
 *                    already cancelled  → the recorded refund outcome
 *                    too late           → refusal + operator contact links
 *                                         (preview.allowed=false, or the
 *                                         POST came back 409)
 *                    allowed            → "Free cancellation until …",
 *                                         refund line, Yes / No
 *   'submitting' — POST in flight; buttons disabled
 *   'success'    — cancelled; refund line from the response
 *   'error'      — POST failed for another reason; "Try again" returns to
 *                  'ready' WITHOUT calling the API
 *
 * Copy follows the booking email's language (preview.locale → de/en/es),
 * see cancelStrings.ts; before the preview arrives (and for a dead link) it
 * follows the browser locale, the widget-wide German UI tier (landr-5aih0.9).
 *
 * The page loads no operator settings, so du / Sie comes with the preview
 * (preview.address_form); before it, and for a dead link, it is informal.
 */

/** Longest the page waits for the legal footer's catalog before showing. */
const CATALOG_WAIT_MS = 1000

type Status = 'loading' | 'invalid' | 'ready' | 'submitting' | 'success' | 'error'

interface Props {
  token: string
}

function formatDeadline(iso: string, timeZone: string, locale: CancelLocale): string {
  const date = new Date(iso)
  try {
    return new Intl.DateTimeFormat(locale, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone,
      timeZoneName: 'short',
    }).format(date)
  } catch {
    // Unknown zone name in this browser's ICU — fall back to the viewer's.
    try {
      return new Intl.DateTimeFormat(locale, {
        dateStyle: 'full',
        timeStyle: 'short',
      }).format(date)
    } catch {
      return iso
    }
  }
}

function formatMoney(amount: string, currency: string, locale: CancelLocale): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(
      Number(amount),
    )
  } catch {
    return `${amount} ${currency}`
  }
}

/** The kept non-refundable deposit as a decimal string, or null. */
function keptDeposit(preview: CancelPreview): string | null {
  const raw = preview.refund.retained_amount
  return raw && Number(raw) > 0 ? raw : null
}

/** What goes back on the guest's credit voucher, or null when nothing does. */
function voucherLine(t: CancelBundle, preview: CancelPreview, locale: CancelLocale): string | null {
  const { voucher_amount, voucher_valid_until, voucher_expired, currency } = preview.refund
  if (!voucher_amount || !(Number(voucher_amount) > 0)) return null
  const date = formatCalendarDate(voucher_valid_until, locale)
  const template = !date
    ? t.refundVoucherNoDate
    : voucher_expired
      ? t.refundVoucherExpired
      : t.refundVoucher
  return fmtCancel(template, {
    amount: formatMoney(voucher_amount, currency, locale),
    date,
    operator: preview.operator.name,
  })
}

function refundLine(t: CancelBundle, preview: CancelPreview, locale: CancelLocale): string {
  const amount = formatMoney(preview.refund.amount, preview.refund.currency, locale)
  if (preview.refund.method === 'stripe_auto') return fmtCancel(t.refundStripe, { amount })
  if (preview.refund.method === 'manual') {
    return fmtCancel(t.refundManual, { amount, operator: preview.operator.name })
  }
  // Everything paid is the kept deposit, or went onto a voucher: those lines
  // say it all. A voucher that paid a part but gets nothing back had its money
  // refunded elsewhere, so "you haven't been charged" would be wrong.
  if (keptDeposit(preview) || voucherLine(t, preview, locale) || preview.refund.voucher_paid) {
    return ''
  }
  return t.refundNone
}

function outcomeLine(
  t: CancelBundle,
  status: CancelRefundStatus | null | undefined,
  operator: string,
): string | null {
  if (status === 'refunded' || status === 'refund_pending') return t.successRefunded
  if (status === 'manual_refund_needed') return fmtCancel(t.successManual, { operator })
  return null
}

function ContactLinks({ t, preview }: { t: CancelBundle; preview: CancelPreview }) {
  const { phone, email } = preview.operator
  if (!phone && !email) return null
  return (
    <div className="flex flex-col gap-1 text-sm" data-testid="cancel-contact">
      {phone ? (
        <a className="underline" href={`tel:${phone.replace(/\s+/g, '')}`}>
          {fmtCancel(t.contactCall, { phone })}
        </a>
      ) : null}
      {email ? (
        <a className="underline" href={`mailto:${email}`}>
          {fmtCancel(t.contactEmail, { email })}
        </a>
      ) : null}
    </div>
  )
}

export function CancelPage({ token }: Props) {
  const [status, setStatus] = useState<Status>('loading')
  const [preview, setPreview] = useState<CancelPreview | null>(null)
  // Set when the POST answers 409: the window closed while the page was open.
  const [closedMeanwhile, setClosedMeanwhile] = useState(false)
  const [kept, setKept] = useState(false)
  const [result, setResult] = useState<CancelBookingResponse | null>(null)

  // Read-only, exactly once per token (see the prefetcher note above).
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const data = await getCancelPreview(token)
        if (cancelled) return
        if (data.address_form) {
          // Before the render that shows the preview. The legal footer reads
          // the main catalog, which also differs by address form.
          setAddressForm(data.address_form)
          await loadUiCatalog(browserLocale(), CATALOG_WAIT_MS)
          if (cancelled) return
        }
        setPreview(data)
        setStatus('ready')
      } catch {
        if (!cancelled) setStatus('invalid')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [token])

  // The booking email's language once the preview is in (the customer just
  // clicked that email); the browser's until then, and for a dead link
  // (landr-5aih0.9 German UI tier).
  const locale = normalizeCancelLocale(preview?.locale ?? browserLocale())
  const t = pickCancelBundle(locale)

  const onYes = async () => {
    setStatus('submitting')
    try {
      const res = await cancelBooking(token)
      setResult(res)
      setStatus('success')
    } catch (err) {
      if (isCancellationDeadlinePassed(err)) {
        setClosedMeanwhile(true)
        setStatus('ready')
        return
      }
      setStatus('error')
    }
  }

  const onNo = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back()
      return
    }
    // Opened straight from an email: nothing to go back to, so confirm that
    // the booking is untouched instead of doing nothing.
    setKept(true)
  }

  if (kept) {
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h1">{t.keptTitle}</CardTitle>
          <CardDescription>{t.keptBody}</CardDescription>
        </CardHeader>
      </Card>
    )
  }

  if (status === 'loading') {
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h1">{t.loadingTitle}</CardTitle>
        </CardHeader>
      </Card>
    )
  }

  if (status === 'invalid' || !preview) {
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h1">{t.invalidTitle}</CardTitle>
          <CardDescription>{t.invalidBody}</CardDescription>
        </CardHeader>
      </Card>
    )
  }

  const reference = fmtCancel(t.bookingRef, { ref: preview.booking_reference })
  const header = (
    <CardDescription>
      {preview.operator.name} · <span className="font-mono">{reference}</span>
    </CardDescription>
  )
  const deadlineText = preview.deadline
    ? formatDeadline(preview.deadline, preview.timezone, locale)
    : null

  if (status === 'success') {
    const outcome = outcomeLine(t, result?.refund_status, preview.operator.name)
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h1">{t.successTitle}</CardTitle>
          {header}
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <p className="text-sm">{t.successBody}</p>
          {outcome ? <p className="text-sm">{outcome}</p> : null}
          {voucherLine(t, preview, locale) ? (
            <p className="text-sm" data-testid="cancel-voucher">
              {voucherLine(t, preview, locale)}
            </p>
          ) : null}
        </CardContent>
      </Card>
    )
  }

  if (status === 'error') {
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h1">{t.errorTitle}</CardTitle>
          {header}
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-sm">
            {fmtCancel(t.errorBody, { operator: preview.operator.name })}
          </p>
          <ContactLinks t={t} preview={preview} />
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => setStatus('ready')}>
              {t.tryAgain}
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  if (preview.already_cancelled) {
    const outcome = outcomeLine(t, preview.refund_status, preview.operator.name)
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h1">{t.alreadyTitle}</CardTitle>
          {header}
        </CardHeader>
        {outcome ? (
          <CardContent>
            <p className="text-sm">{outcome}</p>
          </CardContent>
        ) : null}
      </Card>
    )
  }

  if (!preview.allowed || closedMeanwhile) {
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h1">{t.tooLateTitle}</CardTitle>
          {header}
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-sm" data-testid="cancel-refusal">
            {deadlineText
              ? fmtCancel(t.tooLateBody, {
                  deadline: deadlineText,
                  operator: preview.operator.name,
                })
              : fmtCancel(t.tooLateBodyNoDeadline, { operator: preview.operator.name })}
          </p>
          <ContactLinks t={t} preview={preview} />
        </CardContent>
      </Card>
    )
  }

  // Allowed: 'ready' and 'submitting' share the layout; the buttons disable
  // while the POST is in flight (the API treats a double submit as an
  // idempotent OK, but a busy state is clearer).
  const busy = status === 'submitting'
  const changeHintOperator = preview.operator.name.trim()
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h1">{t.title}</CardTitle>
        {header}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {deadlineText ? (
          <p className="text-sm font-medium" data-testid="cancel-deadline">
            {fmtCancel(t.freeUntil, { deadline: deadlineText })}
          </p>
        ) : null}
        {refundLine(t, preview, locale) ? (
          <p className="text-sm" data-testid="cancel-refund">
            {refundLine(t, preview, locale)}
          </p>
        ) : null}
        {voucherLine(t, preview, locale) ? (
          <p className="text-sm" data-testid="cancel-voucher">
            {voucherLine(t, preview, locale)}
          </p>
        ) : null}
        {keptDeposit(preview) ? (
          <p className="text-sm font-medium" data-testid="cancel-deposit-kept">
            {fmtCancel(t.depositKept, {
              amount: formatMoney(keptDeposit(preview) ?? '0', preview.refund.currency, locale),
            })}
          </p>
        ) : null}
        {preview.policy_text ? (
          <p className="text-muted-foreground whitespace-pre-line text-xs">
            {preview.policy_text}
          </p>
        ) : null}
        <p className="text-muted-foreground text-xs">{t.confirmBody}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              void onYes()
            }}
            disabled={busy}
          >
            {busy ? t.busy : t.yes}
          </Button>
          <Button type="button" variant="outline" onClick={onNo} disabled={busy}>
            {t.no}
          </Button>
        </div>
        <p className="text-sm" data-testid="cancel-change-activity-hint">
          {changeHintOperator
            ? fmtCancel(t.changeActivityHint, { operator: changeHintOperator })
            : t.changeActivityHintNoOperator}
        </p>
        <ContactLinks t={t} preview={preview} />
      </CardContent>
    </Card>
  )
}
