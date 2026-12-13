import { expect, test } from '@playwright/test'
import type { BrowserContext, Page, Route } from '@playwright/test'

/**
 * Website notes on the demo page against a mocked public API.
 *
 * Topology: the demo page opens on http://127.0.0.1:5175 (the "customer
 * site"); its loader line loads the loader and the panel from
 * http://localhost:5175 (the "widget host"), so page and panel are two real
 * origins. The panel calls http://api.e2e.test (VITE_API_BASE_URL of the
 * webServer), answered here by an in-memory store.
 */

const SITE_ORIGIN = 'http://127.0.0.1:5175'
const WIDGET_ORIGIN = 'http://localhost:5175'
const API = 'http://api.e2e.test/api/public/site-notes'
const SITE_ID = 'd'.repeat(32)
const LINK = `s1.notes_link.${SITE_ID}.0.1.e2eSignatureAbcdefghij`
const SESSION = `s1.notes_session.${SITE_ID}.1797200000.1.e2eSessionAbcdefghijk`
const DEMO = `${SITE_ORIGIN}/demo/site-notes.html`

// 1x1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

interface StoredFile {
  id: string
  original_name: string
  bytes: number
  width: number
  height: number
  body: Buffer
}
interface StoredNote {
  id: string
  state: string
  files: StoredFile[]
  [k: string]: unknown
}
interface Store {
  notes: Map<string, StoredNote>
  sessionBodies: { code: string; origin: string }[]
  fail: { session?: number; put?: number }
  sends: number
  /** Order of PUT bodies and page navigations, for the save-before-leave check. */
  log: string[]
}

const cors = {
  'access-control-allow-origin': WIDGET_ORIGIN,
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
}

function publicNote(n: StoredNote) {
  return { ...n, files: n.files.map(({ body: _b, ...f }) => ({ ...f, preview_url: null })) }
}

async function mockApi(context: BrowserContext): Promise<Store> {
  const store: Store = { notes: new Map(), sessionBodies: [], fail: {}, sends: 0, log: [] }
  let fileSeq = 0
  await context.route(`${API}/**`, async (route: Route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname.replace('/api/public/site-notes', '')
    const method = req.method()
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) })
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })

    if (method === 'POST' && path === '/session') {
      const body = req.postDataJSON() as { code: string; origin: string }
      store.sessionBodies.push(body)
      if (store.fail.session) return json({ error: 'x' }, store.fail.session)
      if (![LINK, SESSION].includes(body.code) || body.origin !== SITE_ORIGIN) return json({ error: 'not_found' }, 404)
      return json({
        session: SESSION,
        site: { name: 'Demo' },
        notes: [...store.notes.values()].map(publicNote),
        limits: { notes_left_today: 200, files_left_today: 60, drafts_left: 300, max_body: 4000, max_file_bytes: 20971520 },
      })
    }
    if (req.headers()['authorization'] !== `Bearer ${SESSION}`) return json({ error: 'not_found' }, 404)

    let m: RegExpMatchArray | null
    if ((m = path.match(/^\/notes\/([^/]+)$/))) {
      const id = decodeURIComponent(m[1]!)
      if (method === 'PUT') {
        if (store.fail.put) return json({ error: 'not_found' }, store.fail.put)
        const prev = store.notes.get(id)
        if (prev && prev.state !== 'draft') return json({ error: 'note_sent' }, 409)
        const note: StoredNote = { ...(req.postDataJSON() as object), id, state: 'draft', files: prev?.files ?? [] }
        store.log.push(`put:${String(note.body)}`)
        store.notes.set(id, note)
        return json(publicNote(note))
      }
      if (method === 'DELETE') {
        store.notes.delete(id)
        return json({ deleted: true })
      }
    }
    if ((m = path.match(/^\/notes\/([^/]+)\/files$/)) && method === 'POST') {
      const note = store.notes.get(decodeURIComponent(m[1]!))
      if (!note) return json({ error: 'not_found' }, 404)
      const body = req.postDataBuffer() ?? Buffer.alloc(0)
      const file: StoredFile = {
        id: `00000000-0000-4000-8000-${String(++fileSeq).padStart(12, '0')}`,
        original_name: url.searchParams.get('name') ?? '',
        bytes: body.length,
        width: 1,
        height: 1,
        body,
      }
      note.files.push(file)
      const { body: _b, ...pub } = file
      return json({ file: pub }, 201)
    }
    if ((m = path.match(/^\/notes\/([^/]+)\/files\/([^/]+)$/)) && method === 'DELETE') {
      const note = store.notes.get(decodeURIComponent(m[1]!))
      if (note) note.files = note.files.filter((f) => f.id !== m![2])
      return json({ deleted: true })
    }
    if ((m = path.match(/^\/files\/([^/]+)$/)) && method === 'GET') {
      for (const n of store.notes.values()) {
        const f = n.files.find((x) => x.id === m![1])
        if (f) return route.fulfill({ status: 200, contentType: 'image/png', headers: cors, body: f.body })
      }
      return json({ error: 'not_found' }, 404)
    }
    if (method === 'POST' && path === '/send') {
      store.sends += 1
      let sent = 0
      for (const n of store.notes.values()) if (n.state === 'draft') ((n.state = 'sent'), (sent += 1))
      return json({ sent })
    }
    return json({ error: 'not_found' }, 404)
  })
  return store
}

