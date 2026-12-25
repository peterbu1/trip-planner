import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const keyed =
  /^(BETTER_AUTH_SECRET|GOOGLE_CLIENT_ID|GOOGLE_CLIENT_SECRET|RESEND_API_KEY|EMAIL_FROM|ANTHROPIC_API_KEY|DATABASE_URL|DATABASE_URL_UNPOOLED|CONTACT_EMAIL)=(.+)$/;

describe("secrets", () => {
  it("leaves every key empty in .env.example", () => {
    const filled = readFileSync(".env.example", "utf8")
      .split("\n")
      .filter((line) => keyed.test(line));
    expect(filled).toEqual([]);
  });

  it("tracks no .env file except the example", () => {
    const tracked = execFileSync("git", ["ls-files"], { encoding: "utf8" })
      .split("\n")
      .filter((f) => /(^|\/)\.env/.test(f) && f !== ".env.example");
    expect(tracked).toEqual([]);
  });
});
