import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./specs",
  fullyParallel: false,
  retries: 0,
  use: {
    baseURL: process.env.OTA_BASE_URL,
    serviceWorkers: "block",
    trace: "off",
  },
});
