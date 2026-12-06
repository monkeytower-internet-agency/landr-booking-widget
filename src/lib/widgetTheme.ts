/**
 * landr-ens5 — map an operator's configured brand theme onto the widget's
 * CSS custom properties.
 *
 * The widget paints `bg-background text-foreground` at its root and routes
 * buttons / CTAs through `--primary`. The dashboard saves a 3-colour theme
 * (brand = text/headings, accent = buttons/CTAs, background = page canvas)
 * to operators.theme; this module turns it into the inline CSS-var overrides
 * applied at the widget root (same non-global approach as the legacy
 * primary_color → --primary behaviour, so multiple embeds on one host page
 * stay isolated).
 *
 * Token mapping:
 *   theme.background → --background          (page canvas)
 *   theme.brand      → --foreground, --brand (text / headings)
 *   theme.accent     → --primary             (buttons / CTAs)
 *
 * Contrast safety (light touch): --primary-foreground (text on buttons) and
 * --foreground-derived legibility are kept readable by picking near-black or
 * near-white text against the chosen surface via relative luminance. We do
 * NOT override the operator's brand colour for body text — only the *button
 * label* colour, which the operator does not configure. Both the theme path
 * and the legacy primary_color path set it (landr-v94dz).
 *
 * Brand tint (landr-v94dz): --surface-tint-mix scales the accent's share of
 * the bg-surface-tint surface (index.css) with the accent's luminance, so a
 * pale accent still tints visibly. See surfaceTintMix.
 *
 * Dark mode (`?theme=dark|auto`, lib/colorMode.ts): `.dark` on <html> swaps
 * the index.css tokens; widgetThemeStyle(settings, true) maps the operator's
 * theme through resolveDarkTheme (explicit theme.dark values win, the rest
 * derived hue-preservingly by deriveDark) so a light brand canvas doesn't
 * paint a white slab over the dark surfaces.
 */

import type { CSSProperties } from 'react'
import type { OperatorSettings, WidgetTheme } from '@/api/types'

/** A CSSProperties carrying arbitrary `--*` custom properties. */
/**
 * landr-80ubl.1: the accent an UNTHEMED operator gets — index.css's :root
 * --primary (widgetThemeStyle returns {} for them, so the stylesheet default
 * stands). Exported so the parity test can pin index.css to it.
 */
export const DEFAULT_ACCENT = '#1d4ed8'

type CSSVarStyle = CSSProperties & Record<`--${string}`, string>

const NEAR_BLACK = '#111111'
const NEAR_WHITE = '#ffffff'

/**
 * Parse a #RGB or #RRGGBB hex string to [r,g,b] (0–255). Returns null for
 * anything we don't recognise (non-hex colour strings, malformed input) — the
 * caller then skips contrast derivation and lets the CSS default stand.
 */
export function parseHex(input: string): [number, number, number] | null {
  const hex = input.trim().replace(/^#/, '')
  if (hex.length === 3) {
    const r = hex[0]
    const g = hex[1]
    const b = hex[2]
    if (!/^[0-9a-fA-F]{3}$/.test(hex)) return null
    return [
      parseInt(r + r, 16),
      parseInt(g + g, 16),
      parseInt(b + b, 16),
    ]
  }
  if (hex.length === 6) {
    if (!/^[0-9a-fA-F]{6}$/.test(hex)) return null
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ]
  }
  return null
}

/**
 * WCAG relative luminance (0 = black, 1 = white) for an [r,g,b] triple.
 */
function relativeLuminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number): number => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

const NEAR_BLACK_LUMINANCE = relativeLuminance([0x11, 0x11, 0x11])

/**
 * Pick near-black or near-white text for legibility on the given background
 * colour. Falls back to near-white when the colour can't be parsed (callers
 * only reach here with a configured colour, so a sensible default is fine).
 */
