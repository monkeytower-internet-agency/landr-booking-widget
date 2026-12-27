import { Component, Suspense, useEffect, type ReactNode } from 'react'
import { LoadFailed } from '@/components/booking/LoadFailed'
import { dismissBootSplash } from '@/lib/bootSplash'
import { ChunkLoadError } from '@/lib/lazyChunk'
import { browserLocale } from '@/lib/locale'
import { allowUnload } from '@/lib/stepHistory'
import { tr } from '@/lib/strings'

/** The boot splash stays up until the page (or its failure) is there to replace it. */
function DismissSplash() {
  useEffect(() => dismissBootSplash(), [])
  return null
}

function reload() {
  allowUnload()
  window.location.reload()
}

class ChunkBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state: { error: unknown } = { error: null }

  static getDerivedStateFromError(error: unknown) {
    return { error }
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    // Render errors of the page belong to the app's ErrorBoundary.
    if (!(error instanceof ChunkLoadError)) throw error
    return (
      <>
        {/* A browser remembers a failed module fetch: only a reload retries it. */}
        <LoadFailed onRetry={reload} />
        <DismissSplash />
      </>
    )
  }
}

/** Loading and failure states around a lazyChunk page. */
export function LazyPage({ children }: { children: ReactNode }) {
  return (
    <ChunkBoundary>
      <Suspense
        fallback={
          <p role="status" className="text-sm text-muted-foreground">
            {tr('loadingEllipsis', browserLocale())}
          </p>
        }
      >
        {children}
        <DismissSplash />
      </Suspense>
    </ChunkBoundary>
  )
}
