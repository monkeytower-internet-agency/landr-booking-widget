#!/usr/bin/env node
// Rebuilds e2e/a11y-baseline.json from a scan run (union over projects and languages):
//   A11Y_WRITE_BASELINE=1 npx playwright test e2e/a11y.spec.ts --project=webkit-mobile --project=chromium-mobile --workers=1 | node scripts/a11y-baseline.mjs
// Rule ids only ever leave the file by being fixed: review the diff before committing.
import { readFileSync, writeFileSync } from 'node:fs'

const out = {}
for (const line of readFileSync(0, 'utf8').split('\n')) {
  const at = line.indexOf('A11Y_SCAN ')
  if (at < 0) continue
  for (const [step, ids] of Object.entries(JSON.parse(line.slice(at + 10)))) {
    out[step] = [...new Set([...(out[step] ?? []), ...ids])].sort()
  }
}
if (!Object.keys(out).length) {
  console.error('no A11Y_SCAN lines on stdin')
  process.exit(1)
}
const sorted = out
writeFileSync(new URL('../e2e/a11y-baseline.json', import.meta.url), JSON.stringify(sorted, null, 2) + '\n')
