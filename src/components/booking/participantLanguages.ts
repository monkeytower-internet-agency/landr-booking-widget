/**
 * landr-r6e5x.4 — per-participant guide-language assignment (pure helpers).
 *
 * Epic decision D3 (narrowed by landr-9sjw5): every GUIDING PARTICIPANT is
 * assigned to EXACTLY ONE of the operator's offered guide languages before
 * the booking can be submitted. Non-guiding companions are no longer part of
 * this assignment at all — App.tsx never hands them to LanguageStep, since a
 * companion is never briefed by the guide. This replaces the old
 * booking-level multi-select, which could not tell the calendar which flag
 * belongs to which person.
 *
 * The map is keyed by the UNIFIED PARTY INDEX — participants 0..P-1, then
 * companions P..P+C-1 — exactly the index space `accommodationCalc` /
 * `RoomAssignment` already work in, so `partyIdentity`'s existing
 * identity↔index conversion helpers carry it across step boundaries
 * unchanged (see PartyLanguageMap there).
 *
 * Kept separate from ParticipantLanguageBoard.tsx so that file exports only
 * its component (react-refresh/only-export-components — landr-znl), mirroring
 * the accommodationCalc.ts / RoomAssignment.tsx split.
 *
 * NEVER throws: the widget has no React error boundary (bd memory landr-9ut4),
 * so every helper here degrades on malformed input rather than raising.
 */

import { pickBundle, resolveUiLanguage } from '@/lib/strings'
import { isStayKind } from '@/flowPlan'
import type { Product } from '@/api/types'
import { stayGuestLanguages } from './stayFlow'

/** Party-member index → assigned ISO 639-1 language code. */
export type ParticipantLanguageMap = Record<number, string>

/**
 * The platform default offered set — the same four languages the API's
 * `operators.offered_languages` column defaults to (landr-r6e5x.2's
 * migration), and what the widget falls back to when the public operator
 * config predates that column or returns something malformed. A hard-coded
 * fallback is required rather than an empty list: with no columns at all the
 * step would be unusable and the booking unsubmittable.
 */
export const DEFAULT_OFFERED_LANGUAGES: readonly string[] = ['en', 'de', 'es', 'fr']

/** ISO 639-1 → display name. Codes outside the table fall back to the code. */
const LANGUAGE_NAMES: Record<string, string> = {
  ar: 'Arabic',
  bg: 'Bulgarian',
  bs: 'Bosnian',
  ca: 'Catalan',
  cs: 'Czech',
  da: 'Danish',
  de: 'German',
  el: 'Greek',
  en: 'English',
  es: 'Spanish',
  et: 'Estonian',
  eu: 'Basque',
  fi: 'Finnish',
  fr: 'French',
  ga: 'Irish',
  gl: 'Galician',
  he: 'Hebrew',
  hi: 'Hindi',
  hr: 'Croatian',
  hu: 'Hungarian',
  id: 'Indonesian',
  is: 'Icelandic',
  it: 'Italian',
  ja: 'Japanese',
  ko: 'Korean',
  lt: 'Lithuanian',
  lv: 'Latvian',
  mk: 'Macedonian',
  nl: 'Dutch',
  no: 'Norwegian',
  pl: 'Polish',
  pt: 'Portuguese',
  ro: 'Romanian',
  ru: 'Russian',
  sk: 'Slovak',
  sl: 'Slovenian',
  sq: 'Albanian',
  sr: 'Serbian',
  sv: 'Swedish',
  th: 'Thai',
  tr: 'Turkish',
  uk: 'Ukrainian',
  vi: 'Vietnamese',
  zh: 'Chinese',
}

/**
 * landr-5aih0.17: German fallback table for `languageName`'s German branch,
 * covering the same 35 codes as `LANGUAGE_NAMES` above. `Intl.DisplayNames`
 * is the primary source (broad CLDR coverage, no maintenance burden), but
 * (a) it can be absent in an old embedded WebView and (b) `Intl.DisplayNames`
 * capitalises language names as CLDR spells them, which is already correct
 * German style (nouns are capitalised) — this table exists purely as the
 * `typeof Intl.DisplayNames === 'undefined'` fallback, kept in the same code
 * order as LANGUAGE_NAMES so the two are easy to eyeball against each other.
 */
