import { costCategories } from "./cost.ts";
import type { CostCategory } from "./types.ts";

// What the browser sends when someone types a cost item in.
export interface RawCostItem {
  name: string;
  category: string;
  amount: string;
  perPerson: boolean;
  optional: boolean;
}

export interface NewCostItem {
  name: string;
  category: CostCategory;
  amount: number;
  perPerson: boolean;
  optional: boolean;
}

export type ParsedCostItem =
  { ok: true; item: NewCostItem } | { ok: false; error: string };

export function parseCostInput(raw: RawCostItem): ParsedCostItem {
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (name === "") return { ok: false, error: "Enter a name for the cost." };
  if (name.length > 100) return { ok: false, error: "Use a shorter name." };

  const category = costCategories.find((c) => c === raw.category);
  if (category === undefined) {
    return { ok: false, error: "Pick a category from the list." };
  }

  const text = typeof raw.amount === "string" ? raw.amount.trim() : "";
  const amount = text === "" ? Number.NaN : Number(text);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
    return { ok: false, error: "Enter an amount greater than zero." };
  }
  if (typeof raw.perPerson !== "boolean" || typeof raw.optional !== "boolean") {
    return { ok: false, error: "Choose who pays and whether it is optional." };
  }

  return {
    ok: true,
    item: {
      name,
      category,
      amount,
      perPerson: raw.perPerson,
      optional: raw.optional,
    },
  };
}
