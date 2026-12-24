// Private to one friend and their agent. Never show this to the group.
export interface Friend {
  name: string;
  maxBudget: number;
  availableWeekends: string[];
  mustHaves: string[];
  niceToHaves: string[];
  // Ids of optional cost items this friend pays for. Private, like a budget.
  optIns?: number[];
}

export interface Stay {
  name: string;
  weekend: string;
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
