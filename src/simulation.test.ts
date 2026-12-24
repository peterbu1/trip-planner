import { describe, expect, it } from "vitest";
import { simulate } from "./simulation.ts";

describe("simulate", () => {
  it("is deterministic for a seed and leaks no budget", async () => {
    const a = await simulate(100, 7);
    const b = await simulate(100, 7);
    expect(a).toEqual(b);
    expect(a.leakedBudgets).toBe(0);
    expect(a.report).toContain("Budgets in output: none");
  });

  it("prints every report section", async () => {
    const { report } = await simulate(20, 1);
    for (const line of [
      "Simulated 20 groups (seed 1)",
      "Plans found",
      "Shared compromises",
      "Negotiation vs solver's best plan",
      "Avg price gap per person",
    ]) {
      expect(report).toContain(line);
    }
  });

  it("finds plans in a meaningful share of groups", async () => {
    const { report } = await simulate(100, 1);
    expect(report).not.toContain("Solver:      0 of 100");
    expect(report).not.toContain("Solver:      100 of 100");
  });

  it("changes with the seed", async () => {
    expect((await simulate(30, 1)).report).not.toBe(
      (await simulate(30, 2)).report,
    );
  });
});
