"use server";

import "server-only";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { parseCostInput, type RawCostItem } from "../cost-input.ts";
import {
  type MyDetails,
  parseDetailsInput,
  type RawDetails,
  stayOptions,
} from "../friend-input.ts";
import {
  parseListingInput,
  parseOptionInput,
  parseStayInput,
  parseTravelInput,
  type RawListing,
  type RawOption,
  type RawStay,
  type RawTravel,
} from "../option-input.ts";
import type { PublicState } from "../public-state.ts";
import { parseMessage } from "../vote-input.ts";
import { readAiSettings } from "./ai/config.ts";
import {
  type RawSuggestRequest,
  requestSuggestions,
  resolveProvider,
} from "./ai/suggestions.ts";
import { getAuth } from "./auth.ts";
import { type Db, getDb } from "./db.ts";
import {
  acceptInvite,
  cleanName,
  createGroup,
  createInvite,
  defaultExpiry,
  ensureDisplayName,
  getGroupForMember,
  maxDisplayNameLength,
  needsDisplayName,
  notFoundMessage,
  organizerOnlyMessage,
  removeMember,
  revokeInvite,
  setDefaultCity,
  setMemberCap,
} from "./groups.ts";
import {
  addCostItem,
  addOption,
  addStay,
  addTravelEstimate,
  attachListing,
  deleteUser,
  duplicateTravelMessage,
  ensureTrip,
  findOwner,
  getMyDetails,
  listCostItems,
  listStays,
  loadSampleGroup,
  type Owned,
  publicState,
  removeCostItem,
  removeOption,
  removeStay,
  removeTravelEstimate,
  removeUnlinkedFriend,
  removeUnlinkedFriends,
  type Trip,
  updateCostItem,
  updateOption,
  updateStay,
  updateTravelEstimate,
  upsertMyDetails,
  votingClosedOptionsMessage,
} from "./repo.ts";
import { user as userTable } from "./schema.ts";
import { requireUser, type SessionUser, signInPath } from "./session.ts";
import {
  addMessage,
  castVote,
  clearVote,
  closeVoting,
  pickWinner,
  removeMessage,
  reopenVoting,
  type VoteResult,
} from "./votes.ts";

export type ActionResult =
  { ok: true; state: PublicState } | { ok: false; error: string };

export type SimpleResult = { ok: true } | { ok: false; error: string };

interface Access {
  user: SessionUser;
  db: Db;
  trip: Trip;
  isOrganizer: boolean;
}

// Every action starts with requireUser, so a signed-out call gets no data.
// The user always comes from the session. The group comes from the caller, so
// it is checked: a group the user is not in looks like one that does not exist.
async function memberAccess(groupId: string): Promise<Access | undefined> {
  const user = await requireUser();
  const db = await getDb();
  if (typeof groupId !== "string") return undefined;
  const group = await getGroupForMember(db, user.id, groupId);
  if (!group) return undefined;
  const trip = await ensureTrip(db, group.id);
  return { user, db, trip, isOrganizer: group.isOrganizer };
}

const notFound = { ok: false, error: notFoundMessage } as const;
const organizerOnly = { ok: false, error: organizerOnlyMessage } as const;

const forbiddenMessage =
  "Only the person who added this, or the organizer, can change it.";

// The state for the caller, who sees edit buttons only on what they may change.
function stateFor(access: Access): Promise<PublicState> {
  return publicState(access.db, access.trip, {
    userId: access.user.id,
    isOrganizer: access.isOrganizer,
  });
}

// One check for every edit and remove: the row must be on the group's trip,
// and the caller must have added it or be the organizer. A row with no author
// (the sample, or migrated data) can only be changed by the organizer.
async function checkChange(
  access: Access,
  kind: Owned,
  id: unknown,
  missing: string,
): Promise<{ ok: false; error: string } | undefined> {
  const owner = await findOwner(access.db, access.trip.id, kind, Number(id));
  if (!owner) return { ok: false, error: missing };
  if (access.isOrganizer) return undefined;
  // What the AI feature made has no author: any member may change it.
  if (owner.ai) return undefined;
  if (owner.createdBy !== null && owner.createdBy === access.user.id) {
    return undefined;
  }
  return { ok: false, error: forbiddenMessage };
}

