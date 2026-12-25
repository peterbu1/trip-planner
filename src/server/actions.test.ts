import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicState } from "../public-state.ts";
import { type Connection, connectInMemory } from "./db.ts";
import { getGroupForMember, listGroups } from "./groups.ts";
import { ensureTrip, listFriends, listTrips } from "./repo.ts";
import { user } from "./schema.ts";
import { insertGroup, insertUser } from "./test-support.ts";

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
  saveMyDetailsAction,
  loadMyDetailsAction,
  setDefaultCityAction,
  removeUnlinkedEntryAction,
  clearGroupAction,
  createGroupAction,
  createInviteAction,
  deleteAccountAction,
  joinGroupAction,
  loadSampleGroupAction,
  loadState,
  removeMemberAction,
  revokeInviteAction,
  setMemberCapAction,
  signOutAction,
} = await import("./actions.ts");

let connection: Connection;
// "a" organizes groupA, "b" organizes groupB. "c" is in neither.
let groupA: string;
let groupB: string;

beforeEach(async () => {
  connection = await connectInMemory();
  state.db = connection.db;
  for (const id of ["a", "b", "c"]) await insertUser(connection.db, id);
  groupA = await insertGroup(connection.db, "a", "A group");
  groupB = await insertGroup(connection.db, "b", "B group");
  state.userId = undefined;
});

afterEach(async () => {
  await connection.close();
});

const raw = {
  budget: "100",
  dateRanges: [{ start: "2027-06-12", end: "2027-06-12" }],
  mustHaves: [],
  niceToHaves: [],
};

async function inviteFor(groupId: string): Promise<string> {
  const made = await createInviteAction(groupId);
  if (!made.ok) throw new Error(made.error);
  return made.path.replace("/join/", "");
}

describe("signed out", () => {
  it("rejects every action and touches no data", async () => {
    await expect(loadState(groupA)).rejects.toBeInstanceOf(Redirected);
    await expect(saveMyDetailsAction(groupA, raw)).rejects.toBeInstanceOf(
      Redirected,
    );
    await expect(loadMyDetailsAction(groupA)).rejects.toBeInstanceOf(
      Redirected,
    );
    await expect(setDefaultCityAction(groupA, "Boston")).rejects.toBeInstanceOf(
      Redirected,
    );
    await expect(removeUnlinkedEntryAction(groupA, 1)).rejects.toBeInstanceOf(
      Redirected,
    );
    await expect(loadSampleGroupAction(groupA)).rejects.toBeInstanceOf(
      Redirected,
    );
    await expect(clearGroupAction(groupA)).rejects.toBeInstanceOf(Redirected);
    await expect(createGroupAction("Nope")).rejects.toBeInstanceOf(Redirected);
    await expect(createInviteAction(groupA)).rejects.toBeInstanceOf(Redirected);
    await expect(revokeInviteAction(groupA, "x")).rejects.toBeInstanceOf(
      Redirected,
    );
    await expect(setMemberCapAction(groupA, 3)).rejects.toBeInstanceOf(
      Redirected,
    );
    await expect(removeMemberAction(groupA, "b")).rejects.toBeInstanceOf(
      Redirected,
    );
    await expect(joinGroupAction("token")).rejects.toBeInstanceOf(Redirected);
    await expect(deleteAccountAction()).rejects.toBeInstanceOf(Redirected);
    await expect(signOutAction()).rejects.toBeInstanceOf(Redirected);
    expect(await listTrips(connection.db, groupA)).toEqual([]);
    expect(await listGroups(connection.db, "a")).toHaveLength(1);
  });
});

const dinner = {
  name: "Dinner",
  category: "food",
  amount: "300",
  perPerson: false,
  optional: true,
};

// The group's sample option, which every new trip starts with.
async function optionIdOf(groupId: string): Promise<number> {
  const option = (await loadState(groupId))?.options[0];
  if (!option) throw new Error("No option.");
  return option.id;
}

function costsOf(state: PublicState | undefined) {
  return state?.options.flatMap((o) => o.costs) ?? [];
}

