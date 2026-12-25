import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Connection, connectInMemory } from "../db.ts";
import {
  addFriend,
  createOption,
  ensureTrip,
  listCostItems,
  listOptions,
  publicState,
  type Trip,
} from "../repo.ts";
import {
  aiUsage,
  costItems,
  groups,
  travelEstimates,
  trips,
} from "../schema.ts";
import { insertGroup, insertUser } from "../test-support.ts";
import { type AiSettings, noKeyMessage, readAiSettings } from "./config.ts";
import {
  type SuggestionProvider,
  type SuggestionRequest,
  SuggestionServiceError,
} from "./provider.ts";
import {
  adultMessage,
  appDayMessage,
  checkSuggestion,
  datesMessage,
  failedMessage,
  groupDayMessage,
  groupTotalMessage,
  noRoomMessage,
  nothingUsableMessage,
  plainText,
  type RawSuggestRequest,
  requestSuggestions,
  timeoutMessage,
} from "./suggestions.ts";

let connection: Connection;
let trip: Trip;
let groupId: string;
const me = "user-a";

const base: AiSettings = readAiSettings({ GEMINI_API_KEY: "k" });
const production: AiSettings = readAiSettings({
  GEMINI_API_KEY: "k",
  NODE_ENV: "production",
});
const form: RawSuggestRequest = {
  startDate: "2027-06-01",
  endDate: "2027-06-05",
  confirmAdult: true,
};

function good(destination: string, extra: Record<string, unknown> = {}) {
  return {
    destination,
    pitch: `Why ${destination} is fun.`,
    styles: ["food"],
    stay: { low: 900, high: 1500 },
    travel: [
      { city: "Boston", mode: "drive", low: 40, high: 90 },
      { city: "denver", mode: "fly", low: 200, high: 400 },
      { city: "Philadelphia", mode: "fly", low: 150, high: 300 },
    ],
    food: { low: 100, high: 250 },
    activities: { low: 50, high: 200 },
    ...extra,
  };
}

function fake(answer: unknown) {
  const calls: SuggestionRequest[] = [];
  const provider: SuggestionProvider = {
    async suggest(input) {
      calls.push(input);
      return answer;
    },
  };
  return { provider, calls };
}

const three = {
  suggestions: [good("Lisbon"), good("Kyoto"), good("Cusco")],
};

function ask(
  provider: SuggestionProvider | undefined,
  settings: AiSettings = base,
  raw: RawSuggestRequest = form,
  now = new Date("2027-01-10T12:00:00Z"),
) {
  return requestSuggestions(connection.db, trip, me, raw, {
    settings,
    provider,
    now,
  });
}

beforeEach(async () => {
  connection = await connectInMemory();
  await insertUser(connection.db, me);
  groupId = await insertGroup(connection.db, me);
  trip = await ensureTrip(connection.db, groupId);
  // Made-up private details that must never reach the model.
  await addFriend(connection.db, trip.id, {
    name: "Sentinel Sam",
    maxBudget: 98765,
    availableWeekends: [],
    dateRanges: [{ start: "2027-06-01", end: "2027-06-30" }],
    mustHaves: ["secret-hot-tub"],
    niceToHaves: ["private-nice"],
    ruledOutPlaces: ["Nowhereville"],
    interests: ["Hiking", "food"],
    startingCity: "Boston",
  });
  await addFriend(connection.db, trip.id, {
    name: "Other Olive",
    maxBudget: 87654,
    availableWeekends: [],
    dateRanges: [{ start: "2027-06-01", end: "2027-06-30" }],
    mustHaves: [],
    niceToHaves: [],
    interests: ["food"],
    startingCity: " boston ",
  });
  await addFriend(connection.db, trip.id, {
    name: "Third Theo",
    maxBudget: 76543,
    availableWeekends: [],
    mustHaves: [],
    niceToHaves: [],
    startingCity: "Denver",
  });
});

afterEach(async () => {
  await connection.close();
});