// Undefined when the user is not in the group.
export async function loadState(
  groupId: string,
): Promise<PublicState | undefined> {
  const access = await memberAccess(groupId);
  return access && stateFor(access);
}

// Saves the signed-in member's own details. There is no friend or member id to
// pass, so a call can only ever reach the caller's own entry. The name is the
// member's display name, never typed in.
export async function saveMyDetailsAction(
  groupId: string,
  raw: RawDetails,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  const { db, trip, user } = access;
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "Check your details and try again." };
  }
  const items = await listCostItems(db, trip.id);
  const parsed = parseDetailsInput(raw, {
    ...stayOptions(await listStays(db, trip.id)),
    // Only this trip's optional items can be opted into.
    optionalItemIds: items.filter((i) => i.optional).map((i) => i.id),
  });
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const [row] = await db
    .select({ name: userTable.name })
    .from(userTable)
    .where(eq(userTable.id, user.id));
  const name = (row?.name ?? user.name).trim() || "Member";
  await upsertMyDetails(db, trip.id, user.id, name, parsed.details);
  return { ok: true, state: await stateFor(access) };
}

// The caller's own details, or undefined if they have none yet or are not in
// the group. Nobody else's details can be asked for.
export async function loadMyDetailsAction(
  groupId: string,
): Promise<MyDetails | undefined> {
  const access = await memberAccess(groupId);
  if (!access) return undefined;
  return getMyDetails(access.db, access.trip.id, access.user.id);
}

// Organizer only. Members' own cities stay private and are not touched.
export async function setDefaultCityAction(
  groupId: string,
  city: string,
): Promise<SimpleResult> {
  const user = await requireUser();
  const db = await getDb();
  return setDefaultCity(db, user.id, String(groupId), city);
}

// Organizer only. Only an entry with no member can be deleted this way.
export async function removeUnlinkedEntryAction(
  groupId: string,
  id: number,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  if (!access.isOrganizer) return organizerOnly;
  if (!(await removeUnlinkedFriend(access.db, access.trip.id, Number(id)))) {
    return { ok: false, error: "That entry is not on this trip." };
  }
  return { ok: true, state: await stateFor(access) };
}

const optionMissing = "That option is not on this trip.";
const stayMissing = "That stay is not on this trip.";
const costMissing = "That cost is not on this trip.";
const travelMissing = "That travel estimate is not on this trip.";

// The option must be one of this group's, or nothing is added.
async function optionOnTrip(access: Access, optionId: unknown) {
  const id = Number(optionId);
  return (
    Number.isInteger(id) &&
    (await findOwner(access.db, access.trip.id, "option", id)) !== undefined
  );
}

// Any member can add an option. It shows who suggested it.
export async function addOptionAction(
  groupId: string,
  raw: RawOption,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  const parsed = parseOptionInput(raw);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const added = await addOption(
    access.db,
    access.trip.id,
    access.user.id,
    parsed.value,
  );
  if (!added.ok) return { ok: false, error: added.error };
  return { ok: true, state: await stateFor(access) };
}

// Only whoever suggested the option, or the organizer.
export async function editOptionAction(
  groupId: string,
  id: number,
  raw: RawOption,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  const denied = await checkChange(access, "option", id, optionMissing);
  if (denied) return denied;
  const parsed = parseOptionInput(raw);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  await updateOption(access.db, access.trip.id, Number(id), parsed.value);
  return { ok: true, state: await stateFor(access) };
}

// Only whoever suggested the option, or the organizer. It deletes everything
// under the option, so the page asks first.
export async function removeOptionAction(
  groupId: string,
  id: number,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  const denied = await checkChange(access, "option", id, optionMissing);
  if (denied) return denied;
  if (!(await removeOption(access.db, access.trip.id, Number(id)))) {
    return { ok: false, error: votingClosedOptionsMessage };
  }
  return { ok: true, state: await stateFor(access) };
}

