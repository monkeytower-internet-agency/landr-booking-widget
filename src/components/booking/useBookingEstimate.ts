/**
 * Booking-price estimate hook for the PriceSidebar (landr-qez0). Wraps
 * estimateBookingPrice() with a debounced trigger + stale-while-loading
 * UX so the sidebar follows the customer's choices without flashing
 * empty / re-flowing on every keystroke.
 *
 * Why a plain useState + useEffect instead of @tanstack/react-query:
 * the widget bundle doesn't ship react-query (see package.json — only
 * react-hook-form + zod). Adding it for one endpoint would bloat the
 * embedded bundle that operators include in their WordPress sites.
 * The behaviour we need (debounce, latest-wins, keep-previous-while-
 * loading) is ~30 LOC by hand.
 *
 * Returns:
 *   - data:      last successful estimate (or null until the first one)
 *   - isLoading: true while a fetch is in flight (only when data===null)
 *   - isStale:   true when the inputs changed but the debounce or fetch
 *                has not yet resolved (use this to render a spinner
 *                over the previous data instead of clearing the panel)
 *   - error:     last error (or null when the latest fetch succeeded)
 *
 * `enabled=false` short-circuits the fetch (used before pick-selection
 * when there's no product to price yet). Concurrent-fetch protection
 * uses a request counter so a late-arriving response from a stale set
 * of inputs is dropped instead of overwriting fresher data.
 *
 * Sibling .ts file (react-refresh/only-export-components rule — see
 * useDebouncedValue.ts for the rationale).
 */
import { isProductNotEligible } from '@/lib/eligibilityRefusal'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { estimateBookingPrice, HttpError } from '@/api/client'
import type {
  EstimateAddonLine,
  EstimateRequestBody,
  EstimateResponse,
  EstimateSlotFields,
  OfferEvaluateGuest,
} from '@/api/types'
import { apiLocale, browserLocale } from '@/lib/locale'
import { useDebouncedValue } from './useDebouncedValue'

/** The estimate's id of its main product line (offer lines name it as parent). */
const MAIN_LINE_ID = 'main'

export interface UseBookingEstimateArgs {
  operatorToken: string
  productId: string | null
  selectedDays: string[]
  participantCount: number
  addonLines: EstimateAddonLine[]
  /** landr-k9pji.25: the picked slot of the main product (start-time prices). */
  slot?: EstimateSlotFields
  /**
   * The voucher code to preview against the main line. Trimmed here; an empty
   * value sends no `voucher_code` at all, so a booking without one keeps the
   * exact request body it always had.
   */
  voucherCode?: string
  /** landr-hfvyc.2: ages of the children in the party (occupancy-priced stays). */
  childAges?: readonly number[]
  /** The party (refs + answered attributes), for the offer lines. */
  guests?: readonly OfferEvaluateGuest[]
  /** Retry without `guests` when an answer is still missing (see PriceSidebar). */
  partyOptional?: boolean
  /** landr-qwamg: one language code per guided participant answered so far (guide-language surcharge). */
  participantLanguages?: readonly string[]
  enabled?: boolean
  /** Debounce in ms (default 300). */
  debounceMs?: number
}

export interface UseBookingEstimateResult {
  data: EstimateResponse | null
  /**
   * The voucher code `data` was priced for ('' without one). Differs from the
   * field while a re-estimate is pending or after it failed.
   */
  dataVoucherCode: string
  isLoading: boolean
  isStale: boolean
  error: Error | null
  /** Triggers an immediate re-fetch, bypassing the debounce timer. */
  refresh: () => void
}

/**
 * Build a stable string key from the inputs so the debouncer can
 * compare cheaply even when the array references churn on every parent
 * re-render. JSON.stringify is fine here — the addon list is short
 * (<10 entries in practice) and the keys are deterministic.
 */
function buildKey(
  operatorToken: string,
  productId: string | null,
  body: EstimateRequestBody,
): string {
  return JSON.stringify({ operatorToken, productId, ...body })
}

function isAttributeMissing(err: unknown): boolean {
  if (!(err instanceof HttpError) || err.status !== 422) return false
  return (err.detail as { error?: unknown } | null)?.error === 'attribute_missing'
}

/** One estimate; see `partyOptional`. Offer lines name guests, so they keep them. */
async function quoteEstimate(
  operatorToken: string,
  productId: string,
  body: EstimateRequestBody,
  partyOptional: boolean,
): Promise<EstimateResponse> {
  try {
    return await estimateBookingPrice(operatorToken, productId, body)
  } catch (err) {
    const retry =
      partyOptional &&
      body.guests &&
      !body.addon_lines?.some((l) => l.offer_id) &&
      isAttributeMissing(err)
    if (!retry) throw err
    const withoutParty = { ...body }
    delete withoutParty.guests
    return estimateBookingPrice(operatorToken, productId, withoutParty)
  }
}

