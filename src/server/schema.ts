import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
} from "drizzle-orm/pg-core";

export const costCategories = ["travel", "food", "activity", "other"] as const;
export type CostCategory = (typeof costCategories)[number];

export const trips = pgTable("trips", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  destination: text("destination").notNull(),
  styles: text("styles").array().notNull().default([]),
});

// Holds each friend's private limits. Only server code may read this table.
export const friends = pgTable("friends", {
  id: serial("id").primaryKey(),
  tripId: integer("trip_id")
    .notNull()
    .references(() => trips.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  maxBudget: doublePrecision("max_budget").notNull(),
  availableWeekends: text("available_weekends").array().notNull(),
  mustHaves: text("must_haves").array().notNull(),
  niceToHaves: text("nice_to_haves").array().notNull(),
});

export const stays = pgTable("stays", {
  id: serial("id").primaryKey(),
  tripId: integer("trip_id")
    .notNull()
    .references(() => trips.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  weekend: text("weekend").notNull(),
  totalPrice: doublePrecision("total_price").notNull(),
  beds: integer("beds").notNull(),
  amenities: text("amenities").array().notNull(),
});

export const costItems = pgTable(
  "cost_items",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    category: text("category", { enum: costCategories }).notNull(),
    amount: doublePrecision("amount").notNull(),
    perPerson: boolean("per_person").notNull(),
    optional: boolean("optional").notNull().default(false),
  },
  (table) => [
    check(
      "cost_items_category_check",
      sql`${table.category} in ('travel', 'food', 'activity', 'other')`,
    ),
  ],
);
