import type { DateRange, Friend, Stay } from "./types.ts";

export interface FriendOptions {
  weekends: string[];
  amenities: string[];
  // Ids of the trip's optional cost items. Omitted means there are none.
  optionalItemIds?: number[];
}

// What a member types in about themselves. Their name is not typed: it comes
// from their account.
export interface RawDetails {
  budget: string;
  dateRanges: DateRange[];
  mustHaves: string[];
  niceToHaves: string[];
  // Ids of optional cost items this friend pays for.
  optIns?: number[];
  interests?: string[];
  ruledOutPlaces?: string[];
  startingCity?: string;
}

// What a member typed in, as the form shows it. Only ever the caller's own.
export interface MyDetails {
  budget: string;
  dateRanges: DateRange[];
  mustHaves: string[];
  niceToHaves: string[];
  optIns: number[];
  interests: string[];
  ruledOutPlaces: string[];
  startingCity: string;
}

// A member's details without the name. Private to that member.
export type Details = Omit<Friend, "name">;

export type ParsedDetails =
  { ok: true; details: Details } | { ok: false; error: string };

export const fixedInterests = [
  "beach",
  "food",
  "culture",
  "skiing",
  "hiking",
  "nightlife",
  "relaxing",
];

export const limits = {
  dateRanges: 12,
  interests: 10,
  customInterests: 3,
  interestLength: 30,
  ruledOutPlaces: 10,
  placeLength: 60,
  cityLength: 60,
} as const;

function sortedUnique(items: string[]): string[] {
  return [...new Set(items)].sort();
}

export function stayOptions(stays: readonly Stay[]): FriendOptions {
  return {
    weekends: sortedUnique(stays.map((s) => s.weekend)),
    amenities: sortedUnique(stays.flatMap((s) => s.amenities)),
  };
}

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

export function isRealDate(text: unknown): text is string {
  if (typeof text !== "string" || !isoDate.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

// Ranges are sorted and merged where they touch, so the stored list is small
// and the same however it was typed.
export function mergeRanges(ranges: readonly DateRange[]): DateRange[] {
  const sorted = [...ranges].sort(
    (a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end),
  );
  const merged: DateRange[] = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) {
      if (range.end > last.end) last.end = range.end;
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

function cleanText(text: unknown, max: number): string | undefined {
  if (typeof text !== "string") return undefined;
  const clean = text.trim().replace(/\s+/g, " ");
  return clean.length > 0 && clean.length <= max ? clean : undefined;
}

function textList(
  items: unknown,
  max: number,
  length: number,
  label: string,
): { ok: true; list: string[] } | { ok: false; error: string } {
  if (items === undefined) return { ok: true, list: [] };
  if (!Array.isArray(items)) return { ok: false, error: `Check ${label}.` };
  const seen = new Map<string, string>();
  for (const item of items) {
    if (typeof item === "string" && item.trim() === "") continue;
    const clean = cleanText(item, length);
    if (clean === undefined) {
      return {
        ok: false,
        error: `Each of ${label} must be 1 to ${length} characters.`,
      };
    }
    if (!seen.has(clean.toLowerCase())) seen.set(clean.toLowerCase(), clean);
  }
  if (seen.size > max) {
    return { ok: false, error: `Enter at most ${max} of ${label}.` };
  }
  return { ok: true, list: [...seen.values()] };
}

export function parseDetailsInput(
  raw: RawDetails,
  options: FriendOptions,
): ParsedDetails {
  const text = typeof raw.budget === "string" ? raw.budget.trim() : "";
  const budget = text === "" ? Number.NaN : Number(text);
  if (!Number.isFinite(budget) || budget <= 0) {
    return { ok: false, error: "Enter a budget greater than zero." };
  }

  const ranges = raw.dateRanges;
  if (!Array.isArray(ranges) || ranges.length === 0) {
    return { ok: false, error: "Add at least one date range." };
  }
  if (ranges.length > limits.dateRanges) {
    return {
      ok: false,
      error: `Add at most ${limits.dateRanges} date ranges.`,
    };
  }
  for (const range of ranges) {
    if (
      typeof range !== "object" ||
      range === null ||
      !isRealDate(range.start) ||
      !isRealDate(range.end)
    ) {
      return { ok: false, error: "Enter each date range as real dates." };
    }
    if (range.start > range.end) {
      return { ok: false, error: "A date range cannot end before it starts." };
    }
  }
  const dateRanges = mergeRanges(
    ranges.map(({ start, end }) => ({ start, end })),
  );

  const mustHaves = raw.mustHaves;
  const niceToHaves = raw.niceToHaves;
  if (!Array.isArray(mustHaves) || !Array.isArray(niceToHaves)) {
    return { ok: false, error: "Pick amenities from the list." };
  }
  if (
    ![...mustHaves, ...niceToHaves].every((a) => options.amenities.includes(a))
  ) {
    return { ok: false, error: "Pick amenities from the list." };
  }

  const optIns = raw.optIns ?? [];
  const known = options.optionalItemIds ?? [];
  if (
    !Array.isArray(optIns) ||
    !optIns.every((id) => Number.isInteger(id) && known.includes(id))
  ) {
    return { ok: false, error: "Pick extras from the list." };
  }

  const interests = textList(
    raw.interests,
    limits.interests,
    limits.interestLength,
    "interests",
  );
  if (!interests.ok) return interests;
  const interestList = interests.list.map((i) =>
    fixedInterests.includes(i.toLowerCase()) ? i.toLowerCase() : i,
  );
  const custom = interestList.filter((i) => !fixedInterests.includes(i));
  if (custom.length > limits.customInterests) {
    return {
      ok: false,
      error: `Add at most ${limits.customInterests} interests of your own.`,
    };
  }

  const places = textList(
    raw.ruledOutPlaces,
    limits.ruledOutPlaces,
    limits.placeLength,
    "ruled-out places",
  );
  if (!places.ok) return places;

  let startingCity: string | undefined;
  // A client can send any type here, so check before using string methods.
  const sent: unknown = raw.startingCity;
  if (sent !== undefined && (typeof sent !== "string" || sent.trim() !== "")) {
    startingCity = cleanText(raw.startingCity, limits.cityLength);
    if (startingCity === undefined) {
      return {
        ok: false,
        error: `Enter a starting city of up to ${limits.cityLength} characters.`,
      };
    }
  }

  return {
    ok: true,
    details: {
      ...(optIns.length > 0
        ? { optIns: [...new Set(optIns)].sort((a, b) => a - b) }
        : {}),
      maxBudget: budget,
      availableWeekends: [],
      dateRanges,
      mustHaves: sortedUnique(mustHaves),
      niceToHaves: sortedUnique(niceToHaves),
      interests: sortedUnique(interestList),
      ruledOutPlaces: places.list.sort(),
      ...(startingCity === undefined ? {} : { startingCity }),
    },
  };
}
