import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { cityKey } from "../cost.ts";
import type { NewCostItem } from "../cost-input.ts";
import { type Details, type MyDetails, stayOptions } from "../friend-input.ts";
import {
  maxOptions,
  maxStaysPerOption,
  type NewOption,
  type NewStay,
  type NewTravel,
  safeLink,
} from "../option-input.ts";
import type {
  PublicCost,
  PublicOption,
  PublicState,
  PublicStay,
  PublicTravel,
} from "../public-state.ts";
import {
  costItems as sampleCostItems,
  friends as sampleFriends,
  sampleOption,
  stays as sampleStays,
} from "../sample.ts";
import { bestPlans, describeBlockers, explainNoPlan } from "../solver.ts";
import type {
  CostItem,
  DateRange,
  Friend,
  Stay,
  TravelEstimate,
  Unconfirmed,
} from "../types.ts";
import { aiPublicStatus } from "./ai/status.ts";
import type { Db } from "./db.ts";
import {
  costItems,
  friendCostOptIns,
  friends,
  groups,
  stays,
  travelEstimates,
  tripOptions,
  trips,
  user,
} from "./schema.ts";
import {
  isVotingClosed,
  listMessages,
  myVote,
  tallyVotes,
  votingState,
} from "./votes.ts";

export interface Trip {
  id: number;
  groupId: string;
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
  destination: sampleOption.destination,
  styles: [],
};

