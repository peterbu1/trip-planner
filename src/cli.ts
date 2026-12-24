import { ScriptedAgent } from "./agent.ts";
import { formatOutcome, negotiate } from "./mediator.ts";
import { friends, stays } from "./sample.ts";
import {
  bestPlans,
  describeBlockers,
  explainNoPlan,
  isFeasible,
} from "./solver.ts";

const agents = friends.map((friend) => new ScriptedAgent(friend));
const outcome = await negotiate(stays, agents, (stay) =>
  isFeasible(stay, friends),
);
console.log(
  formatOutcome(outcome, describeBlockers(explainNoPlan(stays, friends))),
);

for (const [i, plan] of bestPlans(stays, friends).entries()) {
  console.log(
    `\nOption ${i + 1}: ${plan.stay}, ${plan.weekend}, $${plan.pricePerPerson} each`,
  );
  for (const { name, missing } of plan.compromises) {
    console.log(`  ${name} goes without: ${missing.join(", ")}`);
  }
}
