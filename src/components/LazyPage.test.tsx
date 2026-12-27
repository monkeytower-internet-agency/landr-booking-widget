import { Component, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

import { LazyPage } from '@/components/LazyPage'
import { BOOT_SPLASH_ID } from '@/lib/bootSplash'
import { ChunkLoadError, lazyChunk } from '@/lib/lazyChunk'

function Page() {
  return <p>the page</p>
}

const fail = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'))

beforeEach(() => {
  window.sessionStorage.clear()
  const splash = document.createElement('div')
  splash.id = BOOT_SPLASH_ID
  document.body.appendChild(splash)
})

afterEach(() => {
  cleanup()
  document.getElementById(BOOT_SPLASH_ID)?.remove()
  vi.restoreAllMocks()
})

const seen = vi.fn()

class Outer extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    seen(error)
  }
  render() {
    return this.state.failed ? <p>outer</p> : this.props.children
  }
}

describe('LazyPage + lazyChunk', () => {
  it('keeps the boot splash until the page is there', async () => {
    let arrive!: (c: typeof Page) => void
    const Lazy = lazyChunk(() => new Promise<typeof Page>((resolve) => (arrive = resolve)))
    render(<LazyPage><Lazy /></LazyPage>)
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(document.getElementById(BOOT_SPLASH_ID)).not.toBeNull()

    await vi.waitFor(() => expect(arrive).toBeDefined())
    arrive(Page)
    expect(await screen.findByText('the page')).toBeInTheDocument()
    // The splash goes in an effect after the page's paint.
    await vi.waitFor(() => expect(document.getElementById(BOOT_SPLASH_ID)).toBeNull())
  })

  it('reloads once when the chunk is gone', async () => {
    const reload = vi.fn()
    const Lazy = lazyChunk<object>(fail, reload)
    render(<LazyPage><Lazy /></LazyPage>)
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the retry message instead of reloading again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    window.sessionStorage.setItem('landr:chunk-reload', '1')
    const reload = vi.fn()
    const Lazy = lazyChunk<object>(fail, reload)
    render(<LazyPage><Lazy /></LazyPage>)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button')).toBeInTheDocument()
    expect(reload).not.toHaveBeenCalled()
    expect(document.getElementById(BOOT_SPLASH_ID)).toBeNull()
  })

  it('leaves a render error of the page to the outer boundary', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Broken = lazyChunk(async () => () => {
      throw new Error('render bug')
    })
    render(<Outer><LazyPage><Broken /></LazyPage></Outer>)
    expect(await screen.findByText('outer')).toBeInTheDocument()
    expect(seen.mock.calls[0]![0]).not.toBeInstanceOf(ChunkLoadError)
  })
})
