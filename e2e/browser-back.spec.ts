import { expect, test } from '@playwright/test'

/**
 * Browser Back goes one step back (landr-qhv5k.11). Hermetic: `?demo=kayak`
 * answers every request locally (same setup as the a11y walk). Runs in the
 * mobile projects against the local vite server.
 */
test('history Back returns one step at a time instead of leaving the page', async ({ page }) => {
  await page.route('**/api/public/templates/**', (route) =>
    route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }),
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?demo=kayak&lang=en')

  await page.getByTestId('product-row-rental').waitFor()
  await page.getByTestId('product-row-rental').click()
  await page.getByTestId('product-detail-book-cta-mobile').waitFor()
  await page.getByTestId('product-detail-book-cta-mobile').click()
  const day = page.locator('button[data-day]:not([disabled])').nth(3)
  await day.waitFor()
  await day.click()
  await page.getByTestId('availability-picker-submit').waitFor()
  await page.locator('button:has-text(":00")').first().click()
  await page.getByTestId('availability-picker-submit').click()
  await page.locator('[name="booker_first_name"]').waitFor()

  // Details -> dates -> product -> browse, one Back each.
  await page.goBack()
  await expect(page.getByTestId('availability-picker-submit')).toBeVisible()
  await page.goBack()
  await expect(page.getByTestId('product-detail-book-cta-mobile')).toBeVisible()
  await page.goBack()
  await expect(page.getByTestId('product-row-rental')).toBeVisible()

  // Forward walks the same way.
  await page.goForward()
  await expect(page.getByTestId('product-detail-book-cta-mobile')).toBeVisible()
})

test('in-app Back pops history, so the next browser Back does not reopen the left step', async ({ page }) => {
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

  // The widget's own Back button (details -> dates) ...
  await page.getByTestId('step-back-button').first().click()
  await expect(page.getByTestId('availability-picker-submit')).toBeVisible()
  // ... then browser Back lands on the product, not on details again.
  await page.goBack()
  await expect(page.getByTestId('product-detail-book-cta-mobile')).toBeVisible()
})
