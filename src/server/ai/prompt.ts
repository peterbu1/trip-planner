import "server-only";
import type { SuggestionRequest } from "./provider.ts";

const price = {
  type: "object",
  properties: { low: { type: "number" }, high: { type: "number" } },
  required: ["low", "high"],
};

// The shape the answer must have. It is only a request: the answer is checked
// again by plain code.
export const responseSchema = {
  type: "object",
  properties: {
    suggestions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          destination: { type: "string" },
          pitch: { type: "string" },
          styles: { type: "array", items: { type: "string" } },
          stay: price,
          travel: {
            type: "array",
            items: {
              type: "object",
              properties: {
                city: { type: "string" },
                mode: { type: "string", enum: ["drive", "fly"] },
                low: { type: "number" },
                high: { type: "number" },
              },
              required: ["city", "mode", "low", "high"],
            },
          },
          food: price,
          activities: price,
        },
        required: [
          "destination",
          "pitch",
          "styles",
          "stay",
          "travel",
          "food",
          "activities",
        ],
      },
    },
  },
  required: ["suggestions"],
};

// The whole text sent to the model: instructions plus the request's data.
export function buildPrompt(input: SuggestionRequest): string {
  const list = (items: string[]) =>
    items.length === 0 ? "none given" : items.join("; ");
  return [
    `Suggest exactly ${input.count} different trip destinations for a small group of friends.`,
    `Trip dates: ${input.startDate} to ${input.endDate}.`,
    `Cities the friends travel from (several people may share a city): ${list(input.cities)}.`,
    `General interests of the group: ${list(input.interests)}.`,
    "Do not say which city or interest belongs to whom.",
    "Write a pitch of one or two plain sentences, with no links or markup.",
    "All prices are rough estimates in US dollars, as a low and a high number.",
    "stay: the whole accommodation for the group for the whole trip.",
    "travel: one entry for each city listed above, the round trip for one person.",
    "food and activities: what one person spends on each for the whole trip.",
  ].join("\n");
}
