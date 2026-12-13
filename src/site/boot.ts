/**
 * Website notes / shared site loader: the part of site.js that decides
 * whether anything happens at all, and which module runs.
 *
 * THE SEAM (one switch, one typed interface): a site code carries its purpose
 * (`s1.<purpose>.…`). {@link modules} maps a purpose to a {@link SiteModule};
 * every `notes_*` purpose starts the notes module. The playground (a later
 * ticket) adds its entry there and nothing else: same loader line on every
 * site, same code family, same {@link SiteContext}.
 */
import { purposeOf, resolveUiLang } from '../../contracts/site-notes-protocol'
import type { SitePurpose, UiLang } from '../../contracts/site-notes-protocol'
import { notesModule } from './notes'
import { parseSiteLink, storeLink, storedLink } from './storage'

/** What every module gets from the loader. */
export interface SiteContext {
  /** The site code (notes_link, notes_open or notes_session; later playground). */
  code: string
  /** Origin of the widget host that served site.js, e.g. https://bw.landr.de. */
  widgetOrigin: string
  /** Page language from `<html lang>`, de/en/es/fr (de when unknown). */
  lang: UiLang
}

export interface SiteModule {
  start(ctx: SiteContext): void
}

export const modules: Partial<Record<SitePurpose, SiteModule>> = {
  notes_link: notesModule,
  notes_open: notesModule,
  notes_session: notesModule,
  // playground: playgroundModule,   <- the playground ticket adds its module here.
}

/**
 * The site code from `#landr=<t>~<code>` (then stored for this tab in the same
 * `<t>~<code>` form and removed from the address bar) or from sessionStorage
 * `landr.site`. Returns only `<code>`; null when there is none or the value
 * does not fit (e.g. no `~`).
 */
export function readCode(): string | null {
  const hash = window.location.hash
  const m = /(?:^#|&)landr=([^&]*)/.exec(hash)
  if (m) {
    let raw: string
    try {
      raw = decodeURIComponent(m[1] ?? '')
    } catch {
      raw = ''
    }
    const rest = hash
      .slice(1)
      .split('&')
      .filter((part) => !part.startsWith('landr='))
      .join('&')
    const url = window.location.pathname + window.location.search + (rest ? `#${rest}` : '')
    try {
      window.history.replaceState(window.history.state, '', url)
    } catch {
      // Sandboxed frame: keep going, the code still works for this view.
    }
    const link = parseSiteLink(raw)
    if (link) {
      storeLink(link)
      return link.code
    }
  }
  const stored = storedLink()
  if (stored) storeLink(stored)
  return stored?.code ?? null
}

/** Origin of the widget host this script came from. */
export function widgetOrigin(): string | null {
  const current = document.currentScript
  const src =
    (current instanceof HTMLScriptElement && current.src) ||
    document.querySelector<HTMLScriptElement>('script[src*="/site.js"], script[src*="/src/site/loader.ts"]')?.src ||
    ''
  if (!src) return null
  try {
    return new URL(src, document.baseURI).origin
  } catch {
    return null
  }
}

/** Run the module the code's purpose names. Returns the purpose started, or null. */
export function boot(origin: string | null = widgetOrigin()): SitePurpose | null {
  const code = readCode()
  if (!code) return null
  const purpose = purposeOf(code)
  if (!purpose) return null
  const mod = modules[purpose]
  if (!mod || !origin) return null
  mod.start({ code, widgetOrigin: origin, lang: resolveUiLang(document.documentElement.getAttribute('lang')) })
  return purpose
}
