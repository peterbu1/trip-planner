"use server";

import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  parseFriendInput,
  type RawFriend,
  stayOptions,
} from "../friend-input.ts";
import type { PublicState } from "../public-state.ts";
import { getAuth } from "./auth.ts";
import { getDb } from "./db.ts";
import {
  addFriend,
  deleteUser,
  ensureTrip,
  listStays,
  loadSampleGroup,
  publicState,
  removeAllFriends,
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
  const parsed = parseFriendInput(
    raw,
    stayOptions(await listStays(db, trip.id)),
  );
  if (!parsed.ok) return { ok: false, error: parsed.error };
  await addFriend(db, trip.id, parsed.friend);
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
