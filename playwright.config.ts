import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

const port = 3101;

export default defineConfig({
  testDir: "./e2e",
  use: { baseURL: `http://127.0.0.1:${port}` },
  projects: [
    {
      name: "browser",
      use: {
        ...devices["Desktop Chrome"],
        // Locally, use the Edge that ships with Windows. CI installs Chromium.
        channel: process.env.CI ? undefined : "msedge",
      },
    },
  ],
  webServer: {
    // The dev server, not a production build: only outside production can a
    // test read the emailed sign-in link.
    command: `npm run dev -- --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    timeout: 180_000,
    // A clean database for every run, and never a real DATABASE_URL, real
    // sign-in keys or a real email service.
    env: {
      DATABASE_URL: "",
      PGLITE_DATA_DIR: mkdtempSync(join(tmpdir(), "trip-planner-e2e-")),
      BETTER_AUTH_SECRET: "e2e-only-secret-e2e-only-secret-00",
      BETTER_AUTH_URL: `http://127.0.0.1:${port}`,
      EXPOSE_DEV_LINKS: "1",
      GOOGLE_CLIENT_ID: "",
      GOOGLE_CLIENT_SECRET: "",
      RESEND_API_KEY: "",
      EMAIL_FROM: "",
      CONTACT_EMAIL: "",
      // A built-in fake model, never the real one.
      AI_SUGGESTIONS_FAKE: "1",
      GEMINI_API_KEY: "",
      AI_SUGGESTIONS_ENABLED: "true",
    },
  },
});
