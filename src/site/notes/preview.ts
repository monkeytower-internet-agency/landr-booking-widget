/**
 * Website notes: show a picked picture in place of the page's picture, only in
 * this browser. Swaps `src`, `srcset`/`sizes` and every `<picture><source>`,
 * remembers the originals, and can flip between Vorher (original) and Nachher
 * (the suggestion) or put the original back for good.
 */

interface Saved {
  src: string | null
  srcset: string | null
  sizes: string | null
  sources: { el: HTMLSourceElement; srcset: string | null; sizes: string | null }[]
}

interface Swap {
  saved: Saved
  url: string
  showing: 'after' | 'before'
}

const swaps = new WeakMap<HTMLImageElement, Swap>()

function setAttr(el: Element, name: string, value: string | null): void {
  if (value === null) el.removeAttribute(name)
  else el.setAttribute(name, value)
}

function sourcesOf(img: HTMLImageElement): HTMLSourceElement[] {
  const parent = img.parentElement
  if (!parent || parent.tagName !== 'PICTURE') return []
  return Array.from(parent.querySelectorAll(':scope > source')) as HTMLSourceElement[]
}

function showUrl(img: HTMLImageElement, url: string, sources: HTMLSourceElement[]): void {
  for (const s of sources) {
    s.setAttribute('srcset', url)
    s.removeAttribute('sizes')
  }
  img.removeAttribute('sizes')
  img.setAttribute('srcset', url)
  img.setAttribute('src', url)
}

function showSaved(img: HTMLImageElement, saved: Saved): void {
  for (const s of saved.sources) {
    setAttr(s.el, 'srcset', s.srcset)
    setAttr(s.el, 'sizes', s.sizes)
  }
  setAttr(img, 'sizes', saved.sizes)
  setAttr(img, 'srcset', saved.srcset)
  setAttr(img, 'src', saved.src)
}

/** Show `url` in place of `img` (Nachher). Swapping again keeps the first originals. */
export function swap(img: HTMLImageElement, url: string): void {
  const existing = swaps.get(img)
  const sources = sourcesOf(img)
  const saved: Saved = existing?.saved ?? {
    src: img.getAttribute('src'),
    srcset: img.getAttribute('srcset'),
    sizes: img.getAttribute('sizes'),
    sources: sources.map((el) => ({ el, srcset: el.getAttribute('srcset'), sizes: el.getAttribute('sizes') })),
  }
  showUrl(img, url, sources)
  img.setAttribute('data-landr-suggestion', '')
  swaps.set(img, { saved, url, showing: 'after' })
}

/** Put the original picture back for good. */
export function restore(img: HTMLImageElement): void {
  const s = swaps.get(img)
  if (!s) return
  showSaved(img, s.saved)
  img.removeAttribute('data-landr-suggestion')
  swaps.delete(img)
}

/** Show the original (before) or the suggestion (after). */
export function show(img: HTMLImageElement, which: 'before' | 'after'): void {
  const s = swaps.get(img)
  if (!s || s.showing === which) return
  if (which === 'before') showSaved(img, s.saved)
  else showUrl(img, s.url, sourcesOf(img))
  s.showing = which
}

/** Flip between Vorher and Nachher; returns what is shown now. */
export function toggle(img: HTMLImageElement): 'before' | 'after' | null {
  const s = swaps.get(img)
  if (!s) return null
  show(img, s.showing === 'after' ? 'before' : 'after')
  return s.showing
}

export function isSwapped(img: HTMLImageElement): boolean {
  return swaps.has(img)
}

export function showing(img: HTMLImageElement): 'before' | 'after' | null {
  return swaps.get(img)?.showing ?? null
}
