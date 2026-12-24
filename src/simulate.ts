import { parseArgs } from "node:util";
import { defaultFeasibleRate } from "./simulate-groups.ts";
import { defaultGroups, defaultSeed, simulate } from "./simulation.ts";

const { values } = parseArgs({
  options: {
    seed: { type: "string", default: String(defaultSeed) },
    groups: { type: "string", default: String(defaultGroups) },
    feasible: { type: "string", default: String(defaultFeasibleRate) },
  },
});

const seed = Number(values.seed);
const groups = Number(values.groups);
const feasible = Number(values.feasible);
if (
  !Number.isInteger(seed) ||
  !Number.isInteger(groups) ||
  groups < 1 ||
  !(feasible >= 0 && feasible <= 1)
) {
  console.error(
    "Usage: npm run simulate -- [--seed N] [--groups N] [--feasible 0..1]",
  );
  process.exit(2);
}

const { report, leakedBudgets } = await simulate(groups, seed, feasible);
console.log(report);
if (leakedBudgets > 0) process.exitCode = 1;
