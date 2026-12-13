import { beforeEach, describe, expect, it } from 'vitest'

import { ANCHOR_MAX, cssPath, decodeAnchor, describe as describeEl, encodeAnchor, excerpt, find, labelOf, targetOf } from './resolve'

beforeEach(() => {
  document.body.innerHTML = `
    <main>
      <section data-landr-id="home:hero.title"><h1>Welcome <em>aboard</em></h1></section>
      <figure data-landr-media="boat.jpg"><img src="/img/boat-800.jpg" alt="The boat"></figure>
      <picture data-landr-media="river.webp"><source srcset="/r.avif"><img src="/r.jpg" alt=""></picture>
      <div class="plain"><p>First plain paragraph</p><p>Second plain paragraph with a lot of words</p></div>
      <a href="/elsewhere"><p id="linked">Inside a link</p></a>
      <img id="loose" src="/img/loose.png" alt="Loose picture">
    </main>`
})

describe('describe / find', () => {
  it('prefers data-landr-media for pictures', () => {
    const img = document.querySelector('figure img')!
    expect(describeEl(img)).toEqual({ media: 'boat.jpg' })
    expect(find({ media: 'boat.jpg' })).toBe(img)
  })

  it('a tap on the <picture> wrapper means its img', () => {
    const pic = document.querySelector('picture')!
    expect(targetOf(pic)).toBe(pic.querySelector('img'))
    expect(describeEl(pic)).toEqual({ media: 'river.webp' })
  })

  it('then the nearest data-landr-id block', () => {
    const em = document.querySelector('em')!
    expect(targetOf(em)).toBe(document.querySelector('section'))
    expect(describeEl(em)).toEqual({ id: 'home:hero.title' })
    expect(find({ id: 'home:hero.title' })).toBe(document.querySelector('section'))
  })

  it('falls back to a CSS path plus a text excerpt, and round-trips', () => {
    const p = document.querySelectorAll('.plain p')[1]!
    const d = describeEl(p)
    expect(d).toEqual({ css: cssPath(p), text: 'Second plain paragraph with a lot of words' })
    expect(find(d)).toBe(p)
  })

  it('uses a unique id as the start of the CSS path', () => {
    const p = document.getElementById('linked')!
    expect(cssPath(p)).toBe('#linked')
  })

  it('a picture without ids uses its CSS path and alt text', () => {
    const img = document.getElementById('loose')!
    expect(describeEl(img)).toEqual({ css: '#loose', text: 'Loose picture' })
    expect(labelOf(img)).toBe('Loose picture')
  })

  it('caps the excerpt at 200 chars', () => {
    const long = 'word '.repeat(100)
    document.body.innerHTML = `<p>${long}</p>`
    const d = describeEl(document.querySelector('p')!) as { text: string }
    expect(d.text.length).toBe(200)
    expect(excerpt(long)).toHaveLength(200)
  })

  it('returns null when the target is gone or its text changed', () => {
    const p = document.querySelectorAll('.plain p')[0]!
    const d = describeEl(p)
    p.textContent = 'Changed wording'
    expect(find(d)).toBeNull()
    document.body.innerHTML = ''
    expect(find({ id: 'home:hero.title' })).toBeNull()
    expect(find({ media: 'boat.jpg' })).toBeNull()
    expect(find({ css: 'main > div:nth-of-type(9)', text: '' })).toBeNull()
    expect(find({ css: '<<bad', text: '' })).toBeNull()
  })
})

describe('anchor JSON', () => {
  it('encodes target, version and viewport, and decodes back', () => {
    const raw = encodeAnchor({ id: 'a:b.c' }, 390.4)
    expect(JSON.parse(raw)).toEqual({ id: 'a:b.c', v: 1, vw: 390 })
    expect(decodeAnchor(raw)).toEqual({ id: 'a:b.c', v: 1, vw: 390 })
    expect(decodeAnchor(encodeAnchor({ page: true }, 360))).toEqual({ page: true, v: 1, vw: 360 })
  })

  it('stays within 2000 chars', () => {
    const raw = encodeAnchor({ css: 'div > '.repeat(500), text: 'x' }, 360)
    expect(raw.length).toBeLessThanOrEqual(ANCHOR_MAX)
  })

  it('reads anything else as null', () => {
    expect(decodeAnchor('')).toBeNull()
    expect(decodeAnchor('not json')).toBeNull()
    expect(decodeAnchor('{"v":2,"id":"x"}')).toBeNull()
  })
})
