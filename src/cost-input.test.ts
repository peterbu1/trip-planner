import { describe, expect, it } from "vitest";
import { parseCostInput, type RawCostItem } from "./cost-input.ts";

const raw: RawCostItem = {
  name: "  Groceries ",
  category: "food",
  amount: "240",
  perPerson: false,
  optional: true,
};

describe("parseCostInput", () => {
  it("accepts valid input and trims the name", () => {
    expect(parseCostInput(raw)).toEqual({
      ok: true,
      item: {
        name: "Groceries",
        category: "food",
        amount: 240,
        perPerson: false,
        optional: true,
      },
    });
  });

  it("rejects a blank name", () => {
    expect(parseCostInput({ ...raw, name: "  " }).ok).toBe(false);
  });

  it("rejects a category outside the list", () => {
    expect(parseCostInput({ ...raw, category: "gifts" }).ok).toBe(false);
  });

  it("rejects amounts that are not positive numbers", () => {
    for (const amount of ["", "0", "-5", "abc", "Infinity", "NaN"]) {
      expect(parseCostInput({ ...raw, amount }).ok).toBe(false);
    }
  });

  it("rejects flags that are not booleans", () => {
    expect(parseCostInput({ ...raw, perPerson: "yes" as never }).ok).toBe(
      false,
    );
  });
});
