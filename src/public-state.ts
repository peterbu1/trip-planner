import type { Plan } from "./solver.ts";

// What the browser may see. It never holds budgets, must-haves or dates.
export interface PublicState {
  tripName: string;
  destination: string;
  friendNames: string[];
  weekends: string[];
  amenities: string[];
  plans: Plan[];
  blockers: string[];
}
