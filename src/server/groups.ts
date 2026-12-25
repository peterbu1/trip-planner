import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, asc, count, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "./db.ts";
import {
  friends,
  groupInvites,
  groupMembers,
  groups,
  trips,
  user,
} from "./schema.ts";
import { dropVotes } from "./votes.ts";

// Every function here takes the user's id and checks membership (or the
// organizer role) itself. None returns a group the user does not belong to,
// and a group that does not exist looks the same as one the user is not in.

export type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

export const maxGroupNameLength = 80;
export const maxDisplayNameLength = 60;
export const defaultInviteDays = 7;
const dayMs = 24 * 60 * 60 * 1000;

export const notFoundMessage = "Group not found.";
export const organizerOnlyMessage = "Only the organizer can do that.";
export const invalidLinkMessage = "This invite link is not valid.";
export const fullMessage = "This group is full.";

export interface GroupSummary {
  id: string;
  name: string;
  isOrganizer: boolean;
}

export interface GroupDetail extends GroupSummary {
  memberCap: number | null;
  memberCount: number;
  // Everyone in the group may see this. Only the organizer changes it.
  defaultCity: string;
}

export interface MemberName {
  // Only the organizer is given ids, which they need to remove a member.
  id?: string;
  name: string;
  isOrganizer: boolean;
  // Whether they have saved a budget and a date range. Never what they saved.
  filledIn: boolean;
}

export interface InviteSummary {
  id: string;
  expiresAt: Date;
}

export function cleanName(raw: string, max: number): string | undefined {
  const name = raw.trim().replace(/\s+/g, " ");
  return name.length > 0 && name.length <= max ? name : undefined;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

// The default expiry for a new link: seven days from now.
export function defaultExpiry(now: Date = new Date()): Date {
  return new Date(now.getTime() + defaultInviteDays * dayMs);
}

export async function createGroup(
  db: Db,
  userId: string,
  rawName: string,
): Promise<Result<{ group: GroupSummary }>> {
  const name = cleanName(rawName, maxGroupNameLength);
  if (!name) {
    return {
      ok: false,
      error: `Enter a group name of up to ${maxGroupNameLength} characters.`,
    };
  }
  const id = randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(groups).values({ id, name, organizerId: userId });
    await tx.insert(groupMembers).values({ groupId: id, userId });
  });
  return { ok: true, group: { id, name, isOrganizer: true } };
}

export async function listGroups(
  db: Db,
  userId: string,
): Promise<GroupSummary[]> {
  const rows = await db
    .select({
      id: groups.id,
      name: groups.name,
      organizerId: groups.organizerId,
    })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(eq(groupMembers.userId, userId))
    .orderBy(asc(groups.createdAt), asc(groups.id));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    isOrganizer: row.organizerId === userId,
  }));
}

// Undefined when the group is missing or the user is not in it.
export async function getGroupForMember(
  db: Db,
  userId: string,
  groupId: string,
): Promise<GroupDetail | undefined> {
  const [row] = await db
    .select({
      id: groups.id,
      name: groups.name,
      organizerId: groups.organizerId,
      memberCap: groups.memberCap,
      defaultCity: groups.defaultCity,
    })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(
      and(eq(groupMembers.userId, userId), eq(groupMembers.groupId, groupId)),
    );
  if (!row) return undefined;
  const [{ total }] = await db
    .select({ total: count() })
    .from(groupMembers)
    .where(eq(groupMembers.groupId, groupId));
  return {
    id: row.id,
    name: row.name,
    isOrganizer: row.organizerId === userId,
    memberCap: row.memberCap,
    memberCount: total,
    defaultCity: row.defaultCity,
  };
}

// Display names only: never emails.
export async function listMembers(
  db: Db,
  userId: string,
  groupId: string,
): Promise<MemberName[] | undefined> {
  const group = await getGroupForMember(db, userId, groupId);
  if (!group) return undefined;
  const rows = await db
    .select({ id: user.id, name: user.name })
    .from(groupMembers)
    .innerJoin(user, eq(user.id, groupMembers.userId))
    .where(eq(groupMembers.groupId, groupId))
    .orderBy(asc(groupMembers.joinedAt), asc(user.id));
  const [organizer] = await db
    .select({ id: groups.organizerId })
    .from(groups)
    .where(eq(groups.id, groupId));
  const filled = await db
    .select({ userId: friends.addedBy })
    .from(friends)
    .innerJoin(trips, eq(trips.id, friends.tripId))
    .where(
      and(
        eq(trips.groupId, groupId),
        isNotNull(friends.addedBy),
        sql`cardinality(${friends.dateRanges}) > 0`,
      ),
    );
  const filledIds = new Set(filled.map((f) => f.userId));
  return rows.map((row) => ({
    ...(group.isOrganizer ? { id: row.id } : {}),
    name: row.name,
    isOrganizer: row.id === organizer?.id,
    filledIn: filledIds.has(row.id),
  }));
}

