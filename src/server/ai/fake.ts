import "server-only";
import type { SuggestionProvider, SuggestionRequest } from "./provider.ts";

// Made-up answers for tests and for the browser tests. It never touches the
// network. The app uses it only when AI_SUGGESTIONS_FAKE=1 outside production.
const places = ["Lisbon", "Kyoto", "Cusco", "Reykjavik", "Hoi An"];

export function fakeAnswer(input: SuggestionRequest): unknown {
  return {
    suggestions: places.slice(0, input.count).map((destination, i) => ({
      destination: `${destination} (sample)`,
      pitch: `A sample pitch for ${destination}.`,
      styles: ["food", "walking"],
      stay: { low: 800 + i * 100, high: 1400 + i * 100 },
      travel: input.cities.map((city) => ({
        city,
        mode: "fly",
        low: 200,
        high: 450,
      })),
      food: { low: 150, high: 300 },
      activities: { low: 100, high: 250 },
    })),
  };
}

export const fakeProvider: SuggestionProvider = {
  async suggest(input) {
    return fakeAnswer(input);
  },
};