export function useBookingEstimate(
  args: UseBookingEstimateArgs,
): UseBookingEstimateResult {
  const {
    operatorToken,
    productId,
    selectedDays,
    participantCount,
    addonLines,
    slot,
    voucherCode,
    childAges,
    guests,
    partyOptional = false,
    participantLanguages,
    enabled = true,
    debounceMs = 300,
  } = args
  const voucher = voucherCode?.trim() ?? ''
  const availabilityId = slot?.product_availability_id
  const slotStartTime = slot?.slot_start_time

  // Body composed from the live inputs. Memoised so reference stability
  // matches the actual inputs and useDebouncedValue's effect doesn't
  // re-arm on identity-only changes.
  // landr-nva1a.4: locale drives the savings row labels server-side
  // ("Multi-day savings" / "Mehrtagesrabatt" / ...) — read once per body
  // build rather than threaded as a prop, same convention as every other
  // browserLocale() call site in the widget. Shaped through apiLocale()
  // (review round): the API's EstimateRequest.locale is max_length=16 and
  // only branches on the language[-region] subtags, so an extended
  // navigator.language value (script/extension subtags) gets trimmed down
  // instead of 422ing the request.
  const body = useMemo<EstimateRequestBody>(
    () => ({
      selected_days: selectedDays,
      participants_count: participantCount,
      addon_lines: addonLines,
      locale: apiLocale(browserLocale()),
      ...(availabilityId ? { product_availability_id: availabilityId } : {}),
      ...(slotStartTime ? { slot_start_time: slotStartTime } : {}),
      ...(voucher ? { voucher_code: voucher } : {}),
      ...(childAges && childAges.length > 0 ? { child_ages: [...childAges] } : {}),
      // The party (refs + attributes) and the main line's id, so offer lines
      // name their guests and parent and the server attaches what it attaches.
      ...(guests && guests.length > 0 ? { guests: [...guests] } : {}),
      ...(addonLines.some((l) => l.offer_id) ? { main_line_id: MAIN_LINE_ID } : {}),
      ...(participantLanguages && participantLanguages.length > 0
        ? { participant_languages: [...participantLanguages] }
        : {}),
    }),
    [selectedDays, participantCount, addonLines, availabilityId, slotStartTime, voucher, childAges, guests, participantLanguages],
  )

  const optional = partyOptional && !!body.guests
  const liveKey = useMemo(
    () => buildKey(operatorToken, productId, body) + (optional ? '?' : ''),
    [operatorToken, productId, body, optional],
  )
  const debouncedKey = useDebouncedValue(liveKey, debounceMs)

  const [data, setData] = useState<EstimateResponse | null>(null)
  const [dataVoucherCode, setDataVoucherCode] = useState('')
  const [isLoading, setIsLoading] = useState<boolean>(false)
  const [error, setError] = useState<Error | null>(null)
  const requestIdRef = useRef<number>(0)

  // Refs that allow the refresh callback to always see the latest values
  // without being listed as hook dependencies (avoiding infinite loops).
  const operatorTokenRef = useRef(operatorToken)
  const productIdRef = useRef(productId)
  const bodyRef = useRef(body)
  const enabledRef = useRef(enabled)
  const optionalRef = useRef(optional)
  useEffect(() => { operatorTokenRef.current = operatorToken }, [operatorToken])
  useEffect(() => { productIdRef.current = productId }, [productId])
  useEffect(() => { bodyRef.current = body }, [body])
  useEffect(() => { enabledRef.current = enabled }, [enabled])
  useEffect(() => { optionalRef.current = optional }, [optional])

  // The effect re-runs whenever the debounced KEY changes. We don't
  // call setState synchronously inside the effect body — that triggers
  // the react-hooks/set-state-in-effect rule. Instead, the async IIFE
  // is what flips isLoading on (still synchronous-ish, but inside an
  // async function so it's queued as a microtask) and back off when
  // the response lands. Stale responses are dropped via the request
  // id comparison so concurrent fetches can't overwrite fresher data.
  useEffect(() => {
    if (!enabled || !productId) return
    const myId = ++requestIdRef.current
    let cancelled = false
    void (async () => {
      setIsLoading(true)
      setError(null)
      try {
        const res = await quoteEstimate(operatorToken, productId, body, optional)
        if (cancelled || myId !== requestIdRef.current) return
        setData(res)
        setDataVoucherCode(body.voucher_code ?? '')
        setIsLoading(false)
      } catch (err) {
        if (cancelled || myId !== requestIdRef.current) return
        // landr-yzx6h: a refused party (422 product_not_eligible) must not keep the
        // last price on screen; other failures keep the figure (a blip is not a refusal).
        if (isProductNotEligible(err)) setData(null)
        setError(err instanceof Error ? err : new Error(String(err)))
        setIsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
    // body is intentionally tracked via debouncedKey (a stable
    // string-serialised form of body+operatorToken+productId). If we
    // also listed `body` here React's identity check would re-fire on
    // every parent render even when the actual inputs haven't changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- inputs are tracked via debouncedKey; listing body would re-fire on every parent render
  }, [debouncedKey])

  // Immediate re-fetch that bypasses the debounce timer. Safe to call
  // any time — uses refs so it always sees the latest inputs without
  // being a dependency of any effect.
  const refresh = useCallback(() => {
    if (!enabledRef.current || !productIdRef.current) return
    const slug = operatorTokenRef.current
    const pid = productIdRef.current
    const b = bodyRef.current
    const myId = ++requestIdRef.current
    void (async () => {
      setIsLoading(true)
      setError(null)
      try {
        const res = await quoteEstimate(slug, pid, b, optionalRef.current)
        if (myId !== requestIdRef.current) return
        setData(res)
        setDataVoucherCode(b.voucher_code ?? '')
        setIsLoading(false)
      } catch (err) {
        if (myId !== requestIdRef.current) return
        if (isProductNotEligible(err)) setData(null)
        setError(err instanceof Error ? err : new Error(String(err)))
        setIsLoading(false)
      }
    })()
  }, [])

  return {
    data,
    dataVoucherCode,
    isLoading,
    // Stale = inputs changed but the debounce/fetch hasn't caught up.
    // The sidebar uses this to render a small spinner OVER the last
    // good total instead of blanking the panel.
    isStale: liveKey !== debouncedKey || isLoading,
    error,
    refresh,
  }
}
