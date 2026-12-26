import { readFileSync } from "node:fs";
import { expect, openSample, test } from "./fixtures";

const shortcuts = (page: import("@playwright/test").Page) => page.getByRole("dialog", { name: "Keyboard shortcuts" });

test("? and Display settings open Keyboard shortcuts; F1 does while typing", async ({ page }) => {
  await page.goto("/");
  // The shortcuts attach once the page has rendered.
  await expect(page.getByRole("button", { name: "Display settings" })).toBeVisible();
  await page.keyboard.press("Shift+Slash");
  const dialog = shortcuts(page);
  await expect(dialog).toBeVisible();
  const rows = dialog.locator("dl > div");
  for (const [label, key] of [
    ["Search or run a command", "Ctrl+K"],
    ["This list", "? or F1"],
    ["Open a plan file", "Ctrl+O"],
    ["Next finding", "j"],
    ["Previous finding", "k"],
    ["Copy the findings", "Ctrl+C"],
    ["Download the findings", "Ctrl+S"],
  ]) {
    await expect(rows.filter({ hasText: label })).toContainText(key);
  }
  for (const row of await rows.all()) await expect(row.locator("kbd")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await page.getByRole("button", { name: "Display settings" }).click();
  await page.getByRole("dialog", { name: "Display settings" }).getByRole("button", { name: /^Keyboard shortcuts/ }).click();
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Display settings" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("button", { name: "Display settings" })).toBeFocused();

  // In the paste box ? types, and F1 still opens the list.
  const box = page.getByLabel("Or paste ShowPlanXML");
  await box.focus();
  await page.keyboard.type("?");
  await expect(box).toHaveValue("?");
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press("F1");
  await expect(dialog).toBeVisible();
});

test("Ctrl+O opens the file chooser, even from the paste box", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".dropzone")).toHaveAttribute("title", "Choose a plan file on this device (Ctrl+O)");
  const chooser = page.waitForEvent("filechooser");
  await page.getByLabel("Or paste ShowPlanXML").focus();
  await page.keyboard.press("Control+o");
  await chooser;
});

test("j and k walk the findings; Esc closes the operator details", async ({ page }) => {
  await openSample(page, "05-key-lookup-volume.sqlplan");
  const titles = page.locator(".finding-main");
  await page.locator("main").click({ position: { x: 2, y: 2 } });
  await page.keyboard.press("j");
  await expect(titles.nth(0)).toBeFocused();
  await expect(page.locator(".finding").first()).toHaveClass(/active/);
  await expect(page.locator("section.drawer")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("section.drawer")).toBeHidden();
  if ((await titles.count()) > 1) {
    await page.keyboard.press("j");
    await expect(titles.nth(1)).toBeFocused();
    await page.keyboard.press("k");
    await expect(titles.nth(0)).toBeFocused();
  }
});

test("Ctrl+S downloads and Ctrl+C copies the findings with Export's choices", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openSample(page, "06-parameter-sniffing.sqlplan");
  await page.locator("main").click({ position: { x: 2, y: 2 } });
  const [download] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  expect(download.suggestedFilename()).toMatch(/_findings_\d{8}_\d{4}\.md$/);
  const md = readFileSync((await download.path())!, "utf8");
  expect(md).toMatch(/parameter|sniff/i);

  await page.keyboard.press("Control+c");
  await expect(page.getByRole("status")).toHaveText("Findings copied as Markdown");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(md);

  await page.getByRole("button", { name: "Export" }).click();
  await expect(page.getByRole("button", { name: "Copy Ctrl+C" })).toHaveAttribute("title", "Copy the findings as Markdown (Ctrl+C)");
  await expect(page.getByRole("button", { name: /^Download \.md/ })).toHaveAttribute("title", "Download the findings as a Markdown file (Ctrl+S)");
});
