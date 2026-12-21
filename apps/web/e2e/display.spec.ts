import { expect, test } from "./fixtures";

const SCREENS = [
  { name: "OnePlus Open, folded", width: 425, height: 946 },
  { name: "OnePlus Open, unfolded", width: 864, height: 930 },
  { name: "Galaxy Tab S Ultra, portrait", width: 924, height: 1480 },
  { name: "Galaxy Tab S Ultra, landscape", width: 1480, height: 924 },
];

const bg = (page: import("@playwright/test").Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const menu = (page: import("@playwright/test").Page) => page.getByRole("dialog", { name: "Display settings" });

test("the gear sets theme, density and text size at once, keeps them for the next visit, and Reset clears them", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  // System on a light device: the shared Light.
  expect(await bg(page)).toBe("rgb(246, 247, 249)");
  await page.getByRole("button", { name: "Display settings" }).click();
  const themes = menu(page).getByRole("group", { name: "Theme" });
  await expect(themes.getByRole("button")).toHaveText(["System", "Light", "Dark", "OLED", "High contrast"]);
  await expect(themes.getByRole("button", { name: "System" })).toHaveAttribute("aria-pressed", "true");

  for (const [name, id, colour] of [
    ["Dark", "dark", "rgb(16, 18, 22)"],
    ["OLED", "oled", "rgb(0, 0, 0)"],
    ["High contrast", "contrast", "rgb(255, 255, 255)"],
    ["Light", "light", "rgb(246, 247, 249)"],
  ] as const) {
    await themes.getByRole("button", { name, exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", id);
    expect(await bg(page)).toBe(colour);
  }
  await themes.getByRole("button", { name: "Dark", exact: true }).click();
  await menu(page).getByRole("group", { name: "Density" }).getByRole("button", { name: "Cozy" }).click();
  await menu(page).getByRole("group", { name: "Text size" }).getByRole("button", { name: "130%" }).click();
  // Settings leave the menu open.
  await expect(menu(page)).toBeVisible();
  expect(await page.evaluate(() => getComputedStyle(document.body).fontSize)).toBe(`${14 * 1.3}px`);
  await expect(menu(page).getByTestId("screen-size")).toContainText("CSS pixels");

  // The next visit applies them before the bundle runs.
  await page.route("**/assets/*.js", async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.reload({ waitUntil: "commit" });
  await page.waitForSelector("html[data-theme]");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveAttribute("data-density", "cozy");
  await expect(page.locator("html")).toHaveAttribute("data-text", "130");
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.waitForLoadState("load");

  await page.getByRole("button", { name: "Display settings" }).click();
  await menu(page).getByRole("button", { name: "Reset display settings" }).click();
  for (const a of ["data-theme", "data-density", "data-text"]) await expect(page.locator("html")).not.toHaveAttribute(a, /.+/);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("epa:")))).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Display settings" })).toBeFocused();
});

test("System follows the device between Light and Dark", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  expect(await bg(page)).toBe("rgb(16, 18, 22)");
  await page.emulateMedia({ colorScheme: "light" });
  expect(await bg(page)).toBe("rgb(246, 247, 249)");
});

for (const screen of SCREENS) {
  test.describe(screen.name, () => {
    test.use({ viewport: { width: screen.width, height: screen.height } });
    test("the gear is in view and the menu fits the screen at 130% text", async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem("epa:text-size", "130"));
      await page.goto("/");
      const gear = page.getByRole("button", { name: "Display settings" });
      await expect(gear).toBeInViewport();
      await gear.click();
      const box = (await menu(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(screen.width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  });
}
