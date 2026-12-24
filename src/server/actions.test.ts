import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Connection, connectInMemory } from "./db.ts";
import { ensureTrip, listFriends, listTrips } from "./repo.ts";
import { insertUser } from "./test-support.ts";

const state = vi.hoisted(() => ({
  userId: undefined as string | undefined,
  db: undefined as unknown,
}));

class Redirected extends Error {}

vi.mock("./db.ts", async (original) => ({
  ...(await original<typeof import("./db.ts")>()),
  getDb: async () => state.db,
}));
vi.mock("./auth.ts", () => ({
  getAuth: async () => ({ api: { signOut: async () => {} } }),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Redirected(path);
  },
}));
vi.mock("./session.ts", () => ({
  signInPath: "/sign-in",
  requireUser: async () => {
    if (!state.userId) throw new Redirected("/sign-in");
    return { id: state.userId, name: "n", email: "e@example.test" };
  },
}));

const {
  addFriendAction,
  clearGroupAction,
  deleteAccountAction,
  loadSampleGroupAction,
  loadState,
  signOutAction,
} = await import("./actions.ts");

let connection: Connection;

beforeEach(async () => {
  connection = await connectInMemory();
  state.db = connection.db;
  await insertUser(connection.db, "a");
  await insertUser(connection.db, "b");
  state.userId = undefined;
});

afterEach(async () => {
  await connection.close();
});

const raw = {
  name: "Robin",
  maxBudget: "100",
  weekends: ["June 12"],
  mustHaves: [],
  niceToHaves: [],
};

describe("signed out", () => {
  it("rejects every action and touches no data", async () => {
    await expect(loadState()).rejects.toBeInstanceOf(Redirected);
    await expect(addFriendAction(raw as never)).rejects.toBeInstanceOf(
      Redirected,
    );
    await expect(loadSampleGroupAction()).rejects.toBeInstanceOf(Redirected);
    await expect(clearGroupAction()).rejects.toBeInstanceOf(Redirected);
    await expect(deleteAccountAction()).rejects.toBeInstanceOf(Redirected);
    await expect(signOutAction()).rejects.toBeInstanceOf(Redirected);
    expect(await listTrips(connection.db, "a")).toEqual([]);
    expect(await listTrips(connection.db, "b")).toEqual([]);
  });
});

describe("signed in", () => {
  it("works on the signed-in user's own trip only", async () => {
    state.userId = "a";
    const loaded = await loadSampleGroupAction();
    expect(loaded.friendNames.length).toBeGreaterThan(0);
    state.userId = "b";
    expect((await loadState()).friendNames).toEqual([]);
    state.userId = "a";
    const [trip] = await listTrips(connection.db, "a");
    expect((await listFriends(connection.db, trip.id)).length).toBeGreaterThan(
      0,
    );
    await clearGroupAction();
    expect(await listFriends(connection.db, trip.id)).toEqual([]);
  });

  it("returns no budgets or must-haves", async () => {
    state.userId = "a";
    const loaded = await loadSampleGroupAction();
    const text = JSON.stringify(loaded);
    expect(text).not.toContain("maxBudget");
    expect(text).not.toContain("mustHaves");
  });

  it("deletes the account and all its data, then goes to sign-in", async () => {
    state.userId = "a";
    const trip = await ensureTrip(connection.db, "a");
    await loadSampleGroupAction();
    await expect(deleteAccountAction()).rejects.toThrow("/sign-in");
    expect(await listTrips(connection.db, "a")).toEqual([]);
    expect(await listFriends(connection.db, trip.id)).toEqual([]);
    state.userId = "b";
    expect((await ensureTrip(connection.db, "b")).id).not.toBe(trip.id);
  });
});