function toTrip(row: typeof trips.$inferSelect): Trip {
  return {
    id: row.id,
    groupId: row.groupId,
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

// ---- Options -------------------------------------------------------------

export interface TripOption {
  id: number;
  destination: string;
  // Null only for an option migrated from a trip whose dates could not be
  // derived. It can still be edited.
  startDate: string | null;
  endDate: string | null;
  styles: string[];
  // Null for the sample and for options migrated from a trip.
  createdBy: string | null;
  // The suggester's display name, or null when they are gone.
  suggestedBy: string | null;
  // Made by the AI suggestion feature.
  aiGenerated: boolean;
  pitch: string | null;
}

export interface OptionValues {
  destination: string;
  startDate: string | null;
  endDate: string | null;
  styles: string[];
  aiGenerated?: boolean;
  pitch?: string | null;
}

async function optionRows(
  db: Db,
  tripId: number,
  optionId?: number,
): Promise<TripOption[]> {
  const rows = await db
    .select({
      id: tripOptions.id,
      destination: tripOptions.destination,
      startDate: tripOptions.startDate,
      endDate: tripOptions.endDate,
      styles: tripOptions.styles,
      createdBy: tripOptions.createdBy,
      suggestedBy: user.name,
      aiGenerated: tripOptions.aiGenerated,
      pitch: tripOptions.pitch,
    })
    .from(tripOptions)
    .leftJoin(user, eq(user.id, tripOptions.createdBy))
    .where(
      and(
        eq(tripOptions.tripId, tripId),
        optionId === undefined ? undefined : eq(tripOptions.id, optionId),
      ),
    )
    .orderBy(asc(tripOptions.id));
  return rows;
}

export function listOptions(db: Db, tripId: number): Promise<TripOption[]> {
  return optionRows(db, tripId);
}

// Adds an option without checking the limit: for the sample and for tests.
export async function createOption(
  db: Db,
  tripId: number,
  option: OptionValues,
  createdBy: string | null = null,
): Promise<TripOption> {
  const [row] = await db
    .insert(tripOptions)
    .values({ ...option, tripId, createdBy })
    .returning({ id: tripOptions.id });
  const [created] = await optionRows(db, tripId, row?.id);
  if (!created) throw new Error("Could not read back the option.");
  return created;
}

export type Added<T> = { ok: true; value: T } | { ok: false; error: string };

export const votingClosedOptionsMessage =
  "Voting is closed, so options cannot be added or deleted. Ask the organizer to reopen voting.";
export const optionLimitMessage = `A group can compare at most ${maxOptions} options.`;
export const stayLimitMessage = `An option can hold at most ${maxStaysPerOption} stays.`;
export const duplicateTravelMessage =
  "That city already has a travel estimate. Edit it instead.";

// Adds the caller's option, unless the trip already has the most allowed.
export async function addOption(
  db: Db,
  tripId: number,
  userId: string,
  option: NewOption,
): Promise<Added<TripOption>> {
  return db.transaction(async (tx) => {
    // Makes two adds at the same moment wait, so the limit holds.
    await tx.execute(sql`select pg_advisory_xact_lock(${tripId})`);
    if (await isVotingClosed(tx, tripId)) {
      return { ok: false, error: votingClosedOptionsMessage };
    }
    const count = (await optionRows(tx, tripId)).length;
    if (count >= maxOptions) return { ok: false, error: optionLimitMessage };
    return { ok: true, value: await createOption(tx, tripId, option, userId) };
  });
}

// Every change below looks the row up by its trip too, so one trip's call can
// never touch another trip's rows. They return false when nothing matched.
export async function updateOption(
  db: Db,
  tripId: number,
  id: number,
  option: NewOption,
): Promise<boolean> {
  const rows = await db
    .update(tripOptions)
    .set(option)
    .where(and(eq(tripOptions.id, id), eq(tripOptions.tripId, tripId)))
    .returning({ id: tripOptions.id });
  return rows.length > 0;
}

// Deletes the option and, by cascade, its stays, costs, travel estimates and
// votes. Not allowed once voting is closed.
export async function removeOption(
  db: Db,
  tripId: number,
  id: number,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${tripId})`);
    if (await isVotingClosed(tx, tripId)) return false;
    const rows = await tx
      .delete(tripOptions)
      .where(and(eq(tripOptions.id, id), eq(tripOptions.tripId, tripId)))
      .returning({ id: tripOptions.id });
    return rows.length > 0;
  });
}

export type Owned = "option" | "stay" | "cost" | "travel";

// Who added a row on this trip. Undefined when the row is not on this trip.
// `ai` is true for a row the AI feature made (no author, under an AI option):
// any member may change it. The caller decides whether the signed-in user may
// change the row.
export async function findOwner(
  db: Db,
  tripId: number,
  kind: Owned,
  id: number,
): Promise<{ createdBy: string | null; ai: boolean } | undefined> {
  if (!Number.isInteger(id)) return undefined;
  const onTrip = eq(tripOptions.tripId, tripId);
  const pick = async () => {
    switch (kind) {
      case "option":
        return db
          .select({
            createdBy: tripOptions.createdBy,
            ai: tripOptions.aiGenerated,
          })
          .from(tripOptions)
          .where(and(eq(tripOptions.id, id), onTrip));
      case "stay":
        return db
          .select({ createdBy: stays.createdBy, ai: tripOptions.aiGenerated })
          .from(stays)
          .innerJoin(tripOptions, eq(tripOptions.id, stays.optionId))
          .where(and(eq(stays.id, id), onTrip));
      case "cost":
        return db
          .select({
            createdBy: costItems.createdBy,
            ai: tripOptions.aiGenerated,
          })
          .from(costItems)
          .innerJoin(tripOptions, eq(tripOptions.id, costItems.optionId))
          .where(and(eq(costItems.id, id), onTrip));
      case "travel":
        return db
          .select({
            createdBy: travelEstimates.createdBy,
            ai: tripOptions.aiGenerated,
          })
          .from(travelEstimates)
          .innerJoin(tripOptions, eq(tripOptions.id, travelEstimates.optionId))
          .where(and(eq(travelEstimates.id, id), onTrip));
    }
  };
  const [row] = await pick();
  return (
    row && { createdBy: row.createdBy, ai: row.ai && row.createdBy === null }
  );
}

// ---- Stays ---------------------------------------------------------------

function toStay(row: typeof stays.$inferSelect): Stay {
  const unconfirmed: Unconfirmed[] = [];
  if (row.beds === null) unconfirmed.push("beds");
  if (row.amenities === null) unconfirmed.push("amenities");
  const estimate = row.kind === "estimate";
  return {
    name: row.name,
    weekend: row.weekend,
    ...(row.date === null ? {} : { date: row.date }),
    totalPrice: row.totalPrice,
    beds: row.beds ?? 0,
    amenities: row.amenities ?? [],
    ...(estimate
      ? { estimate: true as const, priceLow: row.priceLow ?? row.totalPrice }
      : {}),
    ...(row.link === null ? {} : { link: row.link }),
    ...(unconfirmed.length > 0 ? { unconfirmed } : {}),
  };
}

// Adds stays to an option, as real listings. For the sample and for tests;
// typed-in stays go through addStay, which checks the limit.
export async function addStays(
  db: Db,
  optionId: number,
  list: readonly Stay[],
  createdBy: string | null = null,
): Promise<void> {
  if (list.length === 0) return;
  await db.insert(stays).values(
    list.map((stay) => ({
      optionId,
      createdBy,
      name: stay.name,
      weekend: stay.weekend,
      date: stay.date ?? null,
      kind: stay.estimate ? ("estimate" as const) : ("listing" as const),
      priceLow: stay.priceLow ?? null,
      totalPrice: stay.totalPrice,
      link: stay.link ?? null,
      beds: stay.unconfirmed?.includes("beds") ? null : stay.beds,
      amenities: stay.unconfirmed?.includes("amenities")
        ? null
        : stay.amenities,
    })),
  );
}

// Every stay on the trip, across its options.
export async function listStays(db: Db, tripId: number): Promise<Stay[]> {
  const rows = await db
    .select({ stay: stays })
    .from(stays)
    .innerJoin(tripOptions, eq(tripOptions.id, stays.optionId))
    .where(eq(tripOptions.tripId, tripId))
    .orderBy(asc(tripOptions.id), asc(stays.id));
  return rows.map((r) => toStay(r.stay));
}

export function stayValues(stay: NewStay) {
  return {
    name: stay.name,
    kind: stay.kind,
    priceLow: stay.priceLow,
    totalPrice: stay.priceHigh,
    link: stay.link,
    beds: stay.beds,
    amenities: stay.amenities,
  };
}

// Adds a typed-in stay to one of the trip's options.
export async function addStay(
  db: Db,
  tripId: number,
  optionId: number,
  userId: string,
  stay: NewStay,
): Promise<Added<null> | undefined> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${tripId})`);
    const [option] = await optionRows(tx, tripId, optionId);
    if (!option) return undefined;
    const have = await tx
      .select({ id: stays.id })
      .from(stays)
      .where(eq(stays.optionId, optionId));
    if (have.length >= maxStaysPerOption) {
      return { ok: false as const, error: stayLimitMessage };
    }
    await tx
      .insert(stays)
      .values({ ...stayValues(stay), optionId, createdBy: userId });
    return { ok: true as const, value: null };
  });
}

