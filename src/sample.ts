import type { CostItem, Friend, Stay } from "./types.ts";

// Every person, price and house here is made up.
const names = [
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

export const friends: Friend[] = names.map((name, i) => ({
  name,
  maxBudget: 180 + (i % 4) * 40,
  availableWeekends: i % 3 === 0 ? ["June 12"] : ["June 12", "June 19"],
  mustHaves: i === 2 ? ["parking"] : [],
  niceToHaves: i % 2 === 0 ? ["hot tub"] : ["game room"],
  // The friends with bigger budgets join both optional extras.
  ...(i % 4 >= 2 ? { optIns: [2, 3] } : {}),
}));

// Made-up extras. Ids here are only for the command line and tests: the app
// gives its own ids when it stores them and maps opt-ins by name.
export const costItems: CostItem[] = [
  {
    id: 1,
    name: "Groceries",
    category: "food",
    amount: 240,
    perPerson: false,
    optional: false,
  },
  {
    id: 2,
    name: "Group dinner",
    category: "food",
    amount: 240,
    perPerson: false,
    optional: true,
  },
  {
    id: 3,
    name: "Kayak rental",
    category: "activity",
    amount: 30,
    perPerson: true,
    optional: true,
  },
];

// The one option the app starts a trip with. Its dates cover the first sample
// weekend, so a friend free on those days can take any of the sample stays.
export const sampleOption = {
  destination: "Lake country",
  startDate: "2027-06-12",
  endDate: "2027-06-14",
  styles: [] as string[],
};

export const stays: Stay[] = [
  {
    name: "Lake House",
    weekend: "June 12",
    date: "2027-06-12",
    totalPrice: 2100,
    beds: 12,
    amenities: ["parking", "hot tub"],
  },
  {
    name: "Ridge Cabin",
    weekend: "June 12",
    date: "2027-06-12",
    totalPrice: 1800,
    beds: 14,
    amenities: ["parking", "game room"],
  },
  {
    name: "Big Lodge",
    weekend: "June 12",
    date: "2027-06-12",
    totalPrice: 3600,
    beds: 16,
    amenities: ["parking", "hot tub", "game room"],
  },
  {
    name: "Creek Cottage",
    weekend: "June 19",
    date: "2027-06-19",
    totalPrice: 1500,
    beds: 12,
    amenities: ["parking", "hot tub", "game room"],
  },
];