describe("what the model is sent", () => {
  it("is only dates, distinct sorted cities and interests", async () => {
    const { provider, calls } = fake(three);
    expect(await ask(provider)).toMatchObject({ ok: true, added: 3 });
    expect(calls).toEqual([
      {
        startDate: "2027-06-01",
        endDate: "2027-06-05",
        // The default city is public, so it is always listed. Boston appears
        // once, with no count.
        cities: ["Boston", "Denver", "Philadelphia"],
        interests: ["food", "hiking"],
        count: 3,
      },
    ]);
    const sent = JSON.stringify(calls);
    for (const secret of [
      "Sentinel",
      "Olive",
      "Theo",
      "98765",
      "87654",
      "hot-tub",
      "private-nice",
      "Nowhereville",
      "example.test",
      me,
      groupId,
    ]) {
      expect(sent).not.toContain(secret);
    }
  });

  it("leaves out an interest or city that looks like a link or markup", async () => {
    await addFriend(connection.db, trip.id, {
      name: "Tricky Tam",
      maxBudget: 1000,
      availableWeekends: [],
      mustHaves: [],
      niceToHaves: [],
      interests: ["visit http://evil.example/x", "<b>bold</b>", "ok one"],
      startingCity: "see www.evil.example",
    });
    const { provider, calls } = fake(three);
    await ask(provider);
    expect(calls[0]?.interests).toEqual(["food", "hiking", "ok one"]);
    expect(calls[0]?.cities).toEqual(["Boston", "Denver", "Philadelphia"]);
  });
});

