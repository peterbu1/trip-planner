import { describe, expect, it } from "vitest";
import {
  assertProductionEnv,
  authProviders,
  devLinksExposed,
  emailDelivery,
  googleEnabled,
  productionProblems,
} from "./auth-config.ts";

describe("production checks", () => {
  const good = {
    NODE_ENV: "production",
    BETTER_AUTH_SECRET: "x".repeat(32),
    DATABASE_URL: "postgres://u:p@db.example.test/trips",
    BETTER_AUTH_URL: "https://trips.example.test",
  };

  it("accepts a complete production setup", () => {
    expect(productionProblems(good)).toEqual([]);
  });

  it("rejects a missing or short secret", () => {
    expect(
      productionProblems({ ...good, BETTER_AUTH_SECRET: undefined }),
    ).toHaveLength(1);
    expect(
      productionProblems({ ...good, BETTER_AUTH_SECRET: "short" }),
    ).toHaveLength(1);
  });

  it("rejects a missing database URL and a non-https address", () => {
    expect(productionProblems({ ...good, DATABASE_URL: "" })).toHaveLength(1);
    expect(
      productionProblems({
        ...good,
        BETTER_AUTH_URL: "http://trips.example.test",
      }),
    ).toHaveLength(1);
  });

  it("rejects an address that is not a bare https origin", () => {
    for (const BETTER_AUTH_URL of [
      "https://",
      "https://trips.example.test/",
      "https://trips.example.test/app",
    ]) {
      expect(productionProblems({ ...good, BETTER_AUTH_URL })).toHaveLength(1);
    }
  });

  it("needs a direct address beside a pooled one", () => {
    const pooled = {
      ...good,
      DATABASE_URL: "postgres://u:p@ep-x-pooler.example.test/trips",
    };
    expect(productionProblems(pooled)).toHaveLength(1);
    expect(
      productionProblems({
        ...pooled,
        DATABASE_URL_UNPOOLED: good.DATABASE_URL,
      }),
    ).toEqual([]);
  });

  it("never prints a value in the error", () => {
    const bad = { ...good, BETTER_AUTH_SECRET: "secret-value" };
    expect(() => assertProductionEnv(bad)).toThrow(/BETTER_AUTH_SECRET/);
    expect(() => assertProductionEnv(bad)).not.toThrow(/secret-value/);
  });

  it("stays permissive in development and tests", () => {
    expect(productionProblems({ NODE_ENV: "development" })).toEqual([]);
    expect(productionProblems({ NODE_ENV: "test" })).toEqual([]);
    expect(productionProblems({})).toEqual([]);
  });
});

describe("providers", () => {
  it("enables Google only when both variables are set", () => {
    expect(googleEnabled({})).toBe(false);
    expect(googleEnabled({ GOOGLE_CLIENT_ID: "id" })).toBe(false);
    expect(googleEnabled({ GOOGLE_CLIENT_SECRET: "s" })).toBe(false);
    expect(
      googleEnabled({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "s" }),
    ).toBe(true);
  });

  it("sends email through Resend when it is configured", () => {
    const env = { RESEND_API_KEY: "k", EMAIL_FROM: "a@example.test" };
    expect(emailDelivery({ ...env, NODE_ENV: "production" })).toBe("resend");
    expect(emailDelivery({ ...env, NODE_ENV: "development" })).toBe("resend");
  });

  it("needs both the key and the sender", () => {
    expect(emailDelivery({ RESEND_API_KEY: "k", NODE_ENV: "production" })).toBe(
      "none",
    );
  });

  it("prints links in development and has no email in production", () => {
    expect(emailDelivery({ NODE_ENV: "development" })).toBe("console");
    expect(emailDelivery({ NODE_ENV: "production" })).toBe("none");
    expect(authProviders({ NODE_ENV: "production" })).toEqual({
      google: false,
      emailLink: false,
      emailDelivery: "none",
    });
    expect(authProviders({ NODE_ENV: "development" }).emailLink).toBe(true);
  });

  it("exposes test links only outside production and with the flag", () => {
    expect(devLinksExposed({ NODE_ENV: "development" })).toBe(false);
    expect(
      devLinksExposed({ NODE_ENV: "development", EXPOSE_DEV_LINKS: "1" }),
    ).toBe(true);
    expect(
      devLinksExposed({ NODE_ENV: "production", EXPOSE_DEV_LINKS: "1" }),
    ).toBe(false);
  });
});
