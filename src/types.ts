// Private to one friend and their agent. Never show this to the group.
// An inclusive range of ISO dates (YYYY-MM-DD).
export interface DateRange {
  start: string;
  end: string;
}

export interface Friend {
  name: string;
  maxBudget: number;
  availableWeekends: string[];
  // When set, this decides the dates check: a stay works only if a range covers
  // its date. The weekend names above are then ignored.
  dateRanges?: DateRange[];
  // Only stored for now. They do not affect plans yet.
  interests?: string[];
  ruledOutPlaces?: string[];
  startingCity?: string;
  mustHaves: string[];
  niceToHaves: string[];
  // Ids of optional cost items this friend pays for. Private, like a budget.
  optIns?: number[];
}

export interface Stay {
  name: string;
  weekend: string;
  // The ISO date of the weekend, which a friend's date ranges must cover.
  date?: string;
  totalPrice: number;
  beds: number;
  amenities: string[];
}

export type CostCategory = "travel" | "food" | "activity" | "other";

// An extra cost on the trip. A shared amount is the total for the group; a
// per-person amount is what each person pays.
export interface CostItem {
  id: number;
  name: string;
  category: CostCategory;
  amount: number;
  perPerson: boolean;
  optional: boolean;
}
