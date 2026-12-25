import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Friend } from "../types.ts";
import { type Connection, connectInMemory } from "./db.ts";
import {
  acceptInvite,
  createGroup,
  createInvite,
  defaultExpiry,
  ensureDisplayName,
  fullMessage,
  getGroupForMember,
  invalidLinkMessage,
  listGroups,
  listInvites,
  listMembers,
  memberGroupForInvite,
  notFoundMessage,
  organizerOnlyMessage,
  removeMember,
  revokeInvite,
  setMemberCap,
} from "./groups.ts";
import { addFriend, deleteUser, ensureTrip, listFriends } from "./repo.ts";
import { groupInvites, groupMembers, user } from "./schema.ts";
import { insertGroup, insertUser } from "./test-support.ts";

let connection: Connection;
let db: Connection["db"];
let group: string;

const now = new Date("2030-01-01T12:00:00Z");
const day = 24 * 60 * 60 * 1000;
const later = new Date(now.getTime() + 3 * day);

const robin: Friend = {
  name: "Robin",
  maxBudget: 100,
  availableWeekends: ["June 12"],
  mustHaves: [],
  niceToHaves: [],
};

beforeEach(async () => {
  connection = await connectInMemory();
  db = connection.db;
  for (const id of ["org", "ann", "bob", "cy"]) await insertUser(db, id);
  group = await insertGroup(db, "org", "Lake trip");
});

afterEach(async () => {
  await connection.close();
});

async function link(expiresAt = later): Promise<{ token: string; id: string }> {
  const made = await createInvite(db, "org", group, expiresAt, now);
  if (!made.ok) throw new Error(made.error);
  return { token: made.token, id: made.invite.id };
}

async function memberIds(): Promise<string[]> {
  const rows = await db
    .select({ id: groupMembers.userId })
    .from(groupMembers)
    .where(eq(groupMembers.groupId, group));
  return rows.map((r) => r.id).sort();
}

describe("creating groups", () => {
  it("makes the creator the organizer and a member", async () => {
    expect(await getGroupForMember(db, "org", group)).toMatchObject({
      name: "Lake trip",
      isOrganizer: true,
      memberCount: 1,
      memberCap: null,
    });
    expect(await listGroups(db, "org")).toEqual([
      { id: group, name: "Lake trip", isOrganizer: true },
    ]);
  });

  it("rejects an empty or very long name", async () => {
    expect((await createGroup(db, "ann", "   ")).ok).toBe(false);
    expect((await createGroup(db, "ann", "x".repeat(81))).ok).toBe(false);
    expect(await listGroups(db, "ann")).toEqual([]);
  });

  it("lets a user be in many groups", async () => {
    const second = await insertGroup(db, "ann", "Ski");
    const token = await createInvite(db, "ann", second, later, now);
    if (!token.ok) throw new Error(token.error);
    await acceptInvite(db, "org", token.token, now);
    expect((await listGroups(db, "org")).map((g) => g.name).sort()).toEqual([
      "Lake trip",
      "Ski",
    ]);
  });
});

describe("who can see a group", () => {
  it("lists and opens only the user's groups", async () => {
    const other = await insertGroup(db, "ann", "Ann's group");
    expect((await listGroups(db, "org")).map((g) => g.id)).toEqual([group]);
    expect((await listGroups(db, "ann")).map((g) => g.id)).toEqual([other]);
    expect(await getGroupForMember(db, "ann", group)).toBeUndefined();
    expect(await getGroupForMember(db, "org", other)).toBeUndefined();
  });

  it("treats a missing group like one the user is not in", async () => {
    expect(await getGroupForMember(db, "ann", "no-such-group")).toBeUndefined();
    expect(await listMembers(db, "ann", group)).toBeUndefined();
    expect(await listMembers(db, "ann", "no-such-group")).toBeUndefined();
    const refused = await createInvite(db, "ann", group, later, now);
    const missing = await createInvite(db, "ann", "no-such-group", later, now);
    expect(refused).toEqual({ ok: false, error: notFoundMessage });
    expect(missing).toEqual(refused);
  });

  it("shows members' names, never emails", async () => {
    const { token } = await link();
    await acceptInvite(db, "ann", token, now);
    const asMember = await listMembers(db, "ann", group);
    expect(asMember).toEqual([
      { name: "User org", isOrganizer: true, filledIn: false },
      { name: "User ann", isOrganizer: false, filledIn: false },
    ]);
    expect(JSON.stringify(asMember)).not.toContain("example.test");
    const asOrganizer = await listMembers(db, "org", group);
    expect(asOrganizer?.map((m) => m.id)).toEqual(["org", "ann"]);
    expect(JSON.stringify(asOrganizer)).not.toContain("example.test");
  });
});