export async function setDisplayName(
  db: Db,
  userId: string,
  rawName: string,
): Promise<Result<{ name: string }>> {
  const name = cleanName(rawName, maxDisplayNameLength);
  if (!name) {
    return {
      ok: false,
      error: `Enter a display name of up to ${maxDisplayNameLength} characters.`,
    };
  }
  await db
    .update(user)
    .set({ name, updatedAt: new Date() })
    .where(eq(user.id, userId));
  return { ok: true, name };
}

// Whether the user still needs to give a name before creating or joining a
// group. Sign-in by emailed link leaves the name empty.
export async function needsDisplayName(
  db: Db,
  userId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ name: user.name })
    .from(user)
    .where(eq(user.id, userId));
  return !row || row.name.trim() === "";
}

// Keeps the user's name if they have one. Otherwise saves the one given.
export async function ensureDisplayName(
  db: Db,
  userId: string,
  given: string | undefined,
): Promise<Result<object>> {
  if (!(await needsDisplayName(db, userId))) return { ok: true };
  const saved = await setDisplayName(db, userId, given ?? "");
  return saved.ok ? { ok: true } : saved;
}

async function isOrganizer(
  db: Db,
  userId: string,
  groupId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: groups.id })
    .from(groups)
    .where(and(eq(groups.id, groupId), eq(groups.organizerId, userId)));
  return row !== undefined;
}

// A reason for refusing, or undefined when the user is the organizer.
// Non-members are told the group does not exist.
async function organizerError(
  db: Db,
  userId: string,
  groupId: string,
): Promise<string | undefined> {
  const group = await getGroupForMember(db, userId, groupId);
  if (!group) return notFoundMessage;
  return group.isOrganizer ? undefined : organizerOnlyMessage;
}

// The token is shown once, in the link. Only its hash is stored.
export async function createInvite(
  db: Db,
  userId: string,
  groupId: string,
  expiresAt: Date,
  now: Date = new Date(),
): Promise<Result<{ token: string; invite: InviteSummary }>> {
  const refused = await organizerError(db, userId, groupId);
  if (refused) return { ok: false, error: refused };
  if (!(expiresAt.getTime() > now.getTime())) {
    return { ok: false, error: "Pick an expiry date in the future." };
  }
  const token = randomBytes(32).toString("base64url");
  const id = randomUUID();
  await db.insert(groupInvites).values({
    id,
    groupId,
    tokenHash: hashToken(token),
    createdBy: userId,
    expiresAt,
  });
  return { ok: true, token, invite: { id, expiresAt } };
}

// Links that still work, for the organizer only.
export async function listInvites(
  db: Db,
  userId: string,
  groupId: string,
  now: Date = new Date(),
): Promise<InviteSummary[]> {
  if (!(await isOrganizer(db, userId, groupId))) return [];
  return db
    .select({ id: groupInvites.id, expiresAt: groupInvites.expiresAt })
    .from(groupInvites)
    .where(
      and(
        eq(groupInvites.groupId, groupId),
        isNull(groupInvites.revokedAt),
        gt(groupInvites.expiresAt, now),
      ),
    )
    .orderBy(asc(groupInvites.createdAt), asc(groupInvites.id));
}

export async function revokeInvite(
  db: Db,
  userId: string,
  groupId: string,
  inviteId: string,
  now: Date = new Date(),
): Promise<Result<object>> {
  const refused = await organizerError(db, userId, groupId);
  if (refused) return { ok: false, error: refused };
  const rows = await db
    .update(groupInvites)
    .set({ revokedAt: now })
    .where(
      and(eq(groupInvites.id, inviteId), eq(groupInvites.groupId, groupId)),
    )
    .returning({ id: groupInvites.id });
  return rows.length > 0
    ? { ok: true }
    : { ok: false, error: "That link was not found." };
}

