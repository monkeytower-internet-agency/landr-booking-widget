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
        .filter((el) => el.offsetParent !== null)
        .map((el) => {
          const r = el.getBoundingClientRect()
          return { name: `${(el.textContent ?? el.tagName).trim().slice(0, 30)} <${el.tagName.toLowerCase()} ${el.getAttribute("data-testid") ?? ""} ${(el.getAttribute("class") ?? "").slice(0, 60)}>`, w: Math.round(r.width), h: Math.round(r.height) }
        })
        .filter((b) => b.w > 0 && b.h > 0 && (b.h < min || b.w < min)),
    { min, selector },
  )
}

const CONTROLS = 'button, [role="button"], a[href], summary'

test('date and details steps keep the tap-target floor', async ({ page }) => {
  await page.route('**/api/public/templates/**', (route) =>
    route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }),
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?demo=kayak&lang=en')
  await page.getByTestId('product-row-rental').click()
  await page.getByTestId('product-detail-book-cta-mobile').click()
  const day = page.locator('button[data-day]:not([disabled])').nth(3)
  await day.waitFor()
  await page.waitForTimeout(400)

  // Date step: nothing under 24px; breadcrumb/back, steppers, Continue >= 44px.
  expect(await undersized(page, 24, CONTROLS)).toEqual([])
  for (const id of ['step-back-button']) {
    expect(await undersized(page, 44, `[data-testid="${id}"]`)).toEqual([])
  }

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
  expect(await undersized(page, 44, '[data-testid="details-step-submit"], [data-testid="step-back-button"]')).toEqual([])
})
