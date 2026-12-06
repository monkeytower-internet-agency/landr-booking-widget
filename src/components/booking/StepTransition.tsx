/**
 * landr-d8rg.8: subtle enter transition between widget steps.
 *
 * Wraps the active step content. App passes a `step` key (the step name) so a
 * step change RE-MOUNTS this element, replaying the `.step-enter` animation
 * (fade in + 8px upward translate, 200ms — defined in index.css). Under
 * prefers-reduced-motion the animation is suppressed in CSS, so the content
 * simply appears — no JS media-query branching needed here.
 *
 * landr-qhv5k.2: the wrapper is the page's <main> landmark, and after every
 * step change (not the first render) focus moves to the new step's heading
 * (or to the landmark when a step has none), the document scrolls to the top
 * and, when embedded, the host page is asked to scroll the iframe into view.
 *
 * Component-only file (react-refresh/only-export-components CI gate).
 */
import { useEffect, useRef, type ReactNode } from 'react'
import { requestHostScrollIntoView } from '@/lib/autoHeight'

export function StepTransition({
  stepKey,
  children,
}: {
  /** Identifier that changes per step; drives the re-mount → replay. */
  stepKey: string
  children: ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  const prevKey = useRef(stepKey)
  useEffect(() => {
    if (prevKey.current === stepKey) return
    prevKey.current = stepKey
    const main = ref.current
    if (!main) return
    const target = main.querySelector<HTMLElement>('h1, h2') ?? main
    target.setAttribute('tabindex', '-1')
    target.focus({ preventScroll: true })
    window.scrollTo(0, 0)
    requestHostScrollIntoView()
  }, [stepKey])
  return (
    <main
      key={stepKey}
      ref={ref}
      className="step-enter outline-none"
      data-testid="step-transition"
    >
      {children}
    </main>
  )
}
