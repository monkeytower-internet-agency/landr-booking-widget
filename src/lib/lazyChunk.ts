import { lazy, type ComponentType } from 'react'
import { allowUnload } from '@/lib/stepHistory'

const RELOADED_KEY = 'landr:chunk-reload'

/** A page's code could not be fetched (offline, or gone after a deploy). */
export class ChunkLoadError extends Error {
  constructor(cause: unknown) {
    super('chunk load failed', { cause })
    this.name = 'ChunkLoadError'
  }
}

/** True once per tab until a chunk loads again; false without storage, so it can never loop. */
function claimReload(): boolean {
  try {
    if (window.sessionStorage.getItem(RELOADED_KEY)) return false
    window.sessionStorage.setItem(RELOADED_KEY, '1')
    return true
  } catch {
    return false
  }
}

/**
 * React.lazy for a page a normal booking never opens. An old tab whose chunk a
 * deploy removed reloads once to get the new build; a second failure throws
 * ChunkLoadError for LazyPage to show.
 */
export function lazyChunk<P extends object>(
  load: () => Promise<ComponentType<P>>,
  reload: () => void = () => window.location.reload(),
) {
  return lazy(async () => {
    let component: ComponentType<P>
    try {
      component = await load()
    } catch (cause) {
      if (!claimReload()) throw new ChunkLoadError(cause)
      allowUnload()
      reload()
      // Stay on the loading state until the reload replaces the document.
      return new Promise<never>(() => {})
    }
    try {
      window.sessionStorage.removeItem(RELOADED_KEY)
    } catch {
      // Storage blocked: nothing was claimed either.
    }
    return { default: component }
  })
}
