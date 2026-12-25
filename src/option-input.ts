import { cityKey } from "./cost.ts";
import { isRealDate } from "./friend-input.ts";
import type { TravelMode } from "./types.ts";

// Limits for one trip. A group compares at most this many options, and an
// option holds at most this many stays.
export const maxOptions = 10;
export const maxStaysPerOption = 20;

const maxPrice = 1_000_000;
const maxBeds = 100;
const maxListLength = 10;
const maxItemLength = 40;

export const travelModes = [
  "drive",
  "fly",
] as const satisfies readonly TravelMode[];

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const text = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

function parseMoney(value: unknown): number {
  const t = text(value);
  return t === "" ? Number.NaN : Number(t);
}

const goodPrice = (n: number) => Number.isFinite(n) && n > 0 && n <= maxPrice;

// A comma separated list, without blanks or repeats.
function parseList(value: unknown): Parsed<string[]> {
  const items = [
    ...new Set(
      text(value)
        .split(",")
        .map((t) => t.trim().replace(/\s+/g, " "))
        .filter((t) => t !== ""),
    ),
  ];
  if (items.length > maxListLength) {
    return {
      ok: false,
      error: `Use at most ${maxListLength} items in a list.`,
    };
  }
  if (items.some((t) => t.length > maxItemLength)) {
    return { ok: false, error: "Use shorter names in the list." };
  }
  return { ok: true, value: items };
}

// Only http and https links are kept. A link is stored and shown, and never
// fetched by the server.
export function parseLink(value: unknown): Parsed<string> {
  const link = text(value);
  const bad = {
    ok: false,
    error: "Enter a link that starts with http:// or https://.",
  } as const;
  if (link === "" || link.length > 2000 || /\s/.test(link)) return bad;
  try {
    const url = new URL(link);
    if (url.protocol !== "http:" && url.protocol !== "https:") return bad;
    if (url.hostname === "") return bad;
  } catch {
    return bad;
  }
  return { ok: true, value: link };
}

// A link that is safe to put in a page, or undefined.
export function safeLink(value: unknown): string | undefined {
  const parsed = parseLink(value);
  return parsed.ok ? parsed.value : undefined;
}

export interface RawOption {
  destination: string;
  startDate: string;
  endDate: string;
  // Separated with commas, such as "beach, food".
  styles: string;
}

export interface NewOption {
  destination: string;
  startDate: string;
  endDate: string;
  styles: string[];
}

export function parseOptionInput(raw: RawOption): Parsed<NewOption> {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "Check the option and try again." };
  }
  const destination = text(raw.destination).replace(/\s+/g, " ");
  if (destination === "") {
    return { ok: false, error: "Enter a destination." };
  }
  if (destination.length > 100) {
    return { ok: false, error: "Use a shorter destination." };
  }
  const startDate = text(raw.startDate);
  const endDate = text(raw.endDate);
  if (!isRealDate(startDate) || !isRealDate(endDate)) {
    return { ok: false, error: "Enter a start date and an end date." };
  }
  if (endDate < startDate) {
    return {
      ok: false,
      error: "The end date cannot be before the start date.",
    };
  }
  const styles = parseList(raw.styles);
  if (!styles.ok) return styles;
  return {
    ok: true,
    value: { destination, startDate, endDate, styles: styles.value },
  };
}

export interface RawStay {
  kind: string;
  name: string;
  // An estimate has a low and a high price. A listing has a total price.
  priceLow: string;
  priceHigh: string;
  totalPrice: string;
  link: string;
  beds: string;
  // Separated with commas.
  amenities: string;
}

// Beds and amenities left empty on an estimate are unknown, not zero or none.
export interface NewStay {
  kind: "estimate" | "listing";
  name: string;
  priceLow: number | null;
  // The total price of a listing, or the high end of an estimate.
  priceHigh: number;
  link: string | null;
  beds: number | null;
  amenities: string[] | null;
}

