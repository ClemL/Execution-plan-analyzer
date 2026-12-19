import { test as base, expect, type Page } from "@playwright/test";

/**
 * Every test fails if the page logs an error, throws, violates the CSP, or requests
 * anything outside the app's own origin: plan data must never leave the browser.
 */
export const test = base.extend<{ guard: void }>({
  guard: [
    async ({ page, baseURL }, use) => {
      const problems: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") problems.push(`console: ${m.text()}`);
      });
      page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
      page.on("request", (r) => {
        const url = r.url();
        if (!url.startsWith(baseURL!) && !url.startsWith("blob:") && !url.startsWith("data:")) problems.push(`external request: ${url}`);
      });
      await use();
      expect(problems, problems.join("\n")).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export async function openSample(page: Page, file: string) {
  await page.goto("/");
  const title = file.replace(/^\d+-/, "").replace(/\.sqlplan$/, "").replace(/-/g, " ");
  await page.locator("button.sample", { hasText: new RegExp(`^${title}`, "i") }).click();
  await expect(page.getByRole("heading", { name: "Findings" })).toBeVisible();
}
