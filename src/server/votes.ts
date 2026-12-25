import "server-only";
import { and, asc, desc, eq, gt, isNull, sql } from "drizzle-orm";
import {
  maxMessagesShown,
  messageRateLimit,
  tooManyMessagesMessage,
} from "../vote-input.ts";
import type { Db } from "./db.ts";
import {
  groupMembers,
  messages,
  optionVotes,
  tripOptions,
  trips,
  user,
} from "./schema.ts";

export type VoteResult = { ok: true } | { ok: false; error: string };

export const votingClosedMessage = "Voting is closed.";
export const votingOpenMessage = "Voting is still open.";
export const optionNotOnTripMessage = "That option is not on this trip.";
export const noOptionsMessage = "Add an option before closing voting.";
export const notTiedMessage = "Pick one of the tied options.";

export interface VotingState {
  open: boolean;
  winnerOptionId: number | null;
  // Options tied for the most votes, while the organizer has yet to pick.
  tiedOptionIds: number[];
}

// Votes per option, counted over options that exist now. Includes options
// with no votes.
export async function tallyVotes(
  db: Db,
  tripId: number,
): Promise<Map<number, number>> {
  const options = await db
    .select({ id: tripOptions.id })
    .from(tripOptions)
    .where(eq(tripOptions.tripId, tripId))
    .orderBy(asc(tripOptions.id));
  const rows = await db
    .select({ optionId: optionVotes.optionId, n: sql<number>`count(*)::int` })
    .from(optionVotes)
    .where(eq(optionVotes.tripId, tripId))
    .groupBy(optionVotes.optionId);
  const counts = new Map(options.map((o) => [o.id, 0]));
  for (const row of rows) counts.set(row.optionId, row.n);
  return counts;
}

function leaders(counts: Map<number, number>): number[] {
  const top = Math.max(...counts.values());
  return [...counts].filter(([, n]) => n === top).map(([id]) => id);
}

export async function isVotingClosed(db: Db, tripId: number): Promise<boolean> {
  const [row] = await db
    .select({ closedAt: trips.votingClosedAt })
    .from(trips)
    .where(eq(trips.id, tripId));
  return row?.closedAt != null;
}

export async function votingState(
  db: Db,
  tripId: number,
): Promise<VotingState> {
  const [row] = await db
    .select({
      closedAt: trips.votingClosedAt,
      winner: trips.winnerOptionId,
    })
    .from(trips)
    .where(eq(trips.id, tripId));
  const open = row?.closedAt == null;
  const winnerOptionId = row?.winner ?? null;
  const tiedOptionIds =
    !open && winnerOptionId === null
      ? leaders(await tallyVotes(db, tripId))
      : [];
  return { open, winnerOptionId, tiedOptionIds };
}

// Serialises the changes that must agree about whether voting is closed.
function lock(tx: Db, tripId: number) {
  return tx.execute(sql`select pg_advisory_xact_lock(${tripId})`);
}

// Sets or changes the caller's one vote. Voting for an option that is not
// workable is allowed.
export async function castVote(
  db: Db,
  tripId: number,
  userId: string,
  optionId: number,
): Promise<VoteResult> {
  return db.transaction(async (tx) => {
    await lock(tx, tripId);
    if (await isVotingClosed(tx, tripId)) {
      return { ok: false, error: votingClosedMessage };
    }
    const [option] = await tx
      .select({ id: tripOptions.id })
      .from(tripOptions)
      .where(and(eq(tripOptions.id, optionId), eq(tripOptions.tripId, tripId)));
    if (!option) return { ok: false, error: optionNotOnTripMessage };
    await tx
      .insert(optionVotes)
      .values({ tripId, userId, optionId })
      .onConflictDoUpdate({
        target: [optionVotes.tripId, optionVotes.userId],
        set: { optionId, updatedAt: new Date() },
      });
    return { ok: true };
  });
}

export async function clearVote(
  db: Db,
  tripId: number,
  userId: string,
): Promise<VoteResult> {
  return db.transaction(async (tx) => {
    await lock(tx, tripId);
    if (await isVotingClosed(tx, tripId)) {
      return { ok: false, error: votingClosedMessage };
    }
    await tx
      .delete(optionVotes)
      .where(
        and(eq(optionVotes.tripId, tripId), eq(optionVotes.userId, userId)),
      );
    return { ok: true };
  });
}

export async function myVote(
  db: Db,
  tripId: number,
  userId: string,
): Promise<number | null> {
  const [row] = await db
    .select({ optionId: optionVotes.optionId })
    .from(optionVotes)
    .where(and(eq(optionVotes.tripId, tripId), eq(optionVotes.userId, userId)));
  return row?.optionId ?? null;
}

