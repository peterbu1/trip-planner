import { describe, expect, it } from "vitest";
import { maxMessageLength, parseMessage } from "./vote-input.ts";

describe("parseMessage", () => {
  it("trims and keeps plain text as typed", () => {
    expect(parseMessage("  Lisbon looks good \n ")).toEqual({
      ok: true,
      body: "Lisbon looks good",
    });
  });

  it("keeps HTML as inert text", () => {
    expect(parseMessage("<script>alert(1)</script>")).toEqual({
      ok: true,
      body: "<script>alert(1)</script>",
    });
  });

  it("keeps line breaks and strips other control characters", () => {
    expect(parseMessage("a\r\nb\u0000c\u0007d\te")).toEqual({
      ok: true,
      body: "a\nbcde",
    });
  });

  it("rejects empty and non-text input", () => {
    expect(parseMessage("   ").ok).toBe(false);
    expect(parseMessage("\u0000").ok).toBe(false);
    expect(parseMessage(42).ok).toBe(false);
    expect(parseMessage(undefined).ok).toBe(false);
  });

  it("allows the limit and rejects one more", () => {
    expect(parseMessage("x".repeat(maxMessageLength)).ok).toBe(true);
    expect(parseMessage("x".repeat(maxMessageLength + 1)).ok).toBe(false);
  });
});
