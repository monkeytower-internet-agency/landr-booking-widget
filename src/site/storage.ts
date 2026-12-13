/**
 * sessionStorage key `landr.site`: the site link for this tab, stored as
 * `<t>~<code>` (t = one letter naming the Landr tier that issued the code:
 * p production, s staging, d dev). The site's inline loader reads this key on
 * later pages to pick the widget host; site.js itself never picks a host or an
 * API from the letter.
 */
export const STORAGE_KEY = 'landr.site'

const VALUE_RE = /^([a-z])~([A-Za-z0-9._-]{10,600})$/

export interface SiteLink {
  /** Tier letter as given; not checked against this build's tier. */
  tier: string
  code: string
}

/** Parse `<t>~<code>`; null for anything else (no `~`, no letter, bad code chars). */
export function parseSiteLink(value: string | null | undefined): SiteLink | null {
  const m = VALUE_RE.exec(value ?? '')
  return m ? { tier: m[1]!, code: m[2]! } : null
}

function storage(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

let current: SiteLink | null = null

export function storeLink(link: SiteLink): void {
  current = link
  try {
    storage()?.setItem(STORAGE_KEY, `${link.tier}~${link.code}`)
  } catch {
    // Storage blocked: the code then lives for this page view only.
  }
}

/** Replace the stored code (e.g. with the session code), keeping the tier letter. */
export function storeCode(code: string): void {
  const tier = current?.tier ?? storedLink()?.tier
  if (tier) storeLink({ tier, code })
}

export function storedLink(): SiteLink | null {
  try {
    return parseSiteLink(storage()?.getItem(STORAGE_KEY))
  } catch {
    return null
  }
}

/** sessionStorage `landr.site.mode`: notes mode stays on across the pages of the visit. */
export const MODE_KEY = 'landr.site.mode'

export function storeMode(on: boolean): void {
  try {
    if (on) storage()?.setItem(MODE_KEY, 'notes')
    else storage()?.removeItem(MODE_KEY)
  } catch {
    // Storage blocked: the mode then ends with this page.
  }
}

export function storedMode(): boolean {
  try {
    return storage()?.getItem(MODE_KEY) === 'notes'
  } catch {
    return false
  }
}
