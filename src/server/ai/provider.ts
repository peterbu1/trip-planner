import "server-only";

// The only thing the app knows about the model. Swap the provider by writing
// another one of these.

// Everything the model is told. It holds no names, emails, budgets,
// must-haves, ruled-out places or messages, and nothing says who starts where
// or who likes what.
export interface SuggestionRequest {
  startDate: string;
  endDate: string;
  // Starting cities, one each, sorted. No counts, no people.
  cities: string[];
  // General interests, one each, sorted.
  interests: string[];
  // How many destinations to ask for.
  count: number;
}

// An error whose message is safe to show to members. Any other error is shown
// as a general failure.
export class SuggestionServiceError extends Error {}

export interface SuggestionProvider {
  // Resolves to the model's answer, unchecked. Rejects with an Error whose
  // message is safe to show. It must stop when the signal aborts.
  suggest(input: SuggestionRequest, signal: AbortSignal): Promise<unknown>;
}
