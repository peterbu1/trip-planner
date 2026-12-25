import "server-only";
import { and, count, eq, sql } from "drizzle-orm";
import { cityKey } from "../../cost.ts";
import { type NewCostItem, parseCostInput } from "../../cost-input.ts";
import { isRealDate } from "../../friend-input.ts";
import {
  maxOptions,
  type NewOption,
  type NewStay,
  type NewTravel,
  parseOptionInput,
  parseStayInput,
  parseTravelInput,
} from "../../option-input.ts";
import type { Db } from "../db.ts";
import {
  listOptions,
  optionLimitMessage,
  stayValues,
  type Trip,
  votingClosedOptionsMessage,
} from "../repo.ts";
import {
  aiAgeConfirmations,
  aiUsage,
  costItems,
  friends,
  groups,
  stays,
  travelEstimates,
  tripOptions,
} from "../schema.ts";
import { isVotingClosed } from "../votes.ts";
import {
  type AiSettings,
  readAiSettings,
  unavailableReason,
} from "./config.ts";
import { fakeProvider } from "./fake.ts";
import { geminiProvider } from "./gemini.ts";
import {
  type SuggestionProvider,
  type SuggestionRequest,
  SuggestionServiceError,
} from "./provider.ts";

// Each request asks for this many new options, or fewer if the cap is near.
export const suggestionsPerRequest = 3;

// Sanity limits on what a model may claim, in US dollars.
const maxStayPrice = 200_000;
const maxPersonPrice = 50_000;
const maxInterests = 20;
const maxCities = 10;

export const timeoutMessage =
  "The suggestion service took too long. Try again later.";
export const failedMessage =
  "The suggestion service failed. Try again later. It has not been counted against your limit.";
export const nothingUsableMessage =
  "The suggestions could not be used. Try again.";
export const adultMessage =
  "Confirm that you are 18 or older to use AI suggestions.";
export const datesMessage = "Enter a start date and an end date.";
export const noRoomMessage = `The group already has the most options (${maxOptions}). Delete one to make room.`;

export interface RawSuggestRequest {
  startDate: string;
  endDate: string;
  // True when the member ticks "I am 18 or older".
  confirmAdult?: boolean;
}

export interface SuggestDeps {
  settings: AiSettings;
  // Undefined when none is set up: the feature is then off.
  provider: SuggestionProvider | undefined;
  now?: Date;
}

export type SuggestOutcome =
  { ok: true; added: number; dropped: number } | { ok: false; error: string };

// The provider the app uses: the built-in fake for tests (never in
// production), else Gemini when a key is set.
export function resolveProvider(
  settings: AiSettings = readAiSettings(),
): SuggestionProvider | undefined {
  if (unavailableReason(settings) !== null) return undefined;
  return settings.fake ? fakeProvider : geminiProvider();
}

// ---- What the model is told ----------------------------------------------

