import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { friends as sampleFriends, stays as sampleStays } from "../sample.ts";
import { bestPlans } from "../solver.ts";
import type { Friend, Stay } from "../types.ts";
import { type Connection, connectInMemory } from "./db.ts";
import {
  addCostItem,
  addFriend,
  addStays,
  createTrip,
  ensureTrip,
  listCostItems,
  listFriends,
  listStays,
  listTrips,
  loadSampleGroup,
  publicState,
  removeUnlinkedFriends,
} from "./repo.ts";
import { insertGroup, insertUser } from "./test-support.ts";

let connection: Connection;
let groupId: string;
let otherGroupId: string;

beforeEach(async () => {
  connection = await connectInMemory();
  await insertUser(connection.db, "user-a");
  await insertUser(connection.db, "user-b");
  groupId = await insertGroup(connection.db, "user-a");
  otherGroupId = await insertGroup(connection.db, "user-b");
});

afterEach(async () => {
  await connection.close();
});

const robin: Friend = {
  name: "Robin",
  maxBudget: 123.45,
  availableWeekends: ["June 12", "June 19"],
  mustHaves: ["parking"],
  niceToHaves: ["hot tub"],
};

const cabin: Stay = {
  name: "Test Cabin",
  weekend: "June 12",
  totalPrice: 999.5,
  beds: 4,
  amenities: ["parking"],
};

describe("database", () => {
  it("applies migrations to a fresh in-memory database", async () => {
    expect(connection.kind).toBe("pglite");
    expect(await listTrips(connection.db, groupId)).toEqual([]);
  });
});

describe("trips", () => {
  it("stores a name, a destination and styles", async () => {
    const trip = await createTrip(connection.db, groupId, {
      name: "Summer",
      destination: "Coast",
      styles: ["beach", "food"],
    });
    expect(await listTrips(connection.db, groupId)).toEqual([trip]);
    expect(trip).toMatchObject({ styles: ["beach", "food"] });
  });

  it("makes styles optional", async () => {
    const trip = await createTrip(connection.db, groupId, {
      name: "Summer",
      destination: "Coast",
    });
    expect(trip.styles).toEqual([]);
  });

  it("allows only one trip per group", async () => {
    await createTrip(connection.db, groupId, { name: "a", destination: "b" });
    await expect(
      createTrip(connection.db, groupId, { name: "c", destination: "d" }),
    ).rejects.toThrow();
  });

  it("creates one default trip with the sample stays, once", async () => {
    const first = await ensureTrip(connection.db, groupId);
    const second = await ensureTrip(connection.db, groupId);
    expect(second).toEqual(first);
    expect(await listTrips(connection.db, groupId)).toHaveLength(1);
    expect(await listStays(connection.db, first.id)).toEqual(sampleStays);
  });
});

describe("friends and stays", () => {
  it("round-trips a friend with private limits intact", async () => {
    const trip = await createTrip(connection.db, groupId, {
      name: "a",
      destination: "b",
    });
    await addStays(connection.db, trip.id, [{ ...cabin, date: "2027-06-12" }]);
    await addFriend(connection.db, trip.id, robin);
    // Weekend names become ranges on the matching stay's date.
    expect(await listFriends(connection.db, trip.id)).toEqual([
      {
        ...robin,
        dateRanges: [{ start: "2027-06-12", end: "2027-06-12" }],
        interests: [],
        ruledOutPlaces: [],
      },
    ]);
  });

  it("round-trips stays", async () => {
    const trip = await createTrip(connection.db, groupId, {
      name: "a",
      destination: "b",
    });
    await addStays(connection.db, trip.id, [cabin]);
    expect(await listStays(connection.db, trip.id)).toEqual([cabin]);
  });

  it("keeps friends and stays with their own trip", async () => {
    const one = await createTrip(connection.db, groupId, {
      name: "a",
      destination: "b",
    });
    const two = await createTrip(connection.db, otherGroupId, {
      name: "c",
      destination: "d",
    });
    await addFriend(connection.db, one.id, robin);
    await addStays(connection.db, one.id, [cabin]);
    expect(await listFriends(connection.db, two.id)).toEqual([]);
    expect(await listStays(connection.db, two.id)).toEqual([]);
    await removeUnlinkedFriends(connection.db, two.id);
    expect(await listFriends(connection.db, one.id)).toHaveLength(1);
  });

  it("creates only one trip when first requests arrive together", async () => {
    const [a, b] = await Promise.all([
      ensureTrip(connection.db, groupId),
      ensureTrip(connection.db, groupId),
    ]);
    expect(b).toEqual(a);
    expect(await listTrips(connection.db, groupId)).toHaveLength(1);
  });

  it("loads the sample group, replacing whoever was there", async () => {
    const trip = await ensureTrip(connection.db, groupId);
    await addFriend(connection.db, trip.id, robin);
    await loadSampleGroup(connection.db, trip.id);
    expect(await listFriends(connection.db, trip.id)).toEqual(
      sampleFriends.map((f) => ({
        ...f,
        dateRanges: sampleStays
          .filter((s) => f.availableWeekends.includes(s.weekend))
          .map((s) => s.date as string)
          .filter((d, i, all) => all.indexOf(d) === i)
          .sort()
          .map((d) => ({ start: d, end: d })),
        interests: [],
        ruledOutPlaces: [],
      })),
    );
    await removeUnlinkedFriends(connection.db, trip.id);
    expect(await listFriends(connection.db, trip.id)).toEqual([]);
  });
});