async function stayIdsOnTrip(db: Db, tripId: number, id: number) {
  const rows = await db
    .select({ id: stays.id, kind: stays.kind })
    .from(stays)
    .innerJoin(tripOptions, eq(tripOptions.id, stays.optionId))
    .where(and(eq(stays.id, id), eq(tripOptions.tripId, tripId)));
  return rows[0];
}

export async function updateStay(
  db: Db,
  tripId: number,
  id: number,
  stay: NewStay,
): Promise<boolean> {
  if (!(await stayIdsOnTrip(db, tripId, id))) return false;
  await db.update(stays).set(stayValues(stay)).where(eq(stays.id, id));
  return true;
}

// Turns an estimate into the real listing: the same row, so its id stays, and
// it still belongs to whoever added it. Returns false when the stay is not on
// this trip or is already a listing.
export async function attachListing(
  db: Db,
  tripId: number,
  id: number,
  listing: NewStay,
): Promise<boolean> {
  const found = await stayIdsOnTrip(db, tripId, id);
  if (found?.kind !== "estimate") return false;
  // The kind is checked again in the update, so only one of two people adding
  // a listing at the same time succeeds.
  const changed = await db
    .update(stays)
    .set(stayValues(listing))
    .where(and(eq(stays.id, id), eq(stays.kind, "estimate")))
    .returning({ id: stays.id });
  return changed.length > 0;
}

export async function removeStay(
  db: Db,
  tripId: number,
  id: number,
): Promise<boolean> {
  if (!(await stayIdsOnTrip(db, tripId, id))) return false;
  await db.delete(stays).where(eq(stays.id, id));
  return true;
}

// ---- Travel estimates ----------------------------------------------------

interface TravelRow extends TravelEstimate {
  id: number;
  optionId: number;
  createdBy: string | null;
}

async function listTravel(db: Db, tripId: number): Promise<TravelRow[]> {
  const rows = await db
    .select({ row: travelEstimates })
    .from(travelEstimates)
    .innerJoin(tripOptions, eq(tripOptions.id, travelEstimates.optionId))
    .where(eq(tripOptions.tripId, tripId))
    .orderBy(asc(travelEstimates.id));
  return rows.map(({ row }) => ({
    id: row.id,
    optionId: row.optionId,
    createdBy: row.createdBy,
    city: row.city,
    mode: row.mode,
    low: row.low,
    high: row.high,
  }));
}

