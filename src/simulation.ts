import { ScriptedAgent } from "./agent.ts";
import { commonCost, costsFor, tripCost } from "./cost.ts";
import {
  findLeakedBudgets,
  formatReport,
  type GroupResult,
  summarize,
} from "./measure.ts";
import { negotiate } from "./mediator.ts";
import {
  createRng,
  defaultFeasibleRate,
  generateGroup,
} from "./simulate-groups.ts";
import { bestPlans, isFeasible } from "./solver.ts";

export const defaultSeed = 1;
export const defaultGroups = 100;

export interface Simulation {
  report: string;
  leakedBudgets: number;
}

export async function simulate(
  groups = defaultGroups,
  seed = defaultSeed,
  feasibleRate = defaultFeasibleRate,
): Promise<Simulation> {
  const rng = createRng(seed);
  const results: GroupResult[] = [];
  const budgets: number[] = [];
  // Numbers that may legitimately appear in output: prices, beds, counts.
  const allowed = new Set<number>(
    Array.from({ length: groups + 1 }, (_, i) => i),
  );
  allowed.add(seed);
  let outcomesText = "";

  for (let g = 0; g < groups; g++) {
    const { friends, stays, items } = generateGroup(rng, feasibleRate);
    const costs = costsFor(items, friends);
    const agents = friends.map((f) => new ScriptedAgent(f));
    const outcome = await negotiate(
      stays,
      agents,
      (s) => isFeasible(s, friends, items),
      { costs },
    );
    outcomesText += JSON.stringify(outcome);
    budgets.push(...friends.map((f) => f.maxBudget));
    for (const item of items) allowed.add(item.amount);
    for (const stay of stays) {
      allowed.add(stay.totalPrice);
      allowed.add(stay.beds);
      allowed.add(commonCost(stay, costs, friends.length));
      for (const f of friends) {
        allowed.add(tripCost(stay, costs, f, friends.length));
      }
    }

    const best = bestPlans(stays, friends, 1, items)[0];
    results.push({
      groupSize: friends.length,
      negotiated:
        outcome.status === "agreed"
          ? {
              stay: outcome.stay.name,
              pricePerPerson: outcome.pricePerPerson,
              compromises: outcome.compromises,
            }
          : undefined,
      solver: best,
    });
  }

  const summary = summarize(results);
  const clean = formatReport(summary, seed, 0);
  const leaked = findLeakedBudgets(clean + outcomesText, budgets, allowed);
  return {
    report:
      leaked.length === 0 ? clean : formatReport(summary, seed, leaked.length),
    leakedBudgets: leaked.length,
  };
}