describe("cost items", () => {
  it("rejects every cost action when signed out", async () => {
    await expect(addCostItemAction(groupA, 1, dinner)).rejects.toBeInstanceOf(
      Redirected,
    );
    await expect(editCostItemAction(groupA, 1, dinner)).rejects.toBeInstanceOf(
      Redirected,
    );
    await expect(removeCostItemAction(groupA, 1)).rejects.toBeInstanceOf(
      Redirected,
    );
  });

  it("adds, edits and removes items on the group's trip", async () => {
    state.userId = "a";
    const added = await addCostItemAction(
      groupA,
      await optionIdOf(groupA),
      dinner,
    );
    expect(added.ok).toBe(true);
    const item = costsOf(added.ok ? added.state : undefined).find(
      (i) => i.name === "Dinner",
    );
    expect(item).toMatchObject({ amount: 300, optional: true });
    const id = item?.id as number;

    const edited = await editCostItemAction(groupA, id, {
      ...dinner,
      amount: "450",
    });
    expect(
      costsOf(edited.ok ? edited.state : undefined).find((i) => i.id === id),
    ).toMatchObject({ amount: 450 });

    const removed = await removeCostItemAction(groupA, id);
    expect(
      costsOf(removed.ok ? removed.state : undefined).some((i) => i.id === id),
    ).toBe(false);
  });

  it("lets any member manage cost items", async () => {
    state.userId = "a";
    const token = await inviteFor(groupA);
    state.userId = "c";
    expect((await joinGroupAction(token)).ok).toBe(true);
    const added = await addCostItemAction(
      groupA,
      await optionIdOf(groupA),
      dinner,
    );
    expect(added.ok).toBe(true);
    const id = costsOf(added.ok ? added.state : undefined).find(
      (i) => i.name === "Dinner",
    )?.id as number;
    expect((await editCostItemAction(groupA, id, dinner)).ok).toBe(true);
    expect((await removeCostItemAction(groupA, id)).ok).toBe(true);
  });

  it("reports invalid input and changes nothing", async () => {
    state.userId = "a";
    const before = costsOf(await loadState(groupA));
    const result = await addCostItemAction(groupA, await optionIdOf(groupA), {
      ...dinner,
      amount: "-3",
    });
    expect(result.ok).toBe(false);
    expect(costsOf(await loadState(groupA))).toEqual(before);
  });

  it("does not let a non-member add, edit or remove an item", async () => {
    state.userId = "a";
    const added = await addCostItemAction(
      groupA,
      await optionIdOf(groupA),
      dinner,
    );
    const id = costsOf(added.ok ? added.state : undefined).find(
      (i) => i.name === "Dinner",
    )?.id as number;

    const optionId = await optionIdOf(groupA);
    state.userId = "b";
    for (const result of [
      await addCostItemAction(groupA, optionId, dinner),
      await editCostItemAction(groupA, id, { ...dinner, amount: "1" }),
      await removeCostItemAction(groupA, id),
    ]) {
      expect(result).toEqual({ ok: false, error: "Group not found." });
    }
    // Naming the item through the user's own group does not reach it either.
    expect((await editCostItemAction(groupB, id, dinner)).ok).toBe(false);
    expect((await removeCostItemAction(groupB, id)).ok).toBe(false);

    state.userId = "a";
    expect(
      costsOf(await loadState(groupA)).find((i) => i.id === id),
    ).toMatchObject({ amount: 300 });
  });

  it("does not let a friend opt into another group's item", async () => {
    state.userId = "a";
    const added = await addCostItemAction(
      groupA,
      await optionIdOf(groupA),
      dinner,
    );
    const id = costsOf(added.ok ? added.state : undefined).find(
      (i) => i.name === "Dinner",
    )?.id as number;

    state.userId = "b";
    // The same details are fine without the foreign opt-in.
    expect((await saveMyDetailsAction(groupB, raw)).ok).toBe(true);
    const result = await saveMyDetailsAction(groupB, { ...raw, optIns: [id] });
    expect(result).toEqual({ ok: false, error: "Pick extras from the list." });
    expect((await loadMyDetailsAction(groupB))?.optIns).toEqual([]);
  });

  it("stores opt-ins privately and never returns them or totals", async () => {
    state.userId = "a";
    const added = await addCostItemAction(
      groupA,
      await optionIdOf(groupA),
      dinner,
    );
    const id = costsOf(added.ok ? added.state : undefined).find(
      (i) => i.name === "Dinner",
    )?.id as number;
    const result = await saveMyDetailsAction(groupA, {
      ...raw,
      budget: "424242",
      optIns: [id],
    });
    expect(result.ok).toBe(true);
    const [trip] = await listTrips(connection.db, groupA);
    const [stored] = await listFriends(connection.db, trip.id);
    expect(stored?.optIns).toEqual([id]);
    const text = JSON.stringify(result);
    expect(text).not.toContain("optIns");
    expect(text).not.toContain("424242");
    expect(text).not.toContain("maxBudget");
  });
});