const LANGUAGE_NAMES_DE: Record<string, string> = {
  ar: 'Arabisch',
  bg: 'Bulgarisch',
  bs: 'Bosnisch',
  ca: 'Katalanisch',
  cs: 'Tschechisch',
  da: 'Dänisch',
  de: 'Deutsch',
  el: 'Griechisch',
  en: 'Englisch',
  es: 'Spanisch',
  et: 'Estnisch',
  eu: 'Baskisch',
  fi: 'Finnisch',
  fr: 'Französisch',
  ga: 'Irisch',
  gl: 'Galicisch',
  he: 'Hebräisch',
  hi: 'Hindi',
  hr: 'Kroatisch',
  hu: 'Ungarisch',
  id: 'Indonesisch',
  is: 'Isländisch',
  it: 'Italienisch',
  ja: 'Japanisch',
  ko: 'Koreanisch',
  lt: 'Litauisch',
  lv: 'Lettisch',
  mk: 'Mazedonisch',
  nl: 'Niederländisch',
  no: 'Norwegisch',
  pl: 'Polnisch',
  pt: 'Portugiesisch',
  ro: 'Rumänisch',
  ru: 'Russisch',
  sk: 'Slowakisch',
  sl: 'Slowenisch',
  sq: 'Albanisch',
  sr: 'Serbisch',
  sv: 'Schwedisch',
  th: 'Thailändisch',
  tr: 'Türkisch',
  uk: 'Ukrainisch',
  vi: 'Vietnamesisch',
  zh: 'Chinesisch',
}

/** landr-8r6oc.4: Spanish fallback table (same codes/order as LANGUAGE_NAMES). Capitalised like the German and Turkish names so headings read the same everywhere. */
const LANGUAGE_NAMES_ES: Record<string, string> = {
  ar: 'Árabe',
  bg: 'Búlgaro',
  bs: 'Bosnio',
  ca: 'Catalán',
  cs: 'Checo',
  da: 'Danés',
  de: 'Alemán',
  el: 'Griego',
  en: 'Inglés',
  es: 'Español',
  et: 'Estonio',
  eu: 'Euskera',
  fi: 'Finés',
  fr: 'Francés',
  ga: 'Irlandés',
  gl: 'Gallego',
  he: 'Hebreo',
  hi: 'Hindi',
  hr: 'Croata',
  hu: 'Húngaro',
  id: 'Indonesio',
  is: 'Islandés',
  it: 'Italiano',
  ja: 'Japonés',
  ko: 'Coreano',
  lt: 'Lituano',
  lv: 'Letón',
  mk: 'Macedonio',
  nl: 'Neerlandés',
  no: 'Noruego',
  pl: 'Polaco',
  pt: 'Portugués',
  ro: 'Rumano',
  ru: 'Ruso',
  sk: 'Eslovaco',
  sl: 'Esloveno',
  sq: 'Albanés',
  sr: 'Serbio',
  sv: 'Sueco',
  th: 'Tailandés',
  tr: 'Turco',
  uk: 'Ucraniano',
  vi: 'Vietnamita',
  zh: 'Chino',
}

/** landr-5wwuq.3: Italian fallback table (same codes/order as LANGUAGE_NAMES). */
const LANGUAGE_NAMES_IT: Record<string, string> = {
  ar: 'Arabo', bg: 'Bulgaro', bs: 'Bosniaco', ca: 'Catalano', cs: 'Ceco', da: 'Danese',
  de: 'Tedesco', el: 'Greco', en: 'Inglese', es: 'Spagnolo', et: 'Estone', eu: 'Basco',
  fi: 'Finlandese', fr: 'Francese', ga: 'Irlandese', gl: 'Galiziano', he: 'Ebraico', hi: 'Hindi',
  hr: 'Croato', hu: 'Ungherese', id: 'Indonesiano', is: 'Islandese', it: 'Italiano',
  ja: 'Giapponese', ko: 'Coreano', lt: 'Lituano', lv: 'Lettone', mk: 'Macedone',
  nl: 'Olandese', no: 'Norvegese', pl: 'Polacco', pt: 'Portoghese', ro: 'Rumeno', ru: 'Russo',
  sk: 'Slovacco', sl: 'Sloveno', sq: 'Albanese', sr: 'Serbo', sv: 'Svedese', th: 'Thailandese',
  tr: 'Turco', uk: 'Ucraino', vi: 'Vietnamita', zh: 'Cinese',
}

