"use server";

import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { parseCostInput, type RawCostItem } from "../cost-input.ts";
import {
  parseFriendInput,
  type RawFriend,
  stayOptions,
} from "../friend-input.ts";
import type { PublicState } from "../public-state.ts";
import { getAuth } from "./auth.ts";
import { getDb } from "./db.ts";
import {
  addCostItem,
  addFriend,
  deleteUser,
  ensureTrip,
  listCostItems,
  listStays,
  loadSampleGroup,
  publicState,
  removeAllFriends,
  removeCostItem,
  updateCostItem,
} from "./repo.ts";
import { requireUser, signInPath } from "./session.ts";

export type ActionResult =
  { ok: true; state: PublicState } | { ok: false; error: string };

// Every action starts with requireUser, so a signed-out call gets no data.
// The trip always comes from the session's user, never from the caller.
export async function loadState(): Promise<PublicState> {
  const user = await requireUser();
  const db = await getDb();
  return publicState(db, await ensureTrip(db, user.id));
}

export async function addFriendAction(raw: RawFriend): Promise<ActionResult> {
  const user = await requireUser();
  const db = await getDb();
  const trip = await ensureTrip(db, user.id);
  const items = await listCostItems(db, trip.id);
  const parsed = parseFriendInput(raw, {
    ...stayOptions(await listStays(db, trip.id)),
    // Only this trip's optional items can be opted into.
    optionalItemIds: items.filter((i) => i.optional).map((i) => i.id),
  });
  if (!parsed.ok) return { ok: false, error: parsed.error };
  await addFriend(db, trip.id, parsed.friend);
  return { ok: true, state: await publicState(db, trip) };
}

export async function addCostItemAction(
  raw: RawCostItem,
): Promise<ActionResult> {
  const user = await requireUser();
  const db = await getDb();
  const trip = await ensureTrip(db, user.id);
  const parsed = parseCostInput(raw);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  await addCostItem(db, trip.id, parsed.item);
  return { ok: true, state: await publicState(db, trip) };
}

// The item must belong to the signed-in user's trip, or nothing changes.
export async function editCostItemAction(
  id: number,
  raw: RawCostItem,
): Promise<ActionResult> {
  const user = await requireUser();
  const db = await getDb();
  const trip = await ensureTrip(db, user.id);
  const parsed = parseCostInput(raw);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  if (!(await updateCostItem(db, trip.id, id, parsed.item))) {
    return { ok: false, error: "That cost is not on your trip." };
  }
  return { ok: true, state: await publicState(db, trip) };
}

export async function removeCostItemAction(id: number): Promise<ActionResult> {
  const user = await requireUser();
  const db = await getDb();
  const trip = await ensureTrip(db, user.id);
  if (!(await removeCostItem(db, trip.id, id))) {
    return { ok: false, error: "That cost is not on your trip." };
  }
  return { ok: true, state: await publicState(db, trip) };
}

export async function loadSampleGroupAction(): Promise<PublicState> {
  const user = await requireUser();
  const db = await getDb();
  const trip = await ensureTrip(db, user.id);
  await loadSampleGroup(db, trip.id);
  return publicState(db, trip);
}

export async function clearGroupAction(): Promise<PublicState> {
  const user = await requireUser();
  const db = await getDb();
  const trip = await ensureTrip(db, user.id);
  await removeAllFriends(db, trip.id);
  return publicState(db, trip);
}

// Deletes our data for the signed-in user: the user, sessions, linked accounts
// and trips. It does not revoke the Google grant.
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