export type SuggestResult =
  | { ok: true; state: PublicState; message: string }
  | { ok: false; error: string };

// Any member can ask. It takes no ids: the group is checked, the call happens
// here on the server, and the model sees only dates, starting cities and
// interests.
export async function suggestDestinationsAction(
  groupId: string,
  raw: RawSuggestRequest,
): Promise<SuggestResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  const settings = readAiSettings();
  const done = await requestSuggestions(
    access.db,
    access.trip,
    access.user.id,
    typeof raw === "object" && raw !== null ? raw : ({} as RawSuggestRequest),
    { settings, provider: resolveProvider(settings) },
  );
  if (!done.ok) return done;
  const skipped =
    done.dropped > 0
      ? ` ${done.dropped} other suggestion${done.dropped === 1 ? " was" : "s were"} left out because ${done.dropped === 1 ? "it" : "they"} did not pass our checks.`
      : "";
  return {
    ok: true,
    state: await stateFor(access),
    message: `Added ${done.added} AI suggestion${done.added === 1 ? "" : "s"}.${skipped}`,
  };
}

// ---- Votes and messages --------------------------------------------------

// None of these takes a user id: a vote or post is always the caller's own.
async function afterVote(
  access: Access,
  done: VoteResult,
): Promise<ActionResult> {
  if (!done.ok) return done;
  return { ok: true, state: await stateFor(access) };
}

// Any member, the organizer included, has one vote. Voting for an option that
// is not workable is allowed.
export async function voteAction(
  groupId: string,
  optionId: number,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  const id = Number(optionId);
  if (!Number.isInteger(id)) return { ok: false, error: optionMissing };
  return afterVote(
    access,
    await castVote(access.db, access.trip.id, access.user.id, id),
  );
}

export async function clearVoteAction(groupId: string): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  return afterVote(
    access,
    await clearVote(access.db, access.trip.id, access.user.id),
  );
}

// Organizer only. The option with the most votes wins. A tie waits for the
// organizer's pick.
export async function closeVotingAction(
  groupId: string,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  if (!access.isOrganizer) return organizerOnly;
  return afterVote(access, await closeVoting(access.db, access.trip.id));
}

// Organizer only, and only from the options tied for most votes.
export async function chooseWinnerAction(
  groupId: string,
  optionId: number,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  if (!access.isOrganizer) return organizerOnly;
  return afterVote(
    access,
    await pickWinner(access.db, access.trip.id, Number(optionId)),
  );
}

// Organizer only. Clears the winner and keeps the votes.
export async function reopenVotingAction(
  groupId: string,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  if (!access.isOrganizer) return organizerOnly;
  return afterVote(access, await reopenVoting(access.db, access.trip.id));
}

// Any member can post. The app adds only the author's display name and a time.
export async function postMessageAction(
  groupId: string,
  text: string,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  const parsed = parseMessage(text);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  return afterVote(
    access,
    await addMessage(access.db, access.trip.id, access.user.id, parsed.body),
  );
}

// Authors delete their own. The organizer can delete any.
export async function removeMessageAction(
  groupId: string,
  id: number,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  const removed = await removeMessage(access.db, access.trip.id, Number(id), {
    userId: access.user.id,
    isOrganizer: access.isOrganizer,
  });
  if (!removed) return { ok: false, error: "You cannot delete that message." };
  return { ok: true, state: await stateFor(access) };
}

// Any member can add a stay to any option.
export async function addStayAction(
  groupId: string,
  optionId: number,
  raw: RawStay,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  if (!(await optionOnTrip(access, optionId))) {
    return { ok: false, error: optionMissing };
  }
  const parsed = parseStayInput(raw);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const added = await addStay(
    access.db,
    access.trip.id,
    Number(optionId),
    access.user.id,
    parsed.value,
  );
  if (!added?.ok) return { ok: false, error: added?.error ?? optionMissing };
  return { ok: true, state: await stateFor(access) };
}

