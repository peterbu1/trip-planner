import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  doublePrecision,
  integer,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { costCategories } from "../cost.ts";
import type { CostCategory } from "../types.ts";

export type { CostCategory };
export { costCategories };

// The privacy notice (src/app/privacy/page.tsx) lists what these tables
// store. Update it when you add personal data.
//
// The four tables below are the ones Better Auth expects. We store no
// passwords: sign-in is by Google or an emailed link.
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// A group is a set of friends planning together. It owns one trip.
export const groups = pgTable("groups", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  // Deleting the organizer deletes the group, and through it the trip.
  organizerId: text("organizer_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  // Null means no limit on members.
  memberCap: integer("member_cap"),
  // Where members start from unless they set their own. Everyone may see it.
  defaultCity: text("default_city").notNull().default("Philadelphia"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// The organizer is a member too. Removing a user removes their memberships.
export const groupMembers = pgTable(
  "group_members",
  {
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    joinedAt: timestamp("joined_at").notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.groupId, table.userId] })],
);

// Only a hash of the link's token is stored, so the database cannot give a
// link back.
export const groupInvites = pgTable("group_invites", {
  id: text("id").primaryKey(),
  groupId: text("group_id")
    .notNull()
    .references(() => groups.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  createdBy: text("created_by")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at").notNull(),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const trips = pgTable("trips", {
  id: serial("id").primaryKey(),
  // One trip per group. Deleting the group deletes the trip, and through it
  // everything under it.
  groupId: text("group_id")
    .notNull()
    .unique()
    .references(() => groups.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  destination: text("destination").notNull(),
  styles: text("styles").array().notNull().default([]),
  // Null while voting is open. After the organizer closes voting, the winner
  // is null only while a tie waits for the organizer's pick.
  votingClosedAt: timestamp("voting_closed_at"),
  winnerOptionId: integer("winner_option_id").references(
    (): AnyPgColumn => tripOptions.id,
    { onDelete: "set null" },
  ),
});

// Holds each friend's private limits. Only server code may read this table.
export const friends = pgTable(
  "friends",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // Who entered this friend. Removing that member removes the entry. Null for
    // the sample group.
    addedBy: text("added_by").references(() => user.id, {
      onDelete: "cascade",
    }),
    maxBudget: doublePrecision("max_budget").notNull(),
    availableWeekends: text("available_weekends").array().notNull(),
    mustHaves: text("must_haves").array().notNull(),
    niceToHaves: text("nice_to_haves").array().notNull(),
    // Each is "start/end", both ISO dates, both ends included.
    dateRanges: text("date_ranges").array().notNull().default([]),
    interests: text("interests").array().notNull().default([]),
    ruledOutPlaces: text("ruled_out_places").array().notNull().default([]),
    startingCity: text("starting_city"),
  },
  // A member has one entry per trip. Entries with no member can be many.
  (table) => [
    uniqueIndex("friends_trip_member_unique").on(table.tripId, table.addedBy),
  ],
);

// A destination the group is considering. A trip holds several. The dates are
// null for an option migrated from a trip whose dates could not be derived:
// it stays editable, and no plan can work until dates are set.
export const tripOptions = pgTable("trip_options", {
  id: serial("id").primaryKey(),
  tripId: integer("trip_id")
    .notNull()
    .references(() => trips.id, { onDelete: "cascade" }),
  destination: text("destination").notNull(),
  startDate: text("start_date"),
  endDate: text("end_date"),
  styles: text("styles").array().notNull().default([]),
  // Who suggested it. Null for the sample and for options migrated from a
  // trip: only the organizer can change those.
  createdBy: text("created_by").references(() => user.id, {
    onDelete: "set null",
  }),
  // Made by the AI suggestion feature. It has no author, and any member can
  // change it, with its stay, costs and travel.
  aiGenerated: boolean("ai_generated").notNull().default(false),
  // A short pitch, set only for AI suggestions.
  pitch: text("pitch"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const stayKinds = ["estimate", "listing"] as const;

// An estimate has a price range. A listing is real: link, name, total price,
// beds and amenities. `total_price` is the listing's price, or the high end of
// an estimate, because budgets are checked against the higher end.
export const stays = pgTable("stays", {
  id: serial("id").primaryKey(),
  optionId: integer("option_id")
    .notNull()
    .references(() => tripOptions.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  weekend: text("weekend").notNull().default(""),
  date: text("date"),
  kind: text("kind", { enum: stayKinds }).notNull().default("listing"),
  priceLow: doublePrecision("price_low"),
  totalPrice: doublePrecision("total_price").notNull(),
  // Stored only, never fetched.
  link: text("link"),
  // Null means unknown (an estimate may leave them out).
  beds: integer("beds"),
  amenities: text("amenities").array(),
  createdBy: text("created_by").references(() => user.id, {
    onDelete: "set null",
  }),
});

export const costItems = pgTable(
  "cost_items",
  {
    id: serial("id").primaryKey(),
    optionId: integer("option_id")
      .notNull()
      .references(() => tripOptions.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    category: text("category", { enum: costCategories }).notNull(),
    amount: doublePrecision("amount").notNull(),
    perPerson: boolean("per_person").notNull(),
    optional: boolean("optional").notNull().default(false),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
  },
  (table) => [
    check(
      "cost_items_category_check",
      sql`${table.category} in ('travel', 'food', 'activity', 'other')`,
    ),
  ],
);

export const travelModeValues = ["drive", "fly"] as const;

// What getting to an option costs one person from a starting city. One per
// city and option; `city_key` is the city lower-cased with spaces collapsed.
export const travelEstimates = pgTable(
  "travel_estimates",
  {
    id: serial("id").primaryKey(),
    optionId: integer("option_id")
      .notNull()
      .references(() => tripOptions.id, { onDelete: "cascade" }),
    city: text("city").notNull(),
    cityKey: text("city_key").notNull(),
    mode: text("mode", { enum: travelModeValues }).notNull(),
    low: doublePrecision("low").notNull(),
    high: doublePrecision("high").notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
  },
  (table) => [
    uniqueIndex("travel_estimates_option_city_unique").on(
      table.optionId,
      table.cityKey,
    ),
  ],
);

// One vote per member per trip. Deleting the option, the member or the trip
// removes the vote.
export const optionVotes = pgTable(
  "option_votes",
  {
    tripId: integer("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    optionId: integer("option_id")
      .notNull()
      .references(() => tripOptions.id, { onDelete: "cascade" }),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.tripId, table.userId] })],
);

// The group's one message board, plain text. An author who deletes their
// account leaves the message with no author.
export const messages = pgTable("messages", {
  id: serial("id").primaryKey(),
  tripId: integer("trip_id")
    .notNull()
    .references(() => trips.id, { onDelete: "cascade" }),
  authorId: text("author_id").references(() => user.id, {
    onDelete: "set null",
  }),
  body: text("body").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  // A deleted post keeps its row, with no text, so it still counts toward the
  // posting limit.
  deletedAt: timestamp("deleted_at"),
});

// Which optional cost items each friend pays for. Private, like a budget: only
// server code may read this table. Deleting either side removes the row.
export const friendCostOptIns = pgTable(
  "friend_cost_opt_ins",
  {
    friendId: integer("friend_id")
      .notNull()
      .references(() => friends.id, { onDelete: "cascade" }),
    costItemId: integer("cost_item_id")
      .notNull()
      .references(() => costItems.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.friendId, table.costItemId] })],
);

// One row per call to the suggestion service, used to apply the limits. It
// holds no user id and no content: only the group and the day (UTC).
export const aiUsage = pgTable("ai_usage", {
  id: serial("id").primaryKey(),
  groupId: text("group_id")
    .notNull()
    .references(() => groups.id, { onDelete: "cascade" }),
  day: text("day").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// A member who confirmed they are 18 or older before using AI suggestions.
export const aiAgeConfirmations = pgTable("ai_age_confirmations", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  confirmedAt: timestamp("confirmed_at").notNull().defaultNow(),
});
