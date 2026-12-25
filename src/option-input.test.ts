import { describe, expect, it } from "vitest";
import {
  parseLink,
  parseListingInput,
  parseOptionInput,
  parseStayInput,
  parseTravelInput,
  type RawStay,
  safeLink,
} from "./option-input.ts";

const option = {
  destination: "  Lisbon  ",
  startDate: "2027-06-10",
  endDate: "2027-06-14",
  styles: "beach, food, beach",
};

describe("options", () => {
  it("accepts a destination, dates and styles", () => {
    expect(parseOptionInput(option)).toEqual({
      ok: true,
      value: {
        destination: "Lisbon",
        startDate: "2027-06-10",
        endDate: "2027-06-14",
        styles: ["beach", "food"],
      },
    });
    const one = parseOptionInput({
      ...option,
      styles: "",
      endDate: "2027-06-10",
    });
    expect(one.ok && one.value.styles).toEqual([]);
  });

  it("refuses bad dates, an empty destination and long text", () => {
    const bad = (change: Partial<typeof option>) =>
      parseOptionInput({ ...option, ...change });
    expect(bad({ destination: "  " }).ok).toBe(false);
    expect(bad({ destination: "x".repeat(101) }).ok).toBe(false);
    expect(bad({ startDate: "" }).ok).toBe(false);
    expect(bad({ endDate: "2027-02-30" }).ok).toBe(false);
    expect(bad({ startDate: "June 10" }).ok).toBe(false);
    expect(bad({ endDate: "2027-06-09" })).toEqual({
      ok: false,
      error: "The end date cannot be before the start date.",
    });
    expect(bad({ styles: "x".repeat(41) }).ok).toBe(false);
    expect(bad({ styles: "a,b,c,d,e,f,g,h,i,j,k" }).ok).toBe(false);
    expect(parseOptionInput(null as never).ok).toBe(false);
  });
});

const estimate: RawStay = {
  kind: "estimate",
  name: "Beach house",
  priceLow: "1000",
  priceHigh: "1500",
  totalPrice: "",
  link: "",
  beds: "",
  amenities: "",
};

const listing: RawStay = {
  kind: "listing",
  name: "Sea Villa",
  priceLow: "",
  priceHigh: "",
  totalPrice: "1200.50",
  link: "https://example.test/villa",
  beds: "8",
  amenities: "parking, hot tub",
};

describe("stays", () => {
  it("accepts an estimate with unknown beds and amenities", () => {
    expect(parseStayInput(estimate)).toEqual({
      ok: true,
      value: {
        kind: "estimate",
        name: "Beach house",
        priceLow: 1000,
        priceHigh: 1500,
        link: null,
        beds: null,
        amenities: null,
      },
    });
  });

  it("accepts an estimate that says its beds and amenities", () => {
    const parsed = parseStayInput({
      ...estimate,
      beds: "6",
      amenities: "parking",
    });
    expect(parsed.ok && parsed.value).toMatchObject({
      beds: 6,
      amenities: ["parking"],
    });
  });

  it("refuses an estimate whose low price is above its high price", () => {
    expect(parseStayInput({ ...estimate, priceLow: "2000" }).ok).toBe(false);
    expect(parseStayInput({ ...estimate, priceLow: "-1" }).ok).toBe(false);
    expect(parseStayInput({ ...estimate, priceHigh: "0" }).ok).toBe(false);
    expect(parseStayInput({ ...estimate, priceHigh: "abc" }).ok).toBe(false);
    expect(parseStayInput({ ...estimate, priceHigh: "1e9" }).ok).toBe(false);
    expect(parseStayInput({ ...estimate, priceLow: "" }).ok).toBe(false);
  });

  it("accepts a listing with a link, price, beds and amenities", () => {
    expect(parseStayInput(listing)).toEqual({
      ok: true,
      value: {
        kind: "listing",
        name: "Sea Villa",
        priceLow: null,
        priceHigh: 1200.5,
        link: "https://example.test/villa",
        beds: 8,
        amenities: ["parking", "hot tub"],
      },
    });
  });

  it("refuses a listing that is missing something real", () => {
    expect(parseStayInput({ ...listing, link: "" }).ok).toBe(false);
    expect(parseStayInput({ ...listing, totalPrice: "0" }).ok).toBe(false);
    expect(parseStayInput({ ...listing, totalPrice: "-5" }).ok).toBe(false);
    expect(parseStayInput({ ...listing, beds: "" }).ok).toBe(false);
    expect(parseStayInput({ ...listing, beds: "2.5" }).ok).toBe(false);
    expect(parseStayInput({ ...listing, beds: "0" }).ok).toBe(false);
  });

  it("refuses bad names and kinds", () => {
    expect(parseStayInput({ ...listing, name: " " }).ok).toBe(false);
    expect(parseStayInput({ ...listing, name: "x".repeat(101) }).ok).toBe(
      false,
    );
    expect(parseStayInput({ ...listing, kind: "guess" }).ok).toBe(false);
    expect(parseStayInput(undefined as never).ok).toBe(false);
  });

  it("takes a listing for an estimate", () => {
    const { kind: _k, priceLow: _l, priceHigh: _h, ...raw } = listing;
    expect(parseListingInput(raw)).toEqual(parseStayInput(listing));
    expect(parseListingInput({ ...raw, link: "javascript:alert(1)" }).ok).toBe(
      false,
    );
  });
});

describe("links", () => {
  it("keeps only http and https links", () => {
    for (const ok of ["http://a.test", "https://a.test/x?y=1#z"]) {
      expect(parseLink(ok)).toEqual({ ok: true, value: ok });
    }
    for (const bad of [
      "",
      "   ",
      "javascript:alert(1)",
      "data:text/html,hi",
      "file:///etc/passwd",
      "ftp://a.test",
      "//a.test",
      "a.test",
      "https://",
      "https://a b.test",
      `https://a.test/${"x".repeat(2000)}`,
      undefined,
      42,
    ]) {
      expect(parseLink(bad).ok).toBe(false);
    }
  });

  it("gives a safe link or nothing", () => {
    expect(safeLink("https://a.test")).toBe("https://a.test");
    expect(safeLink("javascript:alert(1)")).toBeUndefined();
    expect(safeLink(null)).toBeUndefined();
  });
});

describe("travel estimates", () => {
  const travel = { city: "  Boston ", mode: "fly", low: "100", high: "250" };

  it("accepts a city, a mode and a range", () => {
    expect(parseTravelInput(travel)).toEqual({
      ok: true,
      value: { city: "Boston", mode: "fly", low: 100, high: 250 },
    });
  });

  it("refuses bad input", () => {
    expect(parseTravelInput({ ...travel, city: " " }).ok).toBe(false);
    expect(parseTravelInput({ ...travel, mode: "swim" }).ok).toBe(false);
    expect(parseTravelInput({ ...travel, low: "300" }).ok).toBe(false);
    expect(parseTravelInput({ ...travel, low: "0" }).ok).toBe(false);
    expect(parseTravelInput({ ...travel, high: "-1" }).ok).toBe(false);
    expect(parseTravelInput({ ...travel, city: "x".repeat(101) }).ok).toBe(
      false,
    );
  });
});
