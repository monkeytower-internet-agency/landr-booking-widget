// landr-urexy — the waiting list is switched on per product: the link shows for
// a fixed-date product only when the operator settings list its id.
export function waitlistEmailFor(
  settings: { waitlist_email?: string | null; waitlist_product_ids?: string[] },
  productId: string,
): string | null {
  return settings.waitlist_product_ids?.includes(productId) ? (settings.waitlist_email ?? null) : null
}
