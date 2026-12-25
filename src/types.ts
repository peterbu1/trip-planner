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

// What a stay does not say yet. An estimate may leave these out; a plan then
// shows them as "unconfirmed" instead of failing.
export type Unconfirmed = "beds" | "amenities";

export interface Stay {
  name: string;
  weekend: string;
  // The ISO date of the weekend, which a friend's date ranges must cover. Only
  // used when the stay is not in an option.
  date?: string;
  // The dates of the option the stay is in. A friend's date ranges must cover
  // all of them. It takes the place of `date`.
  dates?: DateRange;
  // For an estimate this is the high end of the price range, because budgets
  // are checked against the higher end.
  totalPrice: number;
  beds: number;
  amenities: string[];
  // Set on an estimate: the low end of its price range.
  estimate?: true;
  priceLow?: number;
  // Only an http or https link, stored and shown, never fetched.
  link?: string;
  unconfirmed?: Unconfirmed[];
}

export type TravelMode = "drive" | "fly";

// A price range for getting to a destination from one starting city. Each
// traveller pays it, and budgets are checked against `high`.
export interface TravelEstimate {
  city: string;
  mode: TravelMode;
  low: number;
  high: number;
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
