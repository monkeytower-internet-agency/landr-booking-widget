import { beforeEach, describe, expect, it } from 'vitest'

import { isSwapped, restore, show, showing, swap, toggle } from './preview'

beforeEach(() => {
  document.body.innerHTML = `
    <img id="a" src="/a.jpg" srcset="/a-1x.jpg 1x, /a-2x.jpg 2x" sizes="100vw">
    <picture><source id="s1" srcset="/b.avif" type="image/avif" sizes="50vw"><source id="s2" srcset="/b.webp"><img id="b" src="/b.jpg"></picture>`
})

const $ = (id: string) => document.getElementById(id) as HTMLImageElement

describe('preview swap', () => {
  it('swaps src and srcset and restores the originals', () => {
    const img = $('a')
    swap(img, 'blob:x')
    expect(img.getAttribute('src')).toBe('blob:x')
    expect(img.getAttribute('srcset')).toBe('blob:x')
    expect(img.hasAttribute('sizes')).toBe(false)
    expect(img.hasAttribute('data-landr-suggestion')).toBe(true)
    expect(isSwapped(img)).toBe(true)
    restore(img)
    expect(img.getAttribute('src')).toBe('/a.jpg')
    expect(img.getAttribute('srcset')).toBe('/a-1x.jpg 1x, /a-2x.jpg 2x')
    expect(img.getAttribute('sizes')).toBe('100vw')
    expect(img.hasAttribute('data-landr-suggestion')).toBe(false)
    expect(isSwapped(img)).toBe(false)
  })

  it('swaps every <picture><source> too', () => {
    const img = $('b')
    swap(img, 'blob:y')
    expect($('s1').getAttribute('srcset')).toBe('blob:y')
    expect($('s2').getAttribute('srcset')).toBe('blob:y')
    restore(img)
    expect($('s1').getAttribute('srcset')).toBe('/b.avif')
    expect($('s1').getAttribute('sizes')).toBe('50vw')
    expect($('s2').getAttribute('srcset')).toBe('/b.webp')
    expect(img.hasAttribute('srcset')).toBe(false)
  })

  it('toggles Vorher / Nachher', () => {
    const img = $('a')
    swap(img, 'blob:x')
    expect(showing(img)).toBe('after')
    expect(toggle(img)).toBe('before')
    expect(img.getAttribute('src')).toBe('/a.jpg')
    expect(toggle(img)).toBe('after')
    expect(img.getAttribute('src')).toBe('blob:x')
    show(img, 'before')
    expect(img.getAttribute('src')).toBe('/a.jpg')
  })

  it('a second swap keeps the first originals', () => {
    const img = $('a')
    swap(img, 'blob:1')
    swap(img, 'blob:2')
    expect(img.getAttribute('src')).toBe('blob:2')
    restore(img)
    expect(img.getAttribute('src')).toBe('/a.jpg')
  })

  it('does nothing for a picture that was never swapped', () => {
    const img = $('a')
    restore(img)
    expect(toggle(img)).toBeNull()
    expect(img.getAttribute('src')).toBe('/a.jpg')
  })
})