describe("cost items", () => {
  it("stores items with a category, per-person or shared, and optional", async () => {
    const trip = await createTrip(connection.db, groupId, {
      name: "a",
      destination: "b",
    });
    const items = [
      {
        name: "Train",
        category: "travel",
        amount: 40.5,
        perPerson: true,
        optional: false,
      },
      {
        name: "Boat tour",
        category: "activity",
        amount: 300,
        perPerson: false,
        optional: true,
      },
    ] as const;
    for (const item of items) await addCostItem(connection.db, trip.id, item);
    const stored = await listCostItems(connection.db, trip.id);
    expect(stored.map(({ id: _id, ...rest }) => rest)).toEqual(items);
    expect(new Set(stored.map((i) => i.id)).size).toBe(items.length);
  });

  it("rejects a category that is not allowed", async () => {
    const trip = await createTrip(connection.db, groupId, {
      name: "a",
      destination: "b",
    });
    await expect(
      addCostItem(connection.db, trip.id, {
        name: "Bad",
        // @ts-expect-error not a real category
        category: "gifts",
        amount: 1,
        perPerson: true,
        optional: false,
      }),
    ).rejects.toThrow();
  });

  it("belongs to its trip", async () => {
    const one = await createTrip(connection.db, groupId, {
      name: "a",
      destination: "b",
    });
    const two = await createTrip(connection.db, otherGroupId, {
      name: "c",
      destination: "d",
    });
    await addCostItem(connection.db, one.id, {
      name: "Food",
      category: "food",
      amount: 10,
      perPerson: true,
      optional: false,
    });
    expect(await listCostItems(connection.db, two.id)).toEqual([]);
  });
});

describe("public state", () => {
  it("matches the solver on the same data", async () => {
    const trip = await ensureTrip(connection.db, groupId);
    await loadSampleGroup(connection.db, trip.id);
    const state = await publicState(connection.db, trip);
    // Same solver, with the stored friends and the trip's cost items.
    expect(state.plans).toEqual(
      bestPlans(
        sampleStays,
        await listFriends(connection.db, trip.id),
        3,
        await listCostItems(connection.db, trip.id),
      ),
    );
    expect(state.plans.length).toBeGreaterThan(0);
    expect(state.friendNames).toEqual(sampleFriends.map((f) => f.name));
    expect(state.blockers).toEqual([]);
  });

  it("explains when no plan works", async () => {
    const trip = await ensureTrip(connection.db, groupId);
    await addFriend(connection.db, trip.id, { ...robin, maxBudget: 1 });
    const state = await publicState(connection.db, trip);
    expect(state.plans).toEqual([]);
    expect(state.blockers.join("\n")).toContain("No plan works for everyone");
  });

  it("never carries budgets or must-haves", async () => {
    const trip = await ensureTrip(connection.db, groupId);
    await addFriend(connection.db, trip.id, {
      name: "Quinn",
      maxBudget: 424242,
      availableWeekends: ["June 12"],
      mustHaves: ["parking"],
      niceToHaves: [],
    });
    const state = await publicState(connection.db, trip);
    const json = JSON.stringify(state);
    expect(json).toContain("Quinn");
    expect(json).not.toContain("424242");
    expect(json).not.toContain("maxBudget");
    expect(json).not.toContain("mustHaves");
    expect(json).not.toContain("availableWeekends");
  });
});
