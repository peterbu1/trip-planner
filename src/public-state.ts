import type { Plan } from "./solver.ts";
import type { CostItem } from "./types.ts";

// What the browser may see. It never holds budgets, must-haves or dates.
export interface PublicState {
  tripName: string;
  destination: string;
  friendNames: string[];
  weekends: string[];
  amenities: string[];
  // The trip's cost items. Shared amounts are group-visible. Who opted in is not.
  costItems: CostItem[];
  plans: Plan[];
  blockers: string[];
}
