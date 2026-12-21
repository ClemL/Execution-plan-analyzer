import { readFileSync } from "node:fs";
import { expect, openSample, test } from "./fixtures";

test("home page loads with the samples and the privacy notice", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Find out why a SQL Server query is slow");
  await expect(page.locator("button.sample")).toHaveCount(16);
  await expect(page.getByText("Local only")).toBeVisible();
});

test("a spill sample shows the header, a ranked finding and the tree", async ({ page }) => {
  await openSample(page, "04-sort-spill-stale-stats.sqlplan");
  await expect(page.locator(".stmt-header")).toContainText("Statement 1");
  const first = page.locator(".finding").first();
  await expect(first).toHaveClass(/high/);
  await expect(first.locator(".finding-title")).toContainText("spills to tempdb");
  await expect(page.getByRole("tree", { name: "Plan operators" })).toBeVisible();
});

test("clicking a finding selects its operator and opens the drawer", async ({ page }) => {
  await openSample(page, "05-key-lookup-volume.sqlplan");
  await page.locator(".finding-main").first().click();
  const selected = page.locator('[role="treeitem"][aria-selected="true"]');
  await expect(selected).toHaveCount(1);
  const drawer = page.locator("section.drawer");
  await expect(drawer).toBeVisible();
  await expect(page.locator(".finding").first().locator(".finding-body")).toBeVisible();
  await page.getByRole("button", { name: "Close operator details" }).click();
  await expect(drawer).toBeHidden();
});

test("clicking an operator in the tree opens its details", async ({ page }) => {
  await openSample(page, "02-healthy-parallel-hash.sqlplan");
  await expect(page.locator(".finding.high")).toHaveCount(0);
  await page.locator('[role="treeitem"]').first().click();
  await expect(page.locator("section.drawer")).toBeVisible();
});

test("an estimated plan says which rules were skipped", async ({ page }) => {
  await openSample(page, "08-cartesian-timeout-estimated.sqlplan");
  await expect(page.locator(".skipped")).toContainText("Skipped on this estimated plan");
});

test("multi-statement batches offer a statement picker", async ({ page }) => {
  await openSample(page, "10-multi-statement-batch.sqlplan");
  const picker = page.locator(".stmt-picker select");
  await expect(picker).toBeVisible();
  const options = await picker.locator("option").count();
  expect(options).toBeGreaterThan(1);
  const second = await picker.locator("option").nth(1).getAttribute("value");
  const before = await page.locator(".stmt-header").innerText();
  await picker.selectOption(second!);
  await expect(picker).toHaveValue(second!);
  await expect(page.locator(".stmt-header")).not.toHaveText(before);
});

test("Markdown export redacts parameter values by default", async ({ page }) => {
  await openSample(page, "06-parameter-sniffing.sqlplan");
  await page.getByRole("button", { name: "Export" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download .md" }).click()]);
  expect(download.suggestedFilename()).toMatch(/_findings_\d{8}_\d{4}\.md$/);
  const md = readFileSync((await download.path())!, "utf8");
  expect(md).toContain("# ");
  expect(md).toMatch(/parameter|sniff/i);
  expect(md).not.toMatch(/ParameterCompiledValue="\(/);
});

test("redacted .sqlplan export removes literals and can rename objects", async ({ page }) => {
  await openSample(page, "03-implicit-conversion.sqlplan");
  await page.getByRole("button", { name: "Export" }).click();
  await page.getByLabel(/Also rename tables/).check();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download .sqlplan" }).click()]);
  expect(download.suggestedFilename()).toMatch(/_redacted_\d{8}_\d{4}\.sqlplan$/);
  const xml = readFileSync((await download.path())!, "utf8");
  expect(xml).toContain("<ShowPlanXML");
  expect(xml).not.toMatch(/ParameterCompiledValue="N?'[^?]/);
  expect(xml).toMatch(/Table="\[T\d+\]"/);
  await expect(page.locator(".export-menu .status")).toContainText("Redacted");
});

test("pasting something that is not a plan shows an error with a hint", async ({ page }) => {
  await page.goto("/");
  await page.locator("#paste-xml").fill("<html><body>not a plan</body></html>");
  await page.getByRole("button", { name: /Analyze/ }).click();
  const alert = page.getByRole("alert");
  await expect(alert).toBeVisible();
  await expect(alert).toContainText(/ShowPlanXML/);
});

test("pasting a plan analyzes it", async ({ page }) => {
  const xml = readFileSync(new URL("../../../packages/engine/test/fixtures/12-row-goal-misfire.sqlplan", import.meta.url), "utf8");
  await page.goto("/");
  await page.locator("#paste-xml").fill(xml);
  await page.getByRole("button", { name: /Analyze/ }).click();
  await expect(page.locator(".finding-title", { hasText: "Row goal misfire" })).toHaveCount(1);
});

test("uploading a file analyzes it", async ({ page }) => {
  await page.goto("/");
  await page.locator('input[type="file"]').setInputFiles(new URL("../../../packages/engine/test/fixtures/13-parallel-nested-loops.sqlplan", import.meta.url).pathname);
  await expect(page.getByRole("heading", { name: "Findings" })).toBeVisible();
  await expect(page.locator(".finding")).not.toHaveCount(0);
});

test("preview serves the production security headers from vercel.json", async ({ request }) => {
  const res = await request.get("/");
  const vercel = JSON.parse(readFileSync(new URL("../../../vercel.json", import.meta.url), "utf8")) as {
    headers: { headers: { key: string; value: string }[] }[];
  };
  for (const h of vercel.headers.flatMap((x) => x.headers)) expect(res.headers()[h.key.toLowerCase()]).toBe(h.value);
});
