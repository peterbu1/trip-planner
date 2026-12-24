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
  },
});
