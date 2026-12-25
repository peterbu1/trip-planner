import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Connection, connectInMemory } from "./db.ts";
import { friends } from "./schema.ts";
import { insertGroup, insertUser } from "./test-support.ts";

const state = vi.hoisted(() => ({
  userId: undefined as string | undefined,
  db: undefined as unknown,
}));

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
    throw new Error(path);
  },
}));
vi.mock("./session.ts", () => ({
  signInPath: "/sign-in",
  requireUser: async () => {
    if (!state.userId) throw new Error("/sign-in");
    return { id: state.userId, name: "n", email: "e@example.test" };
  },
}));

const {
  clearGroupAction,
  joinGroupAction,
  createInviteAction,
  loadMyDetailsAction,
  loadSampleGroupAction,
  loadState,
  removeUnlinkedEntryAction,
  saveMyDetailsAction,
  setDefaultCityAction,
} = await import("./actions.ts");
const { loadGroupPage } = await import("./group-view.ts");
const { ensureTrip, getMyDetails, listUnlinked } = await import("./repo.ts");

let connection: Connection;
// "a" organizes the group. "b" and "c" are members. "d" is in no group.
let group: string;
let tripId: number;

const secret = {
  budget: "777123",
  dateRanges: [{ start: "2031-09-01", end: "2031-09-09" }],
  mustHaves: ["parking"],
  niceToHaves: ["hot tub"],
  interests: ["scuba diving"],
  ruledOutPlaces: ["Atlantis"],
  startingCity: "Zanzibar",
};
// Amenity names are public, so they are left out. Who wants them is not.
const secretWords = ["777123", "2031-09", "scuba", "Atlantis", "Zanzibar"];

const mine = {
  budget: "100",
  dateRanges: [{ start: "2027-06-10", end: "2027-06-14" }],
  mustHaves: [],
  niceToHaves: [],
};

beforeEach(async () => {
  connection = await connectInMemory();
  state.db = connection.db;
  for (const id of ["a", "b", "c", "d"]) await insertUser(connection.db, id);
  group = await insertGroup(connection.db, "a", "A group");
  state.userId = "a";
  const made = await createInviteAction(group);
  if (!made.ok) throw new Error(made.error);
  const token = made.path.replace("/join/", "");
  for (const id of ["b", "c"]) {
    state.userId = id;
    await joinGroupAction(token);
  }
  tripId = (await ensureTrip(connection.db, group)).id;
});

afterEach(async () => {
  await connection.close();
});

async function rowOf(userId: string) {
  const rows = await connection.db
    .select()
    .from(friends)
    .where(and(eq(friends.tripId, tripId), eq(friends.addedBy, userId)));
  return rows;
}

describe("saving my details", () => {
  it("adds one entry, then edits it, with the name from the account", async () => {
    state.userId = "c";
    expect(await loadMyDetailsAction(group)).toBeUndefined();
    expect((await saveMyDetailsAction(group, secret)).ok).toBe(true);
    expect(
      (await saveMyDetailsAction(group, { ...secret, budget: "999" })).ok,
    ).toBe(true);
    const rows = await rowOf("c");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "User c", maxBudget: 999 });
    expect(await loadMyDetailsAction(group)).toEqual({
      budget: "999",
      dateRanges: secret.dateRanges,
      mustHaves: ["parking"],
      niceToHaves: ["hot tub"],
      optIns: [],
      interests: ["scuba diving"],
      ruledOutPlaces: ["Atlantis"],
      startingCity: "Zanzibar",
    });
  });

  it("refuses bad details and keeps what was saved", async () => {
    state.userId = "c";
    await saveMyDetailsAction(group, secret);
    const bad = await saveMyDetailsAction(group, {
      ...secret,
      dateRanges: [{ start: "2031-09-09", end: "2031-09-01" }],
    });
    expect(bad.ok).toBe(false);
    expect((await loadMyDetailsAction(group))?.budget).toBe("777123");
    for (const junk of [null, "x", 5, undefined]) {
      expect((await saveMyDetailsAction(group, junk as never)).ok).toBe(false);
    }
  });

  it("makes an option work only when a range covers all of its dates", async () => {
    state.userId = "c";
    const inside = await saveMyDetailsAction(group, {
      ...mine,
      budget: "5000",
    });
    expect(inside.ok && inside.state.options[0]?.plans.length).toBeGreaterThan(
      0,
    );
    // The sample option runs 2027-06-12 to 2027-06-14. Covering only the last
    // two days is not enough.
    const outside = await saveMyDetailsAction(group, {
      ...mine,
      budget: "5000",
      dateRanges: [{ start: "2027-06-13", end: "2027-06-14" }],
    });
    expect(outside.ok && outside.state.options[0]?.plans).toEqual([]);
    expect(outside.ok && outside.state.options[0]?.blockers.join()).toContain(
      "(dates)",
    );
  });
});

