import { expect, openSample, test } from "./fixtures";

const palette = (page: import("@playwright/test").Page) => page.getByRole("dialog", { name: "Command palette" });

test("/, Ctrl+K and the header's box open the palette; it opens a sample and changes the theme", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Search or run a command" })).toBeVisible();
  await page.keyboard.press("/");
  await expect(palette(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette(page)).toHaveCount(0);

  // In the paste box / types, and Ctrl+K still opens it; Esc gives the box its focus back.
  const box = page.getByLabel("Or paste ShowPlanXML");
  await box.focus();
  await page.keyboard.type("/");
  await expect(box).toHaveValue("/");
  await page.keyboard.press("Control+k");
  await expect(palette(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();

  await page.getByRole("button", { name: "Search or run a command" }).click();
  await page.keyboard.type("sample key lookup");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Findings" })).toBeVisible();

  await page.keyboard.press("Control+Shift+P");
  await page.keyboard.type("theme paper");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "paper");
  await page.getByRole("button", { name: "Display settings" }).click();
  await expect(page.getByRole("button", { name: "Paper", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("keys typed in the palette stay there; Next finding runs from it", async ({ page }) => {
  await openSample(page, "05-key-lookup-volume.sqlplan");
  await page.keyboard.press("Control+k");
  await page.keyboard.type("jkj");
  await expect(page.locator(".finding.active")).toHaveCount(0);
  await expect(palette(page)).toContainText("Nothing matches.");
  await page.keyboard.press("Control+a");
  await page.keyboard.type("next finding");
  await page.keyboard.press("Enter");
  await expect(page.locator(".finding-main").first()).toBeFocused();
});

test("Back closes the open menu or dialog and keeps the plan", async ({ page }) => {
  await openSample(page, "05-key-lookup-volume.sqlplan");
  for (const [name, open] of [
    ["Display settings", () => page.getByRole("button", { name: "Display settings" }).click()],
    ["Keyboard shortcuts", () => page.keyboard.press("F1")],
    ["Command palette", () => page.keyboard.press("Control+k")],
  ] as const) {
    await open();
    await expect(page.getByRole("dialog", { name })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Findings" })).toBeVisible();
  }
});

test("the first Tab stop skips to the content", async ({ page }) => {
  await openSample(page, "05-key-lookup-volume.sqlplan");
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const skip = page.getByRole("link", { name: "Skip to content" });
  await skip.focus();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
  expect(new URL(page.url()).hash).toBe("");
});
