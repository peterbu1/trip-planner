import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicOption, PublicState } from "../public-state.ts";
import { adultMessage } from "./ai/suggestions.ts";
import { type Connection, connectInMemory } from "./db.ts";
import { notFoundMessage } from "./groups.ts";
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
  createInviteAction,
  editCostItemAction,
  editOptionAction,
  editStayAction,
  editTravelAction,
  joinGroupAction,
  loadState,
  removeCostItemAction,
  removeOptionAction,
  removeStayAction,
  removeTravelAction,
  suggestDestinationsAction,
} = await import("./actions.ts");

let connection: Connection;
let group: string;
// "a" organizes the group; "c" and "d" are members; "x" is not in it.
const form = {
  startDate: "2027-06-01",
  endDate: "2027-06-05",
  confirmAdult: true,
};

beforeEach(async () => {
  vi.stubEnv("AI_SUGGESTIONS_FAKE", "1");
  vi.stubEnv("GEMINI_API_KEY", "");
  vi.stubEnv("AI_SUGGESTIONS_ENABLED", "");
  connection = await connectInMemory();
  state.db = connection.db;
  for (const id of ["a", "c", "d", "x"]) await insertUser(connection.db, id);
  group = await insertGroup(connection.db, "a", "A group");
  for (const id of ["c", "d"]) {
    state.userId = "a";
    const made = await createInviteAction(group);
    if (!made.ok) throw new Error(made.error);
    state.userId = id;
    const joined = await joinGroupAction(made.path.replace("/join/", ""));
    if (!joined.ok) throw new Error(joined.error);
  }
  state.userId = undefined;
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await connection.close();
});

async function ai(userId: string): Promise<PublicOption[]> {
  state.userId = userId;
  const s = await loadState(group);
  return (s?.options ?? []).filter((o) => o.aiGenerated);
}

