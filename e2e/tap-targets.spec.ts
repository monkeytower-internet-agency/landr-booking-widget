import { expect, test, type Page } from '@playwright/test'

/**
 * Tap-target floor on the mobile projects (WCAG 2.2 target size): on the date
 * and details steps no visible control is under 24x24px, and the primary
 * actions (Continue, steppers, time slots, chips, back) are at least 44px tall.
 * Runs against the hermetic demo flow, like a11y.spec.ts.
 */

async function undersized(page: Page, min: number, selector: string) {
  return page.evaluate(
    ({ min, selector }) =>
      Array.from(document.querySelectorAll<HTMLElement>(selector))
        // offsetParent is null for position:fixed controls (the mobile Book now
        // bar), so judge visibility by computed style + a non-zero rect instead.
        .filter((el) => {
          const cs = getComputedStyle(el)
          const r = el.getBoundingClientRect()
          return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0
        })
        .map((el) => {
          const r = el.getBoundingClientRect()
          return { name: `${(el.textContent ?? el.tagName).trim().slice(0, 30)} <${el.tagName.toLowerCase()} ${el.getAttribute("data-testid") ?? ""} ${(el.getAttribute("class") ?? "").slice(0, 60)}>`, w: Math.round(r.width), h: Math.round(r.height) }
        })
        .filter((b) => b.w > 0 && b.h > 0 && (b.h < min || b.w < min)),
    { min, selector },
  )
}

/** Guards the 44px checks against passing vacuously on an empty match. */
async function expectMeasured(page: Page, selector: string) {
  expect(await page.locator(selector).count()).toBeGreaterThan(0)
}

const CONTROLS =
  'button, [role="button"], a[href], summary, select, [role="switch"], [role="checkbox"], [role="tab"]'

test('date and details steps keep the tap-target floor', async ({ page }) => {
  await page.route('**/api/public/templates/**', (route) =>
    route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }),
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?demo=kayak&lang=en')
  // Catalogue: the grid/list ViewToggle (when shown) meets the 44px floor.
  await page.getByTestId('view-toggle').waitFor()
  await expectMeasured(page, '[data-testid^="view-toggle-"]')
  expect(await undersized(page, 44, '[data-testid^="view-toggle-"]')).toEqual([])
  await page.getByTestId('product-row-rental').click()
  // The fixed mobile Book now bar is measured too (not dropped as offsetParent-less).
  const bookCta = page.getByTestId('product-detail-book-cta-mobile')
  await bookCta.waitFor()
  expect(await undersized(page, 44, '[data-testid="product-detail-book-cta-mobile"]')).toEqual([])
  await bookCta.click()
  const day = page.locator('button[data-day]:not([disabled])').nth(3)
  await day.waitFor()
  await page.waitForTimeout(400)

  // Date step: nothing under 24px; breadcrumb/back, steppers, Continue >= 44px.
  expect(await undersized(page, 24, CONTROLS)).toEqual([])
  for (const id of ['step-back-button']) {
    expect(await undersized(page, 44, `[data-testid="${id}"]`)).toEqual([])
  }
  await page.getByTestId('party-size-stepper').waitFor()
  await expectMeasured(page, '[data-testid="party-size-decrease"], [data-testid="party-size-increase"]')
  expect(await undersized(page, 44, '[data-testid="party-size-decrease"], [data-testid="party-size-increase"]')).toEqual([])

  await day.click()
  const submit = page.getByTestId('availability-picker-submit')
  await submit.waitFor()
  await page.locator('button:has-text(":00")').first().click()
  expect(await undersized(page, 24, CONTROLS)).toEqual([])
  expect(await undersized(page, 44, '[data-testid="availability-picker-submit"], [aria-pressed]')).toEqual([])

  await submit.click()
  await page.locator('[name="booker_first_name"]').waitFor()
  await page.waitForTimeout(400)
  expect(await undersized(page, 24, CONTROLS)).toEqual([])
  expect(await undersized(page, 44, '[data-testid="details-step-submit"], [data-testid="step-back-button"], select')).toEqual([])

  // Billing step: the native country select is a 44px target below md.
  await page.locator('[name="booker_first_name"]').fill('Tap')
  await page.locator('[name="booker_last_name"]').fill('Target')
  await page.locator('[name="booker_email"]').fill('tap@example.com')
  await page.locator('[name="booker_phone"]').fill('+491701234567')
  await page.getByTestId('details-step-submit').click()
  const country = page.locator('#booker-billing-country')
  await country.waitFor()
  await page.waitForTimeout(400)
  expect(await undersized(page, 44, '#booker-billing-country')).toEqual([])
  expect((await country.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
})
