import { friends, stays } from "./sample.ts";
import { bestPlans } from "./solver.ts";

const plans = bestPlans(stays, friends);

if (plans.length === 0) {
  console.log("No plan works for everyone.");
}

for (const [i, plan] of plans.entries()) {
  console.log(
    `\nOption ${i + 1}: ${plan.stay}, ${plan.weekend}, $${plan.pricePerPerson} each`,
  );
  for (const { name, missing } of plan.compromises) {
    console.log(`  ${name} goes without: ${missing.join(", ")}`);
  }
}
