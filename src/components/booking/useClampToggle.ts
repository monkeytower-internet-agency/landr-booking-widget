/**
 * Shared state for a line-clamped text with a "Show more" / "Show less"
 * toggle. The text element gets `measureRef` and (while collapsed) the clamp
 * class; the toggle (rendered as a SIBLING of any tile button, never nested
 * in it) is only shown when the collapsed text actually overflows.
 *
 * Overflow is measured with scrollHeight > clientHeight, on mount and on
 * every resize of the text box, and the flag is set both ways while collapsed
 * (rotation, resize or a locale change hide a toggle that has become dead).
 * While expanded the measurement is skipped: the unclamped text never
 * overflows, and the flag must keep "Show less" available.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react'

export function useClampToggle() {
  const textId = useId()
  const [expanded, setExpanded] = useState(false)
  const [overflows, setOverflows] = useState(false)
  const expandedRef = useRef(false)
  useEffect(() => {
    expandedRef.current = expanded
  }, [expanded])

  const measureRef = useCallback((node: HTMLElement | null) => {
    if (!node) return
    const measure = () => {
      if (expandedRef.current) return
      setOverflows(node.scrollHeight > node.clientHeight)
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
