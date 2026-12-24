import { describe, expect, it } from "vitest";
import {
  amenityPool,
  bounds,
  createRng,
  generateGroup,
  weekendPool,
} from "./simulate-groups.ts";
import { isFeasible } from "./solver.ts";

describe("createRng", () => {
  it("gives values in [0,1) and repeats for a seed", () => {
    const a = createRng(5);
    const b = createRng(5);
    for (let i = 0; i < 200; i++) {
      const v = a();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      expect(b()).toBe(v);
    }
  });
});

describe("feasible rate", () => {
  const count = (rate: number) => {
    const rng = createRng(21);
    let n = 0;
    for (let i = 0; i < 100; i++) {
      const g = generateGroup(rng, rate);
      if (g.stays.some((s) => isFeasible(s, g.friends, g.items))) n++;
    }
    return n;
  };
  it("makes every group feasible at 1 and fewer at 0", () => {
    expect(count(1)).toBe(100);
    expect(count(0)).toBeLessThan(100);
  });
});

describe("generateGroup", () => {
  it("is repeatable for a seed and differs across seeds", () => {
    expect(generateGroup(createRng(3))).toEqual(generateGroup(createRng(3)));
    expect(generateGroup(createRng(3))).not.toEqual(
      generateGroup(createRng(4)),
    );
  });

  it("stays within bounds and uses valid fields", () => {
    const rng = createRng(11);
    for (let i = 0; i < 100; i++) {
      const { friends, stays } = generateGroup(rng);
      expect(friends.length).toBeGreaterThanOrEqual(bounds.minFriends);
      expect(friends.length).toBeLessThanOrEqual(bounds.maxFriends);
      expect(stays.length).toBeGreaterThanOrEqual(bounds.minStays);
      expect(stays.length).toBeLessThanOrEqual(bounds.maxStays);
      expect(new Set(friends.map((f) => f.name)).size).toBe(friends.length);
      expect(new Set(stays.map((s) => s.name)).size).toBe(stays.length);
      for (const f of friends) {
        expect(f.name).not.toBe("");
        expect(f.maxBudget).toBeGreaterThan(0);
        expect(f.availableWeekends.length).toBeGreaterThan(0);
        for (const w of f.availableWeekends) expect(weekendPool).toContain(w);
        for (const a of [...f.mustHaves, ...f.niceToHaves]) {
          expect(amenityPool).toContain(a);
        }
      }
      for (const s of stays) {
        expect(s.name).not.toBe("");
        expect(s.totalPrice).toBeGreaterThan(0);
        expect(s.beds).toBeGreaterThan(0);
        expect(weekendPool).toContain(s.weekend);
        for (const a of s.amenities) expect(amenityPool).toContain(a);
      }
    }
  });
});