async function suggest(userId: string): Promise<PublicState> {
  state.userId = userId;
  const result = await suggestDestinationsAction(group, form);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

describe("suggestDestinationsAction", () => {
  it("tells a non-member the group does not exist", async () => {
    state.userId = "x";
    expect(await suggestDestinationsAction(group, form)).toEqual({
      ok: false,
      error: notFoundMessage,
    });
    expect(await ai("a")).toHaveLength(0);
  });

  it("lets any member ask, and says what was added", async () => {
    state.userId = "c";
    const result = await suggestDestinationsAction(group, form);
    expect(result).toMatchObject({
      ok: true,
      message: "Added 3 AI suggestions.",
    });
    const options = await ai("d");
    expect(options).toHaveLength(3);
    for (const option of options) {
      expect(option).toMatchObject({
        suggestedBy: "AI suggestion",
        canEdit: true,
      });
      expect(option.pitch).toBeTruthy();
      expect(option.stays[0]).toMatchObject({ estimate: true, canEdit: true });
    }
  });

  it("asks for the 18 or older tick first", async () => {
    state.userId = "c";
    const noTick = { ...form, confirmAdult: false };
    expect(await suggestDestinationsAction(group, noTick)).toEqual({
      ok: false,
      error: adultMessage,
    });
    const before = await loadState(group);
    expect(before?.aiSuggestions).toEqual({
      available: true,
      message: null,
      needsAgeConfirmation: true,
    });
    await suggestDestinationsAction(group, form);
    const after = await loadState(group);
    expect(after?.aiSuggestions.needsAgeConfirmation).toBe(false);
    // Another member is still asked.
    state.userId = "d";
    expect((await loadState(group))?.aiSuggestions.needsAgeConfirmation).toBe(
      true,
    );
  });

  it("is off with a clear message when the switch is off or there is no key", async () => {
    state.userId = "c";
    vi.stubEnv("AI_SUGGESTIONS_ENABLED", "false");
    const off = await loadState(group);
    expect(off?.aiSuggestions).toMatchObject({ available: false });
    expect(off?.aiSuggestions.message).toContain("turned off");
    expect(await suggestDestinationsAction(group, form)).toMatchObject({
      ok: false,
    });

    vi.stubEnv("AI_SUGGESTIONS_ENABLED", "");
    vi.stubEnv("AI_SUGGESTIONS_FAKE", "");
    const none = await loadState(group);
    expect(none?.aiSuggestions.available).toBe(false);
    expect(none?.aiSuggestions.message).toContain("not set up");
    expect(await ai("c")).toHaveLength(0);
  });

  it("is refused in production without a key, even with the fake flag", async () => {
    vi.stubEnv("NODE_ENV", "production");
    state.userId = "c";
    expect((await loadState(group))?.aiSuggestions.available).toBe(false);
    expect(await suggestDestinationsAction(group, form)).toMatchObject({
      ok: false,
    });
  });

  it("refuses once voting is closed", async () => {
    state.userId = "a";
    const { closeVotingAction } = await import("./actions.ts");
    await closeVotingAction(group);
    state.userId = "c";
    const result = await suggestDestinationsAction(group, form);
    expect(result).toMatchObject({ ok: false });
    expect(await ai("c")).toHaveLength(0);
  });
});

describe("who can change AI rows", () => {
  it("lets any member edit and remove the option and what is under it", async () => {
    await suggestState();
    const [option] = await ai("c");
    if (!option) throw new Error("no option");
    const stay = option.stays[0];
    const cost = option.costs[0];
    const travel = option.travel[0];
    if (!stay || !cost || !travel) throw new Error("missing rows");

    state.userId = "d";
    expect(
      await editOptionAction(group, option.id, {
        destination: "Lisbon, edited",
        startDate: "2027-06-01",
        endDate: "2027-06-05",
        styles: "",
      }),
    ).toMatchObject({ ok: true });
    expect(
      await editStayAction(group, stay.id, {
        kind: "estimate",
        name: "Edited stay",
        priceLow: "100",
        priceHigh: "200",
        totalPrice: "",
        link: "",
        beds: "",
        amenities: "",
      }),
    ).toMatchObject({ ok: true });
    expect(
      await editCostItemAction(group, cost.id, {
        name: "Edited",
        category: "food",
        amount: "10",
        perPerson: true,
        optional: false,
      }),
    ).toMatchObject({ ok: true });
    expect(
      await editTravelAction(group, travel.id, {
        city: travel.city,
        mode: "drive",
        low: "5",
        high: "9",
      }),
    ).toMatchObject({ ok: true });

    expect(await removeTravelAction(group, travel.id)).toMatchObject({
      ok: true,
    });
    expect(await removeCostItemAction(group, cost.id)).toMatchObject({
      ok: true,
    });
    expect(await removeStayAction(group, stay.id)).toMatchObject({ ok: true });
    expect(await removeOptionAction(group, option.id)).toMatchObject({
      ok: true,
    });
    expect(await ai("d")).toHaveLength(2);
  });

  it("keeps the old rule for options people added", async () => {
    state.userId = "c";
    const added = await addOptionAction(group, {
      destination: "Rome",
      startDate: "2027-06-01",
      endDate: "2027-06-05",
      styles: "",
    });
    if (!added.ok) throw new Error(added.error);
    const rome = added.state.options.find((o) => o.destination === "Rome");
    if (!rome) throw new Error("no option");
    expect(rome).toMatchObject({ aiGenerated: false, canEdit: true });

    state.userId = "d";
    expect(await removeOptionAction(group, rome.id)).toMatchObject({
      ok: false,
    });
    state.userId = "a";
    expect(await removeOptionAction(group, rome.id)).toMatchObject({
      ok: true,
    });
  });

  it("does not let a member change a human row under an AI option unless it is theirs", async () => {
    await suggestState();
    const [option] = await ai("c");
    if (!option) throw new Error("no option");
    state.userId = "c";
    const { addCostItemAction } = await import("./actions.ts");
    const added = await addCostItemAction(group, option.id, {
      name: "Mine",
      category: "food",
      amount: "20",
      perPerson: true,
      optional: false,
    });
    if (!added.ok) throw new Error(added.error);
    const mine = added.state.options
      .find((o) => o.id === option.id)
      ?.costs.find((c) => c.name === "Mine");
    if (!mine) throw new Error("no cost");
    state.userId = "d";
    // Rows with an author keep the author-or-organizer rule.
    const denied = await removeCostItemAction(group, mine.id);
    expect(denied).toMatchObject({ ok: false });
    state.userId = "c";
    expect(await removeCostItemAction(group, mine.id)).toMatchObject({
      ok: true,
    });
  });
});

describe("what the group sees", () => {
  it("has no starting city, interest or quota in the public state", async () => {
    state.userId = "c";
    const { saveMyDetailsAction } = await import("./actions.ts");
    const saved = await saveMyDetailsAction(group, {
      budget: "87654",
      dateRanges: [{ start: "2027-06-01", end: "2027-06-30" }],
      mustHaves: [],
      niceToHaves: [],
      interests: ["secret-interest"],
      ruledOutPlaces: ["Secretville"],
      startingCity: "Secretcity",
    });
    expect(saved).toMatchObject({ ok: true });
    const s = await suggest("c");
    const text = JSON.stringify(s);
    for (const secret of [
      "secret-must",
      "secret-interest",
      "Secretville",
      "87654",
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(Object.keys(s.aiSuggestions).sort()).toEqual([
      "available",
      "message",
      "needsAgeConfirmation",
    ]);
  });
});

// Adds the three AI options as member "c".
async function suggestState() {
  state.userId = "c";
  return suggestDestinationsAction(group, form);
}
