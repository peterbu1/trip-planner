import { describe, expect, it } from "vitest";
import {
  defaultAppPerDay,
  defaultGroupPerDay,
  defaultGroupTotal,
  noKeyMessage,
  offMessage,
  readAiSettings,
  unavailableReason,
} from "./config.ts";

describe("AI settings", () => {
  it("has no key and no limits by default outside production", () => {
    const s = readAiSettings({});
    expect(s).toMatchObject({
      enabled: true,
      hasKey: false,
      fake: false,
      production: false,
      groupPerDay: defaultGroupPerDay,
      groupTotal: defaultGroupTotal,
      appPerDay: defaultAppPerDay,
    });
    expect(unavailableReason(s)).toBe(noKeyMessage);
  });

  it("is available with a key, and the off switch wins", () => {
    expect(unavailableReason(readAiSettings({ GEMINI_API_KEY: "k" }))).toBe(
      null,
    );
    for (const off of ["false", "0", "OFF", " no "]) {
      const s = readAiSettings({
        GEMINI_API_KEY: "k",
        AI_SUGGESTIONS_ENABLED: off,
      });
      expect(unavailableReason(s)).toBe(offMessage);
    }
  });

  it("reads the limits and ignores bad values", () => {
    const s = readAiSettings({
      NODE_ENV: "production",
      AI_GROUP_DAILY_LIMIT: "5",
      AI_GROUP_TOTAL_LIMIT: "-1",
      AI_APP_DAILY_LIMIT: "x",
      AI_TIMEOUT_MS: "1500",
    });
    expect(s).toMatchObject({
      production: true,
      groupPerDay: 5,
      groupTotal: defaultGroupTotal,
      appPerDay: defaultAppPerDay,
      timeoutMs: 1500,
    });
  });

  it("refuses the fake provider in production", () => {
    expect(readAiSettings({ AI_SUGGESTIONS_FAKE: "1" }).fake).toBe(true);
    expect(
      readAiSettings({ AI_SUGGESTIONS_FAKE: "1", NODE_ENV: "production" }).fake,
    ).toBe(false);
  });
});
