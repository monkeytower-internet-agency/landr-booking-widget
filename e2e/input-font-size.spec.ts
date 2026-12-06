import { expect, test, type Page } from '@playwright/test'
import { mockEstimate, mockEvaluateOffers, mockOperatorSettings, mockProductGroups, mockProducts } from '../src/api/mocks'

/**
 * iOS Safari zooms the page when a focused control has a computed font-size under 16px.
 * On the mobile projects (webkit-mobile = the real iOS engine) every visible
 * input/select/textarea on the details and billing steps must compute to >= 16px.
 * Hermetic, like a11y.spec.ts: the demo flow covers details and billing; a second walk
 * fulfils every /api/public call in-spec with a product flow that carries one operator
 * custom form (text input, select, textarea), so CustomFormStep renders and is measured too.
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

const TOKEN = 'e2e-font-token'
const PRODUCT_ID = '00000000-0000-0000-0000-0000000000f1'
const DAY_MS = 86_400_000
const iso = (d: Date) => d.toISOString().slice(0, 10)

const field = (key: string, field_type: string, position: number, options: unknown = null) => ({
  key,
  field_type,
  label: `Field ${key}`,
  label_localized: null,
  help_text: null,
  help_text_localized: null,
  required: false,
  position,
  options,
  validation: null,
  visibility_rule: null,
  scope: 'booking',
})

const FLOW = {
  guest_attributes: [],
  steps: [
    {
      kind: 'custom_form',
      position: 1,
      form: {
        key: 'e2e_font_form',
        version: 1,
        name: 'E2E form',
        name_localized: null,
        fields: [
          field('note_text', 'text', 1),
          field('pick', 'select', 2, [
            { value: 'a', label: 'Option A', label_localized: null },
            { value: 'b', label: 'Option B', label_localized: null },
          ]),
          field('note_area', 'textarea', 3),
        ],
      },
    },
  ],
}

test('custom-form text, select and textarea compute to a 16px font-size', async ({ page }) => {
  const product = {
    ...mockProducts()[0],
    product_id: PRODUCT_ID,
    slug: 'e2e-font',
    name: 'Font Flight',
    name_localized: null,
    service_time_shape: 'single_date' as const,
    is_contiguous: false,
    duration_minutes: null,
  }
  const settings = { ...mockOperatorSettings('e2e'), widget_catalog_layout: 'expanded' }
  await page.route('**/api/public/**', async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname
    const json = (body: unknown) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(body),
      })
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': '*',
          'access-control-allow-methods': '*',
        },
      })
    }
    if (path.endsWith('/product-groups')) return json(mockProductGroups(TOKEN))
    if (path.endsWith('/products')) return json([product])
    if (path.endsWith('/settings')) return json(settings)
    if (path.endsWith('/flow')) return json(FLOW)
    if (path.endsWith('/estimate')) return json(mockEstimate(PRODUCT_ID, route.request().postDataJSON()))
    if (path.endsWith('/offers/evaluate')) return json(mockEvaluateOffers(route.request().postDataJSON()))
    if (path.endsWith('/availability')) {
      const from = Date.parse(url.searchParams.get('from') ?? '')
      const to = Date.parse(url.searchParams.get('to') ?? '')
      const slots = []
      const tomorrow = Date.parse(iso(new Date(Date.now() + DAY_MS)))
      for (let t = Math.max(from, tomorrow); t <= to; t += DAY_MS) {
        slots.push({
          availability_id: `a-${t}`,
          date: iso(new Date(t)),
          start_time: '09:00',
          end_time: '17:00',
          capacity: 6,
          capacity_reserved: 0,
          available_seats: 6,
          status: 'open',
        })
      }
      return json(slots)
    }
    return json([])
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`/?w=${TOKEN}&product=e2e-font&start=dates&lang=en`)
  const day = page.locator('[data-slot="calendar"] td button:not([disabled])').first()
  await day.click()
  await page.getByTestId('single-date-selected').waitFor()
  await page.getByTestId('single-date-picker-submit').click()
  await page.locator('[name="booker_first_name"]').waitFor()
  await page.locator('[name="booker_first_name"]').fill('Ada')
  await page.locator('[name="booker_last_name"]').fill('Demo')
  await page.locator('[name="booker_email"]').fill('ada@example.com')
  await page.locator('[name="booker_phone"]').fill('+49 151 23456789')
  await page.getByTestId('details-step-submit').click()
  await page.getByTestId('cf-field-note_text').waitFor()
  await page.waitForTimeout(400)

  const sizes = await fontSizes(page)
  const custom = ['note_text', 'pick', 'note_area']
  for (const key of custom) {
    const id = await page.getByTestId(`cf-field-${key}`).evaluate((el) => el.id)
    expect(id, `custom-form control ${key} rendered`).toBeTruthy()
  }
  const measured = await page.evaluate(
    (keys) => keys.map((k) => parseFloat(getComputedStyle(document.querySelector(`[data-testid="cf-field-${k}"]`)!).fontSize)),
    custom,
  )
  expect(measured).toHaveLength(3)
  expect(measured.filter((s) => !(s >= 16))).toEqual([])
  expect(sizes.filter((c) => c.size < 16)).toEqual([])
})
