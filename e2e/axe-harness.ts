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
 * - `a11y-baseline.json` is the ratchet: per step, the rule ids that are
 *   known and being fixed. A rule id outside the baseline fails the run; a
 *   baseline entry that no longer fires is reported so the file can shrink
 *   (`scripts/a11y-baseline.mjs` rebuilds it from a scan run).
 *
 * Another spec reuses this by importing `scanStep` / `checkAgainstBaseline`
 * and adding its file name to the `testMatch` regex in playwright.config.ts.
 */

export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']

export const BASELINE_PATH = join(dirname(fileURLToPath(import.meta.url)), 'a11y-baseline.json')

/** step -> sorted rule ids that may still fire. */
export type Baseline = Record<string, string[]>

export interface StepScan {
  step: string
  ids: string[]
  /** One line per violated rule, for the failure message. */
  details: string[]
}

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
    details: violations.map(
      (v) =>
        `${v.id} (${v.impact ?? 'n/a'}): ${v.help} - ${v.nodes.length} node(s), e.g. ${v.nodes[0]?.target.join(' ')}`,
    ),
  }
}

/** Rule ids per step that are not in the baseline (new regressions). */
export function newViolations(scan: StepScan, baseline: Baseline): string[] {
  const known = new Set(baseline[scan.step] ?? [])
  return scan.ids.filter((id) => !known.has(id))
}

/** Baseline ids of a step that no longer fire (the file can shrink). */
export function staleBaseline(scan: StepScan, baseline: Baseline): string[] {
  return (baseline[scan.step] ?? []).filter((id) => !scan.ids.includes(id))
}
