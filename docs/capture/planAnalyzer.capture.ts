import { type Page, test } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { PHONE, glide, openPage, press, recordGif, shot } from "./kit";

/**
 * The pictures in docs/: `npm run build`, then `npm run docs:images`. Every plan is one of the
 * synthetic samples the app ships (packages/engine/test/fixtures), so no real plan reaches the docs.
 */

const FIXTURES = fileURLToPath(new URL("../../packages/engine/test/fixtures/", import.meta.url));

async function sample(page: Page, title: RegExp) {
  await page.goto("/");
  await page.locator("button.sample", { hasText: title }).click();
  await page.getByRole("heading", { name: "Findings" }).waitFor();
  await page.waitForTimeout(600);
}

test("home and a plan", async ({ browser }) => {
  const page = await openPage(browser);
  await page.goto("/");
  await page.waitForTimeout(400);
  await shot(page, "home");

  await sample(page, /^sort spill stale stats/i);
  await shot(page, "plan");

  const first = page.locator(".finding").first();
  await first.getByText(/Evidence from the plan XML/).click();
  await page.waitForTimeout(400);
  await shot(first, "finding-evidence");

  await page.locator(".finding-main").first().click();
  await page.waitForTimeout(500);
  await shot(page.locator("section.drawer"), "operator-details");

  await page.locator(".stmt-header").scrollIntoViewIfNeeded();
  await shot(page.locator(".stmt-header"), "statement-header");
  await page.close();
});

test("glossary, tree and statements", async ({ browser }) => {
  const page = await openPage(browser);
  await sample(page, /^healthy batch adaptive columnstore/i);
  await shot(page, "plan-tree-batch");

  await sample(page, /^sort spill stale stats/i);
  const term = page.locator(".finding .term").first();
  {
    await term.hover();
    await page.waitForTimeout(700);
    const tip = (await page.locator(".glossary-tip").boundingBox())!;
    const box = (await term.boundingBox())!;
    const x = Math.max(0, Math.min(box.x, tip.x) - 16);
    const y = Math.max(0, Math.min(box.y, tip.y) - 16);
    await shot(page, "glossary", { clip: { x, y, width: Math.max(box.x + box.width, tip.x + tip.width) - x + 16, height: Math.max(box.y + box.height, tip.y + tip.height) - y + 16 } });
  }

  await sample(page, /^multi statement batch/i);
  await page.locator(".stmt-picker").scrollIntoViewIfNeeded();
  await page.locator(".stmt-picker select").focus();
  await shot(page, "statement-picker", { clip: { x: 0, y: 0, width: 1440, height: 260 } });

  await sample(page, /^implicit conversion/i);
  await page.getByRole("button", { name: "Export" }).click();
  await page.waitForTimeout(400);
  await shot(page, "export", { clip: { x: 760, y: 0, width: 680, height: 520 } });
  await page.close();
});

test("settings, themes and phone", async ({ browser }) => {
  const page = await openPage(browser);
  await sample(page, /^parameter sniffing/i);
  await page.getByRole("button", { name: "Display settings" }).click();
  await page.waitForTimeout(400);
  await shot(page.getByRole("dialog", { name: "Display settings" }), "display-settings");
  await page.keyboard.press("Escape");
  await page.locator("body").click({ position: { x: 5, y: 895 } });
  await page.keyboard.press("F1");
  await page.waitForTimeout(400);
  await shot(page.getByRole("dialog", { name: "Keyboard shortcuts" }), "shortcuts");
  await page.close();

  const dark = await openPage(browser);
  await dark.addInitScript(() => localStorage.setItem("epa:theme", "dark"));
  await sample(dark, /^key lookup volume/i);
  await dark.locator(".finding-main").first().click();
  await dark.waitForTimeout(500);
  await shot(dark, "theme-dark");
  await dark.close();

  const phone = await openPage(browser, { viewport: PHONE, isMobile: true, hasTouch: true });
  await sample(phone, /^sort spill stale stats/i);
  await phone.evaluate(() => window.scrollTo(0, 0));
  await phone.waitForTimeout(300);
  await shot(phone, "phone");
  await phone.close();
});

test("gif: first run", async ({ browser }) => {
  await recordGif(browser, "first-run", async (page, ready) => {
    await page.goto("/");
    await page.waitForTimeout(400);
    await ready();
    await page.waitForTimeout(600);
    const drop = page.getByText("Drop a .sqlplan or .xml file");
    await glide(page, drop);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), drop.click()]);
    await chooser.setFiles(FIXTURES + "05-key-lookup-volume.sqlplan");
    await page.getByRole("heading", { name: "Findings" }).waitFor();
    await page.waitForTimeout(1500);
    await press(page, page.locator(".finding-main").first());
    await page.waitForTimeout(1600);
    await press(page, page.locator("[role=treeitem]").first());
    await page.waitForTimeout(1500);
  });
});

test("gif: findings", async ({ browser }) => {
  await recordGif(browser, "findings", async (page, ready) => {
    await sample(page, /^excessive grant thread skew/i);
    await ready();
    await page.waitForTimeout(600);
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("j");
      await page.waitForTimeout(1100);
    }
    await page.keyboard.press("k");
    await page.waitForTimeout(1200);
  });
});
