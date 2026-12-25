import { describe, expect, it } from "vitest";
import {
  bestPlans,
  describeBlockers,
  explainNoPlan,
  isFeasible,
} from "./solver.ts";
import type { Friend, Stay } from "./types.ts";

const friend: Friend = {
  name: "Alex",
  maxBudget: 100,
  availableWeekends: ["June 12"],
  mustHaves: ["parking"],
  niceToHaves: ["hot tub"],
};

const stay: Stay = {
  name: "Cabin",
  weekend: "June 12",
  totalPrice: 200,
  beds: 2,
  amenities: ["parking"],
};

const pair = [friend, { ...friend, name: "Blair" }];

describe("isFeasible", () => {
  it("accepts a stay that meets every hard limit", () => {
    expect(isFeasible(stay, pair)).toBe(true);
  });

  it.each([
    ["over budget", { totalPrice: 201 }],
    ["too few beds", { beds: 1 }],
    ["wrong weekend", { weekend: "June 19" }],
    ["missing a must-have", { amenities: [] }],
  ])("rejects a stay that is %s", (_reason, change) => {
    expect(isFeasible({ ...stay, ...change }, pair)).toBe(false);
  });
});

describe("bestPlans", () => {
  it("puts the plan with fewer compromises first", () => {
    const better = {
      ...stay,
      name: "Lodge",
      amenities: ["parking", "hot tub"],
    };
    const plans = bestPlans([stay, better], pair);
    expect(plans.map((plan) => plan.stay)).toEqual(["Lodge", "Cabin"]);
  });

  it("never includes anyone's budget", () => {
    const rich = { ...friend, maxBudget: 98765 };
    const output = JSON.stringify(bestPlans([stay], [rich]));
    expect(output).not.toContain("98765");
    expect(output).not.toContain("maxBudget");
  });
});

describe("date ranges", () => {
  const dated: Stay = { ...stay, date: "2027-06-12" };
  const rich = { ...friend, maxBudget: 1000 };
  const ranged = (start: string, end: string): Friend => ({
    ...rich,
    availableWeekends: [],
    dateRanges: [{ start, end }],
  });

  it("accepts a stay whose date a range covers, ends included", () => {
    expect(isFeasible(dated, [ranged("2027-06-10", "2027-06-14")])).toBe(true);
    expect(isFeasible(dated, [ranged("2027-06-12", "2027-06-12")])).toBe(true);
  });

  it("rejects a stay outside every range", () => {
    expect(isFeasible(dated, [ranged("2027-06-13", "2027-06-14")])).toBe(false);
    expect(isFeasible(dated, [ranged("2027-06-01", "2027-06-11")])).toBe(false);
    const reason = explainNoPlan([dated], [ranged("2027-06-13", "2027-06-14")]);
    expect(reason).toMatchObject({ kind: "blocked", limits: ["dates"] });
  });

  it("needs every friend's ranges to cover it", () => {
    const both = [
      ranged("2027-06-10", "2027-06-14"),
      ranged("2027-07-01", "2027-07-02"),
    ];
    expect(isFeasible(dated, both)).toBe(false);
  });

  it("never covers a stay with no date, and ignores weekend names", () => {
    expect(isFeasible(stay, [ranged("2027-01-01", "2027-12-31")])).toBe(false);
    const named = { ...ranged("2027-07-01", "2027-07-02") };
    named.availableWeekends = ["June 12"];
    expect(isFeasible(dated, [named])).toBe(false);
  });

  it("still uses weekend names when a friend has no ranges", () => {
    expect(isFeasible(dated, [rich])).toBe(true);
  });
});

