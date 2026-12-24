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
    command: `npm run build && npm run start -- --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    timeout: 180_000,
    // A clean database for every run, and never a real DATABASE_URL.
    env: {
      DATABASE_URL: "",
      PGLITE_DATA_DIR: mkdtempSync(join(tmpdir(), "trip-planner-e2e-")),
    },
  },
});
