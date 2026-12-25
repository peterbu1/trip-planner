import { describe, expect, it } from "vitest";
import type { PublicOption } from "./public-state.ts";
import { formatDay, tripDateLabel } from "./trip-dates.ts";

function option(
  id: number,
  startDate: string | null,
  endDate: string | null,
): PublicOption {
  return { id, startDate, endDate } as PublicOption;
}

const none = { winnerOptionId: null };

describe("tripDateLabel", () => {
  const options = [
    option(1, "2027-06-20", "2027-06-25"),
    option(2, "2027-05-02", "2027-05-04"),
    option(3, null, null),
  ];

  it("shows the winner's dates", () => {
    expect(tripDateLabel(options, { winnerOptionId: 1 })).toBe(
      "20 Jun 2027 to 25 Jun 2027",
    );
  });

  it("shows the span of all dated options with no winner", () => {
    expect(tripDateLabel(options, none)).toBe("2 May 2027 to 25 Jun 2027");
  });

  it("falls back to the span when the winner has no dates", () => {
    expect(tripDateLabel(options, { winnerOptionId: 3 })).toBe(
      "2 May 2027 to 25 Jun 2027",
    );
  });

  it("says dates are not set with no options or no dates", () => {
    expect(tripDateLabel([], none)).toBe("Dates not set");
    expect(tripDateLabel([option(1, null, null)], none)).toBe("Dates not set");
  });

  it("shows one day once", () => {
    expect(tripDateLabel([option(1, "2027-06-20", "2027-06-20")], none)).toBe(
      "20 Jun 2027",
    );
  });

  it("leaves odd text alone", () => {
    expect(formatDay("soon")).toBe("soon");
  });
});
