import type { Plan } from "./solver.ts";
import type { CostItem } from "./types.ts";

// What the browser may see. It never holds budgets, must-haves or dates.
export interface PublicState {
  tripName: string;
  destination: string;
  friendNames: string[];
  weekends: string[];
  // The date each stay's weekend falls on, so members can enter date ranges.
  stayDates: { weekend: string; date: string }[];
  // Entries not tied to a member. Only the organizer can delete them.
  unlinked: { id: number; name: string }[];
  amenities: string[];
  // The trip's cost items. Shared amounts are group-visible. Who opted in is not.
  costItems: CostItem[];
  plans: Plan[];
  blockers: string[];
}
