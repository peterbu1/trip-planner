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
  const next = stateWith([{ ...option(1, 3), destination: "Renamed" }], "new");
  const merged = mergeLive(prev, next);
  expect(merged.options.map((o) => [o.id, o.votes, o.destination])).toEqual([
    [1, 3, "Place 1"],
    [2, 0, "Place 2"],
  ]);
  expect(merged.messages).toEqual(next.messages);
});
