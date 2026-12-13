/**
 * Website notes: capture-phase listeners for notes mode. While the mode is on,
 * a tap is decided in this order:
 * 1. inside our own UI (the shadow host): the UI's, untouched;
 * 2. inside an element with data-landr-id / data-landr-media: opens the note
 *    for that block or picture and never follows a link;
 * 3. otherwise inside the site's menu (nav, [role="navigation"], header,
 *    footer, [data-landr-nav]): passes through, so links navigate and the
 *    mobile menu button opens the menu. Only when `onMenuLink` takes a link
 *    (unsaved changes: save first, then go) is the tap held back;
 * 4. anything else: opens a note and never follows a link, submits a form or
 *    reaches the site's own handlers.
 */
import { targetOf } from './resolve'

export interface Capture {
  setActive(on: boolean): void
  isActive(): boolean
  dispose(): void
}

const BLOCKED = ['click', 'auxclick', 'dblclick', 'submit'] as const
export const MARKED = '[data-landr-id], [data-landr-media]'
export const SITE_MENU = 'nav, [role="navigation"], header, footer, [data-landr-nav]'

/** Rule 3: a tap the site's menu keeps (outside any marked block). */
export function isMenuTap(el: Element): boolean {
  return !el.closest(MARKED) && !!el.closest(SITE_MENU)
}

/** A same-tab, unmodified primary click on a link (one the browser would follow here). */
function plainLinkClick(e: Event, el: Element): boolean {
  const a = el.closest('a[href]')
  if (!(a instanceof HTMLAnchorElement) || e.defaultPrevented) return false
  const m = e as MouseEvent
  if (m.button !== 0 || m.ctrlKey || m.metaKey || m.shiftKey || m.altKey) return false
  if (a.hasAttribute('download')) return false
  const target = a.getAttribute('target')
  return !target || target === '_self'
}

function elementOf(t: EventTarget | null): Element | null {
  return t instanceof Element ? t : t instanceof Node ? t.parentElement : null
}

export function installCapture(
  doc: Document,
  host: Element,
  onPick: (el: Element) => void,
  onHover?: (el: Element | null) => void,
  onMenuLink?: (a: HTMLAnchorElement) => boolean,
): Capture {
  let active = false

  const ours = (e: Event): boolean => e.composedPath().includes(host)

  const block = (e: Event) => {
    if (!active || ours(e)) return
    const el = elementOf(e.target)
    if (el && isMenuTap(el)) {
      if (e.type === 'click' && onMenuLink && plainLinkClick(e, el)) {
        const a = el.closest('a[href]') as HTMLAnchorElement
        if (onMenuLink(a)) {
          e.preventDefault()
          e.stopPropagation()
          e.stopImmediatePropagation()
        }
      }
      return
    }
    e.preventDefault()
    e.stopPropagation()
    e.stopImmediatePropagation()
    if (e.type !== 'click') return
    if (el && el !== doc.documentElement && el !== doc.body) onPick(targetOf(el))
  }

  const hover = (e: Event) => {
    if (!active || !onHover) return
    if (ours(e)) return onHover(null)
    const el = elementOf(e.target)
    onHover(el && el !== doc.documentElement && el !== doc.body && !isMenuTap(el) ? targetOf(el) : null)
  }

  for (const type of BLOCKED) doc.addEventListener(type, block, true)
  doc.addEventListener('pointerover', hover, true)

  return {
    setActive(on) {
      active = on
      if (!on) onHover?.(null)
    },
    isActive: () => active,
    dispose() {
      for (const type of BLOCKED) doc.removeEventListener(type, block, true)
      doc.removeEventListener('pointerover', hover, true)
    },
  }
}