export function readableTextOn(background: string): string {
  const rgb = parseHex(background)
  if (!rgb) return NEAR_WHITE
  // landr-v94dz: whichever label has the higher WCAG contrast ratio wins (the
  // flip lands near luminance 0.18). The old fixed 0.45 threshold gave
  // mid-luminance accents (orange, green, sky) white labels at 2-3:1 — made
  // visible by the always-on solid-accent pill in the mobile price bar.
  const l = relativeLuminance(rgb)
  const onNearBlack = (l + 0.05) / (NEAR_BLACK_LUMINANCE + 0.05)
  const onWhite = 1.05 / (l + 0.05)
  return onNearBlack >= onWhite ? NEAR_BLACK : NEAR_WHITE
}

/**
 * landr-v94dz: the accent's share of bg-surface-tint (index.css). A fixed 8%
 * of a pale/bright accent (yellow, orange, sky) lands within the
 * just-noticeable difference of the page canvas, so the share grows with the
 * accent's luminance: 8% for black up to 22% for near-white. Returns
 * undefined for an unparseable colour so the index.css default stands.
 */
export function surfaceTintMix(accent: string): string | undefined {
  const rgb = parseHex(accent)
  if (!rgb) return undefined
  return `${Math.round(Math.min(22, 8 + 20 * relativeLuminance(rgb)))}%`
}

/**
 * landr-pxaqw: the accent as TEXT. A light accent (golden yellow) is a fine
 * button fill but unreadable as text, so keep hue + saturation and step the
 * lightness (down on a light canvas, up on a dark one) until it reaches 4.5:1
 * on the accent-tinted canvas. Returns undefined when the accent already
 * passes or a colour can't be parsed, so --primary stays in charge.
 */
export function readableAccentText(accent: string, canvas: string): string | undefined {
  const a = parseHex(accent)
  const c = parseHex(canvas)
  if (!a || !c) return undefined
  const mix = parseInt(surfaceTintMix(accent)!, 10) / 100
  const surface = relativeLuminance([0, 1, 2].map((i) => a[i]! * mix + c[i]! * (1 - mix)) as [number, number, number])
  const passes = (rgb: [number, number, number]): boolean => {
    const l = relativeLuminance(rgb)
    return (Math.max(l, surface) + 0.05) / (Math.min(l, surface) + 0.05) >= 4.5
  }
  if (passes(a)) return undefined
  const [h, s, l] = rgbToHsl(a)
  const step = relativeLuminance(c) > 0.18 ? -0.01 : 0.01
  for (let next = l + step; next >= 0 && next <= 1; next += step) {
    const hex = hslToHex(h, s, next)
    if (passes(parseHex(hex)!)) return hex
  }
  return undefined
}

/** Convert [r,g,b] (0–255) to HSL with h in [0,360), s/l in [0,1]. */
export function rgbToHsl([r, g, b]: [number, number, number]): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return [0, 0, l]
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  switch (max) {
    case rn:
      h = (gn - bn) / d + (gn < bn ? 6 : 0)
      break
    case gn:
      h = (bn - rn) / d + 2
      break
    default:
      h = (rn - gn) / d + 4
  }
  return [h * 60, s, l]
}

