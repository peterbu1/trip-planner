"use server";

import "server-only";
import {
  parseFriendInput,
  type RawFriend,
  stayOptions,
} from "../friend-input.ts";
import type { PublicState } from "../public-state.ts";
import { getDb } from "./db.ts";
import {
  addFriend,
  ensureTrip,
  listStays,
  loadSampleGroup,
  publicState,
  removeAllFriends,
} from "./repo.ts";

export type ActionResult =
  { ok: true; state: PublicState } | { ok: false; error: string };

export async function loadState(): Promise<PublicState> {
  const db = await getDb();
  return publicState(db, await ensureTrip(db));
}

export async function addFriendAction(raw: RawFriend): Promise<ActionResult> {
  const db = await getDb();
  const trip = await ensureTrip(db);
  const parsed = parseFriendInput(
    raw,
    stayOptions(await listStays(db, trip.id)),
  );
  if (!parsed.ok) return { ok: false, error: parsed.error };
  await addFriend(db, trip.id, parsed.friend);
  return { ok: true, state: await publicState(db, trip) };
}

export async function loadSampleGroupAction(): Promise<PublicState> {
  const db = await getDb();
  const trip = await ensureTrip(db);
  await loadSampleGroup(db, trip.id);
  return publicState(db, trip);
}

export async function clearGroupAction(): Promise<PublicState> {
  const db = await getDb();
  const trip = await ensureTrip(db);
  await removeAllFriends(db, trip.id);
  return publicState(db, trip);
}
