import { describe, expect, it } from "vitest";
import { commonCost, costsFor, noCosts, tripCost } from "./cost.ts";
import type { CostItem, Friend, Stay } from "./types.ts";

const stay: Stay = {
  name: "Cabin",
  weekend: "June 12",
  totalPrice: 1000,
  beds: 10,
  amenities: [],
};

const friend = (name: string, optIns: number[] = []): Friend => ({
  name,
  maxBudget: 500,
  availableWeekends: ["June 12"],
  mustHaves: [],
  niceToHaves: [],
  optIns,
});

const item = (id: number, change: Partial<CostItem> = {}): CostItem => ({
  id,
  name: `Item ${id}`,
  category: "food",
  amount: 100,
  perPerson: false,
  optional: false,
  ...change,
});

const group = [friend("A", [3, 4]), friend("B", [3]), friend("C"), friend("D")];

describe("tripCost", () => {
  it("is the stay share when there are no items", () => {
    expect(tripCost(stay, noCosts, group[0] as Friend, 4)).toBe(250);
  });

  it("adds a shared item split across the group", () => {
    const costs = costsFor([item(1, { amount: 80 })], group);
    expect(tripCost(stay, costs, group[2] as Friend, 4)).toBe(270);
  });

  it("adds a per-person item in full to each person", () => {
    const costs = costsFor([item(1, { amount: 80, perPerson: true })], group);
    expect(tripCost(stay, costs, group[2] as Friend, 4)).toBe(330);
  });

  it("splits an optional shared item only among those who opted in", () => {
    const costs = costsFor([item(3, { amount: 100, optional: true })], group);
    // A and B opted in: $50 each. C and D pay nothing for it.
    expect(tripCost(stay, costs, group[0] as Friend, 4)).toBe(300);
    expect(tripCost(stay, costs, group[1] as Friend, 4)).toBe(300);
    expect(tripCost(stay, costs, group[2] as Friend, 4)).toBe(250);
  });

  it("charges an optional per-person item only to those who opted in", () => {
    const costs = costsFor(
      [item(4, { amount: 30, perPerson: true, optional: true })],
      group,
    );
    expect(tripCost(stay, costs, group[0] as Friend, 4)).toBe(280);
    expect(tripCost(stay, costs, group[1] as Friend, 4)).toBe(250);
  });

  it("gives a friend who did not opt in the same cost with or without the item", () => {
    const without = costsFor([], group);
    const withExtra = costsFor(
      [item(3, { amount: 99999, optional: true })],
      group,
    );
    const c = group[2] as Friend;
    expect(tripCost(stay, withExtra, c, 4)).toBe(tripCost(stay, without, c, 4));
  });

  it("rounds up, never under", () => {
    const three = [friend("A"), friend("B"), friend("C")];
    const costs = costsFor([item(1, { amount: 10 })], three);
    // 1000/3 = 333.34 and 10/3 = 3.34, so 336.68 rounds up to 337.
    expect(tripCost(stay, costs, three[0] as Friend, 3)).toBe(337);
  });

  it("ignores opt-ins to non-optional items", () => {
    const costs = costsFor([item(1, { amount: 80 })], [friend("A", [1])]);
    expect(tripCost(stay, costs, friend("A", [1]), 4)).toBe(270);
  });

  it("is Infinity for bad amounts or an empty group", () => {
    const f = group[0] as Friend;
    for (const amount of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const costs = costsFor([item(1, { amount })], group);
      expect(tripCost(stay, costs, f, 4)).toBe(Number.POSITIVE_INFINITY);
    }
    expect(tripCost(stay, noCosts, f, 0)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("commonCost", () => {
  it("counts the stay and non-optional items only", () => {
    const costs = costsFor(
      [
        item(1, { amount: 80 }),
        item(2, { amount: 20, perPerson: true }),
        item(3, { amount: 400, optional: true }),
      ],
      group,
    );
    expect(commonCost(stay, costs, 4)).toBe(290);
  });
});