export async function editStayAction(
  groupId: string,
  id: number,
  raw: RawStay,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  const denied = await checkChange(access, "stay", id, stayMissing);
  if (denied) return denied;
  const parsed = parseStayInput(raw);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  await updateStay(access.db, access.trip.id, Number(id), parsed.value);
  return { ok: true, state: await stateFor(access) };
}

// Any member can add the real listing to an estimate. The estimate becomes
// that listing, as the same stay.
export async function addListingAction(
  groupId: string,
  id: number,
  raw: RawListing,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  if (!(await findOwner(access.db, access.trip.id, "stay", Number(id)))) {
    return { ok: false, error: stayMissing };
  }
  const parsed = parseListingInput(raw);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const done = await attachListing(
    access.db,
    access.trip.id,
    Number(id),
    parsed.value,
  );
  if (!done) return { ok: false, error: "That stay is already a listing." };
  return { ok: true, state: await stateFor(access) };
}

export async function removeStayAction(
  groupId: string,
  id: number,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  const denied = await checkChange(access, "stay", id, stayMissing);
  if (denied) return denied;
  await removeStay(access.db, access.trip.id, Number(id));
  return { ok: true, state: await stateFor(access) };
}

// Any member can add a travel estimate to any option.
export async function addTravelAction(
  groupId: string,
  optionId: number,
  raw: RawTravel,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  if (!(await optionOnTrip(access, optionId))) {
    return { ok: false, error: optionMissing };
  }
  const parsed = parseTravelInput(raw);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const added = await addTravelEstimate(
    access.db,
    access.trip.id,
    Number(optionId),
    access.user.id,
    parsed.value,
  );
  if (!added?.ok) return { ok: false, error: added?.error ?? optionMissing };
  return { ok: true, state: await stateFor(access) };
}

export async function editTravelAction(
  groupId: string,
  id: number,
  raw: RawTravel,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  const denied = await checkChange(access, "travel", id, travelMissing);
  if (denied) return denied;
  const parsed = parseTravelInput(raw);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const done = await updateTravelEstimate(
    access.db,
    access.trip.id,
    Number(id),
    parsed.value,
  );
  if (done === "duplicate") {
    return { ok: false, error: duplicateTravelMessage };
  }
  return { ok: true, state: await stateFor(access) };
}

export async function removeTravelAction(
  groupId: string,
  id: number,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  const denied = await checkChange(access, "travel", id, travelMissing);
  if (denied) return denied;
  await removeTravelEstimate(access.db, access.trip.id, Number(id));
  return { ok: true, state: await stateFor(access) };
}

// Any member can add a cost to any option.
export async function addCostItemAction(
  groupId: string,
  optionId: number,
  raw: RawCostItem,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  if (!(await optionOnTrip(access, optionId))) {
    return { ok: false, error: optionMissing };
  }
  const parsed = parseCostInput(raw);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  await addCostItem(access.db, Number(optionId), parsed.item, access.user.id);
  return { ok: true, state: await stateFor(access) };
}

// The item must belong to the group's trip, and be the caller's own or the
// organizer's to change, or nothing changes.
export async function editCostItemAction(
  groupId: string,
  id: number,
  raw: RawCostItem,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  const denied = await checkChange(access, "cost", id, costMissing);
  if (denied) return denied;
  const parsed = parseCostInput(raw);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  await updateCostItem(access.db, access.trip.id, Number(id), parsed.item);
  return { ok: true, state: await stateFor(access) };
}

export async function removeCostItemAction(
  groupId: string,
  id: number,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  const denied = await checkChange(access, "cost", id, costMissing);
  if (denied) return denied;
  await removeCostItem(access.db, access.trip.id, Number(id));
  return { ok: true, state: await stateFor(access) };
}

