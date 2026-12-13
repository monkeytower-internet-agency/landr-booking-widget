// @vitest-environment-options {"url": "https://www.customer-site.example/touren/"}
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'

import line from './inline-loader.js?raw'

const CODE = `s1.notes_link.${'a'.repeat(32)}.0.1.abcdefghijklmnopqrstuv`

function run(hash: string, stored?: string): string[] {
  document.head.innerHTML = ''
  sessionStorage.clear()
  if (stored !== undefined) sessionStorage.setItem('landr.site', stored)
  window.history.replaceState(null, '', `/touren/${hash}`)
  new Function(line)()
  return Array.from(document.head.querySelectorAll('script')).map((s) => s.getAttribute('src') ?? '')
}

describe('site loader line (src/site/inline-loader.js)', () => {
  beforeEach(() => {
    delete (window as { LANDR_SITE_HOSTS?: unknown }).LANDR_SITE_HOSTS
  })

  it('runs on a non-loopback host', () => {
    expect(window.location.hostname).toBe('www.customer-site.example')
  })

  it.each([
    ['p', 'https://bw.landr.de/site.js'],
    ['s', 'https://bw-staging.landr.de/site.js'],
    ['d', 'https://bw-dev.landr.de/site.js'],
  ])('letter %s loads site.js from its tier host', (letter, src) => {
    expect(run(`#landr=${letter}~${CODE}`)).toEqual([src])
  })

  it.each([
    ['an unknown letter', `#landr=x~${CODE}`],
    ['no ~', `#landr=${CODE}`],
    ['an empty code', '#landr=p~'],
    ['no hash', ''],
    ['another hash', '#top'],
  ])('%s adds no script', (_label, hash) => {
    expect(run(hash)).toEqual([])
  })

  it('sessionStorage landr.site alone (later pages) adds one', () => {
    expect(run('', 'p~x')).toEqual(['https://bw.landr.de/site.js'])
  })

  it('a malformed stored value adds none', () => {
    expect(run('', 'x')).toEqual([])
    expect(run('', 'q~code')).toEqual([])
  })

  it('the demo pages carry the line verbatim', () => {
    for (const page of ['site-notes.html', 'site-notes-2.html']) {
      const html = readFileSync(path.resolve(__dirname, '../../public/demo', page), 'utf-8')
      expect(html).toContain(line.trim())
    }
  })
})
