/**
 * An on-site payment link (the QR code a guide shows) has its own token:
 * four dot-separated parts with `os` as the third. It can only read the open
 * amount and pay, so the page must never call the booking routes with it.
 */
export function isOnSiteToken(token: string): boolean {
  const parts = token.split('.')
  return parts.length === 4 && parts[2] === 'os'
}
