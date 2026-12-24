import type { Friend, Stay } from "./types.ts";

export interface Compromise {
  name: string;
  missing: string[];
}

// What the whole group may see. It must never hold anyone's budget.
export interface Plan {
  stay: string;
  weekend: string;
  pricePerPerson: number;
  compromises: Compromise[];
}

export function pricePerPerson(stay: Stay, people: number): number {
  return Math.ceil(stay.totalPrice / people);
}

export type LimitKind = "dates" | "price" | "beds" | "mustHaves";

// Each check judges one kind of hard limit for one friend.
const checks: Record<
  LimitKind,
  (stay: Stay, friend: Friend, people: number) => boolean
> = {
  dates: (stay, friend) => friend.availableWeekends.includes(stay.weekend),
  price: (stay, friend, people) =>
    pricePerPerson(stay, people) <= friend.maxBudget,
  beds: (stay, _friend, people) => stay.beds >= people,
  mustHaves: (stay, friend) =>
    friend.mustHaves.every((m) => stay.amenities.includes(m)),
};

const limitKinds = Object.keys(checks) as LimitKind[];

function groupMeets(
  kind: LimitKind,
  stay: Stay,
  friends: readonly Friend[],
): boolean {
  return friends.every((f) => checks[kind](stay, f, friends.length));
}

// The kinds of hard limit a stay breaks for one friend. Empty means it is fine.
// A group of no people breaks every limit.
export function breaksLimits(
  stay: Stay,
  friend: Friend,
  groupSize: number,
): LimitKind[] {
  if (!(groupSize > 0)) return [...limitKinds];
  return limitKinds.filter((kind) => !checks[kind](stay, friend, groupSize));
}

// Hard limits are checked by code, so no agent can agree to something impossible.
export function isFeasible(stay: Stay, friends: readonly Friend[]): boolean {
  if (friends.length === 0) return false;
  return limitKinds.every((kind) => groupMeets(kind, stay, friends));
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
): NoPlanReason {
  if (friends.length === 0) return { kind: "no-friends" };
  if (stays.length === 0) return { kind: "no-stays" };
  if (stays.some((stay) => isFeasible(stay, friends))) {
    return { kind: "feasible" };
  }
  const limits = limitKinds.filter(
    (kind) => !stays.some((stay) => groupMeets(kind, stay, friends)),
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
  price: "Every stay costs more than the group can pay (price).",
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
): Plan[] {
  const worst = (plan: Plan) =>
    Math.max(0, ...plan.compromises.map((c) => c.missing.length));
  const total = (plan: Plan) =>
    plan.compromises.reduce((sum, c) => sum + c.missing.length, 0);

  return stays
    .filter((stay) => isFeasible(stay, friends))
    .map((stay) => ({
      stay: stay.name,
      weekend: stay.weekend,
      pricePerPerson: pricePerPerson(stay, friends.length),
      compromises: compromisesFor(stay, friends),
    }))
    .sort(
      (a, b) =>
        worst(a) - worst(b) ||
        total(a) - total(b) ||
        a.pricePerPerson - b.pricePerPerson,
    )
    .slice(0, limit);
}
