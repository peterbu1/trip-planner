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

// Hard limits are checked by code, so no agent can agree to something impossible.
export function isFeasible(stay: Stay, friends: readonly Friend[]): boolean {
  if (friends.length === 0 || stay.beds < friends.length) return false;
  const price = pricePerPerson(stay, friends.length);
  return friends.every(
    (friend) =>
      price <= friend.maxBudget &&
      friend.availableWeekends.includes(stay.weekend) &&
      friend.mustHaves.every((item) => stay.amenities.includes(item)),
  );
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
