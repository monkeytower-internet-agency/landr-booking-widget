import { expect, test, type Page } from '@playwright/test'

/**
 * iOS Safari zooms the page when a focused control has a computed font-size under 16px.
 * On the mobile projects (webkit-mobile = the real iOS engine) every visible
 * input/select/textarea on the details and billing steps must compute to >= 16px.
 * Hermetic demo flow, like a11y.spec.ts. The demo flow has no operator custom form;
 * its controls share the text-base md:text-sm class string guarded by the vitest
 * class-string check.
 */

async function fontSizes(page: Page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('input, select, textarea'))
      .filter((el) => {
        const cs = getComputedStyle(el)
        const r = el.getBoundingClientRect()
        const type = el.getAttribute('type')
        return (
          cs.display !== 'none' &&
          cs.visibility !== 'hidden' &&
          r.width > 0 &&
          r.height > 0 &&
          type !== 'hidden' &&
          type !== 'checkbox' &&
          type !== 'radio'
        )
      })
      .map((el) => ({
        control: `${el.tagName.toLowerCase()}${el.getAttribute('name') ? `[name=${el.getAttribute('name')}]` : ''}`,
        size: parseFloat(getComputedStyle(el).fontSize),
      })),
  )
}

test('details and billing controls compute to a 16px font-size', async ({ page }) => {
  await page.route('**/api/public/templates/**', (route) =>
    route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }),
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?demo=kayak&lang=en')
  await page.getByTestId('product-row-rental').click()
  await page.getByTestId('product-detail-book-cta-mobile').click()
  const day = page.locator('button[data-day]:not([disabled])').nth(3)
  await day.waitFor()
  await day.click()
  await page.getByTestId('availability-picker-submit').waitFor()
  await page.locator('button:has-text(":00")').first().click()
  await page.getByTestId('availability-picker-submit').click()
  await page.locator('[name="booker_first_name"]').waitFor()
  await page.waitForTimeout(400)

  const details = await fontSizes(page)
  expect(details.length).toBeGreaterThan(0)
  expect(details.filter((c) => c.size < 16)).toEqual([])

  await page.locator('[name="booker_first_name"]').fill('Ada')
  await page.locator('[name="booker_last_name"]').fill('Demo')
  await page.locator('[name="booker_email"]').fill('ada@example.com')
  await page.locator('[name="booker_phone"]').fill('+49 151 23456789')
  await page.getByTestId('details-step-submit').click()
  await page.locator('[name="booker_billing_country"]').waitFor()
  await page.waitForTimeout(400)

  const billing = await fontSizes(page)
  expect(billing.map((c) => c.control)).toContain('select[name=booker_billing_country]')
  expect(billing.filter((c) => c.size < 16)).toEqual([])
})