function parseBeds(value: unknown): Parsed<number | null> {
  const t = text(value);
  if (t === "") return { ok: true, value: null };
  const beds = Number(t);
  if (!Number.isInteger(beds) || beds < 1 || beds > maxBeds) {
    return { ok: false, error: "Enter a whole number of beds, 1 or more." };
  }
  return { ok: true, value: beds };
}

function parseName(value: unknown): Parsed<string> {
  const name = text(value).replace(/\s+/g, " ");
  if (name === "") return { ok: false, error: "Enter a name for the stay." };
  if (name.length > 100) return { ok: false, error: "Use a shorter name." };
  return { ok: true, value: name };
}

export function parseStayInput(raw: RawStay): Parsed<NewStay> {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "Check the stay and try again." };
  }
  const name = parseName(raw.name);
  if (!name.ok) return name;
  const beds = parseBeds(raw.beds);
  if (!beds.ok) return beds;

  if (raw.kind === "estimate") {
    const low = parseMoney(raw.priceLow);
    const high = parseMoney(raw.priceHigh);
    if (!goodPrice(low) || !goodPrice(high)) {
      return { ok: false, error: "Enter a low and a high price above zero." };
    }
    if (low > high) {
      return {
        ok: false,
        error: "The low price cannot be above the high price.",
      };
    }
    const amenities = parseList(raw.amenities);
    if (!amenities.ok) return amenities;
    return {
      ok: true,
      value: {
        kind: "estimate",
        name: name.value,
        priceLow: low,
        priceHigh: high,
        link: null,
        beds: beds.value,
        amenities: amenities.value.length > 0 ? amenities.value : null,
      },
    };
  }
  if (raw.kind === "listing") return parseListingFields(name.value, raw);
  return { ok: false, error: "Choose estimate or listing." };
}

function parseListingFields(name: string, raw: RawStay): Parsed<NewStay> {
  const link = parseLink(raw.link);
  if (!link.ok) return link;
  const price = parseMoney(raw.totalPrice);
  if (!goodPrice(price)) {
    return { ok: false, error: "Enter a total price above zero." };
  }
  const beds = parseBeds(raw.beds);
  if (!beds.ok) return beds;
  if (beds.value === null) {
    return { ok: false, error: "Enter the number of beds." };
  }
  const amenities = parseList(raw.amenities);
  if (!amenities.ok) return amenities;
  return {
    ok: true,
    value: {
      kind: "listing",
      name,
      priceLow: null,
      priceHigh: price,
      link: link.value,
      beds: beds.value,
      amenities: amenities.value,
    },
  };
}

// The real listing that replaces an estimate: same fields as a listing.
export type RawListing = Omit<RawStay, "kind" | "priceLow" | "priceHigh">;

export function parseListingInput(raw: RawListing): Parsed<NewStay> {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "Check the listing and try again." };
  }
  const name = parseName(raw.name);
  if (!name.ok) return name;
  return parseListingFields(name.value, {
    ...raw,
    kind: "listing",
    priceLow: "",
    priceHigh: "",
  });
}

export interface RawTravel {
  city: string;
  mode: string;
  low: string;
  high: string;
}

export interface NewTravel {
  city: string;
  mode: TravelMode;
  low: number;
  high: number;
}

export function parseTravelInput(raw: RawTravel): Parsed<NewTravel> {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "Check the travel estimate and try again." };
  }
  const city = text(raw.city).replace(/\s+/g, " ");
  if (cityKey(city) === "") return { ok: false, error: "Enter a city." };
  if (city.length > 100)
    return { ok: false, error: "Use a shorter city name." };
  const mode = travelModes.find((m) => m === raw.mode);
  if (mode === undefined) {
    return { ok: false, error: "Choose driving or flying." };
  }
  const low = parseMoney(raw.low);
  const high = parseMoney(raw.high);
  if (!goodPrice(low) || !goodPrice(high)) {
    return { ok: false, error: "Enter a low and a high price above zero." };
  }
  if (low > high) {
    return {
      ok: false,
      error: "The low price cannot be above the high price.",
    };
  }
  return { ok: true, value: { city, mode, low, high } };
}
