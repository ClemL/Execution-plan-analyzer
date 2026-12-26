import { defineConfig, devices } from "@playwright/test";

// Runs against the production build served by `vite preview` with the apps/web/vercel.json headers.
// Build first: `npm run build`, then `npm run e2e`.
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: "http://localhost:4173",
    trace: "off",
    acceptDownloads: true,
    // A browser already on the machine, where Playwright's own cannot be downloaded.
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } }, testIgnore: /narrow/ },
    { name: "narrow", use: { ...devices["Pixel 7"] }, testMatch: /narrow/ },
  ],
  webServer: {
    command: "npx vite preview",
    url: "http://localhost:4173",
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
