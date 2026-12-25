import { describe, expect, it } from "vitest";
import { ScriptedAgent } from "./agent.ts";
import {
  buildPrompt,
  CallCounter,
  ClaudeAgent,
  type ModelClient,
} from "./claude-agent.ts";
import { costsFor } from "./cost.ts";
import { parseDetailsInput } from "./friend-input.ts";
import { negotiate } from "./mediator.ts";
import { createRng, generateGroup } from "./simulate-groups.ts";
import { simulate } from "./simulation.ts";
import {
  bestPlans,
  describeBlockers,
  explainNoPlan,
  isFeasible,
} from "./solver.ts";
import type { CostItem, Friend, Stay } from "./types.ts";

const stay: Stay = {
  name: "Cabin",
  weekend: "June 12",
  totalPrice: 400,
  beds: 4,
  amenities: [],
};

const friend = (name: string, maxBudget: number, optIns: number[] = []) =>
  ({
    name,
    maxBudget,
    availableWeekends: ["June 12"],
    mustHaves: [],
    niceToHaves: [],
    optIns,
  }) satisfies Friend;

const meal: CostItem = {
  id: 1,
  name: "Secret supper",
  category: "food",
  amount: 120,
  perPerson: false,
  optional: false,
};
const spa: CostItem = {
  id: 2,
  name: "Secret spa",
  category: "activity",
  amount: 900,
  perPerson: true,
  optional: true,
};

describe("solver with cost items", () => {
  it("fits on the stay alone but fails once items are added", () => {
    // Stay is 200 each. The shared meal adds 60 each.
    const rich = [friend("A", 210), friend("B", 210)];
    expect(isFeasible(stay, rich)).toBe(true);
    expect(isFeasible(stay, rich, [meal])).toBe(false);
  });

  it("does not rule out a stay for someone who did not opt in", () => {
    const mixed = [friend("A", 210, [2]), friend("B", 210)];
    // A would pay 200 + 900, over budget. B pays 200 and is fine.
    expect(isFeasible(stay, mixed, [spa])).toBe(false);
    const nobody = [friend("A", 210), friend("B", 210)];
    expect(isFeasible(stay, nobody, [spa])).toBe(true);
  });

  it("gives the same results as before with no items", () => {
    const rich = [friend("A", 210), friend("B", 210)];
    expect(bestPlans([stay], rich)).toEqual(bestPlans([stay], rich, 3, []));
  });

  it("shows only the common price in plans", () => {
    const rich = [friend("A", 400, [2]), friend("B", 400)];
    const plans = bestPlans([stay], rich, 3, [meal, { ...spa, amount: 50 }]);
    // 200 stay + 60 meal. The optional spa is never in the shown price.
    expect(plans[0]?.pricePerPerson).toBe(260);
    expect(JSON.stringify(plans)).not.toContain("maxBudget");
  });

  it("explains a price blocker with the items counted", () => {
    const rich = [friend("A", 210), friend("B", 210)];
    const reason = explainNoPlan([stay], rich, [meal]);
    expect(reason).toMatchObject({ kind: "blocked", limits: ["price"] });
    expect(describeBlockers(reason).join("\n")).toContain("whole trip");
  });
});