describe("saving suggestions", () => {
  it("adds three AI options with a stay, travel and costs", async () => {
    const before = (await listOptions(connection.db, trip.id)).length;
    const { provider } = fake(three);
    expect(await ask(provider)).toEqual({ ok: true, added: 3, dropped: 0 });
    const options = await listOptions(connection.db, trip.id);
    expect(options).toHaveLength(before + 3);
    const lisbon = options.find((o) => o.destination === "Lisbon");
    expect(lisbon).toMatchObject({
      aiGenerated: true,
      pitch: "Why Lisbon is fun.",
      createdBy: null,
      startDate: "2027-06-01",
      endDate: "2027-06-05",
      styles: ["food"],
    });

    const state = await publicState(connection.db, trip, {
      userId: me,
      isOrganizer: true,
    });
    const option = state.options.find((o) => o.destination === "Lisbon");
    expect(option).toMatchObject({
      aiGenerated: true,
      suggestedBy: "AI suggestion",
    });
    expect(option?.stays).toMatchObject([
      { estimate: true, priceLow: 900, priceHigh: 1500, beds: null },
    ]);
    // One estimate per sent city, using the sent spelling of the name.
    expect(option?.travel.map((t) => [t.city, t.high])).toEqual([
      ["Boston", 90],
      ["Denver", 400],
      ["Philadelphia", 300],
    ]);
    expect(
      option?.costs.map((c) => [c.category, c.amount, c.perPerson]),
    ).toEqual([
      ["food", 250, true],
      ["activity", 200, true],
    ]);
    expect(option?.costs[0]?.name).toContain("estimate $100 to $250");
  });

  it("shows no city or interest as belonging to anyone", async () => {
    await ask(fake(three).provider);
    const state = await publicState(connection.db, trip, {
      userId: me,
      isOrganizer: true,
    });
    const text = JSON.stringify(state.options.filter((o) => o.aiGenerated));
    for (const word of ["Sentinel", "Olive", "Theo", "hiking", "belongs"]) {
      expect(text).not.toContain(word);
    }
    expect(JSON.stringify(state)).not.toContain("98765");
  });

  it("drops bad suggestions and says how many", async () => {
    const answer = {
      suggestions: [
        good("Lisbon"),
        good("Negative", { stay: { low: -5, high: 100 } }),
        good("Backwards", { food: { low: 300, high: 100 } }),
        good("Huge", { activities: { low: 1, high: 9_999_999 } }),
        good("Linky", { pitch: "Book at https://evil.example now" }),
        good("<script>x</script>"),
        good("x".repeat(101)),
        good("Lisbon"),
        "not an object",
        null,
      ],
    };
    // Only the room for three is used, but the valid ones are kept.
    const result = await ask(fake(answer).provider);
    expect(result).toEqual({ ok: true, added: 1, dropped: 9 });
    const names = (await listOptions(connection.db, trip.id)).filter(
      (o) => o.aiGenerated,
    );
    expect(names.map((o) => o.destination)).toEqual(["Lisbon"]);
  });

  it("drops a suggestion that repeats an option the group has", async () => {
    await createOption(connection.db, trip.id, {
      destination: "  lisbon ",
      startDate: null,
      endDate: null,
      styles: [],
    });
    const result = await ask(fake(three).provider);
    expect(result).toEqual({ ok: true, added: 2, dropped: 1 });
  });

  it("ignores a city the model made up", async () => {
    const answer = {
      suggestions: [
        good("Lisbon", {
          travel: [
            { city: "Atlantis", mode: "fly", low: 1, high: 2 },
            { city: "Boston", mode: "drive", low: 40, high: 90 },
            { city: "Denver", mode: "fly", low: 200, high: 400 },
            { city: "Philadelphia", mode: "fly", low: 150, high: 300 },
          ],
        }),
      ],
    };
    await ask(fake(answer).provider);
    const rows = await connection.db.select().from(travelEstimates);
    expect(rows.map((r) => r.city).sort()).toEqual([
      "Boston",
      "Denver",
      "Philadelphia",
    ]);
  });

  it("drops a suggestion that has no fare for a sent city", async () => {
    const short = good("Lisbon", {
      travel: [{ city: "Boston", mode: "drive", low: 40, high: 90 }],
    });
    expect(
      await ask(fake({ suggestions: [short, good("Kyoto")] }).provider),
    ).toMatchObject({ ok: true, added: 1, dropped: 1 });
  });

  it("fails, but counts the request, when nothing is usable", async () => {
    const answer = { suggestions: [good("Bad", { stay: "free" })] };
    expect(await ask(fake(answer).provider, production)).toEqual({
      ok: false,
      error: nothingUsableMessage,
    });
    expect(await connection.db.select().from(aiUsage)).toHaveLength(1);
    for (const junk of [null, 5, "x", {}, { suggestions: "no" }]) {
      expect(await ask(fake(junk).provider)).toEqual({
        ok: false,
        error: nothingUsableMessage,
      });
    }
  });

  it("adds nothing when voting is closed", async () => {
    await connection.db
      .update(trips)
      .set({ votingClosedAt: new Date() })
      .where(eq(trips.id, trip.id));
    const { provider, calls } = fake(three);
    expect(await ask(provider)).toMatchObject({ ok: false });
    expect(calls).toHaveLength(0);
  });

  it("stops at the option cap", async () => {
    const make = (n: number) =>
      createOption(connection.db, trip.id, {
        destination: `Filler ${n}`,
        startDate: null,
        endDate: null,
        styles: [],
      });
    // The sample option is one: eight more leave room for one.
    for (let n = 0; n < 8; n++) await make(n);
    const { provider, calls } = fake(three);
    // The model gave three anyway: the two that do not fit are left out.
    expect(await ask(provider)).toEqual({ ok: true, added: 1, dropped: 2 });
    expect(calls[0]?.count).toBe(1);
    expect(await listOptions(connection.db, trip.id)).toHaveLength(10);

    const again = fake(three);
    expect(await ask(again.provider)).toEqual({
      ok: false,
      error: noRoomMessage,
    });
    expect(again.calls).toHaveLength(0);
  });

  it("checks the dates before anything else", async () => {
    const { provider, calls } = fake(three);
    for (const bad of [
      { ...form, startDate: "" },
      { ...form, endDate: "2027-02-30" },
      { ...form, startDate: "2027-06-09" },
      { startDate: 5, endDate: null } as unknown as RawSuggestRequest,
    ]) {
      expect(await ask(provider, base, bad)).toEqual({
        ok: false,
        error: datesMessage,
      });
    }
    expect(calls).toHaveLength(0);
  });
});

