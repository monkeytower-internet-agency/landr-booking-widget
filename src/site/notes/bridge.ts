/**
 * Website notes, page side of the message channel to the panel iframe.
 * Accepts a message only when it comes from the widget origin, from our own
 * iframe's window, and passes the protocol guard. Posts only to the widget
 * origin, never to '*'.
 */
import { PROTOCOL_V, isPanelToPage } from '../../../contracts/site-notes-protocol'
import type { PageInfo, PageToPanel, PanelToPage, UiLang } from '../../../contracts/site-notes-protocol'
import { storeCode } from '../storage'

export const READY_TIMEOUT_MS = 5000
const HELLO_EVERY_MS = 1000

export interface BridgeOptions {
  win: Window
  iframe: HTMLIFrameElement
  widgetOrigin: string
  panelUrl: string
  code: () => string
  lang: UiLang
  page: () => PageInfo
  onMessage: (msg: PanelToPage) => void
}

export interface Bridge {
  post(msg: PageToPanel): void
  /** (Re)load the panel and say hello until it answers; `unreachable` after 5 s of silence. */
  connect(): void
  dispose(): void
}

export function createBridge(o: BridgeOptions): Bridge {
  let answered = false
  let helloTimer: ReturnType<typeof setInterval> | undefined
  let readyTimer: ReturnType<typeof setTimeout> | undefined

  const stopTimers = () => {
    clearInterval(helloTimer)
    clearTimeout(readyTimer)
  }

  const post = (msg: PageToPanel) => {
    o.iframe.contentWindow?.postMessage(msg, o.widgetOrigin)
  }

  const hello = () =>
    post({ t: 'hello', v: PROTOCOL_V, code: o.code(), lang: o.lang, page: o.page() })

  const onMessage = (e: MessageEvent) => {
    if (e.origin !== o.widgetOrigin) return
    if (!o.iframe.contentWindow || e.source !== o.iframe.contentWindow) return
    if (!isPanelToPage(e.data)) return
    const msg = e.data
    if (!answered) {
      answered = true
      clearInterval(helloTimer)
    }
    if (msg.t === 'ready' || msg.t === 'gone' || msg.t === 'unreachable' || msg.t === 'busy') clearTimeout(readyTimer)
    if (msg.t === 'session') storeCode(msg.code)
    o.onMessage(msg)
  }

  const onLoad = () => {
    if (answered) return
    hello()
    clearInterval(helloTimer)
    helloTimer = setInterval(() => (answered ? clearInterval(helloTimer) : hello()), HELLO_EVERY_MS)
  }

  o.win.addEventListener('message', onMessage)
  o.iframe.addEventListener('load', onLoad)

  return {
    post,
    connect() {
      stopTimers()
      answered = false
      readyTimer = setTimeout(() => {
        clearInterval(helloTimer)
        o.onMessage({ t: 'unreachable' })
      }, READY_TIMEOUT_MS)
      // Reload in place (never move the iframe: moving it reloads it anyway).
      o.iframe.src = o.panelUrl
    },
    dispose() {
      stopTimers()
      o.win.removeEventListener('message', onMessage)
      o.iframe.removeEventListener('load', onLoad)
    },
  }
}