/** landr-8r6oc.4: Turkish fallback table (same codes/order as LANGUAGE_NAMES). */
const LANGUAGE_NAMES_TR: Record<string, string> = {
  ar: 'Arapça',
  bg: 'Bulgarca',
  bs: 'Boşnakça',
  ca: 'Katalanca',
  cs: 'Çekçe',
  da: 'Danca',
  de: 'Almanca',
  el: 'Yunanca',
  en: 'İngilizce',
  es: 'İspanyolca',
  et: 'Estonca',
  eu: 'Baskça',
  fi: 'Fince',
  fr: 'Fransızca',
  ga: 'İrlandaca',
  gl: 'Galiçyaca',
  he: 'İbranice',
  hi: 'Hintçe',
  hr: 'Hırvatça',
  hu: 'Macarca',
  id: 'Endonezce',
  is: 'İzlandaca',
  it: 'İtalyanca',
  ja: 'Japonca',
  ko: 'Korece',
  lt: 'Litvanca',
  lv: 'Letonca',
  mk: 'Makedonca',
  nl: 'Felemenkçe',
  no: 'Norveççe',
  pl: 'Lehçe',
  pt: 'Portekizce',
  ro: 'Romence',
  ru: 'Rusça',
  sk: 'Slovakça',
  sl: 'Slovence',
  sq: 'Arnavutça',
  sr: 'Sırpça',
  sv: 'İsveççe',
  th: 'Tayca',
  tr: 'Türkçe',
  uk: 'Ukraynaca',
  vi: 'Vietnamca',
  zh: 'Çince',
}

/** landr-hdk4y.10: French fallback table (same codes/order as LANGUAGE_NAMES). */
const LANGUAGE_NAMES_FR: Record<string, string> = {
  ar: 'Arabe', bg: 'Bulgare', bs: 'Bosniaque', ca: 'Catalan', cs: 'Tchèque', da: 'Danois',
  de: 'Allemand', el: 'Grec', en: 'Anglais', es: 'Espagnol', et: 'Estonien', eu: 'Basque',
  fi: 'Finnois', fr: 'Français', ga: 'Irlandais', gl: 'Galicien', he: 'Hébreu', hi: 'Hindi',
  hr: 'Croate', hu: 'Hongrois', id: 'Indonésien', is: 'Islandais', it: 'Italien',
  ja: 'Japonais', ko: 'Coréen', lt: 'Lituanien', lv: 'Letton', mk: 'Macédonien',
  nl: 'Néerlandais', no: 'Norvégien', pl: 'Polonais', pt: 'Portugais', ro: 'Roumain', ru: 'Russe',
  sk: 'Slovaque', sl: 'Slovène', sq: 'Albanais', sr: 'Serbe', sv: 'Suédois', th: 'Thaï',
  tr: 'Turc', uk: 'Ukrainien', vi: 'Vietnamien', zh: 'Chinois',
}

/** Fallback tables for the `Intl.DisplayNames` path, by UI language (English uses LANGUAGE_NAMES). */
const LANGUAGE_NAMES_BY_UI: Record<string, Record<string, string>> = {
  de: LANGUAGE_NAMES_DE,
  es: LANGUAGE_NAMES_ES,
  it: LANGUAGE_NAMES_IT,
  tr: LANGUAGE_NAMES_TR,
  fr: LANGUAGE_NAMES_FR,
}

// landr-5aih0.17 / landr-8r6oc.4: one shared Intl.DisplayNames instance per UI
// language — cheap to construct but no reason to rebuild it on every
// languageName() call in a list. Missing when the runtime predates
// Intl.DisplayNames (falls back to the tables above).
const DISPLAY_NAMES_BY_UI: Record<string, Intl.DisplayNames | undefined> = {}
function displayNamesFor(ui: string): Intl.DisplayNames | undefined {
  if (!(ui in DISPLAY_NAMES_BY_UI)) {
    try {
      DISPLAY_NAMES_BY_UI[ui] =
        typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
          ? new Intl.DisplayNames([ui], { type: 'language' })
          : undefined
    } catch {
      DISPLAY_NAMES_BY_UI[ui] = undefined
    }
  }
  return DISPLAY_NAMES_BY_UI[ui]
}

/** CLDR spells Spanish language names lower-case ("alemán"); the widget shows them as headings and chips, so capitalise like German/Turkish. */
function capitalizeFirst(text: string, locale: string): string {
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1)
}

/**
 * ISO 639-1 → a representative flag emoji. A language is not a country, so
 * this is deliberately "the flag customers associate with the language"
 * rather than anything authoritative; codes with no obvious single flag (or
 * no entry at all) get the neutral globe so a column always has a face.
 */
