import { afterEach, expect, it, vi } from "vitest";
import { getAuth } from "./auth.ts";

afterEach(() => vi.unstubAllEnvs());

it("does not build sign-in with unsafe production settings", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("BETTER_AUTH_SECRET", "");
  await expect(getAuth()).rejects.toThrow(/BETTER_AUTH_SECRET/);
});