const pill = (page: Page) => page.locator('[data-landr-notes] .pill')
const sheetButton = (page: Page, name: string | RegExp) => page.locator('[data-landr-notes]').getByRole('button', { name })
const markers = (page: Page) => page.locator('[data-landr-notes] [data-marker]')

async function openWithLink(page: Page) {
  await page.goto(`${DEMO}#landr=d~${LINK}`)
  await expect(pill(page)).toBeVisible()
}

async function startNotes(page: Page) {
  // Notes mode may already be on (it survives reloads and page changes).
  if ((await pill(page).getAttribute('aria-pressed')) !== 'true') await pill(page).click()
  await expect(page.getByText('Tippt auf einen Text oder ein Bild.')).toBeVisible()
}

async function pinTextNote(page: Page, store: Store, text: string) {
  await page.getByText('Zu unseren Touren').click()
  const area = page.locator('[data-landr-notes] textarea')
  await expect(area).toBeVisible()
  await area.fill(text)
  await expect(page.locator('[data-landr-notes] [data-save]')).toHaveText('gespeichert')
  expect([...store.notes.values()].some((n) => n.body === text)).toBe(true)
  await sheetButton(page, 'Fertig').click()
}

test.describe('website notes', () => {
  test('a page without a code requests nothing from the widget host', async ({ page, context }) => {
    await mockApi(context)
    const widgetRequests: string[] = []
    page.on('request', (r) => {
      if (r.url().startsWith(WIDGET_ORIGIN) || r.url().startsWith('http://api.e2e.test')) widgetRequests.push(r.url())
    })
    await page.goto(DEMO)
    await page.waitForLoadState('networkidle')
    expect(widgetRequests).toEqual([])
    await expect(page.locator('[data-landr-notes]')).toHaveCount(0)
  })

  test('pin a text note: the link is not followed and marker 1 shows', async ({ page, context }) => {
    const store = await mockApi(context)
    await openWithLink(page)
    expect(page.url()).toBe(DEMO)
    expect(await page.evaluate(() => sessionStorage.getItem('landr.site'))).toBe(`d~${LINK}`)
    await expect.poll(() => store.sessionBodies[0]).toEqual({ code: LINK, origin: SITE_ORIGIN })
    await startNotes(page)
    await pinTextNote(page, store, 'Bitte "Touren" fett schreiben')
    expect(page.url()).toBe(DEMO)
    await expect(markers(page)).toHaveText(['1'])
  })

  test('replace a picture, reload keeps both notes and the preview, then send', async ({ page, context, browserName }) => {
    const store = await mockApi(context)
    await openWithLink(page)
    await startNotes(page)
    await pinTextNote(page, store, 'Text kürzer')

    await page.locator('picture img').click()
    await expect(page.locator('[data-landr-notes] [data-card="picture"]')).toBeVisible()
    const panel = page.frameLocator('[data-landr-notes] iframe')
    await expect(panel.getByRole('button', { name: 'Neues Bild wählen' })).toBeVisible()
    await panel.locator('#file').setInputFiles({ name: 'neues-boot.png', mimeType: 'image/png', buffer: PNG })
    await expect(page.locator('picture img')).toHaveAttribute('src', /^blob:/)
    await sheetButton(page, 'Fertig').click()
    const badge = page.locator('[data-landr-notes] [data-badge]')
    await expect(badge).toContainText('Euer Vorschlag')
    await expect(badge.getByRole('button', { name: 'Vorher' })).toBeVisible()
    await expect(badge.getByRole('button', { name: 'Nachher' })).toBeVisible()
    await badge.getByRole('button', { name: 'Vorher' }).click()
    await expect(page.locator('picture img')).toHaveAttribute('src', '/landr-mark.svg')
    // A second click un-picks Vorher: back to the suggestion.
    await badge.getByRole('button', { name: 'Vorher' }).click()
    await expect(page.locator('picture img')).toHaveAttribute('src', /^blob:/)
    const picNote = [...store.notes.values()].find((n) => n.kind === 'picture')!
    expect(picNote.files).toHaveLength(1)
    expect(picNote.files[0]!.original_name).toBe('neues-boot.png')
    // WebKit does not hand Blob request bodies to route handlers; Chromium does.
    if (browserName === 'chromium') expect(picNote.files[0]!.body.equals(PNG)).toBe(true)
    await expect(markers(page)).toHaveText(['1', '2'])

    await page.reload()
    await expect(pill(page)).toBeVisible()
    await expect(markers(page)).toHaveText(['1', '2'])
    await expect(page.locator('picture img')).toHaveAttribute('src', /^blob:/)
    await expect(page.locator('[data-landr-notes] [data-badge]')).toContainText('Euer Vorschlag')

    await startNotes(page)
    await sheetButton(page, /^Liste/).click()
    await expect(page.locator('[data-landr-notes] [data-note]')).toHaveCount(2)
    await sheetButton(page, 'Absenden').click()
    await expect(page.locator('[data-landr-notes] [data-status="sent"]')).toContainText('Eure 2 Wünsche sind bei uns')
    expect(store.sends).toBe(1)
    expect([...store.notes.values()].every((n) => n.state === 'sent')).toBe(true)
    await expect(sheetButton(page, 'Absenden')).toBeDisabled()
  })

  test('send one note: "Eure 1 Wünsche sind bei uns"', async ({ page, context }) => {
    const store = await mockApi(context)
    await openWithLink(page)
    await startNotes(page)
    await sheetButton(page, 'Ganze Seite').click()
    await page.locator('[data-landr-notes] textarea').fill('Mehr Bilder vom Wasser')
    await expect(page.locator('[data-landr-notes] [data-save]')).toHaveText('gespeichert')
    await sheetButton(page, 'Fertig').click()
    await sheetButton(page, /^Liste/).click()
    await sheetButton(page, 'Absenden').click()
    await expect(page.locator('[data-landr-notes] [data-status="sent"]')).toContainText('Eure 1 Wünsche sind bei uns')
    expect(store.sends).toBe(1)
  })

  test('a menu link tapped right after typing saves the text before the page changes', async ({ page, context }) => {
    const store = await mockApi(context)
    page.on('request', (r) => {
      if (r.isNavigationRequest() && r.url().endsWith('/demo/site-notes-2.html')) store.log.push('nav')
    })
    await openWithLink(page)
    await startNotes(page)
    await page.getByText('Mit dem Kajak durch die Mangroven').click()
    await page.locator('[data-landr-notes] textarea').fill('Gerade getippt, sofort weiter')
    // Well within the 1 s autosave delay.
    await page.locator('nav').getByRole('link', { name: 'Touren' }).click()
    await page.waitForURL(`${SITE_ORIGIN}/demo/site-notes-2.html`)
    const put = store.log.indexOf('put:Gerade getippt, sofort weiter')
    expect(put).toBeGreaterThanOrEqual(0)
    expect(put).toBeLessThan(store.log.indexOf('nav'))
  })

  test('a link that no longer works shows one card and the drafts stay', async ({ page, context }) => {
    const store = await mockApi(context)
    await openWithLink(page)
    await startNotes(page)
    await pinTextNote(page, store, 'Bleibt sichtbar')
    store.fail.put = 404
    await page.getByText('Zu unseren Touren').click()
    await page.locator('[data-landr-notes] textarea').fill('Bleibt sichtbar, auch jetzt')
    await expect(page.locator('[data-landr-notes] [data-status="gone"]')).toBeVisible()
    await expect(page.locator('[data-landr-notes] [data-status]')).toHaveCount(1)
    await expect(page.getByText('Dieser Link ist abgelaufen.')).toBeVisible()
    await expect(page.locator('[data-landr-notes] [data-note]')).toContainText('Bleibt sichtbar, auch jetzt')
    await expect(markers(page)).toHaveText(['1'])
  })

  test('the panel is unreachable for a moment: card, then reconnect', async ({ page, context }) => {
    const store = await mockApi(context)
    store.fail.session = 503
    await page.goto(`${DEMO}#landr=d~${LINK}`)
    await expect(page.locator('[data-landr-notes] [data-status="unreachable"]')).toBeVisible()
    store.fail.session = undefined
    await sheetButton(page, 'Neu verbinden').click()
    await expect(page.getByText('Tippt auf einen Text oder ein Bild.')).toBeVisible()
    await expect(page.locator('[data-landr-notes] [data-status]')).toHaveCount(0)
    expect(store.sessionBodies.every((b) => b.origin === SITE_ORIGIN)).toBe(true)
  })

  test('the menu keeps working in notes mode; the next page shows only its own notes, still in notes mode', async ({
    page,
    context,
  }) => {
    const store = await mockApi(context)
    await openWithLink(page)
    await startNotes(page)
    await pinTextNote(page, store, 'Auf der Startseite')
    // The site menu (nav) is not captured: the link navigates.
    await page.locator('nav').getByRole('link', { name: 'Touren' }).click()
    await page.waitForURL(`${SITE_ORIGIN}/demo/site-notes-2.html`)
    // Notes mode survived the page change: bar and pill are there without a tap.
    await expect(page.getByText('Tippt auf einen Text oder ein Bild.')).toBeVisible()
    await expect(pill(page)).toBeVisible()
    await expect(pill(page)).toHaveAttribute('aria-pressed', 'true')
    await expect(markers(page)).toHaveCount(0)
    // A tap on page content still opens a note here.
    await page.getByText('Sonnenaufgang, Mangroven, Nachttour.').click()
    await expect(page.locator('[data-landr-notes] [data-card="text"]')).toBeVisible()
    await sheetButton(page, 'Fertig').click()
    await sheetButton(page, /^Liste/).click()
    await expect(page.getByText('1 weitere auf anderen Seiten')).toBeVisible()
  })
})