// Adds the user to the link's group. A bad link says nothing about why: it may
// be unknown, expired or revoked. Joining twice changes nothing.
export async function acceptInvite(
  db: Db,
  userId: string,
  token: string,
  now: Date = new Date(),
): Promise<Result<{ groupId: string }>> {
  return db.transaction(async (tx) => {
    const [invite] = await tx
      .select({
        groupId: groupInvites.groupId,
        expiresAt: groupInvites.expiresAt,
        revokedAt: groupInvites.revokedAt,
      })
      .from(groupInvites)
      .where(eq(groupInvites.tokenHash, hashToken(token)));
    if (
      !invite ||
      invite.revokedAt ||
      invite.expiresAt.getTime() <= now.getTime()
    ) {
      return { ok: false as const, error: invalidLinkMessage };
    }
    // Locks the group, so two joins cannot both take the last place.
    const [group] = await tx
      .select({ memberCap: groups.memberCap })
      .from(groups)
      .where(eq(groups.id, invite.groupId))
      .for("update");
    if (!group) return { ok: false as const, error: invalidLinkMessage };
    const [already] = await tx
      .select({ userId: groupMembers.userId })
      .from(groupMembers)
      .where(
        and(
          eq(groupMembers.groupId, invite.groupId),
          eq(groupMembers.userId, userId),
        ),
      );
    if (already) return { ok: true as const, groupId: invite.groupId };
    const [{ total }] = await tx
      .select({ total: count() })
      .from(groupMembers)
      .where(eq(groupMembers.groupId, invite.groupId));
    if (group.memberCap !== null && total >= group.memberCap) {
      return { ok: false as const, error: fullMessage };
    }
    await tx
      .insert(groupMembers)
      .values({ groupId: invite.groupId, userId })
      .onConflictDoNothing();
    return { ok: true as const, groupId: invite.groupId };
  });
}

// Null clears the cap. It cannot go below the current member count.
export async function setMemberCap(
  db: Db,
  userId: string,
  groupId: string,
  cap: number | null,
): Promise<Result<object>> {
  const refused = await organizerError(db, userId, groupId);
  if (refused) return { ok: false, error: refused };
  if (cap !== null && (!Number.isInteger(cap) || cap < 1 || cap > 10_000)) {
    return { ok: false, error: "Enter a whole number of members, 1 or more." };
  }
  return db.transaction(async (tx) => {
    await tx
      .select({ id: groups.id })
      .from(groups)
      .where(eq(groups.id, groupId))
      .for("update");
    const [{ total }] = await tx
      .select({ total: count() })
      .from(groupMembers)
      .where(eq(groupMembers.groupId, groupId));
    if (cap !== null && cap < total) {
      return {
        ok: false as const,
        error: `The group already has ${total} members. Remove some first, or pick ${total} or more.`,
      };
    }
    await tx
      .update(groups)
      .set({ memberCap: cap })
      .where(eq(groups.id, groupId));
    return { ok: true as const };
  });
}

export const maxCityLength = 60;

// Organizer only. Members' own cities are never touched.
export async function setDefaultCity(
  db: Db,
  userId: string,
  groupId: string,
  city: string,
): Promise<Result<object>> {
  const refused = await organizerError(db, userId, groupId);
  if (refused) return { ok: false, error: refused };
  const clean = cleanName(typeof city === "string" ? city : "", maxCityLength);
  if (!clean) {
    return {
      ok: false,
      error: `Enter a city of up to ${maxCityLength} characters.`,
    };
  }
  await db
    .update(groups)
    .set({ defaultCity: clean })
    .where(eq(groups.id, groupId));
  return { ok: true };
}

// The group an invite link leads to, only when the user is already in it. It
// changes nothing, and a bad, expired or revoked link gives undefined.
export async function memberGroupForInvite(
  db: Db,
  userId: string,
  token: string,
  now: Date = new Date(),
): Promise<string | undefined> {
  const [row] = await db
    .select({ groupId: groupInvites.groupId })
    .from(groupInvites)
    .innerJoin(
      groupMembers,
      and(
        eq(groupMembers.groupId, groupInvites.groupId),
        eq(groupMembers.userId, userId),
      ),
    )
    .where(
      and(
        eq(groupInvites.tokenHash, hashToken(token)),
        isNull(groupInvites.revokedAt),
        gt(groupInvites.expiresAt, now),
      ),
    );
  return row?.groupId;
}

// Removes the member and the friend entries they added. They lose access at
// once, because every read checks membership. The organizer cannot be removed.
export async function removeMember(
  db: Db,
  userId: string,
  groupId: string,
  memberId: string,
): Promise<Result<object>> {
  const refused = await organizerError(db, userId, groupId);
  if (refused) return { ok: false, error: refused };
  if (memberId === userId) {
    return { ok: false, error: "The organizer cannot be removed." };
  }
  return db.transaction(async (tx) => {
    const removed = await tx
      .delete(groupMembers)
      .where(
        and(
          eq(groupMembers.groupId, groupId),
          eq(groupMembers.userId, memberId),
        ),
      )
      .returning({ userId: groupMembers.userId });
    if (removed.length === 0) {
      return { ok: false as const, error: "That person is not in the group." };
    }
    const [trip] = await tx
      .select({ id: trips.id })
      .from(trips)
      .where(eq(trips.groupId, groupId));
    if (trip) {
      await tx
        .delete(friends)
        .where(and(eq(friends.tripId, trip.id), eq(friends.addedBy, memberId)));
      // Their vote goes too. Their messages stay, shown as a former member.
      await dropVotes(tx, trip.id, memberId);
    }
    return { ok: true as const };
  });
}