// Postgres reports a broken unique index as 23505. Drizzle wraps the driver's
// error, so look at the cause too.
function isDuplicate(error: unknown): boolean {
  const { code, cause } = error as {
    code?: unknown;
    cause?: { code?: unknown };
  };
  return code === "23505" || cause?.code === "23505";
}

export async function addTravelEstimate(
  db: Db,
  tripId: number,
  optionId: number,
  userId: string,
  travel: NewTravel,
): Promise<Added<null> | undefined> {
  const [option] = await optionRows(db, tripId, optionId);
  if (!option) return undefined;
  try {
    await db.insert(travelEstimates).values({
      ...travel,
      optionId,
      cityKey: cityKey(travel.city),
      createdBy: userId,
    });
  } catch (error) {
    if (isDuplicate(error)) {
      return { ok: false, error: duplicateTravelMessage };
    }
    throw error;
  }
  return { ok: true, value: null };
}

// "missing" means the estimate is not on this trip.
export async function updateTravelEstimate(
  db: Db,
  tripId: number,
  id: number,
  travel: NewTravel,
): Promise<"ok" | "missing" | "duplicate"> {
  if (!(await findOwner(db, tripId, "travel", id))) return "missing";
  try {
    await db
      .update(travelEstimates)
      .set({ ...travel, cityKey: cityKey(travel.city) })
      .where(eq(travelEstimates.id, id));
  } catch (error) {
    if (isDuplicate(error)) return "duplicate";
    throw error;
  }
  return "ok";
}

export async function removeTravelEstimate(
  db: Db,
  tripId: number,
  id: number,
): Promise<boolean> {
  if (!(await findOwner(db, tripId, "travel", id))) return false;
  await db.delete(travelEstimates).where(eq(travelEstimates.id, id));
  return true;
}

// ---- Friends -------------------------------------------------------------

function encodeRanges(ranges: readonly DateRange[]): string[] {
  return ranges.map((r) => `${r.start}/${r.end}`);
}

function decodeRanges(encoded: readonly string[]): DateRange[] {
  return encoded.flatMap((text) => {
    const [start, end] = text.split("/");
    return start && end ? [{ start, end }] : [];
  });
}