// Text that is safe to store and show: plain words, no markup, no links.
export function plainText(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim().replace(/\s+/g, " ");
  if (text === "" || text.length > max) return undefined;
  if (
    /[<>`{}[\]\\]|:\/\/|\bwww\.|\b[a-z0-9-]+\.(com|net|org|io|app)\b/i.test(
      text,
    )
  ) {
    return undefined;
  }
  return text;
}

// Only dates, cities and interests, each as a plain list. Lists are sorted and
// merged, so their order and counts say nothing about any one friend. The
// group's default city is always included, and it is public anyway.
export async function buildRequest(
  db: Db,
  trip: Trip,
  dates: { startDate: string; endDate: string },
  count: number,
): Promise<SuggestionRequest> {
  const rows = await db
    .select({
      startingCity: friends.startingCity,
      interests: friends.interests,
    })
    .from(friends)
    .where(eq(friends.tripId, trip.id));
  const [group] = await db
    .select({ defaultCity: groups.defaultCity })
    .from(groups)
    .where(eq(groups.id, trip.groupId));

  const cities = new Map<string, string>();
  for (const raw of [group?.defaultCity, ...rows.map((r) => r.startingCity)]) {
    const city = plainText(raw, 100);
    if (city !== undefined && !cities.has(cityKey(city))) {
      cities.set(cityKey(city), city);
    }
  }
  const interests = new Set<string>();
  for (const row of rows) {
    for (const raw of row.interests) {
      const interest = plainText(raw, 40)?.toLowerCase();
      if (interest !== undefined) interests.add(interest);
    }
  }
  return {
    startDate: dates.startDate,
    endDate: dates.endDate,
    cities: [...cities.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(0, maxCities)
      .map(([, city]) => city),
    interests: [...interests].sort().slice(0, maxInterests),
    count,
  };
}

// ---- Checking what the model said ----------------------------------------

export interface ValidSuggestion {
  option: NewOption;
  pitch: string;
  stay: NewStay;
  travel: NewTravel[];
  costs: NewCostItem[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// A whole-dollar range with 0 < low <= high <= cap, or undefined.
function priceRange(
  value: unknown,
  cap: number,
): { low: number; high: number } | undefined {
  if (!isRecord(value)) return undefined;
  const { low, high } = value;
  if (typeof low !== "number" || typeof high !== "number") return undefined;
  const l = Math.round(low);
  const h = Math.round(high);
  if (!Number.isFinite(l) || !Number.isFinite(h)) return undefined;
  if (l < 1 || h < l || h > cap) return undefined;
  return { low: l, high: h };
}

// Plain code decides whether a suggestion is usable. The prices become
// estimates that the solver then checks against each friend's limits.
export function checkSuggestion(
  raw: unknown,
  request: Pick<SuggestionRequest, "startDate" | "endDate" | "cities">,
): ValidSuggestion | undefined {
  if (!isRecord(raw)) return undefined;
  const destination = plainText(raw.destination, 100);
  const pitch = plainText(raw.pitch, 300);
  if (destination === undefined || pitch === undefined) return undefined;

  const styles: string[] = [];
  for (const style of Array.isArray(raw.styles) ? raw.styles.slice(0, 5) : []) {
    const text = plainText(style, 40);
    if (text === undefined || text.includes(",")) return undefined;
    styles.push(text);
  }
  const option = parseOptionInput({
    destination,
    startDate: request.startDate,
    endDate: request.endDate,
    styles: styles.join(", "),
  });
  if (!option.ok) return undefined;

  const stayRange = priceRange(raw.stay, maxStayPrice);
  const food = priceRange(raw.food, maxPersonPrice);
  const activities = priceRange(raw.activities, maxPersonPrice);
  if (!stayRange || !food || !activities) return undefined;
  const stay = parseStayInput({
    kind: "estimate",
    name: "Estimated stay",
    priceLow: String(stayRange.low),
    priceHigh: String(stayRange.high),
    totalPrice: "",
    link: "",
    beds: "",
    amenities: "",
  });
  if (!stay.ok) return undefined;

  // Only the cities that were sent. A city the model made up is ignored, so
  // the model cannot add a place that then matches someone.
  const wanted = new Map(request.cities.map((c) => [cityKey(c), c]));
  const travel = new Map<string, NewTravel>();
  for (const row of Array.isArray(raw.travel) ? raw.travel : []) {
    if (!isRecord(row) || typeof row.city !== "string") return undefined;
    const city = wanted.get(cityKey(row.city));
    if (city === undefined || travel.has(cityKey(city))) continue;
    const range = priceRange(row, maxPersonPrice);
    if (!range) return undefined;
    const parsed = parseTravelInput({
      city,
      mode: String(row.mode),
      low: String(range.low),
      high: String(range.high),
    });
    if (!parsed.ok) return undefined;
    travel.set(cityKey(city), parsed.value);
  }

  // Every sent city needs a fare. Without one the option would look cheaper
  // than it is for anyone starting there.
  if (travel.size < wanted.size) return undefined;

  const costs: NewCostItem[] = [];
  for (const [label, category, range] of [
    ["Food", "food", food],
    ["Activities", "activity", activities],
  ] as const) {
    // A cost item holds one amount: the high end. The range is in the name.
    const item = parseCostInput({
      name: `${label} (estimate $${range.low} to $${range.high} each)`,
      category,
      amount: String(range.high),
      perPerson: true,
      optional: false,
    });
    if (!item.ok) return undefined;
    costs.push(item.item);
  }
  return {
    option: option.value,
    pitch,
    stay: stay.value,
    travel: [...travel.values()],
    costs,
  };
}

// Keeps the usable suggestions, without repeats of each other or of options the
// group already has.
export function checkAnswer(
  answer: unknown,
  request: Pick<SuggestionRequest, "startDate" | "endDate" | "cities">,
  existing: readonly string[],
): { valid: ValidSuggestion[]; dropped: number } {
  const list =
    isRecord(answer) && Array.isArray(answer.suggestions)
      ? answer.suggestions
      : [];
  const seen = new Set(existing.map((d) => d.trim().toLowerCase()));
  const valid: ValidSuggestion[] = [];
  let dropped = 0;
  for (const raw of list) {
    const checked = checkSuggestion(raw, request);
    const key = checked?.option.destination.toLowerCase();
    if (checked === undefined || key === undefined || seen.has(key)) {
      dropped += 1;
      continue;
    }
    seen.add(key);
    valid.push(checked);
  }
  return { valid, dropped };
}

// ---- Limits --------------------------------------------------------------

const usageLock = 9_000_000_001;

export const groupDayMessage = (n: number) =>
  `This group has already asked for suggestions ${n} time${n === 1 ? "" : "s"} today (the daily limit). Try again tomorrow.`;
export const groupTotalMessage = (n: number) =>
  `This group has used all ${n} of its AI suggestion requests (the limit for each group).`;
export const appDayMessage =
  "The site has reached its daily limit for AI suggestions. Try again tomorrow.";

const dayOf = (now: Date) => now.toISOString().slice(0, 10);

// Counts the request before the call, under a lock, so two requests at the
// same moment cannot both pass. Limits apply only in production.
async function reserve(
  db: Db,
  groupId: string,
  settings: AiSettings,
  now: Date,
): Promise<{ ok: true; id: number | null } | { ok: false; error: string }> {
  if (!settings.production) return { ok: true, id: null };
  const day = dayOf(now);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${usageLock})`);
    const total = async (...where: Parameters<typeof and>) => {
      const [row] = await tx
        .select({ n: count() })
        .from(aiUsage)
        .where(and(...where));
      return row?.n ?? 0;
    };
    if ((await total(eq(aiUsage.groupId, groupId))) >= settings.groupTotal) {
      return {
        ok: false as const,
        error: groupTotalMessage(settings.groupTotal),
      };
    }
    if (
      (await total(eq(aiUsage.groupId, groupId), eq(aiUsage.day, day))) >=
      settings.groupPerDay
    ) {
      return {
        ok: false as const,
        error: groupDayMessage(settings.groupPerDay),
      };
    }
    if ((await total(eq(aiUsage.day, day))) >= settings.appPerDay) {
      return { ok: false as const, error: appDayMessage };
    }
    const [row] = await tx
      .insert(aiUsage)
      .values({ groupId, day })
      .returning({ id: aiUsage.id });
    return { ok: true as const, id: row?.id ?? null };
  });
}

