import { expect, test, type Page } from '@playwright/test'
import {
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
 * `webkit-mobile` and `chromium-mobile` projects (local vite server).
 *
 * Violations already listed in e2e/a11y-baseline.json (per step) are tolerated;
 * anything else fails. Fixing one means deleting its entry from the baseline.
 */

const LANGS = ['en', 'de'] as const

async function walk(page: Page, lang: string, onStep: (step: string) => Promise<void>) {
  await page.route('**/api/public/templates/**', (route) =>
    route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }),
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`/?demo=kayak&lang=${lang}`)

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

for (const lang of LANGS) {
  test(`axe ratchet across the demo flow (${lang})`, async ({ page }) => {
    const baseline = loadBaseline()
    const scans: StepScan[] = []
    await walk(page, lang, async (step) => {
      // Let layout settle (fonts, sticky bars) before measuring contrast.
      await page.waitForTimeout(400)
      scans.push(await scanStep(page, step))
    })

    if (process.env.A11Y_WRITE_BASELINE === '1') {
      // Prints the scan; `scripts/a11y-baseline.mjs` merges the lines of all runs into the file
      // (the run may be on a remote host, so the file is not written from here).
      console.log('A11Y_SCAN ' + JSON.stringify(Object.fromEntries(scans.map((s) => [s.step, s.ids]))))
      return
    }

    const fresh = scans.flatMap((s) =>
      newViolations(s, baseline).map((id) => `[${s.step}] ${s.details.find((d) => d.startsWith(id + ' '))}`),
    )
    for (const s of scans) {
      const stale = staleBaseline(s, baseline)
      if (stale.length) {
        test.info().annotations.push({
          type: 'a11y-baseline-shrink',
          description: `${s.step}: ${stale.join(', ')} no longer fire(s); remove from e2e/a11y-baseline.json`,
        })
      }
    }
    expect(fresh, `new axe violations (not in e2e/a11y-baseline.json):\n${fresh.join('\n')}`).toEqual([])
  })
}