describe("nobody else can read or change my details", () => {
  it("never shows c's details to the organizer or another member", async () => {
    state.userId = "c";
    expect((await saveMyDetailsAction(group, secret)).ok).toBe(true);

    for (const id of ["a", "b"]) {
      state.userId = id;
      // The only read of details takes no id, so it returns the caller's own.
      expect(await loadMyDetailsAction(group)).toBeUndefined();
      const page = await loadGroupPage(group);
      const text =
        JSON.stringify(page) + JSON.stringify(await loadState(group));
      for (const word of secretWords) expect(text).not.toContain(word);
      expect(page?.mine).toBeUndefined();
      // The group sees only who has filled in.
      // (a has saved their own by the time b looks.)
      expect(page?.members.map((m) => [m.name, m.filledIn])).toEqual([
        ["User a", id === "b"],
        ["User b", false],
        ["User c", true],
      ]);
      // Saving as someone else changes only the caller's own entry.
      const result = await saveMyDetailsAction(group, mine);
      expect(JSON.stringify(result)).not.toContain("777123");
    }
    expect(await getMyDetails(connection.db, tripId, "c")).toMatchObject({
      budget: "777123",
      startingCity: "Zanzibar",
      ruledOutPlaces: ["Atlantis"],
    });
    expect(await rowOf("c")).toHaveLength(1);
    expect(await rowOf("a")).toHaveLength(1);
    expect(await rowOf("b")).toHaveLength(1);

    state.userId = "c";
    const own = await loadGroupPage(group);
    expect(own?.mine).toMatchObject({
      budget: "777123",
      startingCity: "Zanzibar",
    });
  });

  it("takes no id of a person or entry, so b cannot reach c's entry", async () => {
    state.userId = "c";
    await saveMyDetailsAction(group, secret);
    const [cRow] = await rowOf("c");
    state.userId = "b";
    await saveMyDetailsAction(group, {
      ...mine,
      id: cRow.id,
      addedBy: "c",
    } as never);
    // Even the organizer's delete route only reaches entries with no member.
    state.userId = "a";
    expect(await removeUnlinkedEntryAction(group, cRow.id)).toEqual({
      ok: false,
      error: "That entry is not on this trip.",
    });
    expect((await rowOf("c"))[0]).toMatchObject({ maxBudget: 777123 });
  });

  it("gives someone outside the group nothing, as for a missing group", async () => {
    state.userId = "c";
    await saveMyDetailsAction(group, secret);
    state.userId = "d";
    expect(await loadMyDetailsAction(group)).toBeUndefined();
    expect(await loadGroupPage(group)).toBeUndefined();
    expect(await saveMyDetailsAction(group, mine)).toEqual(
      await saveMyDetailsAction("no-such-group", mine),
    );
    expect((await rowOf("d")).length).toBe(0);
  });

  it("removes a member's details with the member", async () => {
    state.userId = "c";
    await saveMyDetailsAction(group, secret);
    const { removeMemberAction } = await import("./actions.ts");
    state.userId = "a";
    expect((await removeMemberAction(group, "c")).ok).toBe(true);
    expect(await rowOf("c")).toEqual([]);
  });
});

describe("entries not tied to a member", () => {
  it("are kept for the organizer to delete, and nobody edits them", async () => {
    state.userId = "a";
    await loadSampleGroupAction(group);
    const unlinked = await listUnlinked(connection.db, tripId);
    expect(unlinked).toHaveLength(12);
    const before = JSON.stringify(
      await connection.db
        .select()
        .from(friends)
        .where(eq(friends.tripId, tripId)),
    );

    // A member's save never reaches them.
    state.userId = "b";
    await saveMyDetailsAction(group, mine);
    const after = await connection.db
      .select()
      .from(friends)
      .where(eq(friends.tripId, tripId));
    expect(after).toHaveLength(13);
    expect(JSON.stringify(after.filter((f) => f.addedBy === null))).toBe(
      JSON.stringify(
        JSON.parse(before).filter(
          (f: { addedBy: unknown }) => f.addedBy === null,
        ),
      ),
    );

    // A member cannot delete one; the organizer can.
    expect(await removeUnlinkedEntryAction(group, unlinked[0].id)).toEqual({
      ok: false,
      error: "Only the organizer can do that.",
    });
    state.userId = "a";
    const removed = await removeUnlinkedEntryAction(group, unlinked[0].id);
    expect(removed.ok && removed.state.unlinked).toHaveLength(11);
    expect((await removeUnlinkedEntryAction(group, unlinked[0].id)).ok).toBe(
      false,
    );
  });

  it("are cleared without touching members' details", async () => {
    state.userId = "b";
    await saveMyDetailsAction(group, mine);
    state.userId = "a";
    await loadSampleGroupAction(group);
    expect(await rowOf("b")).toHaveLength(1);
    await clearGroupAction(group);
    expect(await listUnlinked(connection.db, tripId)).toEqual([]);
    expect(await rowOf("b")).toHaveLength(1);
  });
});

describe("the group's default city", () => {
  it("starts as Philadelphia and is changed by the organizer only", async () => {
    state.userId = "b";
    expect((await loadGroupPage(group))?.group.defaultCity).toBe(
      "Philadelphia",
    );
    expect(await setDefaultCityAction(group, "Boston")).toEqual({
      ok: false,
      error: "Only the organizer can do that.",
    });
    state.userId = "a";
    expect((await setDefaultCityAction(group, "  New   York ")).ok).toBe(true);
    for (const bad of ["", "   ", "x".repeat(61), 5]) {
      expect((await setDefaultCityAction(group, bad as never)).ok).toBe(false);
    }
    state.userId = "b";
    expect((await loadGroupPage(group))?.group.defaultCity).toBe("New York");
  });

  it("leaves a member's own city alone and private", async () => {
    state.userId = "c";
    await saveMyDetailsAction(group, secret);
    state.userId = "a";
    await setDefaultCityAction(group, "Boston");
    expect(await getMyDetails(connection.db, tripId, "c")).toMatchObject({
      startingCity: "Zanzibar",
    });
    expect(JSON.stringify(await loadGroupPage(group))).not.toContain(
      "Zanzibar",
    );
  });
});
