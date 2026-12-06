/**
 * Shared state for a line-clamped text with a "Show more" / "Show less"
 * toggle. The text element gets `measureRef` and (while collapsed) the clamp
 * class; the toggle (rendered as a SIBLING of any tile button, never nested
 * in it) is only shown when the collapsed text actually overflows.
 *
 * Overflow is measured with scrollHeight > clientHeight, on mount and on
 * every resize of the text box. Once the text has been seen overflowing, the
 * flag latches so expanding (which removes the overflow) keeps "Show less".
 */
import { useCallback, useId, useState } from 'react'

export function useClampToggle() {
  const textId = useId()
  const [expanded, setExpanded] = useState(false)
  const [overflows, setOverflows] = useState(false)

  const measureRef = useCallback((node: HTMLElement | null) => {
    if (!node) return
    const measure = () => {
      if (node.scrollHeight > node.clientHeight) setOverflows(true)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const toggle = useCallback(() => setExpanded((v) => !v), [])

  return { textId, measureRef, expanded, overflows, toggle }
}
