import type { CostCategory, CostItem, Friend, Stay } from "./types.ts";

export const costCategories = [
  "travel",
  "food",
  "activity",
  "other",
] as const satisfies readonly CostCategory[];

// The extras on a trip, plus how many friends opted into each optional one.
// Counts are group-level numbers: they say nothing about who opted in.
export interface TripCosts {
  items: readonly CostItem[];
  optInCounts: Readonly<Record<number, number>>;
}

export const noCosts: TripCosts = { items: [], optInCounts: {} };

export function costsFor(
  items: readonly CostItem[],
  group: readonly Friend[],
): TripCosts {
  const optInCounts: Record<number, number> = {};
  for (const item of items) {
    if (!item.optional) continue;
    optInCounts[item.id] = group.filter((f) =>
      (f.optIns ?? []).includes(item.id),
    ).length;
  }
  return { items: [...items], optInCounts };
}

const validAmount = (n: number) => Number.isFinite(n) && n >= 0;

// Money is added in whole cents, rounding each part up, so a split never
// rounds under what is owed. The total is then rounded up to whole dollars.
const cents = (amount: number) => Math.round(amount * 100);

function valid(stay: Stay, costs: TripCosts, people: number): boolean {
  return (
    people > 0 &&
    validAmount(stay.totalPrice) &&
    costs.items.every((item) => validAmount(item.amount))
  );
}

function totalCents(
  stay: Stay,
  costs: TripCosts,
  people: number,
  optedIn: ReadonlySet<number>,
): number {
  let total = Math.ceil(cents(stay.totalPrice) / people);
  for (const item of costs.items) {
    if (item.optional && !optedIn.has(item.id)) continue;
    if (item.perPerson) {
      total += cents(item.amount);
      continue;
    }
    const sharers = item.optional
      ? Math.max(1, costs.optInCounts[item.id] ?? 0)
      : people;
    total += Math.ceil(cents(item.amount) / sharers);
  }
  return total;
}

// What one friend pays for the whole trip, in whole dollars, rounded up:
// their share of the stay, their share of shared items, per-person items and
// the optional items they opted into. An optional item they skipped costs
// them nothing. Bad amounts or an empty group cost Infinity, which fails
// every budget.
export function tripCost(
  stay: Stay,
  costs: TripCosts,
  friend: Friend,
  people: number,
): number {
  if (!valid(stay, costs, people)) return Number.POSITIVE_INFINITY;
  const mine = new Set(friend.optIns ?? []);
  return Math.ceil(totalCents(stay, costs, people, mine) / 100);
}

// What everyone pays alike: the stay plus the items that are not optional.
// This is the only price the group sees.
export function commonCost(
  stay: Stay,
  costs: TripCosts,
  people: number,
): number {
  if (!valid(stay, costs, people)) return Number.POSITIVE_INFINITY;
  return Math.ceil(totalCents(stay, costs, people, new Set()) / 100);
}
