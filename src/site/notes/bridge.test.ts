import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PanelToPage } from '../../../contracts/site-notes-protocol'
import { STORAGE_KEY, storeLink } from '../storage'
import { READY_TIMEOUT_MS, createBridge } from './bridge'

const WIDGET = 'https://bw.example'
const SITE = 'c'.repeat(32)
const SESSION = `s1.notes_session.${SITE}.1797200000.1.zyxwvutsrqponmlkjihgfe`

let iframe: HTMLIFrameElement
let got: PanelToPage[]
let bridge: ReturnType<typeof createBridge>

function deliver(data: unknown, origin = WIDGET, source: Window | null = iframe.contentWindow) {
  window.dispatchEvent(new MessageEvent('message', { data, origin, source }))
}

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
  iframe = document.createElement('iframe')
  document.body.append(iframe)
  got = []
  bridge = createBridge({
    win: window,
    iframe,
    widgetOrigin: WIDGET,
    panelUrl: 'about:blank',
    code: () => 'code',
    lang: 'de',
    page: () => ({ path: '/', url: 'https://site.example/', viewport: 390 }),
    onMessage: (m) => got.push(m),
  })
})

afterEach(() => {
  bridge.dispose()
  iframe.remove()
  vi.useRealTimers()
})

describe('page bridge', () => {
  it('ignores messages from another origin, another window or off-protocol', () => {
    deliver({ t: 'gone' }, 'https://evil.example')
    deliver({ t: 'gone' }, WIDGET, window)
    deliver({ t: 'whatever' })
    expect(got).toEqual([])
    deliver({ t: 'gone' })
    expect(got).toEqual([{ t: 'gone' }])
  })

  it('keeps the session code for the tab with the link\'s tier letter', () => {
    storeLink({ tier: 'd', code: 'old-code-1234' })
    deliver({ t: 'session', code: SESSION })
    expect(sessionStorage.getItem(STORAGE_KEY)).toBe(`d~${SESSION}`)
  })

  it('posts only to the widget origin', () => {
    const spy = vi.spyOn(iframe.contentWindow!, 'postMessage').mockImplementation(() => {})
    bridge.post({ t: 'send' })
    expect(spy).toHaveBeenCalledWith({ t: 'send' }, WIDGET)
  })

  it('no answer within 5 s → unreachable', () => {
    bridge.connect()
    vi.advanceTimersByTime(READY_TIMEOUT_MS + 1)
    expect(got).toEqual([{ t: 'unreachable' }])
  })
})
