import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicOption, PublicState } from "../public-state.ts";
import { maxMessageLength, messageRateLimit } from "../vote-input.ts";
import { type Connection, connectInMemory } from "./db.ts";
import { notFoundMessage, organizerOnlyMessage } from "./groups.ts";
import { createOption, ensureTrip } from "./repo.ts";
import {
  messages as messageTable,
  optionVotes,
  tripOptions,
  trips,
} from "./schema.ts";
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
  addOptionAction,
  addStayAction,
  chooseWinnerAction,
  clearVoteAction,
  closeVotingAction,
  createInviteAction,
  joinGroupAction,
  loadState,
  postMessageAction,
  removeMemberAction,
  removeMessageAction,
  removeOptionAction,
  reopenVotingAction,
  saveMyDetailsAction,
  voteAction,
} = await import("./actions.ts");

let connection: Connection;
// "a" organizes groupA. "c" and "d" are members. "b" organizes groupB and is
// not in groupA.
let groupA: string;
let groupB: string;

const lisbon = {
  destination: "Lisbon",
  startDate: "2027-06-10",
  endDate: "2027-06-14",
  styles: "",
};
const porto = { ...lisbon, destination: "Porto" };
const estimate = {
  kind: "estimate",
  name: "Beach house",
  priceLow: "500",
  priceHigh: "900",
  totalPrice: "",
  link: "",
  beds: "",
  amenities: "",
};

