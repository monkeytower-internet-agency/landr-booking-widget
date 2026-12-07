/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseHex } from './widgetTheme'

const css = readFileSync('src/index.css', 'utf8') // vitest runs from the repo root

/**
 * Proves the focus ring and muted text tokens in src/index.css meet WCAG on the
 * card and brand-tinted surfaces, in light (:root) and dark (.dark). The numbers
 * come from the CSS file itself, so a token edit that breaks contrast fails here.
 * Ring: 3:1 (WCAG 1.4.11 non-text). Muted text: 4.5:1 (WCAG 1.4.3).
 */

function block(selector: string): Record<string, string> {
  const start = css.search(new RegExp(`^${selector.replace('.', '\\.')}\\s*\\{`, 'm'))
  expect(start, `${selector} block in index.css`).toBeGreaterThanOrEqual(0)
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start))
  const out: Record<string, string> = {}
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]!] = m[2]!.trim()
  return out
}

type Rgb = [number, number, number] // linear sRGB, 0-1

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 3)

function oklabToLinear([L, a, b]: Rgb): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}

function linearToOklab([r, g, b]: Rgb): Rgb {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

/** A token value (`oklch(L C H)` or `#rrggbb`) as linear sRGB. */
function toRgb(value: string): Rgb {
  const hex = parseHex(value)
  if (hex) return hex.map((c) => toLinear(c / 255)) as Rgb
  const m = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(value)
  if (!m) throw new Error(`unsupported colour: ${value}`)
  const [L, C, H] = [Number(m[1]), Number(m[2]), (Number(m[3]) * Math.PI) / 180]
  return oklabToLinear([L, C * Math.cos(H), C * Math.sin(H)])
}

const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b
function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

/** color-mix(in oklab, primary <mix>%, card), as in --color-surface-tint. */
function tint(primary: Rgb, card: Rgb, mixPct: number): Rgb {
  const p = linearToOklab(primary)
  const c = linearToOklab(card)
  const t = mixPct / 100
  return oklabToLinear([0, 1, 2].map((i) => p[i]! * t + c[i]! * (1 - t)) as Rgb)
}

describe.each([
  ['light (:root)', ':root'],
  ['dark (.dark)', '.dark'],
])('token contrast, %s', (_label, selector) => {
  const tokens = block(selector)
  const card = toRgb(tokens['--card']!)
  const mix = parseFloat(tokens['--surface-tint-mix'] ?? '10')
  const surfaces: Array<[string, Rgb]> = [
    ['card', card],
    ['surface-tint (default accent)', tint(toRgb(tokens['--primary']!), card, mix)],
  ]

  it.each(surfaces)('--ring is at least 3:1 on %s', (_name, bg) => {
    expect(contrast(toRgb(tokens['--ring']!), bg)).toBeGreaterThanOrEqual(3)
  })
  it.each(surfaces)('--muted-foreground is at least 4.5:1 on %s', (_name, bg) => {
    expect(contrast(toRgb(tokens['--muted-foreground']!), bg)).toBeGreaterThanOrEqual(4.5)
  })
  it('--surface-tint-muted-foreground is at least 4.5:1 on surface-tint', () => {
    expect(contrast(toRgb(tokens['--surface-tint-muted-foreground']!), surfaces[1]![1])).toBeGreaterThanOrEqual(4.5)
  })
})

describe('contrast helper', () => {
  it('matches known WCAG values', () => {
    expect(contrast(toRgb('#000000'), toRgb('#ffffff'))).toBeCloseTo(21, 1)
    expect(contrast(toRgb('oklch(1 0 0)'), toRgb('#ffffff'))).toBeCloseTo(1, 2)
  })
})
