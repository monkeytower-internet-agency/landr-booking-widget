/**
 * Website notes, page side: wires the UI to the panel iframe on the widget host.
 * Started by the loader (src/site/boot.ts) for every notes_* code.
 */
import type { SiteModule } from '../boot'
import { createBridge } from './bridge'
import { createNotesUi } from './ui'

export const PANEL_PATH = '/site-notes.html'

let started = false

export const notesModule: SiteModule = {
  start(ctx) {
    if (started) return
    started = true
    const panelUrl = ctx.widgetOrigin + PANEL_PATH
    // The bridge is created right after the UI; the UI only posts on user actions.
    let bridge: ReturnType<typeof createBridge> | null = null
    const ui = createNotesUi({
      lang: ctx.lang,
      panelUrl,
      post: (msg) => bridge?.post(msg),
      reconnect: () => bridge?.connect(),
    })
    if (!ui.iframe) return
    bridge = createBridge({
      win: window,
      iframe: ui.iframe,
      widgetOrigin: ctx.widgetOrigin,
      panelUrl,
      code: () => ctx.code,
      lang: ctx.lang,
      page: () => ({
        path: window.location.pathname,
        url: window.location.origin + window.location.pathname,
        viewport: window.innerWidth,
      }),
      onMessage: (msg) => {
        if (msg.t === 'session') ctx.code = msg.code
        ui.handle(msg)
      },
    })
    bridge.connect()
  },
}