describe("the 18 or older confirmation", () => {
  it("is required once, then remembered on the server", async () => {
    const { provider, calls } = fake(three);
    const noTick = { ...form, confirmAdult: false };
    expect(await ask(provider, base, noTick)).toEqual({
      ok: false,
      error: adultMessage,
    });
    expect(calls).toHaveLength(0);
    expect(await ask(provider, base, form)).toMatchObject({ ok: true });
    // Later requests need no tick.
    const again = fake({ suggestions: [good("Reykjavik")] });
    expect(await ask(again.provider, base, noTick)).toMatchObject({ ok: true });
  });

  it("does not carry over to another user", async () => {
    await ask(fake(three).provider);
    await insertUser(connection.db, "user-b");
    const result = await requestSuggestions(
      connection.db,
      trip,
      "user-b",
      { ...form, confirmAdult: false },
      { settings: base, provider: fake(three).provider },
    );
    expect(result).toEqual({ ok: false, error: adultMessage });
  });
});

describe("the off switch and the key", () => {
  it("makes no call when off or without a key", async () => {
    const { provider, calls } = fake(three);
    const off = readAiSettings({
      GEMINI_API_KEY: "k",
      AI_SUGGESTIONS_ENABLED: "false",
    });
    expect(await ask(provider, off)).toMatchObject({ ok: false });
    expect(await ask(provider, readAiSettings({}))).toEqual({
      ok: false,
      error: noKeyMessage,
    });
    expect(await ask(undefined, base)).toMatchObject({ ok: false });
    expect(calls).toHaveLength(0);
  });
});

describe("limits", () => {
  const usage = () => connection.db.select().from(aiUsage);

  it("stops a group after its daily limit, and resets the next day", async () => {
    const { provider } = fake({ suggestions: [good("Lisbon")] });
    for (let n = 0; n < 3; n++) {
      const answer = { suggestions: [good(`Place ${n}`)] };
      expect(await ask(fake(answer).provider, production)).toMatchObject({
        ok: true,
      });
    }
    const blocked = await ask(provider, production);
    expect(blocked).toEqual({ ok: false, error: groupDayMessage(3) });
    expect(blocked.ok === false && blocked.error).toContain("daily");

    const tomorrow = new Date("2027-01-11T01:00:00Z");
    const next = fake({ suggestions: [good("Next day")] });
    expect(await ask(next.provider, production, form, tomorrow)).toMatchObject({
      ok: true,
    });
  });

  it("stops a group after its total", async () => {
    const settings = { ...production, groupPerDay: 100, groupTotal: 4 };
    for (let n = 0; n < 4; n++) {
      const day = new Date(`2027-01-${10 + n}T12:00:00Z`);
      const answer = { suggestions: [good(`Place ${n}`)] };
      expect(
        await ask(fake(answer).provider, settings, form, day),
      ).toMatchObject({ ok: true });
    }
    expect(
      await ask(fake(three).provider, settings, form, new Date("2027-02-01")),
    ).toEqual({ ok: false, error: groupTotalMessage(4) });
  });

  it("stops the whole app after its daily limit", async () => {
    const settings = { ...production, appPerDay: 2 };
    await insertUser(connection.db, "user-c");
    const otherGroup = await insertGroup(connection.db, "user-c");
    const otherTrip = await ensureTrip(connection.db, otherGroup);
    const now = new Date("2027-01-10T12:00:00Z");
    const deps = (answer: unknown) => ({
      settings,
      provider: fake(answer).provider,
      now,
    });
    const answer = { suggestions: [good("Lisbon")] };
    expect(
      await requestSuggestions(
        connection.db,
        otherTrip,
        "user-c",
        form,
        deps(answer),
      ),
    ).toMatchObject({ ok: true });
    expect(
      await requestSuggestions(connection.db, trip, me, form, deps(answer)),
    ).toMatchObject({ ok: true });
    expect(
      await requestSuggestions(connection.db, trip, me, form, deps(answer)),
    ).toEqual({ ok: false, error: appDayMessage });
  });

  it("has no limit outside production, and counts nothing", async () => {
    for (let n = 0; n < 5; n++) {
      const answer = { suggestions: [good(`Place ${n}`)] };
      expect(await ask(fake(answer).provider)).toMatchObject({ ok: true });
    }
    expect(await usage()).toHaveLength(0);
  });

  it("counts a call in production, with no user or content", async () => {
    await ask(fake(three).provider, production);
    const rows = await usage();
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0] ?? {}).sort()).toEqual([
      "createdAt",
      "day",
      "groupId",
      "id",
    ]);
    expect(rows[0]).toMatchObject({ groupId, day: "2027-01-10" });
  });

  it("does not count a call that fails", async () => {
    const broken: SuggestionProvider = {
      async suggest() {
        throw new Error("secret internal detail");
      },
    };
    expect(await ask(broken, production)).toEqual({
      ok: false,
      error: failedMessage,
    });
    const clear: SuggestionProvider = {
      async suggest() {
        throw new SuggestionServiceError("Safe words.");
      },
    };
    expect(await ask(clear, production)).toEqual({
      ok: false,
      error: "Safe words.",
    });
    expect(await usage()).toHaveLength(0);
  });

  it("counts two requests at the same moment only once each", async () => {
    const settings = { ...production, groupPerDay: 1 };
    const answer = { suggestions: [good("Lisbon")] };
    const results = await Promise.all([
      ask(fake(answer).provider, settings),
      ask(fake(answer).provider, settings),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });
});

