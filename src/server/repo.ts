import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { NewCostItem } from "../cost-input.ts";
import { type Details, type MyDetails, stayOptions } from "../friend-input.ts";
import type { PublicState } from "../public-state.ts";
import {
  costItems as sampleCostItems,
  friends as sampleFriends,
  stays as sampleStays,
} from "../sample.ts";
import { bestPlans, describeBlockers, explainNoPlan } from "../solver.ts";
import type { CostItem, DateRange, Friend, Stay } from "../types.ts";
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
  return rows.map(({ name, weekend, date, totalPrice, beds, amenities }) => ({
    name,
    weekend,
    ...(date === null ? {} : { date }),
    totalPrice,
    beds,
    amenities,
  }));
}

function encodeRanges(ranges: readonly DateRange[]): string[] {
  return ranges.map((r) => `${r.start}/${r.end}`);
}

function decodeRanges(encoded: readonly string[]): DateRange[] {
  return encoded.flatMap((text) => {
    const [start, end] = text.split("/");
    return start && end ? [{ start, end }] : [];
  });
}

// An entry that names weekends instead of ranges gets a one-day range on the
// date of each stay with that weekend name.
function rangesFor(friend: Friend, tripStays: readonly Stay[]): DateRange[] {
  if (friend.dateRanges) return friend.dateRanges;
  const dates = new Set(
    tripStays.flatMap((stay) =>
      stay.date !== undefined && friend.availableWeekends.includes(stay.weekend)
        ? [stay.date]
        : [],
    ),
  );
  return [...dates].sort().map((d) => ({ start: d, end: d }));
}

// Replaces the friend's opt-ins. Ids that name an item outside this trip's
// optional items are dropped, so a friend can never be tied to another trip's
// items.
async function saveOptIns(
  tx: Db,
  tripId: number,
  friendId: number,
  optIns: readonly number[],
): Promise<void> {
  await tx
    .delete(friendCostOptIns)
    .where(eq(friendCostOptIns.friendId, friendId));
  if (optIns.length === 0) return;
  const valid = await tx
    .select({ id: costItems.id })
    .from(costItems)
    .where(
      and(
        eq(costItems.tripId, tripId),
        eq(costItems.optional, true),
        inArray(costItems.id, [...optIns]),
      ),
    );
  if (valid.length === 0) return;
  await tx
    .insert(friendCostOptIns)
    .values(valid.map(({ id }) => ({ friendId, costItemId: id })));
}

// Adds an entry. A member has exactly one entry per trip: use upsertMyDetails
// for that. Entries with no member can be many.
export async function addFriend(
  db: Db,
  tripId: number,
  friend: Friend,
  addedBy?: string,
): Promise<void> {
  const { optIns = [], dateRanges: _ranges, startingCity, ...rest } = friend;
  const ranges = rangesFor(friend, await listStays(db, tripId));
  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(friends)
      .values({
        ...rest,
        startingCity,
        dateRanges: encodeRanges(ranges),
        tripId,
        addedBy,
      })
      .returning({ id: friends.id });
    if (row) await saveOptIns(tx, tripId, row.id, optIns);
  });
}

// Saves the caller's own entry: the first save adds it, later saves edit it.
// It is found by the user id alone, so no one else's entry can be reached.
export async function upsertMyDetails(
  db: Db,
  tripId: number,
  userId: string,
  name: string,
  details: Details,
): Promise<void> {
  const { optIns = [], dateRanges = [], startingCity, ...rest } = details;
  const values = {
    ...rest,
    name,
    startingCity: startingCity ?? null,
    dateRanges: encodeRanges(dateRanges),
    interests: rest.interests ?? [],
    ruledOutPlaces: rest.ruledOutPlaces ?? [],
  };
  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(friends)
      .values({ ...values, tripId, addedBy: userId })
      .onConflictDoUpdate({
        target: [friends.tripId, friends.addedBy],
        set: values,
      })
      .returning({ id: friends.id });
    if (row) await saveOptIns(tx, tripId, row.id, optIns);
  });
}

export async function getMyDetails(
  db: Db,
  tripId: number,
  userId: string,
): Promise<MyDetails | undefined> {
  const [row] = await db
    .select()
    .from(friends)
    .where(and(eq(friends.tripId, tripId), eq(friends.addedBy, userId)));
  if (!row) return undefined;
  const optIns = await db
    .select({ id: friendCostOptIns.costItemId })
    .from(friendCostOptIns)
    .where(eq(friendCostOptIns.friendId, row.id))
    .orderBy(asc(friendCostOptIns.costItemId));
  return {
    budget: String(row.maxBudget),
    dateRanges: decodeRanges(row.dateRanges),
    mustHaves: row.mustHaves,
    niceToHaves: row.niceToHaves,
    optIns: optIns.map((o) => o.id),
    interests: row.interests,
    ruledOutPlaces: row.ruledOutPlaces,
    startingCity: row.startingCity ?? "",
  };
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
    dateRanges: decodeRanges(row.dateRanges),
    mustHaves: row.mustHaves,
    niceToHaves: row.niceToHaves,
    interests: row.interests,
    ruledOutPlaces: row.ruledOutPlaces,
    ...(row.startingCity === null ? {} : { startingCity: row.startingCity }),
    ...optInsOf(row.id),
  }));
}

// Entries not tied to a member: the sample group and old manual entries.
// Members' own details are never touched here.
export async function removeUnlinkedFriends(
  db: Db,
  tripId: number,
): Promise<void> {
  await db
    .delete(friends)
    .where(and(eq(friends.tripId, tripId), isNull(friends.addedBy)));
}

export interface UnlinkedEntry {
  id: number;
  name: string;
}

export async function listUnlinked(
  db: Db,
  tripId: number,
): Promise<UnlinkedEntry[]> {
  return db
    .select({ id: friends.id, name: friends.name })
    .from(friends)
    .where(and(eq(friends.tripId, tripId), isNull(friends.addedBy)))
    .orderBy(asc(friends.id));
}

// Only an entry on this trip that has no member. Returns false otherwise.
export async function removeUnlinkedFriend(
  db: Db,
  tripId: number,
  id: number,
): Promise<boolean> {
  const rows = await db
    .delete(friends)
    .where(
      and(
        eq(friends.id, id),
        eq(friends.tripId, tripId),
        isNull(friends.addedBy),
      ),
    )
    .returning({ id: friends.id });
  return rows.length > 0;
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
    await removeUnlinkedFriends(tx, tripId);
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
  const [group, options, items, unlinked] = await Promise.all([
    listFriends(db, trip.id),
    listStays(db, trip.id),
    listCostItems(db, trip.id),
    listUnlinked(db, trip.id),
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
    stayDates: options.flatMap((stay) =>
      stay.date === undefined
        ? []
        : [{ weekend: stay.weekend, date: stay.date }],
    ),
    amenities,
    unlinked,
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
