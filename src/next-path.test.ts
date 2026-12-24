import { describe, expect, it } from "vitest";
import { safeNextPath, signInUrl } from "./next-path.ts";

describe("safeNextPath", () => {
  it("accepts paths on this site", () => {
    expect(safeNextPath("/join/abc_-123")).toBe("/join/abc_-123");
    expect(safeNextPath("/groups/x?y=1")).toBe("/groups/x?y=1");
    expect(safeNextPath("/")).toBe("/");
  });

  it("rejects anything that could leave the site", () => {
    for (const bad of [
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "/\\/evil.example",
      "evil",
      "javascript:alert(1)",
      "/a\nb",
      "",
      undefined,
      42,
      ["/join/x"],
    ]) {
      expect(safeNextPath(bad)).toBeUndefined();
    }
  });
});

describe("signInUrl", () => {
  it("carries a safe return path", () => {
    expect(signInUrl("/join/a b")).toBe("/sign-in?next=%2Fjoin%2Fa%20b");
  });

  it("drops an unsafe one", () => {
    expect(signInUrl("//evil.example")).toBe("/sign-in");
    expect(signInUrl()).toBe("/sign-in");
    expect(signInUrl("/")).toBe("/sign-in");
  });
});
