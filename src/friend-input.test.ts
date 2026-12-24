import { describe, expect, it } from "vitest";
import {
  parseFriendInput,
  type RawFriend,
  stayOptions,
} from "./friend-input.ts";
import { stays } from "./sample.ts";

const options = stayOptions(stays);
const valid: RawFriend = {
  name: "  Robin ",
  budget: "150.50",
  weekends: ["June 12"],
  mustHaves: ["parking"],
  niceToHaves: ["parking", "hot tub"],
};

describe("stayOptions", () => {
  it("returns sorted unique weekends and amenities", () => {
    expect(options.weekends).toEqual(["June 12", "June 19"]);
    expect(options.amenities).toEqual(["game room", "hot tub", "parking"]);
  });
});

describe("parseFriendInput", () => {
  it("accepts valid input and trims the name", () => {
    expect(parseFriendInput(valid, options)).toEqual({
      ok: true,
      friend: {
        name: "Robin",
        maxBudget: 150.5,
        availableWeekends: ["June 12"],
        mustHaves: ["parking"],
        niceToHaves: ["hot tub", "parking"],
      },
    });
  });

  it.each(["", "   "])("rejects blank name %j", (name) => {
    expect(parseFriendInput({ ...valid, name }, options).ok).toBe(false);
  });

  it.each(["", "abc", "0", "-5", "NaN", "Infinity"])(
    "rejects budget %j",
    (budget) => {
      expect(parseFriendInput({ ...valid, budget }, options).ok).toBe(false);
    },
  );

  it("rejects no weekend", () => {
    expect(parseFriendInput({ ...valid, weekends: [] }, options).ok).toBe(
      false,
    );
  });

  it("rejects values outside the options", () => {
    expect(
      parseFriendInput({ ...valid, weekends: ["July 1"] }, options).ok,
    ).toBe(false);
    expect(
      parseFriendInput({ ...valid, mustHaves: ["pool"] }, options).ok,
    ).toBe(false);
    expect(
      parseFriendInput({ ...valid, niceToHaves: ["pool"] }, options).ok,
    ).toBe(false);
  });
});
