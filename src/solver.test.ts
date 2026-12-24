import { describe, expect, it } from "vitest";
import { bestPlans, isFeasible } from "./solver.ts";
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
