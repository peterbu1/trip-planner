import type { Friend, Stay } from "./types.ts";

export interface FriendOptions {
  weekends: string[];
  amenities: string[];
  // Ids of the trip's optional cost items. Omitted means there are none.
  optionalItemIds?: number[];
}

export interface RawFriend {
  // Ids of optional cost items this friend pays for.
  optIns?: number[];
  name: string;
  budget: string;
  weekends: string[];
  mustHaves: string[];
  niceToHaves: string[];
}

export type ParsedFriend =
  { ok: true; friend: Friend } | { ok: false; error: string };

function sortedUnique(items: string[]): string[] {
  return [...new Set(items)].sort();
}

export function stayOptions(stays: readonly Stay[]): FriendOptions {
  return {
    weekends: sortedUnique(stays.map((s) => s.weekend)),
    amenities: sortedUnique(stays.flatMap((s) => s.amenities)),
  };
}

export function parseFriendInput(
  raw: RawFriend,
  options: FriendOptions,
): ParsedFriend {
  const name = raw.name.trim();
  if (name === "") return { ok: false, error: "Enter a name." };

  const text = raw.budget.trim();
  const budget = text === "" ? Number.NaN : Number(text);
  if (!Number.isFinite(budget) || budget <= 0) {
    return { ok: false, error: "Enter a budget greater than zero." };
  }

  if (raw.weekends.length === 0) {
    return { ok: false, error: "Pick at least one weekend." };
  }
  if (!raw.weekends.every((w) => options.weekends.includes(w))) {
    return { ok: false, error: "Pick weekends from the list." };
  }
  const amenities = [...raw.mustHaves, ...raw.niceToHaves];
  if (!amenities.every((a) => options.amenities.includes(a))) {
    return { ok: false, error: "Pick amenities from the list." };
  }

  const optIns = raw.optIns ?? [];
  const known = options.optionalItemIds ?? [];
  if (
    !Array.isArray(optIns) ||
    !optIns.every((id) => Number.isInteger(id) && known.includes(id))
  ) {
    return { ok: false, error: "Pick extras from the list." };
  }

  return {
    ok: true,
    friend: {
      ...(optIns.length > 0
        ? { optIns: [...new Set(optIns)].sort((a, b) => a - b) }
        : {}),
      name,
      maxBudget: budget,
      availableWeekends: sortedUnique(raw.weekends),
      mustHaves: sortedUnique(raw.mustHaves),
      niceToHaves: sortedUnique(raw.niceToHaves),
    },
  };
}
