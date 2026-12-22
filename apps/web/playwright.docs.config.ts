import { defineConfig, devices } from "@playwright/test";

// Retakes the images in docs/images from the production build: `npm run build`, then `npm run docs:images`.
// Kept apart from the browser tests, which never run it.
export default defineConfig({
  testDir: "../../docs/capture",
  testMatch: /.*\.capture\.ts$/,
  workers: 1,
  timeout: 240_000,
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: "http://localhost:4173",
    trace: "off",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: { command: "npx vite preview", url: "http://localhost:4173", reuseExistingServer: true, timeout: 60_000 },
});
