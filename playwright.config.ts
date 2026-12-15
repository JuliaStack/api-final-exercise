import { defineConfig } from "@playwright/test";
import "dotenv/config";

const baseURL = process.env.BASE_URL || "http://104.168.59.50/training-api/";
// The app is started only for tests against localhost; a remote server is already running.
const isLocalServer = new URL(baseURL).hostname === "localhost";

export default defineConfig({
  testDir: "./tests",
  globalSetup: "tests/dojo-courses/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  use: {
    baseURL,
    // Keep the trace of the first retry, so CI failures show requests and responses.
    trace: "on-first-retry",
  },
  webServer: isLocalServer
    ? {
        command: "npm run dev",
        // This route reads from the database, so the tests start only when the DB works too.
        url: new URL("api/courses", baseURL).href,
        reuseExistingServer: !process.env.CI,
      }
    : undefined,
  reporter: [["list"], ["html", { open: "never" }]],
});
