#!/usr/bin/env node
// Rebuilds e2e/a11y-baseline.json from a scan run (rule -> max node count per <lang>/<step>):
// Keys are <lang>/<step>. Generate from chromium-mobile ONLY (the project that enforces shrinkage);
// webkit counts above the baseline then fail as growth, as intended. Merging is max per rule.
//   A11Y_WRITE_BASELINE=1 npx playwright test e2e/a11y.spec.ts --project=chromium-mobile --workers=1 | node scripts/a11y-baseline.mjs
// Rule ids and counts only ever leave the file by being fixed: review the diff before committing.
import { readFileSync, writeFileSync } from 'node:fs'

const out = {}
for (const line of readFileSync(0, 'utf8').split('\n')) {
  const at = line.indexOf('A11Y_SCAN ')
  if (at < 0) continue
  for (const [step, counts] of Object.entries(JSON.parse(line.slice(at + 10)))) {
    out[step] ??= {}
    for (const [id, n] of Object.entries(counts)) out[step][id] = Math.max(out[step][id] ?? 0, n)
  }
}
if (!Object.keys(out).length) {
  console.error('no A11Y_SCAN lines on stdin')
  process.exit(1)
}
const sorted = Object.fromEntries(
  Object.entries(out).map(([step, c]) => [step, Object.fromEntries(Object.entries(c).sort(([a], [b]) => a.localeCompare(b)))]),
)
writeFileSync(new URL('../e2e/a11y-baseline.json', import.meta.url), JSON.stringify(sorted, null, 2) + '\n')