/** Convert HSL (h in [0,360), s/l in [0,1]) back to a #RRGGBB hex string. */
export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1))
  const m = l - c / 2
  let rp: number
  let gp: number
  let bp: number
  if (hue < 60) [rp, gp, bp] = [c, x, 0]
  else if (hue < 120) [rp, gp, bp] = [x, c, 0]
  else if (hue < 180) [rp, gp, bp] = [0, c, x]
  else if (hue < 240) [rp, gp, bp] = [0, x, c]
  else if (hue < 300) [rp, gp, bp] = [x, 0, c]
  else [rp, gp, bp] = [c, 0, x]
  const to255 = (v: number): string =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${to255(rp)}${to255(gp)}${to255(bp)}`
}

/**
 * Derive a dark-mode variant of a colour HUE-PRESERVINGLY: convert to HSL,
 * keep hue + saturation, and flip lightness around the mid-point (l → 1 - l).
 * A blue stays blue (just lighter/darker) — NOT a naive 255−x RGB invert,
 * which would rotate the hue and turn blue into orange. Returns the input
 * unchanged when it can't be parsed.
 */
export function deriveDark(color: string): string {
  const rgb = parseHex(color)
  if (!rgb) return color
  const [h, s, l] = rgbToHsl(rgb)
  // Flip lightness but clamp away from the extremes so a pure-white brand
  // doesn't collapse to pure black (and vice-versa) — keeps some tonal range.
  const flipped = Math.min(0.92, Math.max(0.08, 1 - l))
  return hslToHex(h, s, flipped)
}

/**
 * Resolve the full dark theme from a WidgetTheme: explicit theme.dark values
 * win; any missing key is derived hue-preservingly from its light counterpart.
 * Consumed by widgetThemeStyle when the widget renders dark.
 */
export function resolveDarkTheme(theme: WidgetTheme): {
  brand: string
  accent: string
  background: string
} {
  const d = theme.dark ?? {}
  return {
    brand: d.brand ?? deriveDark(theme.brand),
    accent: d.accent ?? deriveDark(theme.accent),
    background: d.background ?? deriveDark(theme.background),
  }
}

/**
 * Build the inline CSS-var overrides for the widget root from operator
 * settings. Resolution order:
 *
 *   1. theme present → map brand/accent/background onto the widget tokens
 *      (+ contrast-safe button/text-on-surface colours).
 *   2. else primary_color present (legacy) → --primary only (today's behaviour).
 *   3. else {} → no inline vars, index.css defaults stand.
 *
 * Returned object is spread into the root <div>'s `style`.
 */
export function widgetThemeStyle(
  settings: Pick<OperatorSettings, 'theme' | 'primary_color'>,
  dark = false,
): CSSVarStyle {
  const theme = settings.theme && dark ? resolveDarkTheme(settings.theme) : settings.theme
  if (theme) {
    const style: CSSVarStyle = {
      '--background': theme.background,
      '--foreground': theme.brand,
      // --brand is not a token the widget reads today, but expose it anyway so
      // any future heading-specific styling can pick the brand colour up
      // without a second pass.
      '--brand': theme.brand,
      '--primary': theme.accent,
      // Contrast safety (light touch): keep button labels legible on the
      // accent, and the page surface readable. We only override colours the
      // operator does NOT configure (the *foreground* pairs), never their
      // chosen brand/accent/background.
      '--primary-foreground': readableTextOn(theme.accent),
      // The card surface stays the widget's neutral card (index.css), so card
      // text keeps using --card-foreground; we leave that to the default.
    }
    const mix = surfaceTintMix(theme.accent)
    if (mix) style['--surface-tint-mix'] = mix
    const text = readableAccentText(theme.accent, theme.background)
    // landr-vdv8e: with a brand colour that reads, accent-coloured text uses it
    // (la-mia-casa: black and gold) and --accent-mark puts an accent bar beside
    // the next-action cue, so the accent still marks it.
    if (text) {
      const brandReads = parseHex(theme.brand) && !readableAccentText(theme.brand, theme.background)
      style['--primary-text'] = brandReads ? theme.brand : text
      style['--accent-mark'] = '4px'
    }
    return style
  }
  if (settings.primary_color) {
    const style: CSSVarStyle = { '--primary': settings.primary_color }
    // landr-v94dz: the legacy path used to set --primary alone, leaving the
    // default near-white label on whatever colour the operator picked. Only
    // derive it for a parseable hex — readableTextOn's near-white fallback
    // would otherwise override the default for no reason.
    if (parseHex(settings.primary_color)) {
      style['--primary-foreground'] = readableTextOn(settings.primary_color)
    }
    const mix = surfaceTintMix(settings.primary_color)
    if (mix) style['--surface-tint-mix'] = mix
    const text = readableAccentText(settings.primary_color, dark ? NEAR_BLACK : NEAR_WHITE)
    if (text) style['--primary-text'] = text
    return style
  }
  return {}
}
