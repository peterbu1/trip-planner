// Private to one friend and their agent. Never show this to the group.
export interface Friend {
  name: string;
  maxBudget: number;
  availableWeekends: string[];
  mustHaves: string[];
  niceToHaves: string[];
}

export interface Stay {
  name: string;
  weekend: string;
  totalPrice: number;
  beds: number;
  amenities: string[];
}
