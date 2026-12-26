import { expect, openSample, test } from "./fixtures";

test("narrow layout hides the tree until asked and opens details as a sheet", async ({ page }) => {
  await openSample(page, "04-sort-spill-stale-stats.sqlplan");
  await expect(page.getByRole("tree")).toHaveCount(0);
  await page.getByRole("button", { name: /Show plan tree/ }).click();
  await expect(page.getByRole("tree", { name: "Plan operators" })).toBeVisible();
  await page.locator('[role="treeitem"]').first().click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Close operator details" }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole("button", { name: "Hide plan tree" }).click();
  await expect(page.getByRole("tree")).toHaveCount(0);
});

test("narrow layout has no horizontal page scroll", async ({ page }) => {
  await openSample(page, "09-excessive-grant-thread-skew.sqlplan");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("Back closes the operator sheet and leaves the plan open", async ({ page }) => {
  await openSample(page, "04-sort-spill-stale-stats.sqlplan");
  await page.getByRole("button", { name: /Show plan tree/ }).click();
  await page.locator('[role="treeitem"]').first().click();
  await expect(page.locator(".sheet")).toBeVisible();
  await page.goBack();
  await expect(page.locator(".sheet")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Findings" })).toBeVisible();
});