describe("explainNoPlan", () => {
  it.each([
    ["dates", { weekend: "June 19" }],
    ["price", { totalPrice: 900 }],
    ["beds", { beds: 1 }],
    ["mustHaves", { amenities: [] }],
  ])("names %s when only that limit blocks", (kind, change) => {
    expect(explainNoPlan([{ ...stay, ...change }], pair)).toEqual({
      kind: "blocked",
      limits: [kind],
      amenities: kind === "mustHaves" ? ["parking"] : [],
      solo: false,
    });
  });

  it("names every kind when all block", () => {
    const bad = {
      ...stay,
      weekend: "June 19",
      totalPrice: 900,
      beds: 1,
      amenities: [],
    };
    expect(explainNoPlan([bad], pair)).toEqual({
      kind: "blocked",
      limits: ["dates", "price", "beds", "mustHaves"],
      amenities: ["parking"],
      solo: false,
    });
  });

  it("reports a combination when each kind passes on some stay", () => {
    const stays = [
      { ...stay, name: "A", weekend: "June 19" },
      { ...stay, name: "B", totalPrice: 900 },
      { ...stay, name: "C", beds: 1 },
      { ...stay, name: "D", amenities: [] },
    ];
    expect(explainNoPlan(stays, pair)).toEqual({
      kind: "combination",
      solo: false,
    });
  });

  it("names each required amenity once, without saying who wants it", () => {
    const group = [
      { ...friend, name: "Alex", mustHaves: ["parking", "hot tub"] },
      { ...friend, name: "Blair", mustHaves: ["parking"] },
    ];
    const text = describeBlockers(
      explainNoPlan([{ ...stay, amenities: [] }], group),
    ).join("\n");
    expect(text).toContain("Required: hot tub, parking.");
    expect(text).not.toContain("Alex");
    expect(text).not.toContain("Blair");
  });

  it("notes that the limits belong to the only person in a group", () => {
    const solo = describeBlockers(
      explainNoPlan([{ ...stay, weekend: "June 19" }], [friend]),
    ).join("\n");
    expect(solo).toContain("Only one person is in the group");

    const two = describeBlockers(
      explainNoPlan([{ ...stay, weekend: "June 19" }], pair),
    ).join("\n");
    expect(two).not.toContain("Only one person");
  });

  it("reports feasible when a plan exists", () => {
    expect(explainNoPlan([stay], pair)).toEqual({ kind: "feasible" });
    expect(describeBlockers({ kind: "feasible" })).toEqual([]);
  });

  it("handles no stays and no friends without blaming a limit", () => {
    expect(explainNoPlan([], pair)).toEqual({ kind: "no-stays" });
    expect(explainNoPlan([stay], [])).toEqual({ kind: "no-friends" });
  });

  it("never leaks names, budgets, weekends, stays or digits", () => {
    const secret: Friend = {
      name: "Zephyrine",
      maxBudget: 31337,
      availableWeekends: ["Marchtober 9"],
      mustHaves: ["gondola"],
      niceToHaves: [],
    };
    const bad: Stay = {
      name: "Hideaway",
      weekend: "Julyuary 4",
      totalPrice: 424242,
      beds: 1,
      amenities: ["sauna"],
    };
    const group = [secret, { ...secret, name: "Quillon" }];
    const cheap = {
      ...bad,
      weekend: "Marchtober 9",
      amenities: ["gondola"],
      beds: 2,
      totalPrice: 100,
    };
    const reasons = [
      explainNoPlan([bad], group),
      explainNoPlan(
        [
          { ...cheap, beds: 1 },
          { ...cheap, amenities: ["sauna"] },
          { ...cheap, weekend: "Julyuary 4" },
        ],
        group,
      ),
      explainNoPlan([], group),
      explainNoPlan([bad], []),
    ];
    const secrets = [
      "Zephyrine",
      "Quillon",
      "31337",
      "Marchtober",
      "Hideaway",
      "Julyuary",
      "424242",
      "sauna",
    ];
    for (const reason of reasons) {
      const text = describeBlockers(reason).join("\n");
      expect(text.length).toBeGreaterThan(0);
      expect(text).not.toMatch(/\d/);
      for (const word of secrets) expect(text).not.toContain(word);
    }
  });
});
