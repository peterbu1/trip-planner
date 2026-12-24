import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Browser tests in e2e/ belong to Playwright, not Vitest.
// "server-only" throws outside Next, so tests use an empty stand-in.
export default defineConfig({
  resolve: {
    alias: {
      "server-only": fileURLToPath(
        new URL("./src/server/server-only-stub.ts", import.meta.url),
      ),
    },
  },
  test: { include: ["src/**/*.test.ts"] },
});