describe("agents with cost items", () => {
  const group = [friend("A", 210), friend("B", 400)];
  const costs = costsFor([meal], group);

  it("scripted agent blocks on price when items push it over", async () => {
    const agent = new ScriptedAgent(group[0] as Friend);
    const response = await agent.respond({
      stay,
      groupSize: 2,
      round: 0,
      costs,
    });
    expect(response).toMatchObject({ accept: false, blockers: ["price"] });
  });

  it("claude agent blocks without a model call", async () => {
    let calls = 0;
    const client: ModelClient = {
      async complete() {
        calls++;
        return '{"accept": true}';
      },
    };
    const agent = new ClaudeAgent(
      group[0] as Friend,
      client,
      new CallCounter(),
    );
    const response = await agent.respond({
      stay,
      groupSize: 2,
      round: 0,
      costs,
    });
    expect(response).toMatchObject({ accept: false, blockers: ["price"] });
    expect(calls).toBe(0);
  });

  it("claude prompt holds no item names, amounts or budget", async () => {
    const rich = [friend("A", 330, [2]), friend("B", 330)];
    const prompts: string[] = [];
    const client: ModelClient = {
      async complete(prompt) {
        prompts.push(prompt);
        return '{"accept": true}';
      },
    };
    const agent = new ClaudeAgent(rich[0] as Friend, client, new CallCounter());
    await agent.respond({
      stay,
      groupSize: 2,
      round: 0,
      costs: costsFor([meal, { ...spa, amount: 50 }], rich),
    });
    expect(prompts).toHaveLength(1);
    const prompt = prompts[0] as string;
    for (const text of ["Secret", "330", "120", "310"]) {
      expect(prompt).not.toContain(text);
    }
    expect(prompt).toBe(buildPrompt("near the limit", [], stay));
  });
});

describe("negotiate with cost items", () => {
  it("agrees only on stays whose whole trip fits, and verify still decides", async () => {
    const cheap: Stay = { ...stay, name: "Cheap", totalPrice: 200 };
    const group = [friend("A", 150), friend("B", 150)];
    const costs = costsFor([meal], group);
    const agents = group.map((f) => new ScriptedAgent(f));
    // Cheap: 100 + 60 = 160 > 150, so nothing fits.
    const none = await negotiate(
      [cheap],
      agents,
      (s) => isFeasible(s, group, [meal]),
      { costs },
    );
    expect(none.status).toBe("none");

    const roomy = [friend("A", 200), friend("B", 200)];
    const agreed = await negotiate(
      [cheap, stay],
      roomy.map((f) => new ScriptedAgent(f)),
      (s) => isFeasible(s, roomy, [meal]),
      { costs: costsFor([meal], roomy) },
    );
    expect(agreed).toMatchObject({ status: "agreed", pricePerPerson: 160 });

    const refused = await negotiate(
      [cheap],
      roomy.map((f) => new ScriptedAgent(f)),
      () => false,
      { costs: costsFor([meal], roomy) },
    );
    expect(refused.status).toBe("none");
  });
});

describe("friend input with opt-ins", () => {
  const options = {
    weekends: ["June 12"],
    amenities: [],
    optionalItemIds: [2],
  };
  const raw = {
    budget: "100",
    dateRanges: [{ start: "2027-06-12", end: "2027-06-12" }],
    mustHaves: [],
    niceToHaves: [],
  };

  it("keeps known optional item ids", () => {
    const parsed = parseDetailsInput({ ...raw, optIns: [2, 2] }, options);
    expect(parsed).toMatchObject({ ok: true, details: { optIns: [2] } });
  });

  it("rejects ids that are not this trip's optional items", () => {
    expect(parseDetailsInput({ ...raw, optIns: [9] }, options).ok).toBe(false);
    expect(parseDetailsInput({ ...raw, optIns: [1.5] }, options).ok).toBe(
      false,
    );
  });
});

describe("simulation with cost items", () => {
  it("is repeatable and leaks no budgets", async () => {
    const first = await simulate(30, 7);
    expect((await simulate(30, 7)).report).toBe(first.report);
    expect(first.leakedBudgets).toBe(0);
  });

  it("makes cost items, and a planted stay stays feasible with them", () => {
    const rng = createRng(5);
    let withItems = 0;
    for (let i = 0; i < 100; i++) {
      const g = generateGroup(rng, 1);
      if (g.items.length > 0) withItems++;
      expect(g.stays.some((s) => isFeasible(s, g.friends, g.items))).toBe(true);
    }
    expect(withItems).toBeGreaterThan(50);
  });
});
