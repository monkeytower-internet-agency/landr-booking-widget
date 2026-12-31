import { useEffect, useState } from 'react'

import { HttpError } from '@/api/client'

/** Every 3 s, after a minute every 10 s, and no longer than ten minutes. */
const FAST_MS = 3000
const SLOW_MS = 10_000
const SLOW_AFTER_MS = 60_000
const GIVE_UP_AFTER_MS = 10 * 60_000
const MAX_FAILURES_IN_A_ROW = 5

/** A refused link or an unknown payment does not get better by asking again. */
function isFinal(err: unknown): boolean {
  return err instanceof HttpError && [401, 403, 404, 422].includes(err.status)
}

/**
 * Ask the server about a payment until it has decided (`again` says it has
 * not). `error` is set once asking stopped without an answer.
 */
export function usePaymentPoll<T>(
  load: () => Promise<T>,
  again: (data: T) => boolean,
): { data: T | null; error: unknown } {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<unknown>(null)

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let waited = 0
    let failures = 0
    const ask = async () => {
      try {
        const next = await load()
        if (cancelled) return
        failures = 0
        setData(next)
        if (!again(next)) return
      } catch (err) {
        if (cancelled) return
        failures += 1
        if (isFinal(err) || failures >= MAX_FAILURES_IN_A_ROW) {
          console.error('[landr] payment check failed', err)
          setError(err)
          return
        }
      }
      if (waited >= GIVE_UP_AFTER_MS) return
      const delay = waited < SLOW_AFTER_MS ? FAST_MS : SLOW_MS
      waited += delay
      timer = setTimeout(() => void ask(), delay)
    }
    void ask()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- one poll per mount; the callbacks only read the link's own token and address, stable for its lifetime
  }, [])

  return { data, error }
}
