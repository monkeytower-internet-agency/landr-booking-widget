/**
 * landr-r6e5x.4 — LanguageStep
 *
 * Epic decision D3, as its OWN funnel step: assign every PARTICIPANT to
 * exactly one of the operator's offered guide languages before the booking
 * can be submitted. Non-guiding companions are deliberately never passed to
 * this step (landr-9sjw5, narrowing D3's original "participants and
 * companions alike") — a companion is never briefed by the guide, so there
 * is nothing this board needs to ask them.
 *
 * WHY A STEP AND NOT A FORM FIELD. The API validates `participants[].language`
 * on EVERY public submit — `assert_participant_languages` in
 * `booking_submit_validation.py` runs unconditionally, with no dependence on
 * the operator's configured flow. An earlier revision of this work collected
 * the assignment inside the declarations custom form, which meant every product
 * WITHOUT such a form reached the review screen with no language to send and
 * dead-ended on a 422 the customer could do nothing about. Those products are
 * the common case, not a corner: at review time kayak-demo had none of its 3
 * products on a custom form, and para42 6 of 13. The step therefore runs for
 * every product whose `guide_languages` resolves to a NON-EMPTY list (the gate
 * is per product since landr-p68d2; NULL or absent still falls back to the
 * default set, so those products get the step too). It is SKIPPED for an
 * "any language" product (`guide_languages = []`, landr-pv2r1 E3): the API
 * then treats participant languages as optional (E2), so there is nothing to
 * assign. Skipping it there is intended — do not "fix" it back.
 *
 * It sits BEFORE the custom-form chain so that a flow which also declares a
 * `language` field mirrors this answer rather than asking twice.
 *
 * The board itself (drag / tap / dropdown) lives in ParticipantLanguageBoard;
 * this file is the step frame: the card, the submit gate, and the seeding
 * rules that keep the common cases down to one gesture.
 */
import { useCallback, useMemo, useState } from 'react'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { StepBackButton } from '@/components/booking/StepBackButton'
import { languageStepCue, languageStepGate, secondLanguageGate, tr } from '@/lib/strings'
import { browserLocale } from '@/lib/locale'
import { guideSurchargeLabel } from './priceSidebarHelpers'
import type { GuideLanguageSurcharge } from '@/api/types'
import { ContinueAction } from './ContinueAction'
import { CustomerCommentField } from './CustomerCommentField'
import { HelpDisclosure } from './HelpDisclosure'
import { ParticipantLanguageBoard } from './ParticipantLanguageBoard'
import {
  SecondLanguageQuestions,
  type AskedParticipant,
  type SettledParticipant,
} from './SecondLanguageQuestions'
import {
  applyAnswerToEveryone,
  askedParticipants,
  pruneAcceptedAnswers,
  settledParticipants,
  unansweredIndices,
  type AcceptedLanguagesMap,
  type SecondLanguageCart,
} from './secondLanguage'
import {
  applyLanguageAssignment,
  isLanguageAssignmentComplete,
  memberLabel,
  openLanguageColumns,
  pruneLanguageAssignment,
  unassignedMemberIndices,
  type ParticipantLanguageMap,
} from './participantLanguages'

export interface LanguageStepProps {
  /** Product display name, for the card subtitle. */
  productName: string
  /**
   * Display names for the WHOLE PARTY in the unified index space — guiding
   * participants first (0..P-1), then companions (P..P+C-1).
   */
  participantNames: string[]
  /** Parallel flags marking non-guiding companions, same index space. */
  guestFlags?: boolean[]
  /** The operator's offered guide languages, already normalised. */
  offeredLanguages: string[]
  /**
   * landr-qwamg: the product's guide-language surcharges and its currency; the
   * amount shows next to each language that has one. Absent = nothing shown.
   */
  guideLanguageSurcharges?: Record<string, GuideLanguageSurcharge>
  currency?: string | null
  /** Restored party-index → language map for back-nav re-entry. */
  initialAssignment?: ParticipantLanguageMap
  /**
   * landr-hdk4y.2: the second-guiding-language rule for this cart. Absent (or
   * every line `off`) = nobody is asked and the step is unchanged. The step only
   * ever asks the participants it was handed, once they have a main language.
   */
  secondLanguage?: SecondLanguageCart
  /** Restored party-index → accepted other languages for back-nav re-entry. */
  initialAccepted?: AcceptedLanguagesMap
  /**
   * landr-n6ii3: current value of the "Anything we should know?" comment,
   * read straight off App.tsx's bookingDraft.customerComment. Optional
   * (defaults to '' / a no-op) so existing tests need no change.
   */
  customerComment?: string
  onCustomerCommentChange?: (comment: string) => void
  /** Absent -> no back button (the step is embedded in another screen). */
  onBack?: () => void
  /**
   * Embedded in the review step for an added product (cross-sell): no back
   * button, no comment field, no help text, and a "Save" button.
   */
  embedded?: boolean
  onConfirm: (assignment: ParticipantLanguageMap, accepted: AcceptedLanguagesMap) => void
}

