import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { NewCostItem } from "../cost-input.ts";
import { stayOptions } from "../friend-input.ts";
import type { PublicState } from "../public-state.ts";
import {
  costItems as sampleCostItems,
  friends as sampleFriends,
  stays as sampleStays,
} from "../sample.ts";
import { bestPlans, describeBlockers, explainNoPlan } from "../solver.ts";
import type { CostItem, Friend, Stay } from "../types.ts";
import type { Db } from "./db.ts";
import {
  costItems,
  friendCostOptIns,
  friends,
  stays,
  trips,
  user,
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

export const defaultTrip: NewTrip = {
  name: "Weekend away",
  destination: "Lake country",
  styles: [],
};

function toTrip(row: typeof trips.$inferSelect): Trip {
  return {
    id: row.id,
    name: row.name,
    destination: row.destination,
    styles: row.styles,
  };
}

export async function createTrip(
  db: Db,
  groupId: string,
  trip: NewTrip,
): Promise<Trip> {
  const [row] = await db
    .insert(trips)
    .values({ ...trip, styles: trip.styles ?? [], groupId })
    .returning();
  return toTrip(row);
}

// Only the given group's trip. Callers check membership first.
export async function listTrips(db: Db, groupId: string): Promise<Trip[]> {
  const rows = await db
    .select()
    .from(trips)
    .where(eq(trips.groupId, groupId))
    .orderBy(asc(trips.id));
  return rows.map(toTrip);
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

// Opt-ins that name an item outside this trip's optional items are dropped,
// so a friend can never be tied to another trip's items.
export async function addFriend(
  db: Db,
  tripId: number,
  friend: Friend,
  addedBy?: string,
): Promise<void> {
  const { optIns = [], ...rest } = friend;
  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(friends)
      .values({ ...rest, tripId, addedBy })
      .returning({ id: friends.id });
    if (!row || optIns.length === 0) return;
    const valid = await tx
      .select({ id: costItems.id })
      .from(costItems)
      .where(
        and(
          eq(costItems.tripId, tripId),
          eq(costItems.optional, true),
          inArray(costItems.id, optIns),
        ),
      );
    if (valid.length === 0) return;
    await tx
      .insert(friendCostOptIns)
      .values(valid.map(({ id }) => ({ friendId: row.id, costItemId: id })));
  });
}

export async function addFriends(
  db: Db,
  tripId: number,
  list: readonly Friend[],
): Promise<void> {
  for (const friend of list) await addFriend(db, tripId, friend);
}

// Private limits come out here. Only server code may call this.
export async function listFriends(db: Db, tripId: number): Promise<Friend[]> {
  const rows = await db
    .select()
    .from(friends)
    .where(eq(friends.tripId, tripId))
    .orderBy(asc(friends.id));
  const optInRows = await db
    .select({
      friendId: friendCostOptIns.friendId,
      costItemId: friendCostOptIns.costItemId,
    })
    .from(friendCostOptIns)
    .innerJoin(friends, eq(friends.id, friendCostOptIns.friendId))
    .where(eq(friends.tripId, tripId))
    .orderBy(asc(friendCostOptIns.costItemId));
  const optInsOf = (friendId: number) => {
    const ids = optInRows
      .filter((o) => o.friendId === friendId)
      .map((o) => o.costItemId);
    return ids.length > 0 ? { optIns: ids } : {};
  };
  return rows.map((row) => ({
    name: row.name,
    maxBudget: row.maxBudget,
    availableWeekends: row.availableWeekends,
    mustHaves: row.mustHaves,
    niceToHaves: row.niceToHaves,
    ...optInsOf(row.id),
  }));
}

export async function removeAllFriends(db: Db, tripId: number): Promise<void> {
  await db.delete(friends).where(eq(friends.tripId, tripId));
}

export async function addCostItem(
  db: Db,
  tripId: number,
  item: NewCostItem,
): Promise<void> {
  await db.insert(costItems).values({ ...item, tripId });
}

// Both look the item up by its trip too, so one trip's call can never touch
// another trip's item. They return false when nothing matched.
export async function updateCostItem(
  db: Db,
  tripId: number,
  id: number,
  item: NewCostItem,
): Promise<boolean> {
  const rows = await db
    .update(costItems)
    .set(item)
    .where(and(eq(costItems.id, id), eq(costItems.tripId, tripId)))
    .returning({ id: costItems.id });
  return rows.length > 0;
}

export async function removeCostItem(
  db: Db,
  tripId: number,
  id: number,
): Promise<boolean> {
  const rows = await db
    .delete(costItems)
    .where(and(eq(costItems.id, id), eq(costItems.tripId, tripId)))
    .returning({ id: costItems.id });
  return rows.length > 0;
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
  return rows.map(({ id, name, category, amount, perPerson, optional }) => ({
    id,
    name,
    category,
    amount,
    perPerson,
    optional,
  }));
}

// The one trip each group has. Created, with the sample stays, on first use.
// Callers check membership first.
export async function ensureTrip(db: Db, groupId: string): Promise<Trip> {
  return db.transaction(async (tx) => {
    // Makes a second first request for this group wait, so only one trip is
    // ever created.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${groupId}))`);
    const [existing] = await listTrips(tx, groupId);
    if (existing) return existing;
    const trip = await createTrip(tx, groupId, defaultTrip);
    await addStays(tx, trip.id, sampleStays);
    for (const { id: _id, ...item } of sampleCostItems) {
      await addCostItem(tx, trip.id, item);
    }
    return trip;
  });
}

export async function loadSampleGroup(db: Db, tripId: number): Promise<void> {
  // All or nothing: a failed insert keeps the group that was there.
  await db.transaction(async (tx) => {
    await removeAllFriends(tx, tripId);
    // Sample opt-ins name sample ids. Map them to this trip's items by name.
    const mine = await listCostItems(tx, tripId);
    const idFor = new Map<number, number>();
    for (const sample of sampleCostItems) {
      const match = mine.find((item) => item.name === sample.name);
      if (match) idFor.set(sample.id, match.id);
    }
    await addFriends(
      tx,
      tripId,
      sampleFriends.map((f) => ({
        ...f,
        optIns: (f.optIns ?? []).flatMap((id) => idFor.get(id) ?? []),
      })),
    );
  });
}

// Solves with the stored private limits. The result holds only public data.
export async function publicState(db: Db, trip: Trip): Promise<PublicState> {
  const [group, options, items] = await Promise.all([
    listFriends(db, trip.id),
    listStays(db, trip.id),
    listCostItems(db, trip.id),
  ]);
  const plans = bestPlans(options, group, 3, items);
  const blockers =
    plans.length === 0
      ? describeBlockers(explainNoPlan(options, group, items))
      : [];
  const { weekends, amenities } = stayOptions(options);
  return {
    tripName: trip.name,
    destination: trip.destination,
    friendNames: group.map((friend) => friend.name),
    weekends,
    amenities,
    costItems: items,
    plans,
    blockers,
  };
}

// Deletes the user and, by cascade, their sessions, linked accounts, memberships,
// friend entries, and the groups they organize with those groups' trips and
// everything under them. Other users' data is untouched.
export async function deleteUser(db: Db, userId: string): Promise<void> {
  await db.delete(user).where(eq(user.id, userId));
}
