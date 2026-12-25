import {
  commonCost,
  costsFor,
  noCosts,
  type Travel,
  type TripCosts,
  tripCost,
} from "./cost.ts";
import type { CostItem, Friend, Stay, Unconfirmed } from "./types.ts";

export interface Compromise {
  name: string;
  missing: string[];
}

// What the whole group may see. It must never hold anyone's budget.
export interface Plan {
  stay: string;
  weekend: string;
  // For an estimate this is the high end, the one budgets are checked against.
  pricePerPerson: number;
  compromises: Compromise[];
  // Set only on an estimate: its low end. A plan with this is an estimate.
  estimate?: true;
  pricePerPersonLow?: number;
  // What the stay does not say yet. These did not fail the plan.
  unconfirmed?: Unconfirmed[];
  link?: string;
}

export function pricePerPerson(stay: Stay, people: number): number {
  return Math.ceil(stay.totalPrice / people);
}

// A stay in an option has the option's dates: one range must cover all of them
// (an option with no dates cannot be covered). Otherwise, with date ranges,
// one must cover the stay's date, and a stay with no date cannot be covered.
// Without ranges, the weekend names decide.
function coversStay(stay: Stay, friend: Friend): boolean {
  const { dateRanges } = friend;
  if (stay.dates !== undefined) {
    const { start, end } = stay.dates;
    return (dateRanges ?? []).some((r) => r.start <= start && end <= r.end);
  }
  if (dateRanges === undefined) {
    return friend.availableWeekends.includes(stay.weekend);
  }
  const date = stay.date;
  if (date === undefined) return false;
  return dateRanges.some((r) => r.start <= date && date <= r.end);
}

export type LimitKind = "dates" | "price" | "beds" | "mustHaves";

// Each check judges one kind of hard limit for one friend.
const checks: Record<
  LimitKind,
  (stay: Stay, friend: Friend, people: number, costs: TripCosts) => boolean
> = {
  dates: (stay, friend) => coversStay(stay, friend),
  // The budget covers the whole trip, not only the stay.
  price: (stay, friend, people, costs) =>
    tripCost(stay, costs, friend, people) <= friend.maxBudget,
  // Unknown beds or amenities on an estimate do not fail a plan.
  beds: (stay, _friend, people) =>
    stay.unconfirmed?.includes("beds") === true || stay.beds >= people,
  mustHaves: (stay, friend) =>
    stay.unconfirmed?.includes("amenities") === true ||
    friend.mustHaves.every((m) => stay.amenities.includes(m)),
};

const limitKinds = Object.keys(checks) as LimitKind[];

function groupMeets(
  kind: LimitKind,
  stay: Stay,
  friends: readonly Friend[],
  costs: TripCosts,
): boolean {
  return friends.every((f) => checks[kind](stay, f, friends.length, costs));
}

// The kinds of hard limit a stay breaks for one friend. Empty means it is fine.
// A group of no people breaks every limit.
export function breaksLimits(
  stay: Stay,
  friend: Friend,
  groupSize: number,
  costs: TripCosts = noCosts,
): LimitKind[] {
  if (!(groupSize > 0)) return [...limitKinds];
  return limitKinds.filter(
    (kind) => !checks[kind](stay, friend, groupSize, costs),
  );
}

// Hard limits are checked by code, so no agent can agree to something impossible.
export function isFeasible(
  stay: Stay,
  friends: readonly Friend[],
  items: readonly CostItem[] = [],
  travel?: Travel,
): boolean {
  if (friends.length === 0) return false;
  const costs = costsFor(items, friends, travel);
  return limitKinds.every((kind) => groupMeets(kind, stay, friends, costs));
}

// The only friend data here is required amenity names, never tied to a person.
// "solo" marks a one-person group, where every limit is that person's.
export type NoPlanReason =
  | { kind: "feasible" }
  | { kind: "no-friends" }
  | { kind: "no-stays" }
  | { kind: "blocked"; limits: LimitKind[]; amenities: string[]; solo: boolean }
  | { kind: "combination"; solo: boolean };

