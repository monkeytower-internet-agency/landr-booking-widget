/**
 * The party the price preview sends while the guest step is still open: the
 * same people, in the same order, as the submit (participants, then
 * companions), so a child companion is not previewed as absent.
 */
import { bookerJoins } from './detailsTypes'
import type {
  BookerDetails,
  BookerGuestData,
  CompanionDetails,
  ParticipantDetails,
} from './detailsTypes'
import { partyMembers, type PartyMember } from './offerCart'

export function liveOfferMembers(
  booker: BookerDetails,
  /** The typed rows; the booker is not among them. */
  participants: readonly ParticipantDetails[],
  companions: readonly CompanionDetails[],
  bookerData: BookerGuestData,
): PartyMember[] | undefined {
  const roster = bookerJoins(booker)
    ? [{ first_name: booker.first_name, last_name: booker.last_name, ...bookerData }, ...participants]
    : participants
  return roster.length > 0 ? partyMembers(roster, companions) : undefined
}
