import { describe, expect, it } from "vitest";
import {
  isRealDate,
  limits,
  mergeRanges,
  parseDetailsInput,
  type RawDetails,
  stayOptions,
} from "./friend-input.ts";
import { stays } from "./sample.ts";

const options = stayOptions(stays);
const valid: RawDetails = {
  budget: "150.50",
  dateRanges: [{ start: "2027-06-10", end: "2027-06-14" }],
  mustHaves: ["parking"],
  niceToHaves: ["parking", "hot tub"],
};

function parse(change: Partial<RawDetails>) {
  return parseDetailsInput({ ...valid, ...change }, options);
}

describe("stayOptions", () => {
  it("returns sorted unique weekends and amenities", () => {
    expect(options.weekends).toEqual(["June 12", "June 19"]);
    expect(options.amenities).toEqual(["game room", "hot tub", "parking"]);
  });
});

describe("parseDetailsInput", () => {
  it("accepts valid input", () => {
    expect(parseDetailsInput(valid, options)).toEqual({
      ok: true,
      details: {
        maxBudget: 150.5,
        availableWeekends: [],
        dateRanges: [{ start: "2027-06-10", end: "2027-06-14" }],
        mustHaves: ["parking"],
        niceToHaves: ["hot tub", "parking"],
        interests: [],
        ruledOutPlaces: [],
      },
    });
  });

  it.each(["", "abc", "0", "-5", "NaN", "Infinity"])(
    "rejects budget %j",
    (budget) => {
      expect(parse({ budget }).ok).toBe(false);
    },
  );

  it("needs at least one date range", () => {
    expect(parse({ dateRanges: [] }).ok).toBe(false);
  });

  it.each([
    ["backwards", { start: "2027-06-14", end: "2027-06-10" }],
    ["not a date", { start: "June 12", end: "2027-06-14" }],
    ["not real", { start: "2027-02-30", end: "2027-03-02" }],
    ["empty", { start: "", end: "" }],
  ])("rejects a range that is %s", (_label, range) => {
    expect(parse({ dateRanges: [range] }).ok).toBe(false);
  });

  it("allows a one-day range", () => {
    expect(
      parse({ dateRanges: [{ start: "2027-06-12", end: "2027-06-12" }] }).ok,
    ).toBe(true);
  });

  it("limits the number of ranges", () => {
    const many = Array.from({ length: limits.dateRanges + 1 }, (_, i) => ({
      start: `2027-0${(i % 9) + 1}-01`,
      end: `2027-0${(i % 9) + 1}-02`,
    }));
    expect(parse({ dateRanges: many }).ok).toBe(false);
  });

  it("sorts and merges overlapping ranges", () => {
    expect(
      mergeRanges([
        { start: "2027-06-20", end: "2027-06-22" },
        { start: "2027-06-01", end: "2027-06-10" },
        { start: "2027-06-05", end: "2027-06-12" },
      ]),
    ).toEqual([
      { start: "2027-06-01", end: "2027-06-12" },
      { start: "2027-06-20", end: "2027-06-22" },
    ]);
  });

  it("checks real dates", () => {
    expect(isRealDate("2028-02-29")).toBe(true);
    expect(isRealDate("2027-02-29")).toBe(false);
    expect(isRealDate("2027-6-1")).toBe(false);
    expect(isRealDate(5)).toBe(false);
  });

  it("rejects amenities outside the options", () => {
    expect(parse({ mustHaves: ["pool"] }).ok).toBe(false);
    expect(parse({ niceToHaves: ["pool"] }).ok).toBe(false);
  });

  it("keeps fixed and a few own interests, trimmed and deduplicated", () => {
    const result = parse({
      interests: ["Beach", "beach", " scuba  diving ", "food"],
    });
    expect(result).toMatchObject({
      ok: true,
      details: { interests: ["beach", "food", "scuba diving"] },
    });
  });

  it("limits interests: own ones, total and length", () => {
    expect(parse({ interests: ["a", "b", "c", "d"] }).ok).toBe(false);
    expect(
      parse({ interests: ["x".repeat(limits.interestLength + 1)] }).ok,
    ).toBe(false);
    const all = [
      "beach",
      "food",
      "culture",
      "skiing",
      "hiking",
      "nightlife",
      "relaxing",
      "one",
      "two",
      "three",
    ];
    expect(parse({ interests: all }).ok).toBe(true);
    expect(parse({ interests: [...all, "four"] }).ok).toBe(false);
  });

  it("limits ruled-out places", () => {
    expect(parse({ ruledOutPlaces: ["Paris", "Rome", "paris"] })).toMatchObject(
      {
        ok: true,
        details: { ruledOutPlaces: ["Paris", "Rome"] },
      },
    );
    const many = Array.from(
      { length: limits.ruledOutPlaces + 1 },
      (_, i) => `Place ${i}`,
    );
    expect(parse({ ruledOutPlaces: many }).ok).toBe(false);
    expect(
      parse({ ruledOutPlaces: ["x".repeat(limits.placeLength + 1)] }).ok,
    ).toBe(false);
  });

  it("takes an optional starting city", () => {
    expect(parse({ startingCity: "  Boston " })).toMatchObject({
      details: { startingCity: "Boston" },
    });
    // A client can send any type: it gets an error, not a crash.
    for (const bad of [5, {}, null]) {
      expect(parse({ startingCity: bad as unknown as string }).ok).toBe(false);
    }
    const blank = parse({ startingCity: "  " });
    expect(blank.ok && "startingCity" in blank.details).toBe(false);
    expect(parse({ startingCity: "x".repeat(limits.cityLength + 1) }).ok).toBe(
      false,
    );
  });

  it("rejects values of the wrong type", () => {
    expect(parse({ interests: "beach" as never }).ok).toBe(false);
    expect(parse({ ruledOutPlaces: [5 as never] }).ok).toBe(false);
  });
});
