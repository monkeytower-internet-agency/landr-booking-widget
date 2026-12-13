/**
 * Website notes: find the thing a tap meant, describe it so it can be found
 * again (after a reload, and by staff applying the wish), and find it again.
 *
 * Priority: a picture with `data-landr-media`, then the nearest block with
 * `data-landr-id`, then a CSS path plus a text excerpt of at most 200 chars.
 */
import type { Anchor, AnchorTarget } from '../../../contracts/site-notes-protocol'

export const EXCERPT_MAX = 200

const TEXT_BLOCKS = 'p,h1,h2,h3,h4,h5,h6,li,blockquote,figcaption,dt,dd,td,th,caption,label,summary,button,a,section,article,header,footer'

export function excerpt(text: string | null | undefined, max = EXCERPT_MAX): string {
  return (text ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
}

/** The picture element a tap on `el` meant, if it was a picture. */
export function pictureOf(el: Element): HTMLImageElement | null {
  if (el instanceof HTMLImageElement) return el
  if (el.tagName === 'PICTURE') return el.querySelector('img')
  const media = el.closest('[data-landr-media]')
  if (media instanceof HTMLImageElement) return media
  if (media) return media.querySelector('img')
  return null
}

/** The element a tap on `el` should pin a note to (a picture or a text block). */
export function targetOf(el: Element): Element {
  const pic = pictureOf(el)
  if (pic) return pic
  const withId = el.closest('[data-landr-id]')
  if (withId) return withId
  return el.closest(TEXT_BLOCKS) ?? el
}

/** File name of a picture's current source, e.g. "hero.jpg". */
export function mediaName(img: HTMLImageElement): string {
  const tagged = img.closest('[data-landr-media]')?.getAttribute('data-landr-media')
  if (tagged) return tagged.slice(0, 500)
  const src = img.currentSrc || img.getAttribute('src') || ''
  try {
    const path = new URL(src, img.ownerDocument.baseURI).pathname
    return decodeURIComponent(path.split('/').pop() ?? '').slice(0, 500)
  } catch {
    return ''
  }
}

function nthOfType(el: Element): number {
  let n = 1
  let sib = el.previousElementSibling
  while (sib) {
    if (sib.tagName === el.tagName) n += 1
    sib = sib.previousElementSibling
  }
  return n
}

const cssEscape = (s: string): string =>
  typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(s) : s.replace(/[^A-Za-z0-9_-]/g, (c) => `\\${c}`)

/** A selector from the nearest element with a unique id (or body) down to `el`. */
export function cssPath(el: Element): string {
  const doc = el.ownerDocument
  const parts: string[] = []
  let cur: Element | null = el
  while (cur && cur !== doc.body && cur !== doc.documentElement) {
    const id = cur.getAttribute('id')
    if (id && /^[A-Za-z][\w-]{0,63}$/.test(id) && doc.querySelectorAll(`#${cssEscape(id)}`).length === 1) {
      parts.unshift(`#${cssEscape(id)}`)
      return parts.join(' > ')
    }
    parts.unshift(`${cur.tagName.toLowerCase()}:nth-of-type(${nthOfType(cur)})`)
    cur = cur.parentElement
  }
  parts.unshift('body')
  return parts.join(' > ')
}

function textOf(el: Element): string {
  if (el instanceof HTMLImageElement) return excerpt(el.alt)
  return excerpt(el.textContent)
}

/** How to find `el` again. */
export function describe(el: Element): AnchorTarget {
  const pic = pictureOf(el)
  if (pic) {
    const media = pic.closest('[data-landr-media]')?.getAttribute('data-landr-media')
    if (media) return { media }
    return { css: cssPath(pic), text: textOf(pic) }
  }
  const id = el.closest('[data-landr-id]')?.getAttribute('data-landr-id')
  if (id) return { id }
  return { css: cssPath(el), text: textOf(el) }
}

/** A human label for the staff list and the card: excerpt, alt text or file name. */
export function labelOf(el: Element): string {
  const pic = pictureOf(el)
  if (pic) return excerpt(pic.alt) || mediaName(pic).slice(0, EXCERPT_MAX)
  return textOf(el)
}

/** Find the element an anchor names, or null when it is no longer on the page. */
export function find(target: AnchorTarget, doc: Document = document): Element | null {
  try {
    if ('page' in target) return null
    if ('media' in target) {
      const el = doc.querySelector(`[data-landr-media="${cssEscape(target.media)}"]`)
      return el ? (pictureOf(el) ?? el) : null
    }
    if ('id' in target) return doc.querySelector(`[data-landr-id="${cssEscape(target.id)}"]`)
    const el = doc.querySelector(target.css)
    if (!el) return null
    if (target.text && textOf(el) !== target.text) return null
    return el
  } catch {
    return null
  }
}

export const ANCHOR_MAX = 2000

/** JSON for SiteNote.anchor (at most 2000 chars: a very deep CSS path loses its excerpt, then falls back to the page). */
export function encodeAnchor(target: AnchorTarget, viewport: number): string {
  const vw = Math.round(viewport)
  const full = JSON.stringify({ ...target, v: 1, vw } satisfies Anchor)
  if (full.length <= ANCHOR_MAX) return full
  if ('css' in target) {
    const bare = JSON.stringify({ css: target.css, text: '', v: 1, vw } satisfies Anchor)
    if (bare.length <= ANCHOR_MAX) return bare
  }
  return JSON.stringify({ page: true, v: 1, vw } satisfies Anchor)
}

/** Parse SiteNote.anchor; null for anything that is not one of ours. */
export function decodeAnchor(raw: string | null | undefined): Anchor | null {
  if (!raw) return null
  try {
    const a = JSON.parse(raw) as Record<string, unknown>
    if (!a || typeof a !== 'object' || a.v !== 1) return null
    const vw = typeof a.vw === 'number' ? a.vw : 0
    if (a.page === true) return { page: true, v: 1, vw }
    if (typeof a.media === 'string') return { media: a.media, v: 1, vw }
    if (typeof a.id === 'string') return { id: a.id, v: 1, vw }
    if (typeof a.css === 'string') return { css: a.css, text: typeof a.text === 'string' ? a.text : '', v: 1, vw }
    return null
  } catch {
    return null
  }
}
