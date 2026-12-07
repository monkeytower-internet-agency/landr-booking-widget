import { expect, test, type Page } from '@playwright/test'
import {
  advisoryViolations,
  loadBaseline,
  newViolations,
  scanStep,
  staleBaseline,
  type StepScan,
} from './axe-harness'

/**
 * Accessibility ratchet (axe-core) over the whole demo booking flow.
 *
 * `?demo=kayak` answers every request locally and books nothing, so this is
 * hermetic: the two read-only template lookups are fulfilled with 404 and the
 * demo falls back to its built-in sample catalogue. Walks browse, product,
 * date, time slot, details, address and review, once per language, in the
 * `webkit-mobile` and `chromium-mobile` projects (local vite server). The clock is
 * pinned so the demo calendar (built from new Date()) has the same cells every run.
 * Baseline keys are `<lang>/<step>` (light) and `dark/<lang>/<step>` (dark mode).
 *
 * Violations already listed in e2e/a11y-baseline.json (per step, with node counts)
 * are tolerated; a new serious/critical rule or a grown count fails, and so does a
 * baseline entry that no longer fires or shrank (fix it, shrink the baseline).
 */

const LANGS = ['en', 'de'] as const

async function walk(page: Page, lang: string, theme: 'light' | 'dark', onStep: (step: string) => Promise<void>) {
  await page.route('**/api/public/templates/**', (route) =>
    route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }),
  )
  await page.clock.setFixedTime(new Date('2026-12-07T08:00:00Z')) // 09:00 Europe/Berlin
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`/?demo=kayak&lang=${lang}${theme === 'dark' ? '&theme=dark' : ''}`)
  if (theme === 'dark') await page.locator('html.dark').waitFor({ state: 'attached' })
  // `prefers-reduced-motion` does not stop the Tailwind colour transitions, and axe reads the
  // mid-transition colour of a just-clicked button (the pointer still hovers it): a flaky
  // color-contrast hit on WebKit. Freeze them so every scan sees the final colours.
  await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important}' })

  await page.getByTestId('product-row-rental').waitFor()
  await onStep('browse')

  await page.getByTestId('product-row-rental').click()
  await page.getByTestId('product-detail-book-cta-mobile').waitFor()
  await onStep('product')

  await page.getByTestId('product-detail-book-cta-mobile').click()
  const day = page.locator('button[data-day]:not([disabled])').nth(3)
  await day.waitFor()
  await onStep('date')

  await day.click()
  const slots = page.getByTestId('availability-picker-submit')
  await slots.waitFor()
  await page.locator('button:has-text(":00")').first().click()
  await onStep('time')

  await slots.click()
  await page.locator('[name="booker_first_name"]').waitFor()
  await onStep('details')

  await page.locator('[name="booker_first_name"]').fill('Ada')
  await page.locator('[name="booker_last_name"]').fill('Demo')
  await page.locator('[name="booker_email"]').fill('ada@example.com')
  await page.locator('[name="booker_phone"]').fill('+49 151 23456789')
  await page.getByTestId('details-step-submit').click()
  await page.locator('[name="booker_billing_address_line1"]').waitFor()
  await onStep('address')

  await page.locator('[name="booker_billing_address_line1"]').fill('Via Roma 1')
  await page.locator('[name="booker_billing_postal_code"]').fill('00100')
  await page.locator('[name="booker_billing_city"]').fill('Roma')
  await page.locator('[name="booker_billing_country"]').selectOption('IT')
  await page.getByTestId('address-step-submit').click()
  await page.getByTestId('review-confirm-btn').waitFor()
  await onStep('review')
}

// Light keys stay `<lang>/<step>`; the dark walk (`?theme=dark`, .dark on <html>) uses `dark/<lang>/<step>`.
const WALKS = LANGS.flatMap((lang) => (['light', 'dark'] as const).map((theme) => ({ lang, theme })))

for (const { lang, theme } of WALKS) {
  const key = theme === 'dark' ? `dark/${lang}` : lang
  test(`axe ratchet across the demo flow (${key})`, async ({ page }) => {
    const baseline = loadBaseline()
    const scans: StepScan[] = []
    await walk(page, lang, theme, async (step) => {
      // Let layout settle (fonts, sticky bars) before measuring contrast.
      await page.waitForTimeout(400)
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
      scans.push(await scanStep(page, `${key}/${step}`))
    })

    if (process.env.A11Y_WRITE_BASELINE === '1') {
      // Prints the scan; `scripts/a11y-baseline.mjs` merges the lines of all runs into the file
      // (the run may be on a remote host, so the file is not written from here).
      console.log('A11Y_SCAN ' + JSON.stringify(Object.fromEntries(scans.map((s) => [s.step, s.counts]))))
      return
    }

    const fresh = scans.flatMap((s) =>
      newViolations(s, baseline).map(
        (r) => `[${s.step}] ${r.reason}: ${s.details.find((d) => d.startsWith(r.id + ' '))}`,
      ),
    )
    // Engines differ slightly in node counts, so the baseline is generated from chromium-mobile and
    // only that project enforces shrinkage; every project still gates new/grown serious violations.
    const stale = test.info().project.name !== 'chromium-mobile' ? [] : scans.flatMap((s) => staleBaseline(s, baseline).map((m) => `[${s.step}] ${m}`))
    for (const s of scans) {
      for (const r of advisoryViolations(s, baseline)) {
        test.info().annotations.push({
          type: 'a11y-advisory',
          description: `${s.step}: ${r.reason}: ${s.details.find((d) => d.startsWith(r.id + ' '))}`,
        })
      }
    }
    expect(fresh, `new or grown serious/critical axe violations (see e2e/a11y-baseline.json):\n${fresh.join('\n')}`).toEqual([])
    expect(
      stale,
      `baseline entries that no longer fire or shrank; update e2e/a11y-baseline.json in this change:\n${stale.join('\n')}`,
    ).toEqual([])
  })
}