describe("the timeout", () => {
  it("stops waiting, aborts the call and still counts it", async () => {
    let aborted = false;
    const slow: SuggestionProvider = {
      suggest: (_input, signal) =>
        new Promise((_resolve, _reject) => {
          signal.addEventListener("abort", () => {
            aborted = true;
          });
        }),
    };
    const settings = { ...production, timeoutMs: 20 };
    expect(await ask(slow, settings)).toEqual({
      ok: false,
      error: timeoutMessage,
    });
    expect(aborted).toBe(true);
    expect(await connection.db.select().from(aiUsage)).toHaveLength(1);
  });
});

describe("cascades", () => {
  it("removes usage and costs with the group", async () => {
    await ask(fake(three).provider, production);
    await connection.db.delete(groups).where(eq(groups.id, groupId));
    expect(await connection.db.select().from(aiUsage)).toHaveLength(0);
    expect(await connection.db.select().from(costItems)).toHaveLength(0);
    expect(await listCostItems(connection.db, trip.id)).toHaveLength(0);
  });
});

describe("checkSuggestion and plainText", () => {
  const request = {
    startDate: "2027-06-01",
    endDate: "2027-06-05",
    cities: ["Boston"],
  };

  it("accepts a good suggestion and rounds prices to whole dollars", () => {
    const checked = checkSuggestion(
      good("Lisbon", { stay: { low: 899.6, high: 1500.2 } }),
      request,
    );
    expect(checked?.stay).toMatchObject({ priceLow: 900, priceHigh: 1500 });
    expect(checked?.travel.map((t) => t.city)).toEqual(["Boston"]);
  });

  it("rejects bad travel for a sent city, a bad mode and non-numbers", () => {
    const bad = [
      { travel: [{ city: "Boston", mode: "teleport", low: 1, high: 2 }] },
      { travel: [{ city: "Boston", mode: "fly", low: 9, high: 2 }] },
      { travel: [{ city: "Boston", mode: "fly", low: "1", high: 2 }] },
      { travel: [5] },
      { styles: ["a, b"] },
      { styles: [3] },
      { stay: { low: Number.NaN, high: 5 } },
    ];
    for (const extra of bad) {
      expect(checkSuggestion(good("Lisbon", extra), request)).toBeUndefined();
    }
  });

  it("allows plain text only", () => {
    expect(plainText("  A  quiet   town ", 50)).toBe("A quiet town");
    for (const bad of [
      "",
      "   ",
      5,
      "a".repeat(51),
      "<b>x</b>",
      "see http://x.y",
      "go to www.example.test",
      "example.com is nice",
      "back`tick",
    ]) {
      expect(plainText(bad, 50)).toBeUndefined();
    }
  });
});