// Closes voting. One option with the most votes wins. A tie leaves the winner
// empty for the organizer to pick. The caller checks the organizer role.
export async function closeVoting(db: Db, tripId: number): Promise<VoteResult> {
  return db.transaction(async (tx) => {
    await lock(tx, tripId);
    if (await isVotingClosed(tx, tripId)) {
      return { ok: false, error: votingClosedMessage };
    }
    const counts = await tallyVotes(tx, tripId);
    if (counts.size === 0) return { ok: false, error: noOptionsMessage };
    const top = leaders(counts);
    await tx
      .update(trips)
      .set({
        votingClosedAt: new Date(),
        winnerOptionId: top.length === 1 ? (top[0] ?? null) : null,
      })
      .where(eq(trips.id, tripId));
    return { ok: true };
  });
}

// The organizer breaks a tie, from the tied options only.
export async function pickWinner(
  db: Db,
  tripId: number,
  optionId: number,
): Promise<VoteResult> {
  return db.transaction(async (tx) => {
    await lock(tx, tripId);
    const state = await votingState(tx, tripId);
    if (state.open) return { ok: false, error: votingOpenMessage };
    if (state.winnerOptionId !== null) {
      return { ok: false, error: "A winner is already chosen." };
    }
    if (!state.tiedOptionIds.includes(optionId)) {
      return { ok: false, error: notTiedMessage };
    }
    await tx
      .update(trips)
      .set({ winnerOptionId: optionId })
      .where(eq(trips.id, tripId));
    return { ok: true };
  });
}

// Opens voting again. The winner is cleared and the votes are kept.
export async function reopenVoting(
  db: Db,
  tripId: number,
): Promise<VoteResult> {
  return db.transaction(async (tx) => {
    await lock(tx, tripId);
    if (!(await isVotingClosed(tx, tripId))) {
      return { ok: false, error: votingOpenMessage };
    }
    await tx
      .update(trips)
      .set({ votingClosedAt: null, winnerOptionId: null })
      .where(eq(trips.id, tripId));
    return { ok: true };
  });
}

// Drops a member's vote, for when they leave the group.
export async function dropVotes(
  db: Db,
  tripId: number,
  userId: string,
): Promise<void> {
  await db
    .delete(optionVotes)
    .where(and(eq(optionVotes.tripId, tripId), eq(optionVotes.userId, userId)));
}

// ---- Messages ------------------------------------------------------------

export interface BoardMessage {
  id: number;
  // The author's display name, or "A former member" once they have left.
  author: string;
  authorId: string | null;
  body: string;
  createdAt: Date;
}

export const formerMember = "A former member";

// Oldest first, the newest few. The author's name is shown only while they
// are still in the group.
export async function listMessages(
  db: Db,
  tripId: number,
  groupId: string,
): Promise<BoardMessage[]> {
  const rows = await db
    .select({
      id: messages.id,
      authorId: messages.authorId,
      name: user.name,
      memberId: groupMembers.userId,
      body: messages.body,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .leftJoin(user, eq(user.id, messages.authorId))
    .leftJoin(
      groupMembers,
      and(
        eq(groupMembers.userId, messages.authorId),
        eq(groupMembers.groupId, groupId),
      ),
    )
    .where(and(eq(messages.tripId, tripId), isNull(messages.deletedAt)))
    .orderBy(desc(messages.id))
    .limit(maxMessagesShown);
  return rows.reverse().map((row) => ({
    id: row.id,
    author: row.memberId !== null && row.name ? row.name : formerMember,
    authorId: row.authorId,
    body: row.body,
    createdAt: row.createdAt,
  }));
}

// Adds a post unless the member has posted too much lately. The text is
// already checked by parseMessage.
export async function addMessage(
  db: Db,
  tripId: number,
  userId: string,
  body: string,
): Promise<VoteResult> {
  return db.transaction(async (tx) => {
    // Makes two posts at the same moment wait, so the limit holds.
    await tx.execute(sql`select pg_advisory_xact_lock(${tripId}, 1)`);
    const since = new Date(Date.now() - messageRateLimit.windowSeconds * 1000);
    const [recent] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(messages)
      .where(
        and(
          eq(messages.tripId, tripId),
          eq(messages.authorId, userId),
          gt(messages.createdAt, since),
        ),
      );
    if ((recent?.n ?? 0) >= messageRateLimit.count) {
      return { ok: false, error: tooManyMessagesMessage };
    }
    await tx.insert(messages).values({ tripId, authorId: userId, body });
    return { ok: true };
  });
}

// The author, or the organizer, may delete. Returns false if there is no such
// message on this trip, or the caller may not delete it.
export async function removeMessage(
  db: Db,
  tripId: number,
  id: number,
  who: { userId: string; isOrganizer: boolean },
): Promise<boolean> {
  if (!Number.isInteger(id)) return false;
  const rows = await db
    .update(messages)
    .set({ body: "", deletedAt: new Date() })
    .where(
      and(
        eq(messages.id, id),
        eq(messages.tripId, tripId),
        isNull(messages.deletedAt),
        who.isOrganizer ? undefined : eq(messages.authorId, who.userId),
      ),
    )
    .returning({ id: messages.id });
  return rows.length > 0;
}
