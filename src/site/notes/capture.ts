/**
 * Website notes: capture-phase listeners for notes mode. While the mode is on,
 * a tap on the page opens a note for what was tapped and never follows a link,
 * submits a form or reaches the site's own handlers. Taps inside our own UI
 * (the shadow host) pass through untouched.
 */
import { targetOf } from './resolve'

export interface Capture {
  setActive(on: boolean): void
  isActive(): boolean
  dispose(): void
}

const BLOCKED = ['click', 'auxclick', 'dblclick', 'submit'] as const

export function installCapture(
  doc: Document,
  host: Element,
  onPick: (el: Element) => void,
  onHover?: (el: Element | null) => void,
): Capture {
  let active = false

  const ours = (e: Event): boolean => e.composedPath().includes(host)

  const block = (e: Event) => {
    if (!active || ours(e)) return
    e.preventDefault()
    e.stopPropagation()
    e.stopImmediatePropagation()
    if (e.type !== 'click') return
    const t = e.target
    const el = t instanceof Element ? t : t instanceof Node ? t.parentElement : null
    if (el && el !== doc.documentElement && el !== doc.body) onPick(targetOf(el))
  }

  const hover = (e: Event) => {
    if (!active || !onHover) return
    if (ours(e)) return onHover(null)
    const t = e.target
    onHover(t instanceof Element && t !== doc.documentElement && t !== doc.body ? targetOf(t) : null)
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