// An entry that names weekends instead of ranges gets the dates of each option
// that has a stay with one of those weekend names.
async function rangesFor(
  db: Db,
  tripId: number,
  friend: Friend,
): Promise<DateRange[]> {
  if (friend.dateRanges) return friend.dateRanges;
  const rows = await db
    .select({
      start: tripOptions.startDate,
      end: tripOptions.endDate,
      weekend: stays.weekend,
    })
    .from(stays)
    .innerJoin(tripOptions, eq(tripOptions.id, stays.optionId))
    .where(eq(tripOptions.tripId, tripId));
  const seen = new Map<string, DateRange>();
  for (const { start, end, weekend } of rows) {
    if (start === null || end === null) continue;
    if (!friend.availableWeekends.includes(weekend)) continue;
    seen.set(`${start}/${end}`, { start, end });
  }
  return [...seen.values()].sort((a, b) => a.start.localeCompare(b.start));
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
    .innerJoin(tripOptions, eq(tripOptions.id, costItems.optionId))
    .where(
      and(
        eq(tripOptions.tripId, tripId),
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
  const ranges = await rangesFor(db, tripId, friend);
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

// ---- Cost items ----------------------------------------------------------

export async function addCostItem(
  db: Db,
  optionId: number,
  item: NewCostItem,
  createdBy: string | null = null,
): Promise<void> {
  await db.insert(costItems).values({ ...item, optionId, createdBy });
}

// Both look the item up by its trip too, so one trip's call can never touch
// another trip's item. They return false when nothing matched.
export async function updateCostItem(
  db: Db,
  tripId: number,
  id: number,
  item: NewCostItem,
): Promise<boolean> {
  if (!(await findOwner(db, tripId, "cost", id))) return false;
  await db.update(costItems).set(item).where(eq(costItems.id, id));
  return true;
}

export async function removeCostItem(
  db: Db,
  tripId: number,
  id: number,
): Promise<boolean> {
  if (!(await findOwner(db, tripId, "cost", id))) return false;
  await db.delete(costItems).where(eq(costItems.id, id));
  return true;
}

interface CostRow extends CostItem {
  optionId: number;
  createdBy: string | null;
}

async function listCostRows(db: Db, tripId: number): Promise<CostRow[]> {
  const rows = await db
    .select({ item: costItems })
    .from(costItems)
    .innerJoin(tripOptions, eq(tripOptions.id, costItems.optionId))
    .where(eq(tripOptions.tripId, tripId))
    .orderBy(asc(costItems.id));
  return rows.map(({ item }) => ({
    id: item.id,
    name: item.name,
    category: item.category,
    amount: item.amount,
    perPerson: item.perPerson,
    optional: item.optional,
    optionId: item.optionId,
    createdBy: item.createdBy,
  }));
}

// Every cost item on the trip, across its options.
export async function listCostItems(
  db: Db,
  tripId: number,
): Promise<CostItem[]> {
  const rows = await listCostRows(db, tripId);
  return rows.map(({ optionId: _o, createdBy: _c, ...item }): CostItem => item);
}

// ---- Trip setup ----------------------------------------------------------

// The one trip each group has. Created on first use, with the sample stays and
// costs as its one option. Callers check membership first.
export async function ensureTrip(db: Db, groupId: string): Promise<Trip> {
  return db.transaction(async (tx) => {
    // Makes a second first request for this group wait, so only one trip is
    // ever created.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${groupId}))`);
    const [existing] = await listTrips(tx, groupId);
    if (existing) return existing;
    const trip = await createTrip(tx, groupId, defaultTrip);
    const option = await createOption(tx, trip.id, sampleOption);
    await addStays(tx, option.id, sampleStays);
    for (const { id: _id, ...item } of sampleCostItems) {
      await addCostItem(tx, option.id, item);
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

// ---- Public state --------------------------------------------------------

// Who is looking. Nobody can change anything without one.
export interface Viewer {
  userId: string;
  isOrganizer: boolean;
}

// `ai` rows (made by the suggestion feature) can be changed by any member.
const canChange = (
  viewer: Viewer | undefined,
  createdBy: string | null,
  ai = false,
) =>
  viewer !== undefined &&
  (viewer.isOrganizer ||
    (createdBy === null && ai) ||
    (createdBy !== null && createdBy === viewer.userId));

export const aiSuggestedBy = "AI suggestion";

export const noTravelLabel = "Travel not included";
export const travelLabel =
  "Travel counted: each person's own city, or else the group's default city";
export const partTravelLabel =
  "Travel may not be counted: the group's default city has no estimate";

// Depends only on the typed estimates and the group's default city, so it says
// nothing about where any friend lives.
function travelNote(
  estimates: readonly TravelEstimate[],
  defaultCity: string,
): string {
  if (estimates.length === 0) return noTravelLabel;
  const hasDefault = estimates.some(
    (e) => cityKey(e.city) === cityKey(defaultCity),
  );
  return hasDefault ? travelLabel : partTravelLabel;
}
function publicStay(
  row: typeof stays.$inferSelect,
  viewer: Viewer | undefined,
  ai: boolean,
): PublicStay {
  const estimate = row.kind === "estimate";
  return {
    id: row.id,
    name: row.name,
    estimate,
    priceLow: estimate ? (row.priceLow ?? row.totalPrice) : null,
    priceHigh: row.totalPrice,
    // A link is only shown if it is a plain http or https link.
    link: safeLink(row.link) ?? null,
    beds: row.beds,
    amenities: row.amenities,
    canEdit: canChange(viewer, row.createdBy, ai),
  };
}

// Solves each option with the stored private limits. The result holds only
// public data: no budget, no must-have owner, no one's total, no city of a
// friend.
export async function publicState(
  db: Db,
  trip: Trip,
  viewer?: Viewer,
): Promise<PublicState> {
  const [
    group,
    options,
    stayRows,
    costRows,
    travelRows,
    unlinked,
    city,
    counts,
    voting,
    board,
    mineVote,
    aiSuggestions,
  ] = await Promise.all([
    listFriends(db, trip.id),
    listOptions(db, trip.id),
    db
      .select({ stay: stays })
      .from(stays)
      .innerJoin(tripOptions, eq(tripOptions.id, stays.optionId))
      .where(eq(tripOptions.tripId, trip.id))
      .orderBy(asc(stays.id)),
    listCostRows(db, trip.id),
    listTravel(db, trip.id),
    listUnlinked(db, trip.id),
    db
      .select({ defaultCity: groups.defaultCity })
      .from(groups)
      .where(eq(groups.id, trip.groupId)),
    tallyVotes(db, trip.id),
    votingState(db, trip.id),
    listMessages(db, trip.id, trip.groupId),
    viewer ? myVote(db, trip.id, viewer.userId) : Promise.resolve(null),
    aiPublicStatus(db, viewer?.userId),
  ]);
  const defaultCity = city[0]?.defaultCity ?? "";

  const publicOptions: PublicOption[] = options.map((option) => {
    const rows = stayRows
      .map((r) => r.stay)
      .filter((s) => s.optionId === option.id);
    const costs = costRows.filter((c) => c.optionId === option.id);
    const travel = travelRows.filter((t) => t.optionId === option.id);
    const dates =
      option.startDate !== null && option.endDate !== null
        ? { start: option.startDate, end: option.endDate }
        : undefined;
    // Stays in an option have no date of their own: they take the option's.
    const solverStays = rows.map((row): Stay => {
      const { date: _date, ...stay } = toStay(row);
      return dates ? { ...stay, dates } : stay;
    });
    const items = costs.map(
      ({ optionId: _o, createdBy: _c, ...item }): CostItem => item,
    );
    const estimates = travel.map(
      ({ id: _i, optionId: _o, createdBy: _c, ...t }): TravelEstimate => t,
    );
    const context = { estimates, defaultCity };
    // An option with no dates has no plans, whatever its friends entered.
    const plans = dates ? bestPlans(solverStays, group, 3, items, context) : [];
    const blockers =
      plans.length === 0
        ? [
            ...(dates ? [] : ["This option has no dates yet."]),
            ...describeBlockers(
              explainNoPlan(solverStays, group, items, context),
            ),
          ]
        : [];
    return {
      id: option.id,
      destination: option.destination,
      startDate: option.startDate,
      endDate: option.endDate,
      styles: option.styles,
      suggestedBy: option.aiGenerated
        ? aiSuggestedBy
        : (option.suggestedBy ?? "A former member"),
      aiGenerated: option.aiGenerated,
      pitch: option.pitch,
      canEdit: canChange(viewer, option.createdBy, option.aiGenerated),
      stays: rows.map((row) => publicStay(row, viewer, option.aiGenerated)),
      costs: costs.map(
        (c): PublicCost => ({
          id: c.id,
          name: c.name,
          category: c.category,
          amount: c.amount,
          perPerson: c.perPerson,
          optional: c.optional,
          canEdit: canChange(viewer, c.createdBy, option.aiGenerated),
        }),
      ),
      // Listed per city as typed. Never says which one a friend uses.
      travel: travel.map(
        (t): PublicTravel => ({
          id: t.id,
          city: t.city,
          mode: t.mode,
          low: t.low,
          high: t.high,
          canEdit: canChange(viewer, t.createdBy, option.aiGenerated),
        }),
      ),
      travelNote: travelNote(estimates, defaultCity),
      plans,
      blockers,
      votes: counts.get(option.id) ?? 0,
      // A boolean only: it never says whose limit or which one.
      // Only an option with something to check can fail: it needs dates, a stay
      // and at least one friend's details.
      workable:
        plans.length > 0 ||
        !dates ||
        solverStays.length === 0 ||
        group.length === 0,
      isWinner: voting.winnerOptionId === option.id,
    };
  });

  const allStays = stayRows.map((r) => toStay(r.stay));
  const { amenities } = stayOptions(allStays);
  return {
    tripName: trip.name,
    friendNames: group.map((friend) => friend.name),
    options: publicOptions,
    amenities,
    unlinked,
    aiSuggestions,
    voting: {
      open: voting.open,
      tiedOptionIds: voting.tiedOptionIds,
      winnerOptionId: voting.winnerOptionId,
      myVoteOptionId: mineVote,
    },
    messages: board.map((m) => ({
      id: m.id,
      author: m.author,
      body: m.body,
      createdAt: m.createdAt.toISOString(),
      canDelete:
        viewer !== undefined &&
        (viewer.isOrganizer ||
          (m.authorId !== null && m.authorId === viewer.userId)),
    })),
  };
}

// Deletes the user and, by cascade, their sessions, linked accounts, memberships,
// friend entries, and the groups they organize with those groups' trips and
// everything under them. Other users' data is untouched. Options, stays and
// costs they added to someone else's group stay, with no one as their author.
export async function deleteUser(db: Db, userId: string): Promise<void> {
  await db.delete(user).where(eq(user.id, userId));
}