function need(result: { ok: boolean }): PublicState {
  const r = result as
    | { ok: true; state: PublicState }
    | { ok: false; error: string };
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function failed(result: { ok: boolean }): string {
  const r = result as { ok: boolean; error?: string };
  if (r.ok) throw new Error("Expected a failure.");
  return r.error ?? "";
}

function named(s: PublicState | undefined, name: string): PublicOption {
  const found = s?.options.find((o) => o.destination === name);
  if (!found) throw new Error(`No option ${name}`);
  return found;
}

// Adds Lisbon and Porto as the organizer, with no sample option in the way.
async function addTwo(): Promise<{ lisbon: number; porto: number }> {
  state.userId = "a";
  need(await addOptionAction(groupA, lisbon));
  const s = need(await addOptionAction(groupA, porto));
  return { lisbon: named(s, "Lisbon").id, porto: named(s, "Porto").id };
}

async function remove(id: number) {
  state.userId = "a";
  need(await removeOptionAction(groupA, id));
}

// Clears the sample option so tallies are easy to read.
async function withoutSample(): Promise<void> {
  state.userId = "a";
  const s = await loadState(groupA);
  const sample = named(s, "Lake country");
  await remove(sample.id);
}

beforeEach(async () => {
  connection = await connectInMemory();
  state.db = connection.db;
  for (const id of ["a", "b", "c", "d"]) await insertUser(connection.db, id);
  groupA = await insertGroup(connection.db, "a", "A group");
  groupB = await insertGroup(connection.db, "b", "B group");
  for (const id of ["c", "d"]) {
    state.userId = "a";
    const made = await createInviteAction(groupA);
    if (!made.ok) throw new Error(made.error);
    state.userId = id;
    const joined = await joinGroupAction(made.path.replace("/join/", ""));
    if (!joined.ok) throw new Error(joined.error);
  }
  await withoutSample();
  state.userId = undefined;
});

afterEach(async () => {
  await connection.close();
});

describe("voting", () => {
  it("gives each member one vote, which they can change or withdraw", async () => {
    const ids = await addTwo();
    state.userId = "c";
    let s = need(await voteAction(groupA, ids.lisbon));
    expect(s.voting.myVoteOptionId).toBe(ids.lisbon);
    expect(named(s, "Lisbon").votes).toBe(1);
    s = need(await voteAction(groupA, ids.porto));
    expect(s.voting.myVoteOptionId).toBe(ids.porto);
    expect(named(s, "Lisbon").votes).toBe(0);
    expect(named(s, "Porto").votes).toBe(1);
    s = need(await clearVoteAction(groupA));
    expect(s.voting.myVoteOptionId).toBeNull();
    expect(named(s, "Porto").votes).toBe(0);
    const rows = await connection.db.select().from(optionVotes);
    expect(rows).toEqual([]);
  });

  it("shows totals to everyone but never who voted, and each their own vote", async () => {
    const ids = await addTwo();
    state.userId = "c";
    need(await voteAction(groupA, ids.lisbon));
    state.userId = "a";
    need(await voteAction(groupA, ids.lisbon));
    state.userId = "d";
    const s = await loadState(groupA);
    expect(named(s, "Lisbon").votes).toBe(2);
    expect(s?.voting.myVoteOptionId).toBeNull();
    const json = JSON.stringify(s);
    // "User a" suggested the options, which is shown already. Voters are c
    // and a, and only c is never named elsewhere.
    for (const who of ["User c", "User d", '"c"']) {
      expect(json).not.toContain(who);
    }
  });

  it("lets the organizer vote like any member", async () => {
    const ids = await addTwo();
    state.userId = "a";
    const s = need(await voteAction(groupA, ids.porto));
    expect(named(s, "Porto").votes).toBe(1);
  });

  it("keeps outsiders and signed-out callers out", async () => {
    const ids = await addTwo();
    state.userId = "b";
    expect(failed(await voteAction(groupA, ids.lisbon))).toBe(notFoundMessage);
    expect(failed(await clearVoteAction(groupA))).toBe(notFoundMessage);
    expect(failed(await closeVotingAction(groupA))).toBe(notFoundMessage);
    expect(await loadState(groupA)).toBeUndefined();
    state.userId = undefined;
    await expect(voteAction(groupA, ids.lisbon)).rejects.toBeInstanceOf(
      Redirected,
    );
  });

  it("rejects an option from another group's trip", async () => {
    state.userId = "b";
    const other = need(await addOptionAction(groupB, lisbon));
    const foreign = named(other, "Lisbon").id;
    await addTwo();
    state.userId = "c";
    expect(failed(await voteAction(groupA, foreign))).toBe(
      "That option is not on this trip.",
    );
    expect(failed(await voteAction(groupA, Number.NaN))).toBe(
      "That option is not on this trip.",
    );
    expect(await connection.db.select().from(optionVotes)).toEqual([]);
  });

  it("marks an option that breaks a limit as not workable, saying nothing more", async () => {
    const ids = await addTwo();
    need(await addStayAction(groupA, ids.lisbon, estimate));
    need(await addStayAction(groupA, ids.porto, estimate));
    state.userId = "c";
    let s = need(
      await saveMyDetailsAction(groupA, {
        budget: "131",
        dateRanges: [{ start: "2027-01-01", end: "2027-12-31" }],
        mustHaves: [],
        niceToHaves: [],
      }),
    );
    // The high end, 900, is over the budget, so neither option works.
    expect(named(s, "Lisbon").workable).toBe(false);
    expect(named(s, "Porto").workable).toBe(false);
    // A member whose limits fit sees the group's result only.
    state.userId = "d";
    s = need(
      await saveMyDetailsAction(groupA, {
        budget: "5000",
        dateRanges: [{ start: "2027-01-01", end: "2027-12-31" }],
        mustHaves: [],
        niceToHaves: [],
      }),
    );
    expect(named(s, "Lisbon").workable).toBe(false);
    // It can still be voted for.
    s = need(await voteAction(groupA, ids.lisbon));
    expect(named(s, "Lisbon")).toMatchObject({ votes: 1, workable: false });
    // Nothing the voting state adds names a person or a number.
    const votingJson = JSON.stringify({
      voting: s.voting,
      options: s.options.map((o) => [o.workable, o.votes, o.isWinner]),
    });
    expect(votingJson).not.toContain("131");
    expect(votingJson).not.toContain("User c");
  });

  it("marks a workable option as workable", async () => {
    const ids = await addTwo();
    need(await addStayAction(groupA, ids.lisbon, estimate));
    state.userId = "c";
    const s = need(
      await saveMyDetailsAction(groupA, {
        budget: "5000",
        dateRanges: [{ start: "2027-01-01", end: "2027-12-31" }],
        mustHaves: [],
        niceToHaves: [],
      }),
    );
    expect(named(s, "Lisbon").workable).toBe(true);
    // Porto has no stays yet, so there is nothing that could break a limit.
    expect(named(s, "Porto").workable).toBe(true);
  });

  it("does not mark an option before any friend has entered details", async () => {
    const ids = await addTwo();
    const s = need(await addStayAction(groupA, ids.lisbon, estimate));
    expect(named(s, "Lisbon").workable).toBe(true);
  });

  it("does not mark an option that has no dates", async () => {
    const trip = await ensureTrip(connection.db, groupA);
    const undated = await createOption(connection.db, trip.id, {
      destination: "Someday",
      startDate: null,
      endDate: null,
      styles: [],
    });
    state.userId = "c";
    need(await addStayAction(groupA, undated.id, estimate));
    const s = need(
      await saveMyDetailsAction(groupA, {
        budget: "1",
        dateRanges: [{ start: "2027-01-01", end: "2027-12-31" }],
        mustHaves: [],
        niceToHaves: [],
      }),
    );
    expect(named(s, "Someday").workable).toBe(true);
  });
});

describe("closing", () => {
  it("lets only the organizer close, and the leader wins", async () => {
    const ids = await addTwo();
    state.userId = "c";
    need(await voteAction(groupA, ids.porto));
    state.userId = "d";
    need(await voteAction(groupA, ids.porto));
    state.userId = "a";
    need(await voteAction(groupA, ids.lisbon));

    state.userId = "c";
    expect(failed(await closeVotingAction(groupA))).toBe(organizerOnlyMessage);
    expect(failed(await reopenVotingAction(groupA))).toBe(organizerOnlyMessage);
    expect(failed(await chooseWinnerAction(groupA, ids.porto))).toBe(
      organizerOnlyMessage,
    );

    state.userId = "a";
    const s = need(await closeVotingAction(groupA));
    expect(s.voting).toMatchObject({
      open: false,
      winnerOptionId: ids.porto,
      tiedOptionIds: [],
    });
    expect(named(s, "Porto").isWinner).toBe(true);
    expect(named(s, "Lisbon").isWinner).toBe(false);
  });

  it("waits for the organizer to break a tie, from the tied options only", async () => {
    const ids = await addTwo();
    state.userId = "a";
    need(await addOptionAction(groupA, { ...lisbon, destination: "Faro" }));
    state.userId = "c";
    need(await voteAction(groupA, ids.lisbon));
    state.userId = "d";
    need(await voteAction(groupA, ids.porto));
    state.userId = "a";
    let s = need(await closeVotingAction(groupA));
    expect(s.voting.open).toBe(false);
    expect(s.voting.winnerOptionId).toBeNull();
    expect(s.voting.tiedOptionIds.sort()).toEqual(
      [ids.lisbon, ids.porto].sort(),
    );

    const faro = named(s, "Faro").id;
    expect(failed(await chooseWinnerAction(groupA, faro))).toBe(
      "Pick one of the tied options.",
    );
    expect(failed(await chooseWinnerAction(groupA, 99999))).toBe(
      "Pick one of the tied options.",
    );
    state.userId = "c";
    expect(failed(await chooseWinnerAction(groupA, ids.lisbon))).toBe(
      organizerOnlyMessage,
    );
    state.userId = "a";
    s = need(await chooseWinnerAction(groupA, ids.porto));
    expect(s.voting).toMatchObject({
      winnerOptionId: ids.porto,
      tiedOptionIds: [],
    });
    expect(failed(await chooseWinnerAction(groupA, ids.lisbon))).toContain(
      "already",
    );
  });

  it("treats no votes as a tie among all options", async () => {
    const ids = await addTwo();
    state.userId = "a";
    const s = need(await closeVotingAction(groupA));
    expect(s.voting.tiedOptionIds.sort()).toEqual(
      [ids.lisbon, ids.porto].sort(),
    );
  });

  it("cannot close without options, or close twice", async () => {
    state.userId = "a";
    expect(failed(await closeVotingAction(groupA))).toContain("Add an option");
    await addTwo();
    need(await closeVotingAction(groupA));
    expect(failed(await closeVotingAction(groupA))).toBe("Voting is closed.");
  });

  it("allows no vote changes after close", async () => {
    const ids = await addTwo();
    state.userId = "c";
    need(await voteAction(groupA, ids.lisbon));
    state.userId = "a";
    need(await closeVotingAction(groupA));
    state.userId = "c";
    expect(failed(await voteAction(groupA, ids.porto))).toBe(
      "Voting is closed.",
    );
    expect(failed(await clearVoteAction(groupA))).toBe("Voting is closed.");
    state.userId = "d";
    expect(failed(await voteAction(groupA, ids.porto))).toBe(
      "Voting is closed.",
    );
    const rows = await connection.db.select().from(optionVotes);
    expect(rows.map((r) => [r.userId, r.optionId])).toEqual([
      ["c", ids.lisbon],
    ]);
  });

  it("allows no option to be added or deleted after close, but stays can change", async () => {
    const ids = await addTwo();
    state.userId = "a";
    need(await closeVotingAction(groupA));
    expect(
      failed(await addOptionAction(groupA, { ...lisbon, destination: "Faro" })),
    ).toContain("Voting is closed");
    expect(failed(await removeOptionAction(groupA, ids.porto))).toContain(
      "Voting is closed",
    );
    const s = need(await addStayAction(groupA, ids.lisbon, estimate));
    expect(named(s, "Lisbon").stays).toHaveLength(1);
    expect(s.options).toHaveLength(2);
  });

  it("reopens, clearing the winner and keeping the votes", async () => {
    const ids = await addTwo();
    state.userId = "c";
    need(await voteAction(groupA, ids.porto));
    state.userId = "a";
    expect(failed(await reopenVotingAction(groupA))).toBe(
      "Voting is still open.",
    );
    let s = need(await closeVotingAction(groupA));
    expect(s.voting.winnerOptionId).toBe(ids.porto);
    s = need(await reopenVotingAction(groupA));
    expect(s.voting).toMatchObject({ open: true, winnerOptionId: null });
    expect(named(s, "Porto").votes).toBe(1);
    expect(named(s, "Porto").isWinner).toBe(false);
    // Votes and options can change again.
    state.userId = "c";
    need(await voteAction(groupA, ids.lisbon));
    state.userId = "a";
    need(await addOptionAction(groupA, { ...lisbon, destination: "Faro" }));
  });

  it("clears votes and the winner when an option is deleted", async () => {
    const ids = await addTwo();
    state.userId = "c";
    need(await voteAction(groupA, ids.porto));
    state.userId = "a";
    need(await removeOptionAction(groupA, ids.porto));
    expect(await connection.db.select().from(optionVotes)).toEqual([]);
    // A stored winner that is deleted becomes empty.
    await connection.db
      .update(trips)
      .set({ winnerOptionId: ids.lisbon, votingClosedAt: null });
    await connection.db
      .delete(tripOptions)
      .where(eq(tripOptions.id, ids.lisbon));
    const [row] = await connection.db.select().from(trips);
    expect(row?.winnerOptionId).toBeNull();
  });

  it("drops a removed member's vote", async () => {
    const ids = await addTwo();
    state.userId = "c";
    need(await voteAction(groupA, ids.lisbon));
    state.userId = "a";
    const removed = await removeMemberAction(groupA, "c");
    expect(removed.ok).toBe(true);
    expect(named(await loadState(groupA), "Lisbon").votes).toBe(0);
  });
});

describe("message board", () => {
  it("is for members only", async () => {
    state.userId = "b";
    expect(failed(await postMessageAction(groupA, "hi"))).toBe(notFoundMessage);
    expect(await loadState(groupA)).toBeUndefined();
    state.userId = "c";
    need(await postMessageAction(groupA, "hi"));
    state.userId = "b";
    const other = await loadState(groupB);
    expect(other?.messages).toEqual([]);
    state.userId = undefined;
    await expect(postMessageAction(groupA, "hi")).rejects.toBeInstanceOf(
      Redirected,
    );
  });

  it("stores plain text as typed and shows the author and time only", async () => {
    state.userId = "c";
    const s = need(
      await postMessageAction(groupA, " <b>hi</b> & <script>x</script> "),
    );
    expect(s.messages).toHaveLength(1);
    const [m] = s.messages;
    expect(m).toMatchObject({
      author: "User c",
      body: "<b>hi</b> & <script>x</script>",
      canDelete: true,
    });
    expect(Object.keys(m ?? {}).sort()).toEqual(
      ["author", "body", "canDelete", "createdAt", "id"].sort(),
    );
    expect(new Date(m?.createdAt ?? "").getTime()).not.toBeNaN();
  });

  it("adds no private detail to messages or the state", async () => {
    state.userId = "c";
    need(
      await saveMyDetailsAction(groupA, {
        budget: "4242",
        dateRanges: [{ start: "2027-01-01", end: "2027-12-31" }],
        mustHaves: [],
        interests: ["secret-sauna"],
        niceToHaves: [],
        startingCity: "Hiddenville",
      }),
    );
    const s = need(await postMessageAction(groupA, "hello"));
    expect(JSON.stringify(s.messages)).not.toMatch(
      /4242|secret-sauna|Hiddenville/,
    );
    state.userId = "d";
    const seen = JSON.stringify(await loadState(groupA));
    expect(seen).not.toMatch(/4242|secret-sauna|Hiddenville/);
  });

  it("rejects empty and too long messages", async () => {
    state.userId = "c";
    expect(failed(await postMessageAction(groupA, "   "))).toContain("Write");
    expect(
      failed(await postMessageAction(groupA, "x".repeat(maxMessageLength + 1))),
    ).toContain("at most");
    need(await postMessageAction(groupA, "x".repeat(maxMessageLength)));
  });

  it("lets authors delete their own and the organizer delete any", async () => {
    state.userId = "c";
    let s = need(await postMessageAction(groupA, "from c"));
    const mine = s.messages[0]?.id ?? 0;
    state.userId = "d";
    s = need(await postMessageAction(groupA, "from d"));
    expect(s.messages.map((m) => [m.body, m.canDelete])).toEqual([
      ["from c", false],
      ["from d", true],
    ]);
    expect(failed(await removeMessageAction(groupA, mine))).toContain("cannot");
    state.userId = "c";
    s = need(await removeMessageAction(groupA, mine));
    expect(s.messages.map((m) => m.body)).toEqual(["from d"]);
  });

  it("lets the organizer delete anyone's message", async () => {
    state.userId = "c";
    const posted = need(await postMessageAction(groupA, "from c"));
    const id = posted.messages[0]?.id ?? 0;
    state.userId = "a";
    expect((await loadState(groupA))?.messages[0]?.canDelete).toBe(true);
    const s = need(await removeMessageAction(groupA, id));
    expect(s.messages).toEqual([]);
  });

  it("cannot delete a message on another group's board", async () => {
    state.userId = "c";
    const posted = need(await postMessageAction(groupA, "from c"));
    const id = posted.messages[0]?.id ?? 0;
    state.userId = "b";
    expect(failed(await removeMessageAction(groupB, id))).toContain("cannot");
    state.userId = "a";
    expect((await loadState(groupA))?.messages).toHaveLength(1);
  });

  it("shows a removed member's messages as from a former member", async () => {
    state.userId = "c";
    need(await postMessageAction(groupA, "bye"));
    state.userId = "a";
    expect((await removeMemberAction(groupA, "c")).ok).toBe(true);
    const s = await loadState(groupA);
    expect(s?.messages.map((m) => [m.author, m.body])).toEqual([
      ["A former member", "bye"],
    ]);
  });

  it("limits how fast one member can post", async () => {
    state.userId = "c";
    for (let i = 0; i < messageRateLimit.count; i++) {
      need(await postMessageAction(groupA, `message ${i}`));
    }
    expect(failed(await postMessageAction(groupA, "one too many"))).toContain(
      "too fast",
    );
    // Another member is not held back.
    state.userId = "d";
    need(await postMessageAction(groupA, "still fine"));
  });

  it("still counts deleted posts toward the limit, and keeps no text", async () => {
    state.userId = "c";
    for (let i = 0; i < messageRateLimit.count; i++) {
      const s = need(await postMessageAction(groupA, `message ${i}`));
      const id = s.messages.at(-1)?.id as number;
      expect(need(await removeMessageAction(groupA, id)).messages).toEqual([]);
    }
    expect(failed(await postMessageAction(groupA, "one too many"))).toContain(
      "too fast",
    );
    const stored = await connection.db.select().from(messageTable);
    expect(stored.map((row) => row.body)).toEqual(stored.map(() => ""));
  });
});
