import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicOption, PublicState } from "../public-state.ts";
import { type Connection, connectInMemory } from "./db.ts";
import { notFoundMessage } from "./groups.ts";
import {
  createOption,
  ensureTrip,
  listCostItems,
  listOptions,
  listStays,
} from "./repo.ts";
import { costItems, stays as stayTable, travelEstimates } from "./schema.ts";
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

const actions = await import("./actions.ts");
const {
  addCostItemAction,
  addListingAction,
  addOptionAction,
  addStayAction,
  addTravelAction,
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
  saveMyDetailsAction,
} = actions;

let connection: Connection;
// "a" organizes groupA. "c" and "d" are members of it. "b" organizes groupB
// and is not in groupA.
let groupA: string;
let groupB: string;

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
  state.userId = undefined;
});

afterEach(async () => {
  await connection.close();
});

const lisbon = {
  destination: "Lisbon",
  startDate: "2027-06-10",
  endDate: "2027-06-14",
  styles: "beach, food",
};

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

const listing = {
  name: "Sea Villa",
  totalPrice: "700",
  link: "https://example.test/villa",
  beds: "6",
  amenities: "parking",
};

const dinner = {
  name: "Dinner",
  category: "food",
  amount: "90",
  perPerson: false,
  optional: false,
};

const lisbonTravel = { city: "Boston", mode: "fly", low: "100", high: "300" };

