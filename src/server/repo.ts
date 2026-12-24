import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { stayOptions } from "../friend-input.ts";
import type { PublicState } from "../public-state.ts";
import { friends as sampleFriends, stays as sampleStays } from "../sample.ts";
import { bestPlans, describeBlockers, explainNoPlan } from "../solver.ts";
import type { Friend, Stay } from "../types.ts";
import type { Db } from "./db.ts";
import {
  type CostCategory,
  costItems,
  friends,
  stays,
  trips,
} from "./schema.ts";

export interface Trip {
  id: number;
  name: string;
  destination: string;
  styles: string[];
}

export interface NewTrip {
  name: string;
  destination: string;
  styles?: string[];
}

export interface CostItem {
  name: string;
  category: CostCategory;
  amount: number;
  perPerson: boolean;
  optional: boolean;
}

export const defaultTrip: NewTrip = {
  name: "Weekend away",
  destination: "Lake country",
  styles: [],
};

export async function createTrip(db: Db, trip: NewTrip): Promise<Trip> {
  const [row] = await db
    .insert(trips)
    .values({ ...trip, styles: trip.styles ?? [] })
    .returning();
  return row;
}

export async function listTrips(db: Db): Promise<Trip[]> {
  return db.select().from(trips).orderBy(asc(trips.id));
}

export async function addStays(
  db: Db,
  tripId: number,
  list: readonly Stay[],
): Promise<void> {
  if (list.length === 0) return;
  await db.insert(stays).values(list.map((stay) => ({ ...stay, tripId })));
}

export async function listStays(db: Db, tripId: number): Promise<Stay[]> {
  const rows = await db
    .select()
    .from(stays)
    .where(eq(stays.tripId, tripId))
    .orderBy(asc(stays.id));
  return rows.map(({ name, weekend, totalPrice, beds, amenities }) => ({
    name,
    weekend,
    totalPrice,
    beds,
    amenities,
  }));
}

export async function addFriend(
  db: Db,
  tripId: number,
  friend: Friend,
): Promise<void> {
  await db.insert(friends).values({ ...friend, tripId });
}

export async function addFriends(
  db: Db,
  tripId: number,
  list: readonly Friend[],
): Promise<void> {
  if (list.length === 0) return;
  await db.insert(friends).values(list.map((f) => ({ ...f, tripId })));
}

// Private limits come out here. Only server code may call this.
export async function listFriends(db: Db, tripId: number): Promise<Friend[]> {
  const rows = await db
    .select()
    .from(friends)
    .where(eq(friends.tripId, tripId))
    .orderBy(asc(friends.id));
  return rows.map((row) => ({
    name: row.name,
    maxBudget: row.maxBudget,
    availableWeekends: row.availableWeekends,
    mustHaves: row.mustHaves,
    niceToHaves: row.niceToHaves,
  }));
}

export async function removeAllFriends(db: Db, tripId: number): Promise<void> {
  await db.delete(friends).where(eq(friends.tripId, tripId));
}

export async function addCostItem(
  db: Db,
  tripId: number,
  item: CostItem,
): Promise<void> {
  await db.insert(costItems).values({ ...item, tripId });
}

export async function listCostItems(
  db: Db,
  tripId: number,
): Promise<CostItem[]> {
  const rows = await db
    .select()
    .from(costItems)
    .where(eq(costItems.tripId, tripId))
    .orderBy(asc(costItems.id));
  return rows.map(({ name, category, amount, perPerson, optional }) => ({
    name,
    category,
    amount,
    perPerson,
    optional,
  }));
}

// The one trip the app has for now. Created, with the sample stays, on first use.
export async function ensureTrip(db: Db): Promise<Trip> {
  return db.transaction(async (tx) => {
    // Makes a second first request wait, so only one trip is ever created.
    await tx.execute(sql`select pg_advisory_xact_lock(1)`);
    const [existing] = await listTrips(tx);
    if (existing) return existing;
    const trip = await createTrip(tx, defaultTrip);
    await addStays(tx, trip.id, sampleStays);
    return trip;
  });
}

export async function loadSampleGroup(db: Db, tripId: number): Promise<void> {
  // All or nothing: a failed insert keeps the group that was there.
  await db.transaction(async (tx) => {
    await removeAllFriends(tx, tripId);
    await addFriends(tx, tripId, sampleFriends);
  });
}

// Solves with the stored private limits. The result holds only public data.
export async function publicState(db: Db, trip: Trip): Promise<PublicState> {
  const [group, options] = await Promise.all([
    listFriends(db, trip.id),
    listStays(db, trip.id),
  ]);
  const plans = bestPlans(options, group);
  const blockers =
    plans.length === 0 ? describeBlockers(explainNoPlan(options, group)) : [];
  const { weekends, amenities } = stayOptions(options);
  return {
    tripName: trip.name,
    destination: trip.destination,
    friendNames: group.map((friend) => friend.name),
    weekends,
    amenities,
    plans,
    blockers,
  };
}