async function refund(db: Db, id: number | null): Promise<void> {
  if (id !== null) await db.delete(aiUsage).where(eq(aiUsage.id, id));
}

// ---- The call ------------------------------------------------------------

async function callWithTimeout(
  provider: SuggestionProvider,
  request: SuggestionRequest,
  ms: number,
): Promise<unknown> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new SuggestionServiceError(timeoutMessage));
    }, ms);
  });
  try {
    return await Promise.race([
      provider.suggest(request, controller.signal),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// Saves the options with their stay, travel and costs in one step, up to the
// option cap. Rows have no author, and `ai_generated` lets any member change
// them.
async function save(
  db: Db,
  trip: Trip,
  list: readonly ValidSuggestion[],
): Promise<{ ok: true; added: number } | { ok: false; error: string }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${trip.id})`);
    if (await isVotingClosed(tx, trip.id)) {
      return { ok: false as const, error: votingClosedOptionsMessage };
    }
    const room = maxOptions - (await listOptions(tx, trip.id)).length;
    if (room <= 0) return { ok: false as const, error: optionLimitMessage };
    const take = list.slice(0, room);
    for (const s of take) {
      const [row] = await tx
        .insert(tripOptions)
        .values({
          ...s.option,
          tripId: trip.id,
          createdBy: null,
          aiGenerated: true,
          pitch: s.pitch,
        })
        .returning({ id: tripOptions.id });
      if (!row) throw new Error("Could not save the suggestion.");
      const optionId = row.id;
      await tx
        .insert(stays)
        .values({ ...stayValues(s.stay), optionId, createdBy: null });
      if (s.travel.length > 0) {
        await tx.insert(travelEstimates).values(
          s.travel.map((t) => ({
            ...t,
            optionId,
            cityKey: cityKey(t.city),
            createdBy: null,
          })),
        );
      }
      await tx
        .insert(costItems)
        .values(s.costs.map((c) => ({ ...c, optionId, createdBy: null })));
    }
    return { ok: true as const, added: take.length };
  });
}

// Asks the model for destination suggestions and adds the usable ones to the
// trip. The caller must already know the user is a member of the trip's group.
export async function requestSuggestions(
  db: Db,
  trip: Trip,
  userId: string,
  raw: RawSuggestRequest,
  deps: SuggestDeps,
): Promise<SuggestOutcome> {
  const { settings, provider } = deps;
  const unavailable = unavailableReason(settings);
  if (unavailable !== null) return { ok: false, error: unavailable };
  if (!provider) return { ok: false, error: unavailable ?? "Not set up." };

  const startDate =
    typeof raw?.startDate === "string" ? raw.startDate.trim() : "";
  const endDate = typeof raw?.endDate === "string" ? raw.endDate.trim() : "";
  if (!isRealDate(startDate) || !isRealDate(endDate) || endDate < startDate) {
    return { ok: false, error: datesMessage };
  }

  // The confirmation is kept on the server, so it is asked for only once.
  const [confirmed] = await db
    .select({ userId: aiAgeConfirmations.userId })
    .from(aiAgeConfirmations)
    .where(eq(aiAgeConfirmations.userId, userId));
  if (!confirmed) {
    if (raw.confirmAdult !== true) return { ok: false, error: adultMessage };
    await db
      .insert(aiAgeConfirmations)
      .values({ userId })
      .onConflictDoNothing();
  }

  if (await isVotingClosed(db, trip.id)) {
    return { ok: false, error: votingClosedOptionsMessage };
  }
  const existing = await listOptions(db, trip.id);
  const room = maxOptions - existing.length;
  if (room <= 0) return { ok: false, error: noRoomMessage };

  const now = deps.now ?? new Date();
  const reserved = await reserve(db, trip.groupId, settings, now);
  if (!reserved.ok) return reserved;

  try {
    const request = await buildRequest(
      db,
      trip,
      { startDate, endDate },
      Math.min(suggestionsPerRequest, room),
    );
    let answer: unknown;
    try {
      answer = await callWithTimeout(provider, request, settings.timeoutMs);
    } catch (error) {
      // A timed-out call may still have reached Google, so it stays counted.
      const timedOut =
        error instanceof SuggestionServiceError &&
        error.message === timeoutMessage;
      if (!timedOut) await refund(db, reserved.id);
      return {
        ok: false,
        error:
          error instanceof SuggestionServiceError
            ? error.message
            : failedMessage,
      };
    }
    const { valid, dropped } = checkAnswer(
      answer,
      request,
      existing.map((o) => o.destination),
    );
    if (valid.length === 0) {
      // The call was made, so it counts. This stops endless retries.
      return { ok: false, error: nothingUsableMessage };
    }
    const saved = await save(db, trip, valid);
    if (!saved.ok) {
      await refund(db, reserved.id);
      return saved;
    }
    return {
      ok: true,
      added: saved.added,
      dropped: dropped + (valid.length - saved.added),
    };
  } catch (error) {
    await refund(db, reserved.id);
    throw error;
  }
}
