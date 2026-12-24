import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stays as sampleStays } from "../sample.ts";
import type { Friend } from "../types.ts";
import { type Connection, connectInMemory } from "./db.ts";
import {
  addCostItem,
  addFriend,
  deleteUser,
  ensureTrip,
  listCostItems,
  listFriends,
  listStays,
  listTrips,
  loadSampleGroup,
  publicState,
} from "./repo.ts";
import { account, session } from "./schema.ts";
import { insertUser } from "./test-support.ts";

let connection: Connection;
const mineId = "user-a";
const otherId = "user-b";

const robin: Friend = {
  name: "Robin",
  maxBudget: 123.45,
  availableWeekends: ["June 12"],
  mustHaves: ["parking"],
  niceToHaves: [],
};

beforeEach(async () => {
  connection = await connectInMemory();
  await insertUser(connection.db, mineId);
  await insertUser(connection.db, otherId);
});

afterEach(async () => {
  await connection.close();
});

describe("owners", () => {
  it("gives each user their own trip, and never shows another's", async () => {
    const mine = await ensureTrip(connection.db, mineId);
    await addFriend(connection.db, mine.id, robin);
    const theirs = await ensureTrip(connection.db, otherId);
    expect(theirs.id).not.toBe(mine.id);
    expect(await listTrips(connection.db, mineId)).toEqual([mine]);
    expect(await listTrips(connection.db, otherId)).toEqual([theirs]);
    const state = await publicState(connection.db, theirs);
    expect(state.friendNames).toEqual([]);
  });

  it("deleting a user removes their data and keeps everyone else's", async () => {
    const mine = await ensureTrip(connection.db, mineId);
    await loadSampleGroup(connection.db, mine.id);
    await addCostItem(connection.db, mine.id, {
      name: "Fuel",
      category: "travel",
      amount: 10,
      perPerson: false,
      optional: false,
    });
    const theirs = await ensureTrip(connection.db, otherId);
    await addFriend(connection.db, theirs.id, robin);

    await deleteUser(connection.db, mineId);

    expect(await listTrips(connection.db, mineId)).toEqual([]);
    expect(await listFriends(connection.db, mine.id)).toEqual([]);
    expect(await listStays(connection.db, mine.id)).toEqual([]);
    expect(await listCostItems(connection.db, mine.id)).toEqual([]);
    expect(await listFriends(connection.db, theirs.id)).toEqual([robin]);
    expect(await listStays(connection.db, theirs.id)).toEqual(sampleStays);
  });

  it("deleting a user removes their sessions and linked accounts", async () => {
    await connection.db.insert(session).values({
      id: "s1",
      token: "t1",
      userId: mineId,
      expiresAt: new Date(Date.now() + 60_000),
    });
    await connection.db.insert(account).values({
      id: "a1",
      accountId: "g1",
      providerId: "google",
      userId: mineId,
    });
    await deleteUser(connection.db, mineId);
    expect(await connection.db.select().from(session)).toEqual([]);
    expect(await connection.db.select().from(account)).toEqual([]);
  });
});
