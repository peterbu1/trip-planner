import { describe, expect, it } from "vitest";
import {
  authProviders,
  devLinksExposed,
  emailDelivery,
  googleEnabled,
} from "./auth-config.ts";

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
