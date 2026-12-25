import type {
  CostCategory,
  CostItem,
  Friend,
  Stay,
  TravelEstimate,
} from "./types.ts";

export const costCategories = [
  "travel",
  "food",
  "activity",
  "other",
] as const satisfies readonly CostCategory[];

// Travel estimates for an option and the group's default city. Only a
// friend's own total uses them, so they never change the price the group sees.
export interface Travel {
  estimates: readonly TravelEstimate[];
  defaultCity: string;
}

// The extras on a trip, plus how many friends opted into each optional one.
// Counts are group-level numbers: they say nothing about who opted in.
export interface TripCosts {
  items: readonly CostItem[];
  optInCounts: Readonly<Record<number, number>>;
  travel?: Travel;
}

export const noCosts: TripCosts = { items: [], optInCounts: {} };

// Cities match ignoring case and extra spaces.
export function cityKey(city: string): string {
  return city.trim().replace(/\s+/g, " ").toLowerCase();
}

// The estimate for the friend's own starting city, or else for the group's
// default city. Undefined when neither has one: no travel is counted.
export function travelFor(
  travel: Travel | undefined,
  friend: Friend,
): TravelEstimate | undefined {
  if (!travel) return undefined;
  const find = (city: string | undefined) => {
    if (city === undefined || cityKey(city) === "") return undefined;
    return travel.estimates.find((e) => cityKey(e.city) === cityKey(city));
  };
  return find(friend.startingCity) ?? find(travel.defaultCity);
}

export function costsFor(
  items: readonly CostItem[],
  group: readonly Friend[],
  travel?: Travel,
): TripCosts {
  const optInCounts: Record<number, number> = {};
  for (const item of items) {
    if (!item.optional) continue;
    optInCounts[item.id] = group.filter((f) =>
      (f.optIns ?? []).includes(item.id),
    ).length;
  }
  return { items: [...items], optInCounts, ...(travel ? { travel } : {}) };
}

const validAmount = (n: number) => Number.isFinite(n) && n >= 0;

// Money is added in whole cents, rounding each part up, so a split never
// rounds under what is owed. The total is then rounded up to whole dollars.
const cents = (amount: number) => Math.round(amount * 100);

function valid(stay: Stay, costs: TripCosts, people: number): boolean {
  return (
    people > 0 &&
    validAmount(stay.totalPrice) &&
    costs.items.every((item) => validAmount(item.amount)) &&
    (costs.travel?.estimates ?? []).every((e) => validAmount(e.high))
  );
}

function totalCents(
  stay: Stay,
  costs: TripCosts,
  people: number,
  optedIn: ReadonlySet<number>,
  travel?: TravelEstimate,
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
  // Travel is counted at the higher end of its range.
  if (travel) total += cents(travel.high);
  return total;
}

// What one friend pays for the whole trip, in whole dollars, rounded up:
// their share of the stay, their share of shared items, per-person items and
// the optional items they opted into. An optional item they skipped costs
// them nothing. Travel adds the high end of the estimate for their own
// starting city, or else the group's default city; with neither, no travel is
// counted. Bad amounts or an empty group cost Infinity, which fails every
// budget.
export function tripCost(
  stay: Stay,
  costs: TripCosts,
  friend: Friend,
  people: number,
): number {
  if (!valid(stay, costs, people)) return Number.POSITIVE_INFINITY;
  const mine = new Set(friend.optIns ?? []);
  const travel = travelFor(costs.travel, friend);
  return Math.ceil(totalCents(stay, costs, people, mine, travel) / 100);
}

// What everyone pays alike: the stay plus the items that are not optional.
// This is the only price the group sees. It never includes travel, which
// differs by starting city.
export function commonCost(
  stay: Stay,
  costs: TripCosts,
  people: number,
): number {
  if (!valid(stay, costs, people)) return Number.POSITIVE_INFINITY;
  return Math.ceil(totalCents(stay, costs, people, new Set()) / 100);
}
