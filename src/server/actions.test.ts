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
  addCostItemAction,
  editCostItemAction,
  removeCostItemAction,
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

const dinner = {
  name: "Dinner",
  category: "food",
  amount: "300",
  perPerson: false,
  optional: true,
};

describe("cost items", () => {
  it("rejects every cost action when signed out", async () => {
    await expect(addCostItemAction(dinner)).rejects.toBeInstanceOf(Redirected);
    await expect(editCostItemAction(1, dinner)).rejects.toBeInstanceOf(
      Redirected,
    );
    await expect(removeCostItemAction(1)).rejects.toBeInstanceOf(Redirected);
  });

  it("adds, edits and removes items on the signed-in user's trip", async () => {
    state.userId = "a";
    const added = await addCostItemAction(dinner);
    expect(added.ok).toBe(true);
    const item = (added.ok ? added.state.costItems : []).find(
      (i) => i.name === "Dinner",
    );
    expect(item).toMatchObject({ amount: 300, optional: true });
    const id = item?.id as number;

    const edited = await editCostItemAction(id, { ...dinner, amount: "450" });
    expect(
      edited.ok && edited.state.costItems.find((i) => i.id === id),
    ).toMatchObject({ amount: 450 });

    const removed = await removeCostItemAction(id);
    expect(removed.ok && removed.state.costItems.some((i) => i.id === id)).toBe(
      false,
    );
  });

  it("reports invalid input and changes nothing", async () => {
    state.userId = "a";
    const before = (await loadState()).costItems;
    const result = await addCostItemAction({ ...dinner, amount: "-3" });
    expect(result.ok).toBe(false);
    expect((await loadState()).costItems).toEqual(before);
  });

  it("does not let another user edit or remove an item", async () => {
    state.userId = "a";
    const added = await addCostItemAction(dinner);
    const id = (added.ok ? added.state.costItems : []).find(
      (i) => i.name === "Dinner",
    )?.id as number;

    state.userId = "b";
    await loadState();
    const edit = await editCostItemAction(id, { ...dinner, amount: "1" });
    expect(edit.ok).toBe(false);
    const remove = await removeCostItemAction(id);
    expect(remove.ok).toBe(false);

    state.userId = "a";
    expect(
      (await loadState()).costItems.find((i) => i.id === id),
    ).toMatchObject({ amount: 300 });
  });

  it("does not let a friend opt into another user's item", async () => {
    state.userId = "a";
    const added = await addCostItemAction(dinner);
    const id = (added.ok ? added.state.costItems : []).find(
      (i) => i.name === "Dinner",
    )?.id as number;

    state.userId = "b";
    await loadState();
    const base = { ...raw, budget: "100" } as never;
    // The same friend is fine without the foreign opt-in.
    expect((await addFriendAction({ ...(base as object) } as never)).ok).toBe(
      true,
    );
    await clearGroupAction();
    const result = await addFriendAction({
      ...(base as object),
      optIns: [id],
    } as never);
    expect(result).toEqual({ ok: false, error: "Pick extras from the list." });
    expect((await loadState()).friendNames).toEqual([]);
  });

  it("stores opt-ins privately and never returns them or totals", async () => {
    state.userId = "a";
    const added = await addCostItemAction(dinner);
    const id = (added.ok ? added.state.costItems : []).find(
      (i) => i.name === "Dinner",
    )?.id as number;
    const result = await addFriendAction({
      ...raw,
      budget: "424242",
      optIns: [id],
    } as never);
    expect(result.ok).toBe(true);
    const [trip] = await listTrips(connection.db, "a");
    const [stored] = await listFriends(connection.db, trip.id);
    expect(stored?.optIns).toEqual([id]);
    const text = JSON.stringify(result);
    expect(text).not.toContain("optIns");
    expect(text).not.toContain("424242");
    expect(text).not.toContain("maxBudget");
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
