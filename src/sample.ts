import type { Friend, Stay } from "./types.ts";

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
}));

export const stays: Stay[] = [
  {
    name: "Lake House",
    weekend: "June 12",
    totalPrice: 2100,
    beds: 12,
    amenities: ["parking", "hot tub"],
  },
  {
    name: "Ridge Cabin",
    weekend: "June 12",
    totalPrice: 1800,
    beds: 14,
    amenities: ["parking", "game room"],
  },
  {
    name: "Big Lodge",
    weekend: "June 12",
    totalPrice: 3600,
    beds: 16,
    amenities: ["parking", "hot tub", "game room"],
  },
  {
    name: "Creek Cottage",
    weekend: "June 19",
    totalPrice: 1500,
    beds: 12,
    amenities: ["parking", "hot tub", "game room"],
  },
];
