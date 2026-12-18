import type { BookingDraft } from '../appStepMachine'

/** `?comment=<text>` prefills the customer note on the details step. */
export const COMMENT_PARAM_MAX = 200

/**
 * Plain text only: control characters become spaces, whitespace is
 * collapsed, the result is trimmed and capped. Empty -> null.
 */
export function parseCommentParam(raw: string | null): string | null {
  if (!raw) return null
  // eslint-disable-next-line no-control-regex
  const text = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!text) return null
  return Array.from(text).slice(0, COMMENT_PARAM_MAX).join('').trim()
}

/**
 * Seed for the booking draft: a restored draft always wins (the guest's own
 * text is never overridden); the param only fills a fresh funnel.
 */
export function seedCustomerComment(
  restored: BookingDraft | undefined,
  comment: string | null,
): BookingDraft {
  if (restored) return restored
  return comment ? { customerComment: comment } : {}
}
