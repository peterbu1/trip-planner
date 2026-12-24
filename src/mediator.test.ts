import { describe, expect, it } from "vitest";
import {
  type AgentResponse,
  type FriendAgent,
  type Proposal,
  ScriptedAgent,
} from "./agent.ts";
import { formatOutcome, negotiate } from "./mediator.ts";
import { describeBlockers, explainNoPlan, isFeasible } from "./solver.ts";
import type { Friend, Stay } from "./types.ts";

const friend = (name: string, extra: Partial<Friend> = {}): Friend => ({
  name,
  maxBudget: 200,
  availableWeekends: ["May 1"],
  mustHaves: [],
  niceToHaves: [],
  ...extra,
});

const stay = (name: string, extra: Partial<Stay> = {}): Stay => ({
  name,
  weekend: "May 1",
  totalPrice: 200,
  beds: 4,
  amenities: [],
  ...extra,
});

const run = (
  stays: Stay[],
  friends: Friend[],
  options?: { maxRounds?: number },
) =>
  negotiate(
    stays,
    friends.map((f) => new ScriptedAgent(f)),
    (s) => isFeasible(s, friends),
    options,
  );

const yes = (name: string): FriendAgent => ({
  name,
  respond: async () => ({ accept: true }),
});

describe("negotiate", () => {
  it("agrees in the first round with no compromises", async () => {
    const friends = [friend("Ann"), friend("Bo")];
    const result = await run([stay("Cabin")], friends);
    expect(result).toMatchObject({
      status: "agreed",
      rounds: 1,
      pricePerPerson: 100,
      compromises: [],
    });
  });

  it("names who compromised after a later round", async () => {
    const friends = [friend("Ann", { niceToHaves: ["hot tub"] }), friend("Bo")];
    const result = await run([stay("Cabin")], friends);
    expect(result).toMatchObject({
      status: "agreed",
      rounds: 2,
      compromises: [{ name: "Ann", missing: ["hot tub"] }],
    });
  });

  it("reports no agreement when a hard limit blocks every stay", async () => {
    const friends = [friend("Ann"), friend("Bo", { availableWeekends: [] })];
    const result = await run([stay("Cabin")], friends);
    expect(result).toEqual({ status: "none", rounds: 3 });
  });

  it("respects the round limit", async () => {
    const friends = [friend("Ann", { niceToHaves: ["a", "b"] }), friend("Bo")];
    const s = [stay("Cabin")];
    expect((await run(s, friends, { maxRounds: 2 })).status).toBe("none");
    expect((await run(s, friends, { maxRounds: 3 })).status).toBe("agreed");
    expect((await run(s, friends)).status).toBe("agreed");
  });

  it("asks no more than maxRounds rounds", async () => {
    const rounds: number[] = [];
    const agent: FriendAgent = {
      name: "Spy",
      async respond(p: Proposal): Promise<AgentResponse> {
        rounds.push(p.round);
        return { accept: false, blockers: [], missing: ["x"] };
      },
    };
    const result = await negotiate([stay("Cabin")], [agent], () => true, {
      maxRounds: 2,
    });
    expect(result).toEqual({ status: "none", rounds: 2 });
    expect(rounds).toEqual([0, 1]);
  });

  it("refuses a stay the solver rejects even if every agent accepts", async () => {
    const friends = [friend("Ann", { maxBudget: 10 })];
    const result = await negotiate([stay("Cabin")], [yes("Ann")], (s) =>
      isFeasible(s, friends),
    );
    expect(result.status).toBe("none");
  });

  it("falls through to a later stay when the solver rejects the first", async () => {
    const result = await negotiate(
      [stay("Pricey", { totalPrice: 100 }), stay("Fine", { totalPrice: 150 })],
      [yes("Ann")],
      (s) => s.name === "Fine",
    );
    expect(result.status).toBe("agreed");
    if (result.status === "agreed") expect(result.stay.name).toBe("Fine");
  });

  it("only passes proposals, with no friend data, to agents", async () => {
    const seen: Proposal[] = [];
    const agent: FriendAgent = {
      name: "Spy",
      async respond(p) {
        seen.push(p);
        return { accept: true };
      },
    };
    await negotiate([stay("Cabin")], [agent], () => true);
    expect(seen).toHaveLength(1);
    expect(Object.keys(seen[0] ?? {}).sort()).toEqual([
      "groupSize",
      "round",
      "stay",
    ]);
  });
});

describe("output privacy", () => {
  const limitWords = ["dates", "price", "beds", "mustHaves", "must-have"];

  it("never shows a limit kind or budget next to a friend's name", async () => {
    const friends = [
      friend("Dana", { availableWeekends: ["Jan 1"] }),
      friend("Pat", { maxBudget: 1 }),
      friend("Bea"),
      friend("Mel", { mustHaves: ["sauna"] }),
    ];
    const stays = [stay("Cabin", { beds: 2 })];
    const outcome = await run(stays, friends);
    expect(outcome.status).toBe("none");
    const text = formatOutcome(
      outcome,
      describeBlockers(explainNoPlan(stays, friends)),
    );
    for (const line of text.split("\n")) {
      for (const f of friends) {
        if (!line.includes(f.name)) continue;
        for (const word of limitWords) expect(line).not.toContain(word);
      }
    }
    expect(text).not.toMatch(/budget/i);
  });

  it("prints compromises with amenity names only", async () => {
    const friends = [friend("Ann", { niceToHaves: ["hot tub"] }), friend("Bo")];
    const text = formatOutcome(await run([stay("Cabin")], friends));
    expect(text).toContain("Ann goes without: hot tub");
    for (const word of limitWords) expect(text).not.toContain(word);
  });
});
