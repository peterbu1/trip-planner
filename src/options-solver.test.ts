import { describe, expect, it } from "vitest";
import { cityKey, costsFor, travelFor, tripCost } from "./cost.ts";
import {
  bestPlans,
  breaksLimits,
  describeBlockers,
  explainNoPlan,
  isFeasible,
} from "./solver.ts";
import type { Friend, Stay, TravelEstimate } from "./types.ts";

// Everyone and everything here is made up.
const dates = { start: "2027-06-10", end: "2027-06-14" };

const friend = (change: Partial<Friend> = {}): Friend => ({
  name: "Robin",
  maxBudget: 1000,
  availableWeekends: [],
  dateRanges: [{ start: "2027-06-01", end: "2027-06-30" }],
  mustHaves: [],
  niceToHaves: [],
  ...change,
});

const listing: Stay = {
  name: "Sea Villa",
  weekend: "",
  dates,
  totalPrice: 800,
  beds: 4,
  amenities: ["parking"],
};

const estimate: Stay = {
  name: "Beach estimate",
  weekend: "",
  dates,
  estimate: true,
  priceLow: 600,
  totalPrice: 1200,
  beds: 0,
  amenities: [],
  unconfirmed: ["beds", "amenities"],
};

describe("dates for an option", () => {
  it("needs one range to cover the whole option, start to end", () => {
    const covers = friend({
      dateRanges: [{ start: "2027-06-10", end: "2027-06-14" }],
    });
    expect(breaksLimits(listing, covers, 1)).toEqual([]);
    for (const dateRanges of [
      [{ start: "2027-06-11", end: "2027-06-14" }],
      [{ start: "2027-06-10", end: "2027-06-13" }],
      // Two ranges that together cover it do not count.
      [
        { start: "2027-06-10", end: "2027-06-12" },
        { start: "2027-06-13", end: "2027-06-14" },
      ],
      [],
    ]) {
      expect(breaksLimits(listing, friend({ dateRanges }), 1)).toEqual([
        "dates",
      ]);
    }
  });

  it("is never covered when the option has no dates", () => {
    const { dates: _dates, ...undated } = listing;
    expect(breaksLimits(undated, friend(), 1)).toEqual(["dates"]);
    expect(isFeasible(undated, [friend()])).toBe(false);
  });

  it("ignores weekend names for a stay in an option", () => {
    const named = friend({ availableWeekends: ["June 12"], dateRanges: [] });
    expect(breaksLimits({ ...listing, weekend: "June 12" }, named, 1)).toEqual([
      "dates",
    ]);
  });
});

describe("estimate stays", () => {
  it("checks the budget against the high end of the range", () => {
    // 600 fits a budget of 700, but the estimate's high end of 1200 does not.
    const poor = friend({ maxBudget: 700 });
    expect(tripCost(estimate, costsFor([], [poor]), poor, 1)).toBe(1200);
    expect(breaksLimits(estimate, poor, 1)).toEqual(["price"]);
    const fits = friend({ maxBudget: 1200 });
    expect(breaksLimits(estimate, fits, 1)).toEqual([]);
    expect(isFeasible(estimate, [poor])).toBe(false);
  });

  it("does not fail on unknown beds or amenities", () => {
    const picky = friend({ mustHaves: ["parking", "hot tub"] });
    expect(breaksLimits(estimate, picky, 8)).toEqual([]);
  });

  it("fails when entered beds or amenities fall short", () => {
    const known: Stay = {
      ...estimate,
      beds: 2,
      amenities: ["parking"],
      unconfirmed: undefined,
    };
    expect(breaksLimits(known, friend({ mustHaves: ["hot tub"] }), 3)).toEqual([
      "beds",
      "mustHaves",
    ]);
    // Only one is unknown: the other is still checked.
    const noBeds: Stay = { ...known, beds: 0, unconfirmed: ["beds"] };
    expect(breaksLimits(noBeds, friend({ mustHaves: ["hot tub"] }), 3)).toEqual(
      ["mustHaves"],
    );
  });

  it("labels an estimate plan with its range and what is unconfirmed", () => {
    const [plan] = bestPlans([estimate], [friend({ maxBudget: 5000 })], 3);
    expect(plan).toMatchObject({
      stay: "Beach estimate",
      estimate: true,
      pricePerPerson: 1200,
      pricePerPersonLow: 600,
      unconfirmed: ["beds", "amenities"],
    });
  });

  it("does not make anyone go without when the amenities are unknown", () => {
    const wants = friend({ niceToHaves: ["hot tub"], maxBudget: 5000 });
    const [plan] = bestPlans([estimate], [wants], 3);
    expect(plan?.compromises).toEqual([]);
  });

  it("leaves a real listing without estimate labels", () => {
    const [plan] = bestPlans([listing], [friend()], 3);
    expect(plan).toEqual({
      stay: "Sea Villa",
      weekend: "",
      pricePerPerson: 800,
      compromises: [],
    });
  });

  it("carries a listing's link into the plan", () => {
    const linked = { ...listing, link: "https://example.test/villa" };
    expect(bestPlans([linked], [friend()], 3)[0]?.link).toBe(
      "https://example.test/villa",
    );
  });
});