const LANGUAGE_FLAGS: Record<string, string> = {
  bg: '🇧🇬',
  bs: '🇧🇦',
  cs: '🇨🇿',
  da: '🇩🇰',
  de: '🇩🇪',
  el: '🇬🇷',
  en: '🇬🇧',
  es: '🇪🇸',
  et: '🇪🇪',
  fi: '🇫🇮',
  fr: '🇫🇷',
  ga: '🇮🇪',
  he: '🇮🇱',
  hi: '🇮🇳',
  hr: '🇭🇷',
  hu: '🇭🇺',
  id: '🇮🇩',
  is: '🇮🇸',
  it: '🇮🇹',
  ja: '🇯🇵',
  ko: '🇰🇷',
  lt: '🇱🇹',
  lv: '🇱🇻',
  mk: '🇲🇰',
  nl: '🇳🇱',
  no: '🇳🇴',
  pl: '🇵🇱',
  pt: '🇵🇹',
  ro: '🇷🇴',
  ru: '🇷🇺',
  sk: '🇸🇰',
  sl: '🇸🇮',
  sq: '🇦🇱',
  sr: '🇷🇸',
  sv: '🇸🇪',
  th: '🇹🇭',
  tr: '🇹🇷',
  uk: '🇺🇦',
  vi: '🇻🇳',
  zh: '🇨🇳',
}

const NEUTRAL_FLAG = '🌐'

/**
 * Display name for a language code — falls back to the upper-cased code.
 *
 * landr-5aih0.17: `locale` is optional and defaults to English, so every
 * pre-existing call site (including languageBoardDrop.ts's dnd-kit
 * screen-reader announcer sentences, which stay English by decision) is
 * unchanged unless it explicitly opts in to the customer's resolved locale.
 * Non-English UI languages (de, es, tr) prefer `Intl.DisplayNames(ui,
 * {type:'language'})` (broad CLDR coverage — every ISO 639-1 code this widget
 * could ever see, not just the 44 in the fallback tables) and only fall back
 * to the per-language table when the runtime lacks Intl.DisplayNames or it returns
 * the bare code unchanged (its own "I don't know this one" signal).
 */
export function languageName(code: string, locale?: string): string {
  const key = String(code ?? '').toLowerCase()
  const ui = resolveUiLanguage(locale)
  if (ui !== 'en') {
    const fromIntl = displayNamesFor(ui)?.of(key)
    if (fromIntl && fromIntl.toLowerCase() !== key) return capitalizeFirst(fromIntl, ui)
    return LANGUAGE_NAMES_BY_UI[ui]?.[key] ?? key.toUpperCase()
  }
  return LANGUAGE_NAMES[key] ?? key.toUpperCase()
}

/** Flag emoji for a language code — the neutral globe when unmapped. */
export function languageFlag(code: string): string {
  return LANGUAGE_FLAGS[String(code ?? '').toLowerCase()] ?? NEUTRAL_FLAG
}

/**
 * Coerce whatever the public product config handed us into a usable offered
 * list: lower-cased two-letter codes, de-duplicated, order preserved.
 *
 * landr-p68d2: callers now pass `product.guide_languages` as `raw` — the
 * per-PRODUCT set is the ONLY real source (epic decision D1). The old
 * per-operator setting is NOT a fallback here any more: landr-p68d2.1
 * confirmed `public_get_operator_settings` already strips it from the
 * response, so it is never present to fall back to. This function is
 * agnostic to the caller's source either way; it only cleans up whatever
 * arrived.
 *
 * `fallback` is consulted (and the miss logged once per call) when the input
 * is absent or yields nothing usable — a widget deployed ahead of the API,
 * or pointed at a tier that predates landr-p68d2.1, must still render a
 * working step rather than an empty board.
 */
export function normaliseOfferedLanguages(
  raw: unknown,
  fallback: readonly string[] = DEFAULT_OFFERED_LANGUAGES,
): string[] {
  const cleaned: string[] = []
  const seen = new Set<string>()
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry !== 'string') continue
      const code = entry.trim().toLowerCase()
      if (!/^[a-z]{2}$/.test(code)) continue
      if (seen.has(code)) continue
      seen.add(code)
      cleaned.push(code)
    }
  }
  if (cleaned.length > 0) return cleaned
  console.warn(
    '[booking-widget] product guide languages missing or unusable; falling back to',
    fallback,
  )
  return [...fallback]
}