describe("groups", () => {
  it("shows a group's trip to its members only", async () => {
    state.userId = "a";
    await loadSampleGroupAction(groupA);
    expect((await loadState(groupA))?.friendNames.length).toBeGreaterThan(0);
    state.userId = "b";
    expect(await loadState(groupA)).toBeUndefined();
    expect(await loadState("no-such-group")).toBeUndefined();
    expect((await loadState(groupB))?.friendNames).toEqual([]);
  });

  it("gives a non-member the same answer as for a missing group", async () => {
    state.userId = "c";
    const real = await saveMyDetailsAction(groupA, raw);
    const missing = await saveMyDetailsAction("no-such-group", raw);
    expect(real).toEqual(missing);
    expect(await loadMyDetailsAction(groupA)).toBeUndefined();
    expect(await setDefaultCityAction(groupA, "Rome")).toEqual(
      await setDefaultCityAction("no-such-group", "Rome"),
    );
    expect(real).toEqual({ ok: false, error: "Group not found." });
    expect(await listFriendsOf(groupA)).toEqual([]);
    expect(await setMemberCapAction(groupA, 2)).toEqual(
      await setMemberCapAction("no-such-group", 2),
    );
    expect(await createInviteAction(groupA)).toEqual(
      await createInviteAction("no-such-group"),
    );
  });

  it("creates a group with the signed-in user as organizer", async () => {
    state.userId = "c";
    const created = await createGroupAction("  Beach  ");
    expect(created.ok).toBe(true);
    const id = created.ok ? created.groupId : "";
    expect(await getGroupForMember(connection.db, "c", id)).toMatchObject({
      name: "Beach",
      isOrganizer: true,
    });
    expect((await createGroupAction("")).ok).toBe(false);
  });

  it("asks for a display name only when the user has none", async () => {
    await connection.db.update(user).set({ name: "" }).where(eq(user.id, "c"));
    state.userId = "c";
    expect((await createGroupAction("Beach")).ok).toBe(false);
    expect(await listGroups(connection.db, "c")).toEqual([]);
    expect((await createGroupAction("Beach", "Cy")).ok).toBe(true);
    const [row] = await connection.db
      .select()
      .from(user)
      .where(eq(user.id, "c"));
    expect(row?.name).toBe("Cy");
  });

  it("lets the organizer invite, and a friend join with the link", async () => {
    state.userId = "a";
    const made = await createInviteAction(groupA);
    expect(made.ok && made.path).toMatch(/^\/join\/[A-Za-z0-9_-]{43}$/);
    const token = await inviteFor(groupA);
    state.userId = "c";
    expect(await joinGroupAction(token)).toEqual({ ok: true, groupId: groupA });
    expect((await loadState(groupA))?.tripName).toBeDefined();
  });

  it("refuses a bad link and a missing display name without joining", async () => {
    state.userId = "c";
    expect(await joinGroupAction("nope")).toEqual({
      ok: false,
      error: "This invite link is not valid.",
    });
    state.userId = "a";
    const token = await inviteFor(groupA);
    await connection.db.update(user).set({ name: "" }).where(eq(user.id, "c"));
    state.userId = "c";
    expect((await joinGroupAction(token)).ok).toBe(false);
    expect(await listGroups(connection.db, "c")).toEqual([]);
    expect((await joinGroupAction(token, "Cy")).ok).toBe(true);
  });

  it("does not let a bad link save a display name", async () => {
    await connection.db.update(user).set({ name: "" }).where(eq(user.id, "c"));
    state.userId = "c";
    expect((await joinGroupAction("nope", "Cy")).ok).toBe(false);
    const [row] = await connection.db
      .select()
      .from(user)
      .where(eq(user.id, "c"));
    expect(row?.name).toBe("");
  });

  it("keeps invites, members and the cap for the organizer", async () => {
    state.userId = "a";
    const token = await inviteFor(groupA);
    state.userId = "c";
    await joinGroupAction(token);
    const refused = { ok: false, error: "Only the organizer can do that." };
    expect(await createInviteAction(groupA)).toEqual(refused);
    expect(await revokeInviteAction(groupA, "x")).toEqual(refused);
    expect(await setMemberCapAction(groupA, 5)).toEqual(refused);
    expect(await removeMemberAction(groupA, "a")).toEqual(refused);
    expect(await loadSampleGroupAction(groupA)).toEqual(refused);
    expect(await clearGroupAction(groupA)).toEqual(refused);
  });

  it("enforces the cap and removal through the actions", async () => {
    state.userId = "a";
    const token = await inviteFor(groupA);
    expect((await setMemberCapAction(groupA, 2)).ok).toBe(true);
    state.userId = "c";
    expect((await joinGroupAction(token)).ok).toBe(true);
    state.userId = "b";
    expect(await joinGroupAction(token)).toEqual({
      ok: false,
      error: "This group is full.",
    });
    state.userId = "a";
    expect((await setMemberCapAction(groupA, 1)).ok).toBe(false);
    expect((await removeMemberAction(groupA, "c")).ok).toBe(true);
    state.userId = "c";
    expect(await loadState(groupA)).toBeUndefined();
  });

  it("records who added a friend, and removes them with the member", async () => {
    state.userId = "a";
    const token = await inviteFor(groupA);
    state.userId = "c";
    await joinGroupAction(token);
    expect((await saveMyDetailsAction(groupA, raw)).ok).toBe(true);
    state.userId = "a";
    expect((await loadState(groupA))?.friendNames).toEqual(["User c"]);
    await removeMemberAction(groupA, "c");
    expect((await loadState(groupA))?.friendNames).toEqual([]);
  });
});

