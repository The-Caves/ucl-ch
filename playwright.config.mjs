import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser",
  testMatch: "**/*.spec.mjs",
  timeout: 35_000,
  expect: { timeout: 8000 },
  workers: process.env.CI ? 2 : undefined,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ["line"],
    ["json", { outputFile: "qa-reports/browser-results.json" }],
    ["html", { outputFolder: "qa-reports/browser-html", open: "never" }],
  ],
  outputDir: "qa-reports/browser-output",
  use: {
    baseURL: "http://127.0.0.1:8765",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "director-desktop", use: { viewport: { width: 1365, height: 860 } } },
    {
      name: "player-mobile",
      use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
    {
      name: "player-mobile-webkit",
      testMatch: [
        "**/mobile-stats.spec.mjs",
        "**/player-registration.spec.mjs",
        "**/spectator-following.spec.mjs",
      ],
      use: {
        browserName: "webkit",
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: "node scripts/prepare-pages.mjs && python3 -m http.server 8765 --bind 127.0.0.1",
    url: "http://127.0.0.1:8765/",
    timeout: 30_000,
    reuseExistingServer: !process.env.CI,
  },
});
