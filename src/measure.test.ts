import { describe, expect, it } from "vitest";
import {
  evenness,
  type Found,
  findLeakedBudgets,
  formatReport,
  type GroupResult,
  missingCounts,
  summarize,
} from "./measure.ts";

const found = (
  stay: string,
  pricePerPerson: number,
  missing: number[] = [],
): Found => ({
  stay,
  pricePerPerson,
  compromises: missing.map((n, i) => ({
    name: `F${i}`,
    missing: Array.from({ length: n }, (_, k) => `a${k}`),
  })),
});

describe("evenness", () => {
  it("is zero for equal and for empty", () => {
    expect(evenness([1, 1, 1])).toEqual({ max: 1, stdDev: 0 });
    expect(evenness([])).toEqual({ max: 0, stdDev: 0 });
  });
  it("shows spread for unequal compromises", () => {
    expect(evenness([2, 0])).toEqual({ max: 2, stdDev: 1 });
  });
});

describe("missingCounts", () => {
  it("pads friends who miss nothing with 0", () => {
    expect(missingCounts(found("A", 10, [2, 1]), 4)).toEqual([2, 1, 0, 0]);
    expect(missingCounts(found("A", 10), 0)).toEqual([]);
  });
});

describe("summarize", () => {
  const results: GroupResult[] = [
    { groupSize: 2, negotiated: found("A", 100, [2]), solver: found("A", 80) },
    {
      groupSize: 2,
      negotiated: found("B", 50, [1, 1]),
      solver: found("C", 70, [1]),
    },
    { groupSize: 2, negotiated: found("D", 60) },
    { groupSize: 2, solver: found("E", 60) },
    { groupSize: 2 },
  ];
  const s = summarize(results);

  it("counts every bucket", () => {
    expect(s.groups).toBe(5);
    expect(s.negotiatedFound).toBe(3);
    expect(s.solverFound).toBe(3);
    expect(s.both).toBe(2);
    expect(s.onlyNegotiated).toBe(1);
    expect(s.onlySolver).toBe(1);
    expect(s.neither).toBe(1);
    expect(s.sameStay).toBe(1);
  });

  it("averages gaps over groups where both found a plan", () => {
    expect(s.meanPriceGap).toBe(0);
    expect(s.meanWorstGap).toBe(1);
  });

  it("measures evenness over found plans", () => {
    expect(s.negotiatedEvenness.worstMax).toBe(2);
    expect(s.solverEvenness.worstMax).toBe(1);
  });

  it("handles no results", () => {
    const empty = summarize([]);
    expect(empty.negotiatedFound).toBe(0);
    expect(empty.meanPriceGap).toBe(0);
    expect(formatReport(empty, 1, 0)).toContain("0 of 0 (0%)");
  });
});

describe("findLeakedBudgets", () => {
  it("flags a known budget and passes clean text", () => {
    expect(findLeakedBudgets('{"x":187}', [187, 200])).toEqual([187]);
    expect(findLeakedBudgets("nothing here 12", [187])).toEqual([]);
  });
  it("ignores partial numbers and allowed numbers", () => {
    expect(findLeakedBudgets("1870 and 187.5", [187])).toEqual([]);
    expect(findLeakedBudgets("price 150", [150], new Set([150]))).toEqual([]);
  });
});

describe("formatReport", () => {
  it("states the leak result", () => {
    const s = summarize([]);
    expect(formatReport(s, 1, 0)).toContain("Budgets in output: none");
    expect(formatReport(s, 1, 2)).toContain("Budgets in output: 2 FOUND");
  });
});