function need(result: { ok: boolean }): PublicState {
  const r = result as
    | { ok: true; state: PublicState }
    | { ok: false; error: string };
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function optionNamed(s: PublicState | undefined, name: string): PublicOption {
  const found = s?.options.find((o) => o.destination === name);
  if (!found) throw new Error(`No option ${name}`);
  return found;
}

// Signs in as `userId` and adds Lisbon, returning its id.
async function addLisbon(userId: string, group = groupA): Promise<number> {
  state.userId = userId;
  return optionNamed(need(await addOptionAction(group, lisbon)), "Lisbon").id;
}

describe("options", () => {
  it("starts a trip with one option, the sample", async () => {
    state.userId = "c";
    const s = await loadState(groupA);
    expect(s?.options.map((o) => o.destination)).toEqual(["Lake country"]);
    expect(s?.options[0]?.suggestedBy).toBe("A former member");
  });

  it("lets any member add an option, showing who suggested it", async () => {
    state.userId = "c";
    const s = need(await addOptionAction(groupA, lisbon));
    expect(optionNamed(s, "Lisbon")).toMatchObject({
      startDate: "2027-06-10",
      endDate: "2027-06-14",
      styles: ["beach", "food"],
      suggestedBy: "User c",
      canEdit: true,
    });
    // Others see the name, but cannot edit it.
    state.userId = "d";
    expect(optionNamed(await loadState(groupA), "Lisbon")).toMatchObject({
      suggestedBy: "User c",
      canEdit: false,
    });
    state.userId = "a";
    expect(optionNamed(await loadState(groupA), "Lisbon").canEdit).toBe(true);
  });

  it("refuses bad input and adds nothing", async () => {
    state.userId = "c";
    for (const bad of [
      { ...lisbon, destination: "" },
      { ...lisbon, endDate: "2027-06-01" },
      { ...lisbon, startDate: "soon" },
    ]) {
      expect((await addOptionAction(groupA, bad)).ok).toBe(false);
    }
    expect((await loadState(groupA))?.options).toHaveLength(1);
  });

  it("allows at most 10 options per group", async () => {
    state.userId = "c";
    for (let i = 1; i < 10; i++) {
      need(
        await addOptionAction(groupA, { ...lisbon, destination: `Spot ${i}` }),
      );
    }
    const over = await addOptionAction(groupA, lisbon);
    expect(over).toEqual({
      ok: false,
      error: "A group can compare at most 10 options.",
    });
    expect((await loadState(groupA))?.options).toHaveLength(10);
    // Another group has its own count.
    state.userId = "b";
    expect((await addOptionAction(groupB, lisbon)).ok).toBe(true);
  });

  it("lets the creator and the organizer edit, and no one else", async () => {
    const id = await addLisbon("c");
    const edit = { ...lisbon, destination: "Porto" };
    state.userId = "d";
    expect(await editOptionAction(groupA, id, edit)).toEqual({
      ok: false,
      error: actionsForbidden(),
    });
    state.userId = "c";
    expect(
      optionNamed(need(await editOptionAction(groupA, id, edit)), "Porto"),
    );
    state.userId = "a";
    expect(
      optionNamed(
        need(
          await editOptionAction(groupA, id, { ...edit, destination: "Faro" }),
        ),
        "Faro",
      ).suggestedBy,
    ).toBe("User c");
  });

  it("lets only the organizer change the sample option", async () => {
    state.userId = "c";
    const sample = (await loadState(groupA))?.options[0] as PublicOption;
    expect(sample.canEdit).toBe(false);
    expect((await removeOptionAction(groupA, sample.id)).ok).toBe(false);
    expect((await editOptionAction(groupA, sample.id, lisbon)).ok).toBe(false);
    state.userId = "a";
    expect((await editOptionAction(groupA, sample.id, lisbon)).ok).toBe(true);
  });

  it("deletes an option with everything under it, for its creator or the organizer", async () => {
    const id = await addLisbon("c");
    need(await addStayAction(groupA, id, estimate));
    need(await addCostItemAction(groupA, id, dinner));
    need(await addTravelAction(groupA, id, lisbonTravel));
    const [trip] = await connection.db.query.trips.findMany();
    expect(await listStays(connection.db, trip?.id as number)).toHaveLength(5);

    state.userId = "d";
    expect((await removeOptionAction(groupA, id)).ok).toBe(false);
    state.userId = "c";
    const after = need(await removeOptionAction(groupA, id));
    expect(after.options.map((o) => o.destination)).toEqual(["Lake country"]);
    expect(await listStays(connection.db, trip?.id as number)).toHaveLength(4);
    expect(await connection.db.select().from(travelEstimates)).toEqual([]);
    const items = await connection.db.select().from(costItems);
    expect(items.map((i) => i.name)).not.toContain("Dinner");

    // The organizer can delete one someone else added.
    const other = await addLisbon("d");
    state.userId = "a";
    expect((await removeOptionAction(groupA, other)).ok).toBe(true);
  });

  it("keeps a group out of another group's options", async () => {
    const id = await addLisbon("c");
    // No one outside the group can reach anything.
    state.userId = "b";
    for (const result of [
      await addOptionAction(groupA, lisbon),
      await editOptionAction(groupA, id, lisbon),
      await removeOptionAction(groupA, id),
      await addStayAction(groupA, id, estimate),
      await addTravelAction(groupA, id, lisbonTravel),
      await addCostItemAction(groupA, id, dinner),
    ]) {
      expect(result).toEqual({ ok: false, error: notFoundMessage });
    }
    // Naming A's option through B's own group reaches nothing, even as B's
    // organizer.
    for (const result of [
      await editOptionAction(groupB, id, lisbon),
      await removeOptionAction(groupB, id),
      await addStayAction(groupB, id, estimate),
      await addTravelAction(groupB, id, lisbonTravel),
      await addCostItemAction(groupB, id, dinner),
    ]) {
      expect(result.ok).toBe(false);
    }
    state.userId = "a";
    const lisbonNow = optionNamed(await loadState(groupA), "Lisbon");
    expect(lisbonNow).toMatchObject({ destination: "Lisbon" });
    expect(lisbonNow.stays).toEqual([]);
    expect(lisbonNow.travel).toEqual([]);
    expect(lisbonNow.costs).toEqual([]);
  });

  it("rejects every option action when signed out", async () => {
    state.userId = undefined;
    for (const call of [
      () => addOptionAction(groupA, lisbon),
      () => editOptionAction(groupA, 1, lisbon),
      () => removeOptionAction(groupA, 1),
      () => addStayAction(groupA, 1, estimate),
      () => editStayAction(groupA, 1, estimate),
      () => addListingAction(groupA, 1, listing),
      () => removeStayAction(groupA, 1),
      () => addTravelAction(groupA, 1, lisbonTravel),
      () => editTravelAction(groupA, 1, lisbonTravel),
      () => removeTravelAction(groupA, 1),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(Redirected);
    }
  });

  it("keeps an option with no dates editable and its plans safe", async () => {
    // Like an option migrated from a trip whose dates could not be derived.
    const undated = await createOption(
      connection.db,
      (await ensureTrip(connection.db, groupA)).id,
      { destination: "Old trip", startDate: null, endDate: null, styles: [] },
    );
    state.userId = "c";
    need(await addStayAction(groupA, undated.id, estimate));
    const friend = need(
      await saveMyDetailsAction(groupA, {
        budget: "5000",
        dateRanges: [{ start: "2027-01-01", end: "2027-12-31" }],
        mustHaves: [],
        niceToHaves: [],
      }),
    );
    const old = optionNamed(friend, "Old trip");
    expect(old.startDate).toBeNull();
    expect(old.plans).toEqual([]);
    expect(old.blockers.join("\n")).toContain("no dates yet");

    state.userId = "a";
    const fixed = need(
      await editOptionAction(groupA, undated.id, {
        ...lisbon,
        destination: "Old trip",
      }),
    );
    expect(optionNamed(fixed, "Old trip").plans.length).toBeGreaterThan(0);
  });
});

function actionsForbidden(): string {
  return "Only the person who added this, or the organizer, can change it.";
}

describe("stays", () => {
  it("lets any member add an estimate to any option, labelled as one", async () => {
    const id = await addLisbon("c");
    state.userId = "d";
    const s = need(await addStayAction(groupA, id, estimate));
    const [stay] = optionNamed(s, "Lisbon").stays;
    expect(stay).toMatchObject({
      name: "Beach house",
      estimate: true,
      priceLow: 500,
      priceHigh: 900,
      link: null,
      beds: null,
      amenities: null,
      canEdit: true,
    });
  });

  it("lets only the adder and the organizer edit or remove a stay", async () => {
    const id = await addLisbon("c");
    state.userId = "d";
    const stayId = optionNamed(
      need(await addStayAction(groupA, id, estimate)),
      "Lisbon",
    ).stays[0]?.id as number;
    const edit = { ...estimate, priceHigh: "950" };

    state.userId = "c";
    // The option's creator does not own a stay someone else added.
    expect(await editStayAction(groupA, stayId, edit)).toEqual({
      ok: false,
      error: actionsForbidden(),
    });
    expect((await removeStayAction(groupA, stayId)).ok).toBe(false);
    state.userId = "d";
    expect(
      optionNamed(need(await editStayAction(groupA, stayId, edit)), "Lisbon")
        .stays[0],
    ).toMatchObject({ priceHigh: 950 });
    state.userId = "a";
    expect(
      optionNamed(need(await removeStayAction(groupA, stayId)), "Lisbon").stays,
    ).toEqual([]);
  });

  it("turns an estimate into the real listing, as the same stay", async () => {
    const id = await addLisbon("c");
    const stayId = optionNamed(
      need(await addStayAction(groupA, id, estimate)),
      "Lisbon",
    ).stays[0]?.id as number;

    // Any member can add the listing, not only the one who made the estimate.
    state.userId = "d";
    const s = need(await addListingAction(groupA, stayId, listing));
    const lisbonStays = optionNamed(s, "Lisbon").stays;
    expect(lisbonStays).toHaveLength(1);
    expect(lisbonStays[0]).toEqual({
      id: stayId,
      name: "Sea Villa",
      estimate: false,
      priceLow: null,
      priceHigh: 700,
      link: "https://example.test/villa",
      beds: 6,
      amenities: ["parking"],
      // Adding the listing does not take the stay over from its adder.
      canEdit: false,
    });
    // It is real now, so a second listing is refused.
    expect((await addListingAction(groupA, stayId, listing)).ok).toBe(false);
    // The stored row is still one row.
    expect(await connection.db.select().from(stayTable)).toHaveLength(5);
  });

  it("refuses a listing without a safe link", async () => {
    const id = await addLisbon("c");
    const stayId = optionNamed(
      need(await addStayAction(groupA, id, estimate)),
      "Lisbon",
    ).stays[0]?.id as number;
    for (const link of ["javascript:alert(1)", "", "ftp://a.test", "a.test"]) {
      expect(
        (await addListingAction(groupA, stayId, { ...listing, link })).ok,
      ).toBe(false);
    }
    expect(
      optionNamed(await loadState(groupA), "Lisbon").stays[0],
    ).toMatchObject({ estimate: true });
  });

  it("allows at most 20 stays per option", async () => {
    const id = await addLisbon("c");
    for (let i = 0; i < 20; i++) {
      need(await addStayAction(groupA, id, { ...estimate, name: `Stay ${i}` }));
    }
    expect(await addStayAction(groupA, id, estimate)).toEqual({
      ok: false,
      error: "An option can hold at most 20 stays.",
    });
    // The sample option has its own count.
    const sample = (await loadState(groupA))?.options[0] as PublicOption;
    expect((await addStayAction(groupA, sample.id, estimate)).ok).toBe(true);
  });

  it("never fetches or rewrites a link", async () => {
    const fetched = vi.spyOn(globalThis, "fetch");
    const id = await addLisbon("c");
    const stayId = optionNamed(
      need(await addStayAction(groupA, id, estimate)),
      "Lisbon",
    ).stays[0]?.id as number;
    need(await addListingAction(groupA, stayId, listing));
    expect(fetched).not.toHaveBeenCalled();
    const rows = await listStays(connection.db, 1);
    expect(rows.find((s) => s.name === "Sea Villa")?.link).toBe(
      "https://example.test/villa",
    );
    fetched.mockRestore();
  });

  it("shows only safe links, even if an unsafe one got stored", async () => {
    const id = await addLisbon("c");
    await connection.db.insert(stayTable).values({
      optionId: id,
      name: "Sneaky",
      kind: "listing",
      totalPrice: 100,
      beds: 2,
      amenities: [],
      link: "javascript:alert(1)",
    });
    const sneaky = optionNamed(await loadState(groupA), "Lisbon").stays.find(
      (s) => s.name === "Sneaky",
    );
    expect(sneaky?.link).toBeNull();
  });
});

describe("plans for an option", () => {
  const me = {
    budget: "1000",
    dateRanges: [{ start: "2027-06-01", end: "2027-06-30" }],
    mustHaves: [],
    niceToHaves: [],
  };

  it("checks an estimate at its high end", async () => {
    const id = await addLisbon("c");
    need(await addStayAction(groupA, id, estimate));
    state.userId = "d";
    // 900 is the high end. A budget of 800 fits the low end only.
    const poor = need(
      await saveMyDetailsAction(groupA, { ...me, budget: "800" }),
    );
    expect(optionNamed(poor, "Lisbon").plans).toEqual([]);
    expect(optionNamed(poor, "Lisbon").blockers.join("\n")).toContain(
      "(price)",
    );
    const fine = need(await saveMyDetailsAction(groupA, me));
    expect(optionNamed(fine, "Lisbon").plans[0]).toMatchObject({
      stay: "Beach house",
      estimate: true,
      pricePerPerson: 900,
      pricePerPersonLow: 500,
      unconfirmed: ["beds", "amenities"],
    });
  });

  it("checks beds and must-haves when an estimate gives them", async () => {
    const id = await addLisbon("c");
    need(
      await addStayAction(groupA, id, {
        ...estimate,
        beds: "1",
        amenities: "parking",
      }),
    );
    state.userId = "a";
    need(await saveMyDetailsAction(groupA, { ...me, mustHaves: ["parking"] }));
    state.userId = "d";
    const two = need(await saveMyDetailsAction(groupA, me));
    // One bed cannot sleep two people.
    expect(optionNamed(two, "Lisbon").plans).toEqual([]);
    expect(optionNamed(two, "Lisbon").blockers.join("\n")).toContain("(beds)");
  });

  it("solves each option on its own", async () => {
    const id = await addLisbon("c");
    need(await addStayAction(groupA, id, estimate));
    state.userId = "d";
    // Free only for the sample option's dates.
    const s = need(
      await saveMyDetailsAction(groupA, {
        ...me,
        budget: "5000",
        dateRanges: [{ start: "2027-06-12", end: "2027-06-14" }],
      }),
    );
    expect(optionNamed(s, "Lake country").plans.length).toBeGreaterThan(0);
    expect(optionNamed(s, "Lisbon").plans).toEqual([]);
    expect(optionNamed(s, "Lisbon").blockers.join("\n")).toContain("(dates)");
  });

  it("adds travel at its high end, for the friend's own city or the default", async () => {
    const id = await addLisbon("c");
    need(await addStayAction(groupA, id, { ...estimate, priceHigh: "800" }));
    state.userId = "d";
    // The group's default city is Philadelphia.
    const before = need(
      await saveMyDetailsAction(groupA, { ...me, budget: "850" }),
    );
    expect(optionNamed(before, "Lisbon").plans).toHaveLength(1);
    expect(optionNamed(before, "Lisbon").travelNote).toBe(
      "Travel not included",
    );

    need(
      await addTravelAction(groupA, id, {
        city: "  philadelphia ",
        mode: "drive",
        low: "20",
        high: "100",
      }),
    );
    const after = need(
      await saveMyDetailsAction(groupA, { ...me, budget: "850" }),
    );
    // 800 + 100 > 850: the default city's estimate now counts.
    expect(optionNamed(after, "Lisbon").plans).toEqual([]);
    expect(optionNamed(after, "Lisbon").travelNote).toBe(
      "Travel counted: each person's own city, or else the group's default city",
    );

    // A friend starting somewhere with no estimate falls back to the default.
    const away = need(
      await saveMyDetailsAction(groupA, {
        ...me,
        budget: "850",
        startingCity: "Denver",
      }),
    );
    expect(optionNamed(away, "Lisbon").plans).toEqual([]);
    // With their own city's estimate, the friend pays that one instead.
    need(
      await addTravelAction(groupA, id, {
        city: "DENVER",
        mode: "drive",
        low: "10",
        high: "20",
      }),
    );
    const own = need(
      await saveMyDetailsAction(groupA, {
        ...me,
        budget: "850",
        startingCity: "denver ",
      }),
    );
    expect(optionNamed(own, "Lisbon").plans).toHaveLength(1);
  });

  it("warns that travel may be missing when the default city has no estimate", async () => {
    const id = await addLisbon("c");
    const s = need(await addTravelAction(groupA, id, lisbonTravel));
    expect(lisbonTravel.city).not.toBe("Philadelphia");
    expect(optionNamed(s, "Lisbon").travelNote).toBe(
      "Travel may not be counted: the group's default city has no estimate",
    );
  });

  it("never shows a budget, a total, a city or who needs what", async () => {
    const id = await addLisbon("c");
    need(await addStayAction(groupA, id, estimate));
    need(await addTravelAction(groupA, id, lisbonTravel));
    state.userId = "d";
    const s = need(
      await saveMyDetailsAction(groupA, {
        ...me,
        budget: "424242",
        mustHaves: [],
        startingCity: "Secretville",
        ruledOutPlaces: ["Atlantis"],
      }),
    );
    const json = JSON.stringify(s);
    for (const secret of [
      "424242",
      "Secretville",
      "Atlantis",
      "maxBudget",
      "mustHaves",
      "startingCity",
    ]) {
      expect(json).not.toContain(secret);
    }
    // Travel estimates are listed per city as typed.
    expect(optionNamed(s, "Lisbon").travel).toEqual([
      expect.objectContaining({
        city: "Boston",
        mode: "fly",
        low: 100,
        high: 300,
      }),
    ]);
  });
});

describe("travel estimates", () => {
  it("lets any member add one, and only the adder or organizer change it", async () => {
    const id = await addLisbon("c");
    state.userId = "d";
    const t = optionNamed(
      need(await addTravelAction(groupA, id, lisbonTravel)),
      "Lisbon",
    ).travel[0];
    expect(t).toMatchObject({ city: "Boston", canEdit: true });
    const tid = t?.id as number;

    state.userId = "c";
    expect(await editTravelAction(groupA, tid, lisbonTravel)).toEqual({
      ok: false,
      error: actionsForbidden(),
    });
    expect((await removeTravelAction(groupA, tid)).ok).toBe(false);
    state.userId = "d";
    expect(
      optionNamed(
        need(
          await editTravelAction(groupA, tid, { ...lisbonTravel, high: "350" }),
        ),
        "Lisbon",
      ).travel[0],
    ).toMatchObject({ high: 350 });
    state.userId = "a";
    expect(
      optionNamed(need(await removeTravelAction(groupA, tid)), "Lisbon").travel,
    ).toEqual([]);
  });

  it("allows one estimate per city, ignoring case and spaces", async () => {
    const id = await addLisbon("c");
    need(await addTravelAction(groupA, id, lisbonTravel));
    const dup = await addTravelAction(groupA, id, {
      ...lisbonTravel,
      city: " BOSTON  ",
      mode: "drive",
    });
    expect(dup).toEqual({
      ok: false,
      error: "That city already has a travel estimate. Edit it instead.",
    });
    // Another option can have the same city.
    state.userId = "b";
    const other = (await addOptionAction(groupB, lisbon)) as {
      ok: true;
      state: PublicState;
    };
    const otherId = optionNamed(other.state, "Lisbon").id;
    expect((await addTravelAction(groupB, otherId, lisbonTravel)).ok).toBe(
      true,
    );
    // Editing into a city that is taken is refused too.
    state.userId = "c";
    need(await addTravelAction(groupA, id, { ...lisbonTravel, city: "Miami" }));
    const miami = optionNamed(await loadState(groupA), "Lisbon").travel.find(
      (t) => t.city === "Miami",
    );
    expect(
      (await editTravelAction(groupA, miami?.id as number, lisbonTravel)).ok,
    ).toBe(false);
  });

  it("refuses bad input", async () => {
    const id = await addLisbon("c");
    for (const bad of [
      { ...lisbonTravel, city: "" },
      { ...lisbonTravel, mode: "walk" },
      { ...lisbonTravel, low: "500" },
      { ...lisbonTravel, high: "0" },
    ]) {
      expect((await addTravelAction(groupA, id, bad)).ok).toBe(false);
    }
  });
});

describe("costs in an option", () => {
  it("lets any member add one to any option, and only the adder or organizer change it", async () => {
    const id = await addLisbon("c");
    state.userId = "d";
    const cost = optionNamed(
      need(await addCostItemAction(groupA, id, dinner)),
      "Lisbon",
    ).costs[0];
    expect(cost).toMatchObject({ name: "Dinner", canEdit: true });
    const cid = cost?.id as number;
    state.userId = "c";
    expect(await editCostItemAction(groupA, cid, dinner)).toEqual({
      ok: false,
      error: actionsForbidden(),
    });
    expect((await removeCostItemAction(groupA, cid)).ok).toBe(false);
    state.userId = "a";
    expect((await removeCostItemAction(groupA, cid)).ok).toBe(true);
  });

  it("keeps an option's costs out of the other options' plans", async () => {
    const id = await addLisbon("c");
    need(await addStayAction(groupA, id, estimate));
    need(await addCostItemAction(groupA, id, { ...dinner, amount: "9999" }));
    state.userId = "d";
    const s = need(
      await saveMyDetailsAction(groupA, {
        budget: "5000",
        dateRanges: [{ start: "2027-06-01", end: "2027-06-30" }],
        mustHaves: [],
        niceToHaves: [],
      }),
    );
    expect(optionNamed(s, "Lisbon").plans).toEqual([]);
    expect(optionNamed(s, "Lake country").plans.length).toBeGreaterThan(0);
  });

  it("lists every option's costs for the repository", async () => {
    const id = await addLisbon("c");
    need(await addCostItemAction(groupA, id, dinner));
    const [trip] = await connection.db.query.trips.findMany();
    const names = (await listCostItems(connection.db, trip?.id as number)).map(
      (i) => i.name,
    );
    expect(names).toContain("Dinner");
    expect(names).toContain("Groceries");
    expect(await listOptions(connection.db, trip?.id as number)).toHaveLength(
      2,
    );
  });
});
