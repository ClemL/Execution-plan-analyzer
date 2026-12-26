import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, openSample, test } from "./fixtures";

const palette = (page: Page) => page.getByRole("dialog", { name: "Command palette" });
const box = (page: Page) => page.getByRole("combobox", { name: "Search and commands" });

test("the search box, Ctrl+K and / open the palette, which runs a command", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Search or run a command" }).click();
  await expect(box(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(palette(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Search or run a command" })).toBeFocused();

  await page.keyboard.press("/");
  await expect(palette(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+k");
  await box(page).fill("theme paper");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "paper");
  await expect(palette(page)).toHaveCount(0);
});

test("a query starting with ? lists only commands with a key", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Search or run a command" }).click();
  await box(page).fill("?");
  const rows = palette(page).getByRole("option");
  await expect(rows.first()).toBeVisible();
  for (const row of await rows.all()) await expect(row.locator("kbd")).toHaveCount(1);
});

test("the palette opens a sample, then finds its findings and operators", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Search or run a command" }).click();
  await box(page).fill("sample key lookup");
  await palette(page).getByRole("option").first().click();
  await expect(page.getByRole("heading", { name: "Findings" })).toBeVisible();

  await page.keyboard.press("Control+k");
  await box(page).fill("key lookup");
  await palette(page).getByRole("option").filter({ hasText: "Medium" }).first().click();
  await expect(page.locator(".finding.active")).not.toHaveCount(0);
  await expect(page.locator("section.drawer")).toBeVisible();

  await page.keyboard.press("Control+k");
  await box(page).fill("#1 ");
  await palette(page).getByRole("option").filter({ hasText: "Operator" }).first().click();
  await expect(page.locator('[role="treeitem"][aria-selected="true"]')).toHaveCount(1);
});

test("Back closes a menu, the palette and a dialog without leaving the page", async ({ page }) => {
  await openSample(page, "04-sort-spill-stale-stats.sqlplan");
  for (const [button, dialog] of [
    ["Display settings", "Display settings"],
    ["More actions", "More actions"],
    ["Export", "Export"],
    ["Search or run a command", "Command palette"],
  ]) {
    await page.getByRole("button", { name: button }).click();
    await expect(page.getByRole("dialog", { name: dialog })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog", { name: dialog })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Findings" })).toBeVisible();
  }
});

test("the footer's newest change and the ⋯ menu open the changelog; ⋯ goes back to the start", async ({ page }) => {
  await openSample(page, "04-sort-spill-stale-stats.sqlplan");
  await expect(page.locator(".build-info")).toContainText(/Execution Plan Analyzer · v\d+\.\d+\.\d+ · built .+ · GitHub/);
  await page.locator(".changelog-trigger").click();
  const log = page.getByRole("dialog", { name: "Changelog" });
  await expect(log.getByRole("listitem")).not.toHaveCount(0);
  await log.getByRole("button", { name: "Larger" }).click();
  await expect(log.getByRole("button", { name: "Larger" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(log).toHaveCount(0);

  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("dialog", { name: "More actions" }).getByRole("button", { name: /^Changelog/ }).click();
  await expect(log).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("button", { name: "Back to the start page" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("Ctrl+Shift+V analyzes the clipboard's plan, and says when there is none", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.evaluate(() => navigator.clipboard.writeText("not a plan"));
  await page.getByRole("button", { name: "Paste", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("no execution plan");
  const xml = readFileSync(new URL("../../../packages/engine/test/fixtures/12-row-goal-misfire.sqlplan", import.meta.url), "utf8");
  await page.evaluate((t) => navigator.clipboard.writeText(t), xml);
  await page.keyboard.press("Control+Shift+v");
  await expect(page.locator(".finding-title", { hasText: "Row goal misfire" })).toHaveCount(1);
});

test("the compact header and the hints switch are kept, and the first Tab skips to the content", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".hint")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.locator(".skip-link")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();

  await page.getByRole("button", { name: "Display settings" }).click();
  const menu = page.getByRole("dialog", { name: "Display settings" });
  await menu.getByRole("checkbox", { name: "Show the shortcut hints" }).uncheck();
  await expect(page.locator(".hint")).toBeHidden();
  await menu.getByRole("group", { name: "Header" }).getByRole("button", { name: "Compact" }).click();
  await expect(page.getByRole("button", { name: "Paste", exact: true })).toBeHidden();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-header", "compact");
  await expect(page.locator("html")).toHaveAttribute("data-hints", "off");
});

test("printing shows every finding in full and hides the controls", async ({ page }) => {
  await openSample(page, "05-key-lookup-volume.sqlplan");
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("header.bar")).toBeHidden();
  const cards = await page.locator(".finding").count();
  await expect(page.locator(".finding-body")).toHaveCount(cards);
  await expect(page.locator(".evidence dl").first()).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await page.emulateMedia({ media: "screen" });
  await expect(page.locator("header.bar")).toBeVisible();
});

test("the manifest and its icons are served, so the app can be installed", async ({ page, request }) => {
  await page.goto("/");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const manifest = (await (await request.get(href!)).json()) as { icons: { src: string }[] };
  for (const icon of manifest.icons) expect((await request.get(icon.src)).headers()["content-type"]).toBe("image/png");
  await page.getByRole("button", { name: "Display settings" }).click();
  await expect(page.getByRole("group", { name: "Install as an app" })).toBeVisible();
});
