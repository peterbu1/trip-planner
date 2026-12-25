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
import type { PublicState } from "../public-state.ts";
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
  deleteUser,
  ensureTrip,
  getMyDetails,
  listCostItems,
  listStays,
  loadSampleGroup,
  publicState,
  removeCostItem,
  removeUnlinkedFriend,
  removeUnlinkedFriends,
  type Trip,
  updateCostItem,
  upsertMyDetails,
} from "./repo.ts";
import { user as userTable } from "./schema.ts";
import { requireUser, type SessionUser, signInPath } from "./session.ts";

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

// Undefined when the user is not in the group.
export async function loadState(
  groupId: string,
): Promise<PublicState | undefined> {
  const access = await memberAccess(groupId);
  return access && publicState(access.db, access.trip);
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
  return { ok: true, state: await publicState(db, trip) };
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
  return { ok: true, state: await publicState(access.db, access.trip) };
}

export async function addCostItemAction(
  groupId: string,
  raw: RawCostItem,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  const parsed = parseCostInput(raw);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  await addCostItem(access.db, access.trip.id, parsed.item);
  return { ok: true, state: await publicState(access.db, access.trip) };
}

// The item must belong to the group's trip, or nothing changes.
export async function editCostItemAction(
  groupId: string,
  id: number,
  raw: RawCostItem,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  const parsed = parseCostInput(raw);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  if (!(await updateCostItem(access.db, access.trip.id, id, parsed.item))) {
    return { ok: false, error: "That cost is not on this trip." };
  }
  return { ok: true, state: await publicState(access.db, access.trip) };
}

export async function removeCostItemAction(
  groupId: string,
  id: number,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  if (!(await removeCostItem(access.db, access.trip.id, id))) {
    return { ok: false, error: "That cost is not on this trip." };
  }
  return { ok: true, state: await publicState(access.db, access.trip) };
}

// Organizer only.
export async function loadSampleGroupAction(
  groupId: string,
): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  if (!access.isOrganizer) return organizerOnly;
  await loadSampleGroup(access.db, access.trip.id);
  return { ok: true, state: await publicState(access.db, access.trip) };
}

// Organizer only.
export async function clearGroupAction(groupId: string): Promise<ActionResult> {
  const access = await memberAccess(groupId);
  if (!access) return notFound;
  if (!access.isOrganizer) return organizerOnly;
  await removeUnlinkedFriends(access.db, access.trip.id);
  return { ok: true, state: await publicState(access.db, access.trip) };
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
