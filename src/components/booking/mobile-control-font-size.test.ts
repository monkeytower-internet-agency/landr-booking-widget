import { describe, expect, it } from 'vitest'

// iOS Safari zooms the page when a focused control computes below 16px.
// Every native input/select/textarea in the widget must therefore carry
// `text-base` (16px) below the md breakpoint, e.g. `text-base md:text-sm`.

const SOURCES = import.meta.glob<string>(['../../**/*.tsx', '!../../**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

// A control's className, up to the end of its opening tag (first `>` that is
// not part of `=>`), or its constant definitions (`const SELECT = '...'`).
const TAG = /<(input|select|textarea)\b([\s\S]*?)(?<!=)>/g

describe('form controls stay at 16px on mobile', () => {
  it('no native control uses text-sm/text-xs without text-base', () => {
    const offenders: string[] = []
    for (const [file, src] of Object.entries(SOURCES)) {
      for (const m of src.matchAll(TAG)) {
        const tag = m[2]
        if (/type=["'](checkbox|radio|hidden|file)["']/.test(tag)) continue
        if (/\btext-(sm|xs)\b/.test(tag) && !/\btext-base\b/.test(tag)) {
          offenders.push(`${file}: <${m[1]}>`)
        }
      }
      for (const m of src.matchAll(/const (SELECT|inputClassName)\s*=\s*\n?\s*'([^']*)'/g)) {
        if (/\btext-(sm|xs)\b/.test(m[2]) && !/\btext-base\b/.test(m[2])) {
          offenders.push(`${file}: ${m[1]}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })
})