export function explainNoPlan(
  stays: readonly Stay[],
  friends: readonly Friend[],
  items: readonly CostItem[] = [],
  travel?: Travel,
): NoPlanReason {
  if (friends.length === 0) return { kind: "no-friends" };
  if (stays.length === 0) return { kind: "no-stays" };
  if (stays.some((stay) => isFeasible(stay, friends, items, travel))) {
    return { kind: "feasible" };
  }
  const costs = costsFor(items, friends, travel);
  const limits = limitKinds.filter(
    (kind) => !stays.some((stay) => groupMeets(kind, stay, friends, costs)),
  );
  const solo = friends.length === 1;
  if (limits.length === 0) return { kind: "combination", solo };
  const amenities = limits.includes("mustHaves")
    ? [...new Set(friends.flatMap((f) => f.mustHaves))].sort()
    : [];
  return { kind: "blocked", limits, amenities, solo };
}

const blockerText: Record<LimitKind, string> = {
  dates: "No stay is on a weekend that works for everyone (dates).",
  price:
    "Every stay costs more than the group can pay for the whole trip (price).",
  beds: "No stay has enough beds for the group (beds).",
  mustHaves: "No stay has every required amenity (must-haves).",
};

const soloNote = "Only one person is in the group, so these limits are theirs.";

// Never names a person or prints a number, budget or weekend.
export function describeBlockers(reason: NoPlanReason): string[] {
  switch (reason.kind) {
    case "feasible":
      return [];
    case "no-friends":
      return ["There are no friends in the group."];
    case "no-stays":
      return ["There are no stays to choose from."];
    case "combination":
      return [
        "Each kind of limit can be met by some stay, but no stay meets them all together.",
        ...(reason.solo ? [soloNote] : []),
      ];
    case "blocked":
      return [
        "No plan works for everyone. These limits are blocking:",
        ...reason.limits.map((kind) =>
          kind === "mustHaves"
            ? `  - ${blockerText[kind]} Required: ${reason.amenities.join(", ")}.`
            : `  - ${blockerText[kind]}`,
        ),
        ...(reason.solo ? [soloNote] : []),
      ];
  }
}

function compromisesFor(stay: Stay, friends: readonly Friend[]): Compromise[] {
  // Nothing is known about the amenities, so nobody can be said to go without.
  if (stay.unconfirmed?.includes("amenities")) return [];
  return friends
    .map((friend) => ({
      name: friend.name,
      missing: friend.niceToHaves.filter(
        (item) => !stay.amenities.includes(item),
      ),
    }))
    .filter((compromise) => compromise.missing.length > 0);
}

// Fairest first: the smallest worst-case compromise, then the fewest overall,
// then the cheapest.
export function bestPlans(
  stays: readonly Stay[],
  friends: readonly Friend[],
  limit = 3,
  items: readonly CostItem[] = [],
  travel?: Travel,
): Plan[] {
  const costs = costsFor(items, friends, travel);
  const worst = (plan: Plan) =>
    Math.max(0, ...plan.compromises.map((c) => c.missing.length));
  const total = (plan: Plan) =>
    plan.compromises.reduce((sum, c) => sum + c.missing.length, 0);

  return stays
    .filter((stay) => isFeasible(stay, friends, items, travel))
    .map(
      (stay): Plan => ({
        stay: stay.name,
        weekend: stay.weekend,
        // What everyone pays alike. Never one friend's own total.
        pricePerPerson: commonCost(stay, costs, friends.length),
        compromises: compromisesFor(stay, friends),
        ...(stay.estimate
          ? {
              estimate: true as const,
              pricePerPersonLow: commonCost(
                { ...stay, totalPrice: stay.priceLow ?? stay.totalPrice },
                costs,
                friends.length,
              ),
            }
          : {}),
        ...(stay.unconfirmed && stay.unconfirmed.length > 0
          ? { unconfirmed: stay.unconfirmed }
          : {}),
        ...(stay.link === undefined ? {} : { link: stay.link }),
      }),
    )
    .sort(
      (a, b) =>
        worst(a) - worst(b) ||
        total(a) - total(b) ||
        a.pricePerPerson - b.pricePerPerson,
    )
    .slice(0, limit);
}
