/**
 * Keep the shell document in step with the resolved UI language: `<html lang>`
 * (screen-reader pronunciation, browser translate prompts, CSS `uppercase`
 * casing for Turkish), the generic tab title, and the boot splash's
 * accessible name. index.html ships English defaults for the first paint.
 * Idempotent and cheap, so callers run it after every render.
 */
import { browserLocale } from '@/lib/locale'
import { BOOT_SPLASH_ID } from '@/lib/bootSplash'
import { resolveUiLanguage, tr } from '@/lib/strings'

export function syncDocumentLanguage(opts: { title: boolean }): void {
  if (typeof document === 'undefined') return
  const locale = browserLocale()
  const lang = resolveUiLanguage(locale)
  if (document.documentElement.lang !== lang) document.documentElement.lang = lang
  if (opts.title) {
    const title = tr('pageTitle', locale)
    if (document.title !== title) document.title = title
  }
  document
    .getElementById(BOOT_SPLASH_ID)
    ?.setAttribute('aria-label', tr('bootLoadingLabel', locale))
}
