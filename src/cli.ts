import { type FriendAgent, ScriptedAgent } from "./agent.ts";
import {
  CallCounter,
  ClaudeAgent,
  createAnthropicClient,
  defaultModel,
} from "./claude-agent.ts";
import { costsFor } from "./cost.ts";
import { formatOutcome, negotiate } from "./mediator.ts";
import { costItems, friends, stays } from "./sample.ts";
import {
  bestPlans,
  describeBlockers,
  explainNoPlan,
  isFeasible,
} from "./solver.ts";

// `--agent claude` uses the model. The default is the scripted agent.
function chooseAgents(): FriendAgent[] {
  const flag = process.argv.indexOf("--agent");
  const kind = flag === -1 ? "scripted" : process.argv[flag + 1];
  if (kind === "scripted") return friends.map((f) => new ScriptedAgent(f));
  if (kind !== "claude") {
    console.error('--agent must be "scripted" or "claude".');
    process.exit(1);
  }
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error("--agent claude needs ANTHROPIC_API_KEY.");
    process.exit(1);
  }
  const client = createAnthropicClient(apiKey, defaultModel);
  const counter = new CallCounter();
  return friends.map((f) => new ClaudeAgent(f, client, counter));
}

const agents = chooseAgents();
const outcome = await negotiate(
  stays,
  agents,
  (stay) => isFeasible(stay, friends, costItems),
  { costs: costsFor(costItems, friends) },
);
console.log(
  formatOutcome(
    outcome,
    describeBlockers(explainNoPlan(stays, friends, costItems)),
  ),
);

for (const [i, plan] of bestPlans(stays, friends, 3, costItems).entries()) {
  console.log(
    `\nOption ${i + 1}: ${plan.stay}, ${plan.weekend}, $${plan.pricePerPerson} each`,
  );
  for (const { name, missing } of plan.compromises) {
    console.log(`  ${name} goes without: ${missing.join(", ")}`);
  }
}