describe("invite links", () => {
  it("lets only the organizer create, list and revoke links", async () => {
    const { token } = await link();
    await acceptInvite(db, "ann", token, now);
    const created = await createInvite(db, "ann", group, later, now);
    expect(created).toEqual({ ok: false, error: organizerOnlyMessage });
    const { id } = await link();
    expect(await listInvites(db, "ann", group, now)).toEqual([]);
    expect(await revokeInvite(db, "ann", group, id, now)).toEqual({
      ok: false,
      error: organizerOnlyMessage,
    });
    expect(await listInvites(db, "org", group, now)).toHaveLength(2);
  });

  it("stores only a hash of the token", async () => {
    const { token } = await link();
    const rows = await db.select().from(groupInvites);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(rows[0]?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    // 32 random bytes in base64url.
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("makes a different token each time", async () => {
    expect((await link()).token).not.toBe((await link()).token);
  });

  it("defaults to seven days from now", () => {
    expect(defaultExpiry(now).getTime() - now.getTime()).toBe(7 * day);
  });

  it("rejects an expiry that is not in the future", async () => {
    const result = await createInvite(db, "org", group, now, now);
    expect(result.ok).toBe(false);
    expect(await db.select().from(groupInvites)).toEqual([]);
  });

  it("adds a user who opens a valid link, once", async () => {
    const { token } = await link();
    expect(await acceptInvite(db, "ann", token, now)).toEqual({
      ok: true,
      groupId: group,
    });
    expect(await acceptInvite(db, "ann", token, now)).toEqual({
      ok: true,
      groupId: group,
    });
    expect(await memberIds()).toEqual(["ann", "org"]);
  });

  it("finds the group for a link only for an existing member", async () => {
    const { token, id } = await link();
    expect(await memberGroupForInvite(db, "ann", token, now)).toBeUndefined();
    await acceptInvite(db, "ann", token, now);
    expect(await memberGroupForInvite(db, "ann", token, now)).toBe(group);
    expect(await memberGroupForInvite(db, "ann", "bad", now)).toBeUndefined();
    const after = new Date(later.getTime() + 1);
    expect(await memberGroupForInvite(db, "ann", token, after)).toBeUndefined();
    await revokeInvite(db, "org", group, id, now);
    expect(await memberGroupForInvite(db, "ann", token, now)).toBeUndefined();
    // Nothing was joined along the way.
    expect(await memberIds()).toEqual(["ann", "org"]);
  });

  it("works for many people until it expires", async () => {
    const { token } = await link();
    expect((await acceptInvite(db, "ann", token, now)).ok).toBe(true);
    const justBefore = new Date(later.getTime() - 1);
    expect((await acceptInvite(db, "bob", token, justBefore)).ok).toBe(true);
    expect(await memberIds()).toEqual(["ann", "bob", "org"]);
  });

  it("fails the same way for expired, revoked and unknown links", async () => {
    const expired = await link();
    const revoked = await link();
    await revokeInvite(db, "org", group, revoked.id, now);
    const attempts = [
      await acceptInvite(db, "ann", expired.token, later),
      await acceptInvite(
        db,
        "ann",
        expired.token,
        new Date(later.getTime() + day),
      ),
      await acceptInvite(db, "ann", revoked.token, now),
      await acceptInvite(db, "ann", "not-a-real-token", now),
      await acceptInvite(db, "ann", "", now),
    ];
    for (const attempt of attempts) {
      expect(attempt).toEqual({ ok: false, error: invalidLinkMessage });
    }
    expect(await memberIds()).toEqual(["org"]);
  });

  it("revoking one link leaves the others working", async () => {
    const first = await link();
    const second = await link();
    expect((await revokeInvite(db, "org", group, first.id, now)).ok).toBe(true);
    expect((await acceptInvite(db, "ann", first.token, now)).ok).toBe(false);
    expect((await acceptInvite(db, "bob", second.token, now)).ok).toBe(true);
    expect((await listInvites(db, "org", group, now)).map((i) => i.id)).toEqual(
      [second.id],
    );
  });

  it("does not list expired links", async () => {
    await link();
    expect(
      await listInvites(db, "org", group, new Date(later.getTime() + day)),
    ).toEqual([]);
  });

  it("cannot revoke another group's link through this group", async () => {
    const other = await insertGroup(db, "ann", "Other");
    const made = await createInvite(db, "ann", other, later, now);
    if (!made.ok) throw new Error(made.error);
    expect((await revokeInvite(db, "org", group, made.invite.id, now)).ok).toBe(
      false,
    );
    expect((await acceptInvite(db, "bob", made.token, now)).ok).toBe(true);
  });
});

describe("member cap", () => {
  it("has no cap by default", async () => {
    const { token } = await link();
    for (const id of ["ann", "bob", "cy"]) {
      expect((await acceptInvite(db, id, token, now)).ok).toBe(true);
    }
  });

  it("refuses a join to a full group with a clear message", async () => {
    const { token } = await link();
    expect((await setMemberCap(db, "org", group, 2)).ok).toBe(true);
    expect((await acceptInvite(db, "ann", token, now)).ok).toBe(true);
    expect(await acceptInvite(db, "bob", token, now)).toEqual({
      ok: false,
      error: fullMessage,
    });
    expect(await memberIds()).toEqual(["ann", "org"]);
    // Someone already in can open the link again.
    expect((await acceptInvite(db, "ann", token, now)).ok).toBe(true);
  });

  it("cannot go below the current member count", async () => {
    const { token } = await link();
    await acceptInvite(db, "ann", token, now);
    await acceptInvite(db, "bob", token, now);
    const result = await setMemberCap(db, "org", group, 2);
    expect(result.ok).toBe(false);
    expect((await getGroupForMember(db, "org", group))?.memberCap).toBeNull();
    expect((await setMemberCap(db, "org", group, 3)).ok).toBe(true);
    expect((await setMemberCap(db, "org", group, 4)).ok).toBe(true);
  });

  it("can be changed and cleared", async () => {
    await setMemberCap(db, "org", group, 5);
    expect((await getGroupForMember(db, "org", group))?.memberCap).toBe(5);
    await setMemberCap(db, "org", group, null);
    expect((await getGroupForMember(db, "org", group))?.memberCap).toBeNull();
  });

  it("rejects values that are not whole numbers of 1 or more", async () => {
    for (const bad of [0, -1, 1.5, Number.NaN, 100_000]) {
      expect((await setMemberCap(db, "org", group, bad)).ok).toBe(false);
    }
  });

  it("is set by the organizer only", async () => {
    const { token } = await link();
    await acceptInvite(db, "ann", token, now);
    expect(await setMemberCap(db, "ann", group, 9)).toEqual({
      ok: false,
      error: organizerOnlyMessage,
    });
    expect(await setMemberCap(db, "bob", group, 9)).toEqual({
      ok: false,
      error: notFoundMessage,
    });
  });
});

describe("removing members", () => {
  it("removes access at once and the friends the member added", async () => {
    const { token } = await link();
    await acceptInvite(db, "ann", token, now);
    const trip = await ensureTrip(db, group);
    await addFriend(db, trip.id, robin, "org");
    await addFriend(db, trip.id, { ...robin, name: "Ann" }, "ann");
    await addFriend(db, trip.id, { ...robin, name: "Sample" });

    expect((await removeMember(db, "org", group, "ann")).ok).toBe(true);

    expect(await getGroupForMember(db, "ann", group)).toBeUndefined();
    expect(await listGroups(db, "ann")).toEqual([]);
    expect((await listFriends(db, trip.id)).map((f) => f.name)).toEqual([
      "Robin",
      "Sample",
    ]);
  });

  it("lets only the organizer remove, and not the organizer", async () => {
    const { token } = await link();
    await acceptInvite(db, "ann", token, now);
    await acceptInvite(db, "bob", token, now);
    expect(await removeMember(db, "ann", group, "bob")).toEqual({
      ok: false,
      error: organizerOnlyMessage,
    });
    expect((await removeMember(db, "org", group, "org")).ok).toBe(false);
    expect((await removeMember(db, "org", group, "cy")).ok).toBe(false);
    expect(await memberIds()).toEqual(["ann", "bob", "org"]);
  });

  it("lets a removed member join again with a link", async () => {
    const { token } = await link();
    await acceptInvite(db, "ann", token, now);
    await removeMember(db, "org", group, "ann");
    expect((await acceptInvite(db, "ann", token, now)).ok).toBe(true);
  });
});

describe("deleting users", () => {
  it("removes a member's membership and friends but keeps the group", async () => {
    const { token } = await link();
    await acceptInvite(db, "ann", token, now);
    const trip = await ensureTrip(db, group);
    await addFriend(db, trip.id, { ...robin, name: "Ann" }, "ann");
    await deleteUser(db, "ann");
    expect(await memberIds()).toEqual(["org"]);
    expect(await listFriends(db, trip.id)).toEqual([]);
    expect(await getGroupForMember(db, "org", group)).toBeDefined();
  });

  it("deletes the group, its members' access and its links with the organizer", async () => {
    const { token } = await link();
    await acceptInvite(db, "ann", token, now);
    await ensureTrip(db, group);
    await deleteUser(db, "org");
    expect(await listGroups(db, "ann")).toEqual([]);
    expect(await getGroupForMember(db, "ann", group)).toBeUndefined();
    expect(await db.select().from(groupInvites)).toEqual([]);
    expect((await acceptInvite(db, "bob", token, now)).ok).toBe(false);
  });
});

describe("display names", () => {
  it("asks only when the user has none", async () => {
    await db.update(user).set({ name: "" }).where(eq(user.id, "ann"));
    expect((await ensureDisplayName(db, "ann", "  ")).ok).toBe(false);
    expect((await ensureDisplayName(db, "ann", undefined)).ok).toBe(false);
    expect((await ensureDisplayName(db, "ann", " Ann  Lee ")).ok).toBe(true);
    const [row] = await db.select().from(user).where(eq(user.id, "ann"));
    expect(row?.name).toBe("Ann Lee");
    // Already named: the given name is ignored.
    expect((await ensureDisplayName(db, "ann", "Other")).ok).toBe(true);
    const [again] = await db.select().from(user).where(eq(user.id, "ann"));
    expect(again?.name).toBe("Ann Lee");
  });
});
