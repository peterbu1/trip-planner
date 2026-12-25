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
  // "AI suggestion" for an option the app suggested.
  suggestedBy: string;
  // True for an AI suggestion: its prices are estimates, not live prices.
  aiGenerated: boolean;
  pitch: string | null;
  canEdit: boolean;
  stays: PublicStay[];
  costs: PublicCost[];
  travel: PublicTravel[];
  // Says whether travel is counted, from the group's default city alone.
  travelNote: string;
  plans: Plan[];
  blockers: string[];
  // How many members vote for it. Who voted is never shown.
  votes: number;
  // False when no plan works for the group. It never says whose limit or which
  // one. A not workable option can still be voted for.
  workable: boolean;
  isWinner: boolean;
}

export interface PublicVoting {
  open: boolean;
  winnerOptionId: number | null;
  // While voting is closed with no winner: the options tied for most votes.
  tiedOptionIds: number[];
  // The viewer's own vote only.
  myVoteOptionId: number | null;
}

export interface PublicMessage {
  id: number;
  // A display name, or "A former member".
  author: string;
  // Plain text. Show it as text, never as HTML.
  body: string;
  createdAt: string;
  canDelete: boolean;
}

// Whether the viewer can ask for AI suggestions. No quota numbers.
export interface PublicAiSuggestions {
  available: boolean;
  // Why it is not available, or null.
  message: string | null;
  // The viewer has not yet confirmed they are 18 or older.
  needsAgeConfirmation: boolean;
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
  voting: PublicVoting;
  messages: PublicMessage[];
  aiSuggestions: PublicAiSuggestions;
}