/**
 * landr-pv2r1 (epic decision E1) — an EMPTY `guide_languages` array means the
 * product accepts ANY language: the per-participant language step is skipped
 * (E3) and no languages chip/fact is shown (E4). `null` / absent is NOT "any"
 * — that is a non-service product or a tier predating landr-p68d2.1, where
 * the flow keeps the DEFAULT fallback via `normaliseOfferedLanguages`.
 */
export function productAcceptsAnyLanguage(raw: unknown): boolean {
  return Array.isArray(raw) && raw.length === 0
}

/**
 * The guide languages a PRODUCT offers — the one resolver the language step
 * (App.tsx) and the second-guiding-language cart (secondLanguage.ts) both read,
 * so they can never disagree about the same product.
 *
 * - a stay has no guide: no language is offered (`[]`);
 * - `guide_languages = []` is an "any language" product: `[]`;
 * - otherwise the cleaned list, and for null / absent / unusable input the
 *   platform default (a widget can run ahead of the API), never "none".
 */
export function offeredLanguagesForProduct(
  product: Pick<Product, 'product_kind' | 'guide_languages'>,
): string[] {
  if (isStayKind(product.product_kind)) return stayGuestLanguages()
  if (productAcceptsAnyLanguage(product.guide_languages)) return []
  return normaliseOfferedLanguages(product.guide_languages)
}

/**
 * landr-pv2r1 (E4) — the product's guide languages for DISPLAY only: the raw
 * codes lower-cased, de-duplicated, order preserved, junk dropped. Unlike
 * `normaliseOfferedLanguages` there is NO default fallback and no warning —
 * showing the fallback set would advertise languages the operator never
 * chose, so null / absent / `[]` / unusable input simply yields `[]`.
 */
export function productDisplayLanguages(raw: unknown): string[] {
  const out: string[] = []
  if (!Array.isArray(raw)) return out
  const seen = new Set<string>()
  for (const entry of raw) {
    if (typeof entry !== 'string') continue
    const code = entry.trim().toLowerCase()
    if (!/^[a-z]{2}$/.test(code) || seen.has(code)) continue
    seen.add(code)
    out.push(code)
  }
  return out
}

/**
 * landr-pv2r1 (E4) — natural-language list: "English", "English and
 * German", "English, Spanish and German" ("Englisch", "Englisch und
 * Deutsch", "Englisch, Spanisch und Deutsch" for German; "y" for Spanish,
 * "ve" for Turkish). Used for the
 * languages chip/fact labels. `locale` defaults to English, same as
 * `languageName` above.
 */
export function joinLanguageNames(codes: readonly string[], locale?: string): string {
  const names = codes.map((code) => languageName(code, locale))
  if (names.length <= 1) return names.join('')
  const and = pickBundle(locale).listAndWord
  return `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1]}`
}

/**
 * Party-member indices with no language yet, in party order. `count` is the
 * whole party size (participants + companions), so a member appended after
 * the map was built is correctly reported as unassigned.
 */
export function unassignedMemberIndices(
  count: number,
  assignment: ParticipantLanguageMap,
): number[] {
  const out: number[] = []
  for (let i = 0; i < count; i += 1) {
    if (typeof assignment[i] !== 'string') out.push(i)
  }
  return out
}

/** Party-member indices assigned to `code`, in party order. */
export function membersOfLanguage(
  assignment: ParticipantLanguageMap,
  code: string,
  count: number,
): number[] {
  const out: number[] = []
  for (let i = 0; i < count; i += 1) {
    if (assignment[i] === code) out.push(i)
  }
  return out
}

/**
 * The distinct assigned languages, BOOKER FIRST then the rest alphabetically.
 *
 * This is what gets mirrored into the form's `languages` answer and (until
 * the API derives it itself) `bookings.customer_languages`. The order is not
 * cosmetic: the pre-existing contract is that the FIRST entry is the
 * customer's preferred language and the backend picks the confirmation
 * email's locale from it (see RankedLanguagePicker, the ranked multi-select
 * this board replaces). Party index 0 is always the booker
 * (`bookerToParticipant` mirrors them into participants[0]), so their choice
 * is the preference — the board has no separate ranking gesture.
 */
export function distinctAssignedLanguages(
  assignment: ParticipantLanguageMap,
  count: number,
): string[] {
  const seen = new Set<string>()
  for (let i = 0; i < count; i += 1) {
    const code = assignment[i]
    if (typeof code === 'string' && code) seen.add(code)
  }
  const bookerCode = assignment[0]
  const rest = [...seen].sort()
  if (typeof bookerCode === 'string' && seen.has(bookerCode)) {
    return [bookerCode, ...rest.filter((c) => c !== bookerCode)]
  }
  return rest
}