// Organizer only.
export async function loadSampleGroupAction(
  groupId: string,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  if (!access.isOrganizer) return organizerOnly;
  await loadSampleGroup(access.db, access.trip.id);
  return { ok: true, state: await stateFor(access) };
}

// Organizer only.
export async function clearGroupAction(groupId: string): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  if (!access.isOrganizer) return organizerOnly;
  await removeUnlinkedFriends(access.db, access.trip.id);
  return { ok: true, state: await stateFor(access) };
}

export type CreateGroupResult =
  { ok: true; groupId: string } | { ok: false; error: string };

// The display name is only used when the user has none yet.
export async function createGroupAction(
  name: string,
  displayName?: string,
): Promise<CreateGroupResult> {
  const user = await requireUser();
  const db = await getDb();
  const named = await ensureDisplayName(db, user.id, displayName);
  if (!named.ok) return named;
  const created = await createGroup(db, user.id, String(name));
  return created.ok
    ? { ok: true, groupId: created.group.id }
    : { ok: false, error: created.error };
}

export type InviteResult =
  { ok: true; path: string } | { ok: false; error: string };

// Organizer only. The path holds the secret token and is returned only here.
export async function createInviteAction(
  groupId: string,
  expiresAtIso?: string,
): Promise<InviteResult> {
  const user = await requireUser();
  const db = await getDb();
  const expiresAt =
    expiresAtIso === undefined ? defaultExpiry() : new Date(expiresAtIso);
  if (Number.isNaN(expiresAt.getTime())) {
    return { ok: false, error: "Pick an expiry date in the future." };
  }
  const created = await createInvite(db, user.id, String(groupId), expiresAt);
  return created.ok
    ? { ok: true, path: `/join/${created.token}` }
    : { ok: false, error: created.error };
}

export async function revokeInviteAction(
  groupId: string,
  inviteId: string,
): Promise<SimpleResult> {
  const user = await requireUser();
  const db = await getDb();
  return revokeInvite(db, user.id, String(groupId), String(inviteId));
}

// Organizer only. A null cap removes the limit.
export async function setMemberCapAction(
  groupId: string,
  cap: number | null,
): Promise<SimpleResult> {
  const user = await requireUser();
  const db = await getDb();
  return setMemberCap(db, user.id, String(groupId), cap);
}

// Organizer only. The member loses access at once.
export async function removeMemberAction(
  groupId: string,
  memberId: string,
): Promise<SimpleResult> {
  const user = await requireUser();
  const db = await getDb();
  return removeMember(db, user.id, String(groupId), String(memberId));
}

export type JoinResult =
  { ok: true; groupId: string } | { ok: false; error: string };

// The display name is only used when the user has none yet. A bad link
// changes nothing.
export async function joinGroupAction(
  token: string,
  displayName?: string,
): Promise<JoinResult> {
  const user = await requireUser(`/join/${token}`);
  const db = await getDb();
  if (
    (await needsDisplayName(db, user.id)) &&
    !cleanName(displayName ?? "", maxDisplayNameLength)
  ) {
    return { ok: false, error: "Enter a display name to join." };
  }
  const joined = await acceptInvite(db, user.id, String(token));
  if (!joined.ok) return joined;
  // Saved only after the link is known to work, so a bad link saves nothing.
  const named = await ensureDisplayName(db, user.id, displayName);
  if (!named.ok) return named;
  return joined;
}

// Deletes our data for the signed-in user: the user, sessions, linked accounts,
// and the groups they organize with their trips. It does not revoke the Google
// grant.
export async function deleteAccountAction(): Promise<void> {
  const user = await requireUser();
  const db = await getDb();
  await deleteUser(db, user.id);
  // The session row is gone; this clears the browser's cookie.
  try {
    const auth = await getAuth();
    await auth.api.signOut({ headers: await headers() });
  } catch {
    // Nothing left to sign out of.
  }
  redirect(signInPath);
}

export async function signOutAction(): Promise<void> {
  await requireUser();
  const auth = await getAuth();
  await auth.api.signOut({ headers: await headers() });
  redirect(signInPath);
}
