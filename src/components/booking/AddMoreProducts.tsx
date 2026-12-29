/**
 * "Add more to this booking" on the review step: the offers of the main line
 * (POST /offers/evaluate, OfferTree) -- extras bound to a guest, the booking
 * or a quantity, on the stay's days or a pick of them, mandatory ones
 * preselected, what is included listed -- and the offers booked with their
 * own dates: other bookable products, each added as one more line of the SAME
 * booking with the parent line's dates inherited (rules in crossSell.ts).
 * Time-slot and course products open their own small picker inline,
 * prefilled to the main date. Every added line's availability is checked here
 * (the existing availability reads); an unavailable day is shown on the line,
 * never silently dropped, and blocks Confirm until the customer edits or
 * removes it. An added line shows the offers of its own product under it.
 */
import { InlineGuestAges } from './InlineGuestAges'
import { useCallback, useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { getAvailability, getFixedDateWindows, getProductFlow, listProducts } from '@/api/client'
import type { FormResponseEntry, ProductFlowResponse } from '@/api/flowTypes'
import type { AvailabilitySlot, EstimateLineItem, EvaluatedLine, EvaluatedOffer, FixedDateWindow, Product } from '@/api/types'
import { Button } from '@/components/ui/button'
import { slotNote, startIsProvisional, startLabel } from '@/lib/departure'
import { pickLocalized } from '@/lib/locale'
import { fmt, qtyAdjustAriaLabel, tr } from '@/lib/strings'
import {
  bookingLanguageOffer,
  crossSellExclusion,
  inheritLine,
  languagesCover,
  lineNeeds,
  freeUnitsFor,
  freeUnitsOfSeats,
  maxQuantityFor,
  type CrossSellContext,
  type GuestAgeEntry,
  type InlineModuleState,
  lineIssue,
  preferredWindow,
  seatsForLine,
  unavailableDaysFor,
  withWindow,
  type ExtraLine,
} from './crossSell'
import { CustomFormStep } from './CustomFormStep'
import { formatDayLabel } from './dateLabel'
import { LanguageStep } from './LanguageStep'
import type { ParticipantLanguageMap } from './participantLanguages'
import { PickupLocationPicker } from './PickupLocationPicker'
import type { FormPersonSource } from './formScopes'
import {
  depthOf,
  effectiveSchedule,
  lineDays,
  MAIN_LINE_ID,
  MAX_OFFER_DEPTH,
  nextLineId,
  removeLine,
  treeLineIds,
  type OfferPick,
  type OfferTreeInput,
  type PartyMember,
} from './offerCart'
import { OfferTree } from './OfferTree'

/** The offer state the review step owns (BookingForm mounts useOffers). */
export interface AddMoreOffers {
  verdicts: Readonly<Record<string, EvaluatedLine>>
  picks: OfferPick[]
  onPicksChange: Dispatch<SetStateAction<OfferPick[]>>
  tree: OfferTreeInput
  members: readonly PartyMember[]
  isPending: boolean
  checkFailed: boolean
  /** Picks dropped by the last verdict (the party or the cart changed). */
  removedNotice: boolean
  estimateItems?: readonly EstimateLineItem[]
  currency: string
  /** The submit refused this line id. */
  errorLineId?: string | null
}

interface Props {
  operatorToken: string
  previewToken?: string
  inviteToken?: string
  /** The main line's booked days (a slot's date, a stay's nights). */
  mainDays: string[]
  /** Seats the party takes (participants + held invitees). */
  partySize: number
  lines: ExtraLine[]
  /** Absent = products with their own dates cannot be added (staff, cross-sell off). */
  onLinesChange?: Dispatch<SetStateAction<ExtraLine[]>>
  /** The operator's cross-sell switch: off hides the offers every booking gets (parent-less). */
  crossSellEnabled?: boolean
  offers: AddMoreOffers
  locale: string
  /** What the main flow already captured (languages, forms, pickup). */
  context: CrossSellContext
  /**
   * The modules an added product needs and the main flow did not cover
   * (guide language, custom forms, pickup point) are rendered inline on its
   * line; what the customer answers there lives in the booking form.
   */
  modules: InlineModules
}

export interface InlineModules {
  state: InlineModuleState
  /** Raw answers of the inline forms by form key, for re-editing. */
  formAnswers: Readonly<Record<string, Record<string, unknown>>>
  /** Participants' display labels (the language board's rows). */
  participantLabels: string[]
  /** landr-zcb24.27: everyone on the booking, companions after the participants (the age re-ask). */
  partyLabels?: string[]
  participants: readonly FormPersonSource[]
  companions: readonly FormPersonSource[]
  onLanguages: (assignment: ParticipantLanguageMap) => void
  onForm: (entry: FormResponseEntry, raw: Record<string, unknown>) => void
  onPickup: (locationId: string) => void
  onAges: (ages: Record<number, GuestAgeEntry>) => void
}

/** Stable no-op for a surface that cannot add lines. */
const NO_LINE_CHANGES: Dispatch<SetStateAction<ExtraLine[]>> = () => {}

function slotFree(s: AvailabilitySlot, need: number): boolean {
  return s.status !== 'closed' && s.activity_bookable !== false && s.available_seats >= need
}

export function AddMoreProducts({
  operatorToken,
  previewToken,
  inviteToken,
  mainDays,
  partySize,
  lines,
  onLinesChange: onLinesChangeProp,
  crossSellEnabled = true,
  offers,
  locale,
  context,
  modules,
}: Props) {
  const [catalogue, setCatalogue] = useState<Product[]>([])
  // Each candidate's own flow (custom forms); undefined while loading.
  const [flows, setFlows] = useState<Record<string, ProductFlowResponse | null>>({})
  const [slotsByKey, setSlotsByKey] = useState<Record<string, AvailabilitySlot[]>>({})
  const [windowsByKey, setWindowsByKey] = useState<Record<string, FixedDateWindow[]>>({})
  // Inline modules the customer re-opened with "Change" (ids: language,
  // pickup, form:<key>).
  // Pick rows each OfferTree actually rendered, by tree: extras nest only
  // under a visible row, otherwise they stay in the flat list.
  const [shownPicks, setShownPicks] = useState<Record<string, string[]>>({})
  const onRenderedPicks = useCallback((treeId: string, ids: string[]) => {
    setShownPicks((prev) => {
      const cur = prev[treeId] ?? []
      if (cur.join(',') === ids.join(',')) return prev
      const next = { ...prev }
      if (ids.length === 0) delete next[treeId]
      else next[treeId] = ids
      return next
    })
  }, [])
  const [editing, setEditing] = useState<ReadonlySet<string>>(() => new Set())
  const inflight = useRef(new Set<string>())
  const canAddOwn = !!onLinesChangeProp
  const onLinesChange: Dispatch<SetStateAction<ExtraLine[]>> = onLinesChangeProp ?? NO_LINE_CHANGES
  const flowsRef = useRef<Record<string, null>>({})

  // Free units for the quantity cap: slot / window lines read the picked row.
  const capFree = (l: ExtraLine): number | null => {
    const need = seatsForLine(l, partySize)
    if (l.mode === 'slot') {
      return l.slot ? freeUnitsOfSeats(l.slot.available_seats, need) : null
    }
    if (l.mode === 'window') {
      const w = (windowsByKey[l.key] ?? []).find((x) => x.id === l.windowId)
      return w ? freeUnitsOfSeats(w.capacity - w.capacity_reserved, need) : null
    }
    return l.freeUnits ?? null
  }

  useEffect(() => {
    let live = true
    listProducts(operatorToken, previewToken ? { previewToken } : undefined)
      .then((products) => {
        if (live) setCatalogue(products)
      })
      .catch(() => {
        /* no catalogue, no cross-sell: the booking itself is unaffected */
      })
    return () => {
      live = false
    }
  }, [operatorToken, previewToken])

  // Only products an own-dated offer could add need their flow.
  const ownOfferProducts = canAddOwn
    ? Object.values(offers.verdicts)
        .flatMap((v) => v.offers ?? [])
        .filter((o) => effectiveSchedule(o) === 'own' && o.mode !== 'info')
        .map((o) => o.product_id)
    : []
  const flowIds = [...new Set(ownOfferProducts)]
    .filter((id) => catalogue.some((p) => p.product_id === id))
    .sort()
    .join(',')
  useEffect(() => {
    for (const id of flowIds ? flowIds.split(',') : []) {
      if (id in flowsRef.current) continue
      flowsRef.current[id] = null
      getProductFlow(operatorToken, id)
        .then((flow) => setFlows((m) => ({ ...m, [id]: flow })))
        .catch(() => setFlows((m) => ({ ...m, [id]: null })))
    }
  }, [flowIds, operatorToken])

  // Availability for every line marked `checking` (set by the add / edit
  // handlers below). One request per line state; a stale answer is dropped.
  useEffect(() => {
    for (const line of lines) {
      if (!line.checking) continue
      const sig = `${line.key}|${line.days.join(',')}`
      if (inflight.current.has(sig)) continue
      inflight.current.add(sig)
      const need = seatsForLine(line, partySize)
      const settle = (patch: Partial<ExtraLine>) =>
        onLinesChange((prev) =>
          prev.map((l) =>
            l.key === line.key && `${l.key}|${l.days.join(',')}` === sig
              ? { ...l, ...patch, checking: false }
              : l,
          ),
        )
      const done = () => inflight.current.delete(sig)
      if (line.mode === 'window') {
        getFixedDateWindows(line.product.product_id)
          .then((all) => {
            const open = all.filter((w) => w.capacity - w.capacity_reserved >= need)
            setWindowsByKey((m) => ({ ...m, [line.key]: open }))
            const pick = line.windowId ? null : preferredWindow(open, mainDays)
            settle(pick ? withWindow(line, pick) : {})
          })
          .catch(() => settle({}))
          .finally(done)
        continue
      }
      if (line.days.length === 0) {
        settle({ unavailableDays: [] })
        done()
        continue
      }
      const sorted = [...line.days].sort()
      getAvailability(line.product.product_id, sorted[0], sorted[sorted.length - 1], inviteToken)
        .then((slots) => {
          if (line.mode === 'slot') {
            const day = slots.filter((s) => s.date === sorted[0])
            setSlotsByKey((m) => ({ ...m, [line.key]: day }))
            const picked = line.slot
            const stillFree =
              picked !== null &&
              day.some(
                (s) =>
                  s.availability_id === picked.availability_id &&
                  s.start_time === picked.start_time &&
                  slotFree(s, need),
              )
            settle({
              slot: stillFree ? line.slot : null,
              unavailableDays: day.length > 0 && !day.some((s) => slotFree(s, need)) ? [sorted[0]] : [],
            })
          } else {
            settle({
              unavailableDays: unavailableDaysFor(slots, sorted, need),
              freeUnits: freeUnitsFor(slots, sorted, need),
            })
          }
        })
        // A failed read never blocks: the submit re-checks every line.
        .catch(() => settle({ unavailableDays: [], freeUnits: null }))
        .finally(done)
    }
  }, [lines, partySize, mainDays, inviteToken, onLinesChange])

  // The cap can fall after a re-check (fewer free units, smaller party):
  // pull the quantity down to it.
  const clampKey = lines
    .map((l) => `${l.key}:${l.quantity}:${l.freeUnits ?? ''}:${l.slot?.available_seats ?? ''}:${l.windowId ?? ''}`)
    .join('|')
  useEffect(() => {
    onLinesChange((prev) => {
      let changed = false
      const next = prev.map((l) => {
        const cap = maxQuantityFor(l, partySize, capFree(l))
        if (l.quantity > cap) {
          changed = true
          return { ...l, quantity: cap }
        }
        return l
      })
      return changed ? next : prev
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clampKey, partySize, windowsByKey])

  // An own-dated offer adds its product as a line of its own: once per
  // product, never one sharing no guide language with the booking
  // (crossSellExclusion), and only once its flow (custom forms) is read. Its
  // own language / form / pickup modules render inline on its line.
  const productOf = (o: EvaluatedOffer) => catalogue.find((p) => p.product_id === o.product_id)
  const ownAllowed = (o: EvaluatedOffer) => {
    const p = productOf(o)
    return (
      !!p &&
      p.product_id in flows &&
      !lines.some((l) => l.product.product_id === p.product_id) &&
      crossSellExclusion(p, context, lines) === null
    )
  }
  const addOwn = (o: EvaluatedOffer, parentLineId: string) => {
    const p = productOf(o)
    if (!p) return
    onLinesChange((prev) => {
      if (prev.some((l) => l.offerId === o.id && (l.parentLineId ?? MAIN_LINE_ID) === parentLineId)) return prev
      const taken = [...treeLineIds(offers.tree, offers.picks), ...prev.flatMap((l) => (l.lineId ? [l.lineId] : []))]
      const lineId = nextLineId('o', taken)
      const days = parentLineId === MAIN_LINE_ID ? mainDays : lineDays(parentLineId, offers.tree, offers.picks)
      return [
        ...prev,
        {
          ...inheritLine(p, days, `x-${lineId}`, flows[p.product_id] ?? null),
          lineId,
          offerId: o.id,
          parentLineId,
          ...(o.mode === 'mandatory' ? { mandatory: true } : {}),
          checking: true,
        },
      ]
    })
  }
  // A mandatory own-dated offer is added on its own, inheriting its parent's
  // days, once its product (and flow) is known; the guest cannot remove it.
  const mandatoryOwn = canAddOwn
    ? Object.entries(offers.verdicts).flatMap(([parentLineId, v]) =>
        treeLineIds(offers.tree, offers.picks).has(parentLineId) &&
        depthOf(parentLineId, offers.tree, offers.picks) + 1 <= MAX_OFFER_DEPTH
          ? (v.offers ?? [])
              .filter((o) => o.mode === 'mandatory' && effectiveSchedule(o) === 'own' && !o.in_cart)
              .map((o) => ({ o, parentLineId }))
          : [],
      )
    : []
  const missingMandatory = mandatoryOwn.filter(
    ({ o, parentLineId }) =>
      !lines.some((l) => l.offerId === o.id && (l.parentLineId ?? MAIN_LINE_ID) === parentLineId) &&
      productOf(o) &&
      productOf(o)!.product_id in flows,
  )
  const missingKey = missingMandatory.map(({ o, parentLineId }) => `${parentLineId}:${o.id}`).join(',')
  useEffect(() => {
    if (!missingKey) return
    void Promise.resolve().then(() => {
      for (const { o, parentLineId } of missingMandatory) addOwn(o, parentLineId)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the missing set
  }, [missingKey])

  const removeExtra = (line: ExtraLine) => {
    const gone = new Set<string>([line.key])
    if (line.lineId) {
      // Everything hanging off the line goes with it: its picks and lines.
      offers.onPicksChange((prev) => removeLine(prev, line.lineId!))
      const queue = [line.lineId]
      while (queue.length > 0) {
        const cur = queue.shift()!
        for (const l of lines) {
          if (l.parentLineId === cur && l.lineId && !gone.has(l.key)) {
            gone.add(l.key)
            queue.push(l.lineId)
          }
        }
      }
    }
    onLinesChange((prev) => prev.filter((l) => !gone.has(l.key)))
  }
  const treeProps = {
    renderExtras: (id: string) => renderExtras(id),
    onRenderedPicks,
    verdicts: offers.verdicts,
    picks: offers.picks,
    onPicksChange: offers.onPicksChange,
    tree: offers.tree,
    members: offers.members,
    idPrefix: 'o',
    locale,
    currency: offers.currency,
    estimateItems: offers.estimateItems,
    isPending: offers.isPending,
    errorLineId: offers.errorLineId,
    onAddOwn: canAddOwn ? addOwn : undefined,
    ownAllowed,
  }
  const mainOffers = (offers.verdicts[MAIN_LINE_ID]?.offers ?? []).filter(
    (o) => crossSellEnabled || o.parent_product_id != null,
  )
  const needsByLine = lineNeeds(lines, context)
  const languageOffer = bookingLanguageOffer(context.mainLanguages, lines)
  const languageDone =
    languageOffer !== null &&
    languagesCover(modules.state.languages ?? {}, context.participantCount, languageOffer)
  const setEditingId = (id: string, on: boolean) =>
    setEditing((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  // One-next-action rule: only the first module still being answered paints
  // the accent ring and "Next:" cue; later open ones sit quiet until their
  // turn, so the review step never shows several competing rings.
  let openEditors = 0
  const QUIET =
    '[&_[data-next-action=active]]:bg-transparent [&_[data-next-action=active]]:p-0 [&_[data-next-action=active]]:ring-0 [&_[data-testid=next-action-cue]]:hidden'
  const moduleRow = (
    id: string,
    title: string,
    done: boolean,
    editor: ReactNode,
  ) =>
    done && !editing.has(id) ? (
      <div
        key={id}
        data-testid={`add-more-module-${id}`}
        className="flex items-center justify-between gap-2 text-sm"
      >
        <span>{fmt(tr('addMoreModuleDone', locale), { title })}</span>
        <Button type="button" variant="ghost" size="sm" onClick={() => setEditingId(id, true)}>
          {tr('addMoreModuleChange', locale)}
        </Button>
      </div>
    ) : (
      <div
        key={id}
        data-testid={`add-more-module-${id}`}
        className={openEditors++ > 0 ? QUIET : undefined}
      >
        {editor}
      </div>
    )
  if (mainOffers.length === 0 && lines.length === 0 && !offers.checkFailed) return null

  const update = (key: string, patch: Partial<ExtraLine>) =>
    onLinesChange((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const name = (p: Product) => pickLocalized(p.name, p.name_localized, locale)

  const renderLine = (line: ExtraLine): ReactNode => {
        const issue = lineIssue(line)
        const slots = (slotsByKey[line.key] ?? []).filter((s) =>
          slotFree(s, seatsForLine(line, partySize)),
        )
        const windows = windowsByKey[line.key] ?? []
        const needs = needsByLine[line.key]
        const maxQty = maxQuantityFor(line, partySize, capFree(line))
        const atMax = line.quantity >= maxQty
        return (
          <div
            key={line.key}
            data-testid={`add-more-line-${line.product.product_id}`}
            className="space-y-2 rounded-md border border-border p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{name(line.product)}</span>
              {line.mandatory ? (
                <span data-testid="offer-mandatory-badge" className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                  {tr('offerMandatoryBadge', locale)}
                </span>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => removeExtra(line)}
                >
                  {tr('addMoreRemove', locale)}
                </Button>
              )}
            </div>

            {line.mode === 'days' || line.mode === 'nights' ? (
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground">
                  {tr(line.mode === 'nights' ? 'addMoreNights' : 'addMoreDates', locale)}
                </span>
                <ul className="flex flex-wrap gap-1.5">
                  {[...line.days].sort().map((d) => {
                    const bad = line.unavailableDays.includes(d)
                    return (
                      <li
                        key={d}
                        className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-sm ${bad ? 'border-destructive text-destructive' : 'border-border'}`}
                      >
                        {formatDayLabel(d, locale)}
                        <button
                          type="button"
                          aria-label={fmt(tr('addMoreRemoveDay', locale), {
                            date: formatDayLabel(d, locale),
                          })}
                          className="inline-flex min-h-6 min-w-6 items-center justify-center px-1"
                          onClick={() =>
                            update(line.key, {
                              days: line.days.filter((x) => x !== d),
                              checking: true,
                            })
                          }
                        >
                          ×
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ) : null}

            {line.mode === 'slot' ? (
              <div className="space-y-1">
                <label className="flex items-center gap-2 text-sm">
                  {tr('addMoreDate', locale)}
                  <input
                    type="date"
                    className="min-h-11 md:min-h-0 rounded border border-border px-2 py-1 text-base md:text-sm"
                    value={line.days[0] ?? ''}
                    onChange={(e) =>
                      update(line.key, {
                        days: e.target.value ? [e.target.value] : [],
                        slot: null,
                        checking: Boolean(e.target.value),
                      })
                    }
                  />
                </label>
                {line.days[0] && !line.checking ? (
                  slots.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5" role="group">
                      {slots.map((s) => {
                        const on =
                          line.slot?.availability_id === s.availability_id &&
                          line.slot?.start_time === s.start_time
                        const minimum = slotNote(s, locale)
                        return (
                          <Button
                            key={`${s.availability_id ?? ''}${s.start_time ?? ''}`}
                            type="button"
                            size="sm"
                            variant={on ? 'default' : 'outline'}
                            aria-pressed={on}
                            className={minimum ? 'h-auto flex-wrap py-2 sm:h-auto' : undefined}
                            onClick={() => update(line.key, { slot: s })}
                          >
                            {startLabel(s, locale) ?? formatDayLabel(s.date, locale)}
                            {minimum ? (
                              <span className="basis-full text-xs font-normal" data-testid="slot-minimum">
                                {minimum}
                              </span>
                            ) : null}
                          </Button>
                        )
                      })}
                      {slots.some(startIsProvisional) ? (
                        <p className="basis-full text-xs text-muted-foreground">
                          {tr('startFollowsHint', locale)}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <p className="text-sm text-destructive">
                      {fmt(tr('addMoreNoTimes', locale), {
                        date: formatDayLabel(line.days[0], locale),
                      })}
                    </p>
                  )
                ) : null}
              </div>
            ) : null}

            {line.mode === 'window' && !line.checking ? (
              windows.length > 0 ? (
                <label className="flex flex-col gap-1 text-sm">
                  {tr('addMorePickWindow', locale)}
                  <select
                    className="min-h-11 md:min-h-0 rounded border border-border px-2 py-1 text-base md:text-sm"
                    value={line.windowId ?? ''}
                    onChange={(e) => {
                      const w = windows.find((x) => x.id === e.target.value)
                      if (w) update(line.key, withWindow(line, w))
                    }}
                  >
                    {line.windowId ? null : <option value="">—</option>}
                    {windows.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.label ? `${w.label}: ` : ''}
                        {formatDayLabel(w.start_date, locale)} – {formatDayLabel(w.end_date, locale)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className="text-sm text-destructive">{tr('addMoreNoWindows', locale)}</p>
              )
            ) : null}

            {line.mode !== 'nights' ? (
            <div className="flex items-center gap-2 text-sm">
              <span>{tr('addMoreQuantity', locale)}</span>
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                aria-label={qtyAdjustAriaLabel('decrease', name(line.product), locale)}
                disabled={line.quantity <= 1}
                onClick={() => update(line.key, { quantity: Math.max(1, line.quantity - 1) })}
              >
                −
              </Button>
              <span data-testid="add-more-quantity">{line.quantity}</span>
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                aria-label={qtyAdjustAriaLabel('increase', name(line.product), locale)}
                disabled={atMax}
                onClick={() => update(line.key, { quantity: line.quantity + 1 })}
              >
                +
              </Button>
              {Number.isFinite(maxQty) ? (
                <span data-testid="add-more-max" className="text-xs text-muted-foreground">
                  {fmt(tr('addMoreMaxQuantity', locale), { max: maxQty })}
                </span>
              ) : null}
              <span className="text-xs text-muted-foreground">
                {fmt(tr('addMoreForGroup', locale), { count: partySize })}
              </span>
            </div>
            ) : null}

            {needs?.ages ? (
              <InlineGuestAges
                labels={needs.ageGuests !== undefined ? (modules.partyLabels ?? modules.participantLabels) : modules.participantLabels}
                value={modules.state.ages ?? {}}
                onChange={modules.onAges}
                locale={locale}
                ageBands={needs.ageBands}
                exact={needs.ageExact === true}
                only={needs.ageGuests}
              />
            ) : null}

            {needs && (needs.language || needs.pickup || needs.forms.length > 0) ? (
              <div className="space-y-3">
                {needs.language && languageOffer
                  ? moduleRow(
                      'language',
                      tr('guideLanguageTitle', locale),
                      languageDone,
                      <LanguageStep
                        key={`language-${languageOffer.join(',')}`}
                        embedded
                        productName={name(line.product)}
                        participantNames={modules.participantLabels}
                        offeredLanguages={languageOffer}
                        initialAssignment={modules.state.languages ?? context.participantLanguages}
                        onConfirm={(assignment) => {
                          modules.onLanguages(assignment)
                          setEditingId('language', false)
                        }}
                      />,
                    )
                  : null}
                {needs.pickup
                  ? moduleRow(
                      'pickup',
                      tr('pickupLocationTitle', locale),
                      modules.state.pickupLocationId !== null,
                      <PickupLocationPicker
                        embedded
                        operatorToken={operatorToken}
                        productName={name(line.product)}
                        initialLocationId={modules.state.pickupLocationId}
                        onConfirm={(id) => {
                          modules.onPickup(id)
                          setEditingId('pickup', false)
                        }}
                      />,
                    )
                  : null}
                {needs.forms.map((form) =>
                  moduleRow(
                    `form:${form.key}`,
                    pickLocalized(form.name, form.name_localized, 'en') || form.name,
                    modules.state.formKeys.includes(form.key),
                    <CustomFormStep
                      operatorToken={operatorToken}
                      productId={line.product.product_id}
                      formKey={form.key}
                      productName={name(line.product)}
                      flow={line.flow ?? null}
                      initialAnswers={modules.formAnswers[form.key]}
                      participants={modules.participants}
                      companions={modules.companions}
                      hideCustomerComment
                      submitLabel={tr('addMoreModuleSave', locale)}
                      onConfirm={(entry, raw) => {
                        modules.onForm(entry, raw)
                        setEditingId(`form:${form.key}`, false)
                      }}
                    />,
                  ),
                )}
              </div>
            ) : null}

            {line.lineId ? (
              <OfferTree {...treeProps} parentLineId={line.lineId} showParentless={false} />
            ) : null}

            {issue === 'checking' ? (
              <p className="text-sm text-muted-foreground">{tr('addMoreChecking', locale)}</p>
            ) : issue === 'unavailable' ? (
              <p className="text-sm text-destructive" role="alert">
                {fmt(tr('addMoreUnavailable', locale), {
                  dates: line.unavailableDays.map((d) => formatDayLabel(d, locale)).join(', '),
                })}
              </p>
            ) : issue === 'needs_time' && slots.length > 0 ? (
              <p className="text-sm text-muted-foreground">{tr('addMorePickTime', locale)}</p>
            ) : issue === 'no_days' ? (
              <p className="text-sm text-destructive">{tr('addMoreNoDays', locale)}</p>
            ) : null}
          </div>
        )
  }
  // Own-dated extras added from an offer sit one level under the pick (or the
  // extra) they belong to; only those on the main line, or whose parent is not
  // on this step, stay in the flat list.
  const parentIds = new Set([
    ...Object.values(shownPicks).flat(),
    ...lines.flatMap((l) => (l.lineId ? [l.lineId] : [])),
  ])
  const nestedUnder = (l: ExtraLine) =>
    !!l.parentLineId && l.parentLineId !== MAIN_LINE_ID && parentIds.has(l.parentLineId)
  const renderExtras = (parentLineId: string): ReactNode => {
    const kids = lines.filter((l) => l.parentLineId === parentLineId && nestedUnder(l))
    return kids.length > 0 ? (
      <div data-testid={`add-more-nested-${parentLineId}`} className="space-y-2">
        {kids.map(renderLine)}
      </div>
    ) : null
  }

  return (
    <section
      data-testid="add-more-products"
      className="space-y-3 rounded-lg border border-border bg-surface-raised p-4"
    >
      <div>
        <h3 className="text-base font-semibold">{tr('addMoreTitle', locale)}</h3>
        <p className="text-sm text-muted-foreground">{tr('addMoreIntro', locale)}</p>
      </div>

      {offers.removedNotice ? (
        <p role="status" data-testid="offer-removed-notice" className="text-sm text-muted-foreground">
          {tr('offerRemovedNotice', locale)}
        </p>
      ) : null}
      {offers.checkFailed ? (
        <p role="status" data-testid="offer-check-failed" className="text-sm text-muted-foreground">
          {tr('offerCheckFailed', locale)}
        </p>
      ) : offers.isPending ? (
        <p role="status" data-testid="offer-checking" className="text-xs text-muted-foreground">
          {tr('offerChecking', locale)}
        </p>
      ) : null}

      <OfferTree {...treeProps} parentLineId={MAIN_LINE_ID} showParentless={crossSellEnabled} />

      {lines.filter((l) => !nestedUnder(l)).map(renderLine)}

    </section>
  )
}
