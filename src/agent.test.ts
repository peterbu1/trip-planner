import { describe, expect, it } from "vitest";
import { ScriptedAgent } from "./agent.ts";
import { friends as sampleFriends, stays as sampleStays } from "./sample.ts";
import { breaksLimits, isFeasible } from "./solver.ts";
import type { Friend, Stay } from "./types.ts";

const friend: Friend = {
  name: "Alex",
  maxBudget: 137,
  availableWeekends: ["June 12"],
  mustHaves: ["parking"],
  niceToHaves: ["hot tub", "game room"],
};

const stay: Stay = {
  name: "Cabin",
  weekend: "June 12",
  totalPrice: 274,
  beds: 2,
  amenities: ["parking", "hot tub", "game room"],
};

const agent = new ScriptedAgent(friend);
const ask = (change: Partial<Stay>, round = 0, groupSize = 2) =>
  agent.respond({ stay: { ...stay, ...change }, groupSize, round });

describe("ScriptedAgent", () => {
  it("accepts a stay that meets everything in round 0", async () => {
    expect(await ask({})).toEqual({ accept: true });
  });

  it("accepts a price exactly at budget and rejects one dollar over", async () => {
    expect(await ask({ totalPrice: 274 })).toEqual({ accept: true });
    expect(await ask({ totalPrice: 275 })).toEqual({
      accept: false,
      blockers: ["price"],
      missing: [],
    });
  });

  it.each([
    ["dates", { weekend: "June 19" }],
    ["beds", { beds: 1 }],
    ["mustHaves", { amenities: ["hot tub", "game room"] }],
  ])("rejects when %s break a hard limit", async (kind, change) => {
    const res = await ask(change);
    expect(res).toEqual({ accept: false, blockers: [kind], missing: [] });
  });

  it("never accepts a hard-limit break in any round", async () => {
    for (let round = 0; round <= 100; round++) {
      const res = await ask({ amenities: [] }, round);
      expect(res.accept).toBe(false);
    }
  });

  it("gives up one nice-to-have per round", async () => {
    const change = { amenities: ["parking"] };
    const expected = {
      accept: false,
      blockers: [],
      missing: ["hot tub", "game room"],
    };
    expect(await ask(change, 0)).toEqual(expected);
    expect(await ask(change, 1)).toEqual(expected);
    expect(await ask(change, 2)).toEqual({ accept: true });
    expect(await ask({ amenities: ["parking", "hot tub"] }, 1)).toEqual({
      accept: true,
    });
  });

  it("agrees with isFeasible on the sample group", async () => {
    const agents = sampleFriends.map((f) => new ScriptedAgent(f));
    for (const s of sampleStays) {
      const answers = await Promise.all(
        agents.map((a) =>
          a.respond({ stay: s, groupSize: agents.length, round: 100 }),
        ),
      );
      expect(answers.every((r) => r.accept)).toBe(isFeasible(s, sampleFriends));
    }
  });

  it("never reveals the budget", async () => {
    const stays = [
      stay,
      { ...stay, totalPrice: 9999 },
      { ...stay, amenities: [] },
      { ...stay, weekend: "June 19" },
    ];
    for (const s of stays) {
      for (let round = 0; round < 4; round++) {
        const res = await agent.respond({ stay: s, groupSize: 2, round });
        expect(JSON.stringify(res)).not.toContain("137");
        expect(JSON.stringify(res)).not.toContain("maxBudget");
      }
    }
    expect(JSON.stringify(agent)).not.toContain("137");
    expect(Object.keys(agent)).toEqual(["name"]);
  });

  it("rejects an empty group and treats a bad round as 0", async () => {
    expect(await ask({}, 0, 0)).toEqual({
      accept: false,
      blockers: ["dates", "price", "beds", "mustHaves"],
      missing: [],
    });
    const lacking = { amenities: ["parking"] };
    expect((await ask(lacking, -5)).accept).toBe(false);
    expect((await ask(lacking, 1.9)).accept).toBe(false);
    expect((await ask(lacking, Number.NaN)).accept).toBe(false);
  });
});

describe("breaksLimits", () => {
  it("matches isFeasible for single friends", () => {
    for (const f of sampleFriends) {
      for (const s of sampleStays) {
        expect(breaksLimits(s, f, 1).length === 0).toBe(isFeasible(s, [f]));
      }
    }
  });
});
