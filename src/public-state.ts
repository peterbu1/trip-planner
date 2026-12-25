import type { Plan } from "./solver.ts";
import type { CostItem, TravelMode } from "./types.ts";

// Each row says whether the signed-in viewer may edit or remove it: whoever
// added it, or the organizer.
export interface PublicStay {
  id: number;
  name: string;
  // An estimate has a price range. A listing is real. For an estimate,
  // `priceHigh` is the end budgets are checked against.
  estimate: boolean;
  priceLow: number | null;
  priceHigh: number;
  // Only an http or https link. Shown, never fetched.
  link: string | null;
  // Null means unconfirmed.
  beds: number | null;
  amenities: string[] | null;
  canEdit: boolean;
}

export interface PublicCost extends CostItem {
  canEdit: boolean;
}

// Travel estimates are listed per city as typed. Which one a friend uses is
// never shown.
export interface PublicTravel {
  id: number;
  city: string;
  mode: TravelMode;
  low: number;
  high: number;
  canEdit: boolean;
}

// One destination the group is considering, solved on its own.
export interface PublicOption {
  id: number;
  destination: string;
  // Null for an option whose dates could not be derived when it was migrated.
  startDate: string | null;
  endDate: string | null;
  styles: string[];
  suggestedBy: string;
  canEdit: boolean;
  stays: PublicStay[];
  costs: PublicCost[];
  travel: PublicTravel[];
  // Says whether travel is counted, from the group's default city alone.
  travelNote: string;
  plans: Plan[];
  blockers: string[];
}

// What the browser may see. It never holds budgets, must-haves, anyone's
// total or anyone's starting city.
export interface PublicState {
  tripName: string;
  friendNames: string[];
  options: PublicOption[];
  // Entries not tied to a member. Only the organizer can delete them.
  unlinked: { id: number; name: string }[];
  // Amenity names from stays, which members can pick as must-haves.
  amenities: string[];
}