const boston: TravelEstimate = {
  city: "Boston",
  mode: "fly",
  low: 100,
  high: 300,
};
const philly: TravelEstimate = {
  city: "Philadelphia",
  mode: "drive",
  low: 50,
  high: 150,
};

describe("travel", () => {
  const travel = { estimates: [boston, philly], defaultCity: "Philadelphia" };

  it("compares city names ignoring case and extra spaces", () => {
    expect(cityKey("  New   YORK ")).toBe("new york");
    expect(travelFor(travel, friend({ startingCity: " BOSTON " }))).toBe(
      boston,
    );
    expect(
      travelFor(
        { ...travel, defaultCity: "philadelphia  " },
        friend({ startingCity: "Nowhere" }),
      ),
    ).toBe(philly);
  });

  it("uses the friend's city, then the default city, then nothing", () => {
    expect(travelFor(travel, friend({ startingCity: "Boston" }))).toBe(boston);
    expect(travelFor(travel, friend())).toBe(philly);
    // A city with no estimate falls back to the group's default city.
    expect(travelFor(travel, friend({ startingCity: "Denver" }))).toBe(philly);
    expect(
      travelFor({ ...travel, defaultCity: "Denver" }, friend()),
    ).toBeUndefined();
    expect(travelFor(undefined, friend())).toBeUndefined();
  });

  it("counts the high end of travel against the friend's budget", () => {
    const costs = costsFor([], [], travel);
    // 800 stay + 150 (default city, high end) = 950, not 850.
    expect(tripCost(listing, costs, friend(), 1)).toBe(950);
    // 800 + 300 for a friend starting in Boston.
    expect(
      tripCost(listing, costs, friend({ startingCity: "boston" }), 1),
    ).toBe(1100);
  });

  it("can fail one friend's budget and not another's", () => {
    // Two people split the 800 stay: 400 each, plus travel at the high end.
    // The flyer pays 400 + 300 = 700, the driver 400 + 150 = 550.
    const flyer = friend({
      name: "Flyer",
      startingCity: "Boston",
      maxBudget: 650,
    });
    const driver = friend({ name: "Driver", maxBudget: 1000 });
    expect(isFeasible(listing, [driver], [], travel)).toBe(true);
    expect(isFeasible(listing, [flyer, driver], [], travel)).toBe(false);
    expect(isFeasible(listing, [flyer, driver])).toBe(true);
  });

  it("counts no travel when neither city has an estimate", () => {
    const none = { estimates: [boston], defaultCity: "Philadelphia" };
    expect(tripCost(listing, costsFor([], [], none), friend(), 1)).toBe(800);
  });

  it("never changes the price the group sees", () => {
    const [withTravel] = bestPlans([listing], [friend()], 3, [], travel);
    const [without] = bestPlans([listing], [friend()], 3);
    expect(withTravel?.pricePerPerson).toBe(without?.pricePerPerson);
    const text = JSON.stringify(withTravel);
    expect(text).not.toContain("Boston");
    expect(text).not.toContain("150");
  });

  it("explains a price block without naming anyone", () => {
    const flyer = friend({ startingCity: "Boston", maxBudget: 900 });
    const reason = explainNoPlan([listing], [flyer], [], travel);
    expect(reason).toMatchObject({ kind: "blocked", limits: ["price"] });
    expect(describeBlockers(reason).join("\n")).not.toContain("Robin");
  });
});
