import { costsFor, tripCost } from "./cost.ts";
import type { CostCategory, CostItem, Friend, Stay } from "./types.ts";

// Every name and amenity here is made up.
export type Rng = () => number;

// mulberry32: small, fast and repeatable. Never use Math.random in a simulation.
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const namePool = [
  "Alex",
  "Blair",
  "Casey",
  "Drew",
  "Emery",
  "Finley",
  "Gray",
  "Harper",
  "Indy",
  "Jules",
  "Kai",
  "Logan",
];
export const weekendPool = ["June 12", "June 19", "June 26"];
export const amenityPool = [
  "parking",
  "hot tub",
  "game room",
  "fire pit",
  "kayaks",
  "wifi",
];
export const mustHavePool = ["parking", "wifi"];
const stayNames = [
  "Lake House",
  "Ridge Cabin",
  "Big Lodge",
  "Creek Cottage",
  "Pine Villa",
  "Cedar Hall",
  "Birch Barn",
  "Stone Manor",
];

export const bounds = {
  minFriends: 3,
  maxFriends: 10,
  minStays: 3,
  maxStays: 8,
} as const;

export interface Group {
  friends: Friend[];
  stays: Stay[];
  items: CostItem[];
}

const itemNames: [string, CostCategory][] = [
  ["Groceries", "food"],
  ["Gas", "travel"],
  ["Group dinner", "food"],
  ["Boat tour", "activity"],
  ["Firewood", "other"],
];

const int = (rng: Rng, min: number, max: number) =>
  min + Math.floor(rng() * (max - min + 1));

function shuffled<T>(rng: Rng, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = int(rng, 0, i);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

function pick<T>(rng: Rng, items: readonly T[], count: number): T[] {
  return shuffled(rng, items).slice(0, count);
}

export const defaultFeasibleRate = 0.7;

// About `feasibleRate` of groups get one stay reshaped to meet every hard
// limit, so the rest are usually infeasible and the found rate means something.
export function generateGroup(
  rng: Rng,
  feasibleRate = defaultFeasibleRate,
): Group {
  const friendCount = int(rng, bounds.minFriends, bounds.maxFriends);
  const friends: Friend[] = pick(rng, namePool, friendCount).map((name) => {
    const weekends = weekendPool.filter(() => rng() < 0.7);
    const mustHaves = rng() < 0.2 ? pick(rng, mustHavePool, 1) : [];
    return {
      name,
      maxBudget: int(rng, 90, 320),
      availableWeekends:
        weekends.length > 0 ? weekends : pick(rng, weekendPool, 1),
      mustHaves,
      niceToHaves: pick(
        rng,
        amenityPool.filter((a) => !mustHaves.includes(a)),
        int(rng, 0, 2),
      ),
    };
  });

  const stayCount = int(rng, bounds.minStays, bounds.maxStays);
  const stays: Stay[] = pick(rng, stayNames, stayCount).map((name) => ({
    name,
    weekend: pick(rng, weekendPool, 1)[0] as string,
    totalPrice: int(rng, 12, 40) * 100,
    beds: int(rng, 4, 14),
    amenities: pick(rng, amenityPool, int(rng, 1, amenityPool.length)),
  }));
  const items: CostItem[] = pick(rng, itemNames, int(rng, 0, 3)).map(
    ([name, category], i) => ({
      id: i + 1,
      name,
      category,
      amount: int(rng, 2, 30) * 10,
      perPerson: rng() < 0.5,
      optional: rng() < 0.5,
    }),
  );
  for (const f of friends) {
    f.optIns = items
      .filter((item) => item.optional && rng() < 0.5)
      .map((item) => item.id);
  }
  const planted = stays[int(rng, 0, stays.length - 1)] as Stay;
  if (rng() < feasibleRate) {
    const cheapest = Math.min(...friends.map((f) => f.maxBudget));
    planted.beds = Math.max(planted.beds, friends.length);
    planted.totalPrice = Math.min(
      planted.totalPrice,
      cheapest * friends.length,
    );
    for (const f of friends) {
      if (!f.availableWeekends.includes(planted.weekend)) {
        f.availableWeekends.push(planted.weekend);
      }
      for (const m of f.mustHaves) {
        if (!planted.amenities.includes(m)) planted.amenities.push(m);
      }
    }
    // The budget covers the whole trip, so lift any budget the extras exceed.
    const costs = costsFor(items, friends);
    for (const f of friends) {
      f.maxBudget = Math.max(
        f.maxBudget,
        tripCost(planted, costs, f, friends.length),
      );
    }
  }
  return { friends, stays, items };
}
