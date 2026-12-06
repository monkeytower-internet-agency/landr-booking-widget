import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Reusable axe harness for the hermetic Playwright specs.
 *
 * - `scanStep(page, step)` runs axe (WCAG 2.0/2.1/2.2 A+AA and best-practice)
 *   against the page as it is right now and returns the violated rule ids.
 * - `a11y-baseline.json` is the ratchet: per step, the rule ids (with
 *   violating node counts) that are known and being fixed. A new serious or
 *   critical rule id, or a grown node count, fails the run; new moderate or
 *   minor ids only annotate. A baseline entry that no longer fires (or fires
 *   on fewer nodes) also fails, so the fixing change shrinks the file
 *   (`scripts/a11y-baseline.mjs` rebuilds it from a scan run).
 *
 * Another spec reuses this by importing `scanStep` / `checkAgainstBaseline`
 * and adding its file name to the `testMatch` regex in playwright.config.ts.
 */

export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']

export const BASELINE_PATH = join(dirname(fileURLToPath(import.meta.url)), 'a11y-baseline.json')

/** step -> rule id -> max node count that may still fire. */
export type Baseline = Record<string, Record<string, number>>

export interface StepScan {
  step: string
  ids: string[]
  /** Rule id -> number of violating nodes. */
  counts: Record<string, number>
  /** Rule id -> axe impact (critical, serious, moderate, minor). */
  impacts: Record<string, string>
  /** One line per violated rule, for the failure message. */
  details: string[]
}

export interface Regression {
  id: string
  /** Why it counts: a new rule id or a grown node count. */
  reason: string
}

const GATING_IMPACTS = new Set(['serious', 'critical'])

export function loadBaseline(path = BASELINE_PATH): Baseline {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Baseline) : {}
}

export async function scanStep(page: Page, step: string): Promise<StepScan> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(AXE_TAGS)
    // Experimental in axe, off by default: the visible text must be inside the accessible name.
    .options({ rules: { 'label-content-name-mismatch': { enabled: true } } })
    .analyze()
  return {
    step,
    ids: violations.map((v) => v.id).sort(),
    counts: Object.fromEntries(violations.map((v) => [v.id, v.nodes.length])),
    impacts: Object.fromEntries(violations.map((v) => [v.id, v.impact ?? 'n/a'])),
    details: violations.map(
      (v) =>
        `${v.id} (${v.impact ?? 'n/a'}): ${v.help} - ${v.nodes.length} node(s), e.g. ${v.nodes[0]?.target.join(' ')}`,
    ),
  }
}

function regressions(scan: StepScan, baseline: Baseline): Regression[] {
  const known = baseline[scan.step] ?? {}
  const out: Regression[] = []
  for (const id of scan.ids) {
    const was = known[id]
    if (was === undefined) out.push({ id, reason: 'new rule' })
    else if (scan.counts[id] > was) out.push({ id, reason: `node count grew ${was} -> ${scan.counts[id]}` })
  }
  return out
}

/** New serious/critical rule ids, or ones whose node count grew: these fail the run. */
export function newViolations(scan: StepScan, baseline: Baseline): Regression[] {
  return regressions(scan, baseline).filter((r) => GATING_IMPACTS.has(scan.impacts[r.id]))
}

/** New moderate/minor rule ids (or growth): annotated only. */
export function advisoryViolations(scan: StepScan, baseline: Baseline): Regression[] {
  return regressions(scan, baseline).filter((r) => !GATING_IMPACTS.has(scan.impacts[r.id]))
}

/** Baseline entries that no longer fire or fire on fewer nodes: the baseline must shrink in the same change. */
export function staleBaseline(scan: StepScan, baseline: Baseline): string[] {
  return Object.entries(baseline[scan.step] ?? {}).flatMap(([id, was]) => {
    const now = scan.counts[id] ?? 0
    if (now === 0) return [`${id} no longer fires (baseline ${was})`]
    return now < was ? [`${id} dropped ${was} -> ${now}`] : []
  })
}