/**
 * Seed the board's opening state.
 *
 * With exactly ONE offered language there is no choice to make: putting
 * everybody in it turns the step into a one-tap confirmation instead of a
 * mandatory drag exercise with a single possible answer. Any restored
 * assignment wins over the seed, so a customer who came back never has their
 * own choice overwritten.
 */
function seedAssignment(
  offeredLanguages: readonly string[],
  partyCount: number,
  restored: ParticipantLanguageMap | undefined,
): ParticipantLanguageMap {
  const base = pruneLanguageAssignment(restored ?? {}, offeredLanguages, partyCount)
  if (offeredLanguages.length !== 1) return base
  const only = offeredLanguages[0]!
  const seeded: ParticipantLanguageMap = { ...base }
  for (let i = 0; i < partyCount; i += 1) {
    if (seeded[i] === undefined) seeded[i] = only
  }
  return seeded
}

export function LanguageStep({
  productName,
  participantNames,
  guestFlags = [],
  offeredLanguages,
  guideLanguageSurcharges,
  currency,
  initialAssignment,
  secondLanguage,
  initialAccepted,
  customerComment = '',
  onCustomerCommentChange = () => {},
  onBack,
  embedded = false,
  onConfirm,
}: LanguageStepProps) {
  const partyCount = participantNames.length
  const surchargeLabels = useMemo(() => {
    const out: Record<string, string> = {}
    for (const [code, s] of Object.entries(guideLanguageSurcharges ?? {})) {
      const label = guideSurchargeLabel(s, currency ?? 'EUR', browserLocale())
      if (label) out[code] = label
    }
    return out
  }, [guideLanguageSurcharges, currency])
  const locale = browserLocale()

  const [rawAssignment, setRawAssignment] = useState<ParticipantLanguageMap>(() =>
    seedAssignment(offeredLanguages, partyCount, initialAssignment),
  )
  const [openedLanguages, setOpenedLanguages] = useState<string[]>([])
  const [rawAccepted, setRawAccepted] = useState<AcceptedLanguagesMap>(
    () => initialAccepted ?? {},
  )

  // Pruned at DERIVE time rather than in an effect: the roster can shrink
  // upstream and the offered list can change under a long-lived tab, and
  // either must drop a stale entry without a render loop (setState inside an
  // effect body is an ESLint error in this repo, and the right answer anyway).
  const assignment = useMemo(
    () => pruneLanguageAssignment(rawAssignment, offeredLanguages, partyCount),
    [rawAssignment, offeredLanguages, partyCount],
  )
  const openLanguages = useMemo(
    () => openLanguageColumns(openedLanguages, assignment, offeredLanguages, partyCount),
    [openedLanguages, assignment, offeredLanguages, partyCount],
  )
  const unassignedLabels = useMemo(
    () =>
      unassignedMemberIndices(partyCount, assignment).map((i) =>
        memberLabel(participantNames, i),
      ),
    [partyCount, assignment, participantNames],
  )
  const complete = isLanguageAssignmentComplete(partyCount, assignment, offeredLanguages)

  // landr-hdk4y.2: who is asked the second-language question, derived from the
  // CURRENT main languages so a changed language or product setting drops a
  // stale answer at derive time (no effect, no render loop).
  const asked = useMemo(
    () =>
      secondLanguage ? askedParticipants(secondLanguage, assignment, partyCount) : {},
    [secondLanguage, assignment, partyCount],
  )
  const accepted = useMemo(
    () => pruneAcceptedAnswers(rawAccepted, asked),
    [rawAccepted, asked],
  )
  const askedList = useMemo<AskedParticipant[]>(
    () =>
      Object.keys(asked)
        .map(Number)
        .sort((a, b) => a - b)
        .map((index) => ({
          index,
          name: memberLabel(participantNames, index),
          main: assignment[index]!,
          options: asked[index]!,
          answer: accepted[index],
        })),
    [asked, accepted, assignment, participantNames],
  )
  // landr-nr4ok: who is NOT asked because their main language is always covered,
  // so the step can say why (updates with the board).
  const settledInfo = useMemo(
    () =>
      secondLanguage
        ? settledParticipants(secondLanguage, assignment, partyCount)
        : { settled: {}, preferred: [] },
    [secondLanguage, assignment, partyCount],
  )
  const settledList = useMemo<SettledParticipant[]>(
    () =>
      Object.keys(settledInfo.settled)
        .map(Number)
        .sort((a, b) => a - b)
        .map((index) => ({
          index,
          name: memberLabel(participantNames, index),
          main: settledInfo.settled[index]!,
        })),
    [settledInfo, participantNames],
  )
  const unansweredLabels = useMemo(
    () => unansweredIndices(asked, accepted).map((i) => memberLabel(participantNames, i)),
    [asked, accepted, participantNames],
  )
  const answered = unansweredLabels.length === 0
  // Before the customer has placed anyone the gate is guidance, not a failure —
  // a red validation error on arrival is noise rather than feedback.
  const started = Object.keys(assignment).length > 0

  const openColumn = useCallback((code: string) => {
    setOpenedLanguages((prev) => (prev.includes(code) ? prev : [...prev, code]))
  }, [])

  const handleAssign = useCallback(
    (memberIndex: number, code: string | null) => {
      setRawAssignment((prev) => applyLanguageAssignment(prev, memberIndex, code))
      // A different main language is a different question: reset the answer.
      if (assignment[memberIndex] !== code) {
        setRawAccepted((prev) => {
          if (!(memberIndex in prev)) return prev
          const next = { ...prev }
          delete next[memberIndex]
          return next
        })
      }
      // Assigning through a dropdown, or emptying a column, must not make the
      // column vanish under the customer: pin it open until they remove it.
      if (code !== null) openColumn(code)
    },
    [openColumn, assignment],
  )

  const handleAssignEveryone = useCallback(
    (code: string) => {
      setRawAssignment(() => {
        const next: ParticipantLanguageMap = {}
        for (let i = 0; i < partyCount; i += 1) next[i] = code
        return next
      })
      setRawAccepted((prev) => {
        const next = { ...prev }
        for (let i = 0; i < partyCount; i += 1) if (assignment[i] !== code) delete next[i]
        return next
      })
      openColumn(code)
    },
    [partyCount, openColumn, assignment],
  )

  const handleAcceptedChange = useCallback(
    (index: number, answer: string[] | undefined) => {
      setRawAccepted((prev) => {
        const next = { ...prev }
        if (answer === undefined) delete next[index]
        else next[index] = answer
        return next
      })
    },
    [],
  )

  const handleApplyToEveryone = useCallback(
    (source: number) => {
      setRawAccepted(applyAnswerToEveryone(accepted, asked, source))
    },
    [accepted, asked],
  )

  const handleCloseLanguage = useCallback((code: string) => {
    setOpenedLanguages((prev) => prev.filter((c) => c !== code))
  }, [])

  const gateId = 'language-step-gate'
  // landr-80ubl.1: one next action per screen — the board while anyone is
  // unplaced, Continue (via ContinueAction) once everyone is.
  const nextActionCue = complete ? null : languageStepCue(unassignedLabels, started, locale)

  return (
    <Card>
      {onBack ? <StepBackButton onBack={onBack} /> : null}
      <CardHeader>
        <CardTitle>{tr('guideLanguageTitle', locale)}</CardTitle>
        <CardDescription>{productName}</CardDescription>
        {participantNames.length > 1 ? (
          <p className="text-xs text-muted-foreground" data-testid="language-step-others-hint">
            {tr('guideLanguageOthersHint', locale)}
          </p>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {/* landr-80ubl.1: zen by default — the why and the how-to sit behind
            the disclosure; the NextAction cue is the one-line instruction.
            "Assign with dropdowns instead" stays where it was (inside the
            board, already collapsed): it is the a11y fallback, not help copy. */}
        {embedded ? null : (
          <HelpDisclosure data-testid="language-step-help">
            <p>{tr('languageStepWhy', locale)}</p>
            <p>{tr('languageStepHowTo', locale)}</p>
          </HelpDisclosure>
        )}

        <ParticipantLanguageBoard
          offeredLanguages={offeredLanguages}
          surchargeLabels={surchargeLabels}
          openLanguages={openLanguages}
          participantNames={participantNames}
          guestFlags={guestFlags}
          assignment={assignment}
          onAssign={handleAssign}
          onAssignEveryone={handleAssignEveryone}
          onOpenLanguage={openColumn}
          onCloseLanguage={handleCloseLanguage}
          nextActionCue={nextActionCue}
        />

        {/* landr-hdk4y.2: second guiding language, once a participant has a main
            language and the product asks. Renders nothing when nobody is asked. */}
        <SecondLanguageQuestions
          asked={askedList}
          settled={settledList}
          settledLanguages={settledInfo.preferred}
          onChange={handleAcceptedChange}
          onApplyToEveryone={handleApplyToEveryone}
          locale={locale}
        />

        {/* landr-n6ii3: same field DetailsStep collects, editable here too —
            last field before Continue. */}
        {embedded ? null : (
          <CustomerCommentField
            value={customerComment}
            onChange={onCustomerCommentChange}
            collapsible
          />
        )}

        {/* The gate is a role="status" live region the disabled Continue
            points at (aria-describedby) — a disabled button with a silent
            explanation is invisible to a screen reader. Before the customer
            has placed anyone it is guidance, not a failure, so it only turns
            red once they have started. */}
        <ContinueAction
          ready={complete && answered}
          reason={
            complete && !answered
              ? secondLanguageGate(unansweredLabels, locale)
              : languageStepGate(unassignedLabels, locale)
          }
          reasonId={gateId}
          reasonTestId="language-step-gate"
          reasonClassName={!complete && started ? 'text-destructive' : undefined}
          {...(embedded ? { label: tr('addMoreModuleSave', locale) } : {})}
          onContinue={() => onConfirm(assignment, accepted)}
          data-testid="language-step-submit"
        />
      </CardContent>
    </Card>
  )
}