async function listFriendsOf(groupId: string) {
  const trips = await listTrips(connection.db, groupId);
  return trips[0] ? listFriends(connection.db, trips[0].id) : [];
}

describe("signed in", () => {
  it("lets the organizer load and clear the sample group", async () => {
    state.userId = "a";
    const loaded = await loadSampleGroupAction(groupA);
    expect(loaded.ok && loaded.state.friendNames.length).toBeGreaterThan(0);
    const [trip] = await listTrips(connection.db, groupA);
    expect((await listFriends(connection.db, trip.id)).length).toBeGreaterThan(
      0,
    );
    await clearGroupAction(groupA);
    expect(await listFriends(connection.db, trip.id)).toEqual([]);
  });

  it("returns no budgets or must-haves", async () => {
    state.userId = "a";
    const loaded = await loadSampleGroupAction(groupA);
    const text = JSON.stringify(loaded);
    expect(text).not.toContain("maxBudget");
    expect(text).not.toContain("mustHaves");
  });

  it("deletes the account and the groups it organizes, then goes to sign-in", async () => {
    state.userId = "a";
    const trip = await ensureTrip(connection.db, groupA);
    await loadSampleGroupAction(groupA);
    await expect(deleteAccountAction()).rejects.toThrow("/sign-in");
    expect(await listTrips(connection.db, groupA)).toEqual([]);
    expect(await listFriends(connection.db, trip.id)).toEqual([]);
    expect(await listGroups(connection.db, "a")).toEqual([]);
    expect(await listGroups(connection.db, "b")).toHaveLength(1);
  });
});
