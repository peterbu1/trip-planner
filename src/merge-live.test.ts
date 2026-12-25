import { expect, it } from "vitest";
import { mergeLive } from "./merge-live.ts";
import type { PublicOption, PublicState } from "./public-state.ts";

function option(id: number, votes: number): PublicOption {
  return {
    id,
    destination: `Place ${id}`,
    startDate: null,
    endDate: null,
    styles: [],
    suggestedBy: "Olive",
    aiGenerated: false,
    pitch: null,
    canEdit: false,
    stays: [],
    costs: [],
    travel: [],
    travelNote: "",
    plans: [],
    blockers: [],
    votes,
    workable: true,
    isWinner: false,
  };
}

function stateWith(options: PublicOption[], text = ""): PublicState {
  return {
    tripName: "Trip",
    friendNames: [],
    options,
    unlinked: [],
    amenities: [],
    aiSuggestions: {
      available: false,
      message: null,
      needsAgeConfirmation: false,
    },
    voting: {
      open: true,
      tiedOptionIds: [],
      winnerOptionId: null,
      myVoteOptionId: null,
    },
    messages: text
      ? [{ id: 1, author: "Bee", body: text, createdAt: "x", canDelete: false }]
      : [],
  };
}

it("returns the same object when nothing changed", () => {
  const prev = stateWith([option(1, 2)], "hi");
  expect(mergeLive(prev, stateWith([option(1, 2)], "hi"))).toBe(prev);
});

it("takes new votes and messages but keeps everything else", () => {
  const prev = stateWith([option(1, 0), option(2, 0)]);
  const next = stateWith(
    [{ ...option(1, 3), destination: "Renamed" }, option(2, 0)],
    "new",
  );
  const merged = mergeLive(prev, next);
  expect(merged.options.map((o) => [o.id, o.votes, o.destination])).toEqual([
    [1, 3, "Place 1"],
    [2, 0, "Place 2"],
  ]);
  expect(merged.messages).toEqual(next.messages);
});

it("shows an option someone added and drops one someone deleted", () => {
  const kept = option(1, 0);
  const prev = stateWith([kept, option(2, 0)]);
  const next = stateWith([option(1, 0), option(3, 1)]);
  const merged = mergeLive(prev, next);
  expect(merged.options.map((o) => o.id)).toEqual([1, 3]);
  // The option the page already had is the same object, so it is not redrawn.
  expect(merged.options[0]).toBe(kept);
});
