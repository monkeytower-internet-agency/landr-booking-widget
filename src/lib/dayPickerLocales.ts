import type { DayPickerLocale } from 'react-day-picker'

// English is react-day-picker's built-in default, so only the other widget
// languages need a locale; each is its own chunk, fetched by loadUiCatalog.
const LOADERS: Record<string, () => Promise<DayPickerLocale>> = {
  de: () => import('react-day-picker/locale/de').then((m) => m.de),
  es: () => import('react-day-picker/locale/es').then((m) => m.es),
  it: () => import('react-day-picker/locale/it').then((m) => m.it),
  tr: () => import('react-day-picker/locale/tr').then((m) => m.tr),
  fr: () => import('react-day-picker/locale/fr').then((m) => m.fr),
}

const LOADED: Record<string, DayPickerLocale> = {}

export async function loadDayPickerLocale(lang: string): Promise<void> {
  const loader = LOADERS[lang]
  if (loader && !LOADED[lang]) LOADED[lang] = await loader()
}

/** The loaded locale for a UI language; undefined means the English default. */
export function dayPickerLocale(lang: string): DayPickerLocale | undefined {
  return LOADED[lang]
}
