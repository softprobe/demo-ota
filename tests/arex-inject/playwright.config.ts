import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./specs",
  fullyParallel: false,
  retries: 0,
  // A fresh worker type-checks the suite before the first action. HTTP deadlines stay in the agent and relay.
  timeout: 60_000,
  use: {
    baseURL: process.env.OTA_BASE_URL,
    serviceWorkers: "block",
    trace: "off",
  },
});