/**
 * Drop entries that no longer make sense against the CURRENT party size and
 * offered list — a member who left the party, or a language the operator
 * stopped offering while the customer had the tab open. Dropping rather than
 * remapping is deliberate: the person simply shows up unassigned again and
 * the submit gate makes the customer re-pick, which is always right.
 */
export function pruneLanguageAssignment(
  assignment: ParticipantLanguageMap,
  offered: readonly string[],
  count: number,
): ParticipantLanguageMap {
  const allowed = new Set(offered)
  const out: ParticipantLanguageMap = {}
  for (let i = 0; i < count; i += 1) {
    const code = assignment[i]
    if (typeof code === 'string' && allowed.has(code)) out[i] = code
  }
  return out
}

/**
 * Which language columns are on screen: every column the customer explicitly
 * opened, PLUS every language somebody is already assigned to (so a restored
 * draft never hides an assignment behind a closed column), intersected with
 * what the operator actually offers and ordered by the offered list.
 */
export function openLanguageColumns(
  opened: readonly string[],
  assignment: ParticipantLanguageMap,
  offered: readonly string[],
  count: number,
): string[] {
  const live = new Set<string>()
  for (const code of opened) live.add(code)
  for (const code of distinctAssignedLanguages(assignment, count)) live.add(code)
  return offered.filter((code) => live.has(code))
}

/**
 * True when every party member has a language — the submit gate.
 *
 * landr-h0opd.3: with exactly ONE offered language there is nothing to
 * choose (the step is skipped and every member is auto-filled with it — see
 * singleLanguageAssignment), so the gate is complete whatever `assignment`
 * holds.
 */
export function isLanguageAssignmentComplete(
  count: number,
  assignment: ParticipantLanguageMap,
  offered?: readonly string[],
): boolean {
  if (offered?.length === 1) return true
  return unassignedMemberIndices(count, assignment).length === 0
}

/**
 * landr-h0opd.3: does the per-participant language step run for a product
 * with these resolved offered languages? Only when there is a real choice —
 * TWO or more languages. `[]` (an "any language" product, landr-pv2r1) and a
 * single language both skip it.
 */
export function languageStepNeeded(offered: readonly string[]): boolean {
  return offered.length > 1
}

/**
 * landr-h0opd.3: the auto-filled assignment for a single-language product —
 * every one of the `count` party members (participants then companions, the
 * unified index space BookingForm submits from) gets the one offered
 * language. The API validates `participants[].language` on every submit for
 * a language-restricted product (assert_participant_languages), so skipping
 * the step must not mean submitting without languages. Returns null when the
 * product offers anything other than exactly one language — the caller then
 * uses the customer's own assignment.
 */
export function singleLanguageAssignment(
  offered: readonly string[],
  count: number,
): ParticipantLanguageMap | null {
  if (offered.length !== 1) return null
  const only = offered[0]!
  const out: ParticipantLanguageMap = {}
  for (let i = 0; i < count; i += 1) out[i] = only
  return out
}

/**
 * Assign (or, with `code === null`, unassign) one member. Pure — returns a
 * fresh map so callers can hand it straight to setState.
 */
export function applyLanguageAssignment(
  assignment: ParticipantLanguageMap,
  memberIndex: number,
  code: string | null,
): ParticipantLanguageMap {
  const next: ParticipantLanguageMap = { ...assignment }
  if (code === null) delete next[memberIndex]
  else next[memberIndex] = code
  return next
}

/**
 * Display label for a party member — the shared "named person, else Guest N"
 * convention used by the room-assignment board, kept identical so the two
 * boards never disagree about what to call someone.
 */
export function memberLabel(names: readonly string[], index: number): string {
  const name = (names[index] ?? '').trim()
  return name.length > 0 ? name : `Guest ${index + 1}`
}

/**
 * landr-qwamg: the language codes of the guided participants (indices
 * 0..participantCount-1; companions never guide-speak for pricing) that have
 * an answer, for the estimate's `participant_languages`. Order is party order.
 */
export function guidedParticipantLanguages(
  assignment: ParticipantLanguageMap,
  participantCount: number,
): string[] {
  const out: string[] = []
  for (let i = 0; i < participantCount; i += 1) {
    const code = assignment[i]
    if (typeof code === 'string' && code) out.push(code)
  }
  return out
}
