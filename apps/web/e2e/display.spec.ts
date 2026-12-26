import { expect, test } from "./fixtures";

const SCREENS = [
  { name: "OnePlus Open, folded", width: 425, height: 946 },
  { name: "OnePlus Open, unfolded", width: 864, height: 930 },
  { name: "Galaxy Tab S Ultra, portrait", width: 924, height: 1480 },
  { name: "Galaxy Tab S Ultra, landscape", width: 1480, height: 924 },
];

const bg = (page: import("@playwright/test").Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const menu = (page: import("@playwright/test").Page) => page.getByRole("dialog", { name: "Display settings" });

test("the gear sets theme, density, text size and button size at once, keeps them for the next visit, and Reset clears them", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  // System on a light device: the shared Light.
  expect(await bg(page)).toBe("rgb(246, 247, 249)");
  await page.getByRole("button", { name: "Display settings" }).click();
  const themes = menu(page).getByRole("group", { name: "Theme" });
  await expect(themes.getByRole("button")).toHaveText(["System", "Light", "Dark", "OLED", "High contrast", "Terminal", "Paper", "Fluent"]);
  await expect(themes.getByRole("button", { name: "System" })).toHaveAttribute("aria-pressed", "true");
  const buttons = menu(page).getByRole("group", { name: "Button size" });
  await expect(buttons.getByRole("button")).toHaveText(["Auto", "Medium", "Small"]);
  await expect(buttons.getByRole("button", { name: "Auto" })).toHaveAttribute("aria-pressed", "true");

  for (const [name, id, colour] of [
    ["Dark", "dark", "rgb(16, 18, 22)"],
    ["OLED", "oled", "rgb(0, 0, 0)"],
    ["High contrast", "contrast", "rgb(255, 255, 255)"],
    ["Terminal", "terminal", "rgb(15, 17, 21)"],
    ["Paper", "paper", "rgb(246, 243, 236)"],
    ["Fluent", "fluent", "rgb(31, 31, 31)"],
    ["Light", "light", "rgb(246, 247, 249)"],
  ] as const) {
    await themes.getByRole("button", { name, exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", id);
    expect(await bg(page)).toBe(colour);
  }
  await themes.getByRole("button", { name: "Dark", exact: true }).click();
  await menu(page).getByRole("group", { name: "Density" }).getByRole("button", { name: "Cozy" }).click();
  // Cozy makes full-size buttons taller than 32px; Medium caps them to 32px.
  const resetBtn = menu(page).getByRole("button", { name: "Reset display settings" });
  const cozyHeight = await resetBtn.evaluate((el) => el.getBoundingClientRect().height);
  expect(cozyHeight).toBeGreaterThan(34);
  await buttons.getByRole("button", { name: "Medium" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-buttons", "medium");
  const mediumHeight = await resetBtn.evaluate((el) => el.getBoundingClientRect().height);
  expect(mediumHeight).toBeLessThanOrEqual(33);
  await buttons.getByRole("button", { name: "Small" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-buttons", "small");
  const smallHeight = await resetBtn.evaluate((el) => el.getBoundingClientRect().height);
  expect(smallHeight).toBeGreaterThanOrEqual(24);
  expect(smallHeight).toBeLessThan(28);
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
  await expect(page.locator("html")).toHaveAttribute("data-buttons", "small");
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.waitForLoadState("load");

  await page.getByRole("button", { name: "Display settings" }).click();
  await menu(page).getByRole("button", { name: "Reset display settings" }).click();
  for (const a of ["data-theme", "data-density", "data-text", "data-buttons"]) await expect(page.locator("html")).not.toHaveAttribute(a, /.+/);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("epa:")))).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Display settings" })).toBeFocused();
});

test("Header: Compact leaves the plan's name and the buttons, and is kept", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Local only")).toBeVisible();
  await page.getByRole("button", { name: "Display settings" }).click();
  await menu(page).getByRole("group", { name: "Header" }).getByRole("button", { name: "Compact" }).click();
  await expect(page.getByText("Local only")).toBeHidden();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-header", "compact");
});

test("System follows the device between Light and Dark", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  expect(await bg(page)).toBe("rgb(16, 18, 22)");
  await page.emulateMedia({ colorScheme: "light" });
  expect(await bg(page)).toBe("rgb(246, 247, 249)");
});

test.describe("on a touch screen", () => {
  // The OnePlus Open folded, where Auto's 44px floor applies.
  test.use({ viewport: { width: 425, height: 946 }, hasTouch: true, isMobile: true });

  test("Button size shortens buttons below 44px, persists before the bundle runs, and Reset restores 44px", async ({ page }) => {
    await page.goto("/");
    const gear = page.getByRole("button", { name: "Display settings", exact: true });
    expect(await gear.evaluate((el) => el.getBoundingClientRect().height)).toBe(44);

    await gear.click();
    const group = menu(page).getByRole("group", { name: "Button size" });
    await expect(group.getByRole("button", { name: "Auto" })).toHaveAttribute("aria-pressed", "true");
    await group.getByRole("button", { name: "Medium" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-buttons", "medium");
    expect(await group.getByRole("button", { name: "Medium" }).evaluate((el) => el.getBoundingClientRect().height)).toBe(32);

    await group.getByRole("button", { name: "Small" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-buttons", "small");
    const small = await group.getByRole("button", { name: "Small" }).evaluate((el) => el.getBoundingClientRect().height);
    expect(small).toBeGreaterThanOrEqual(24);
    expect(small).toBeLessThan(28);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

    await page.route("**/assets/*.js", async (route) => {
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    await page.reload({ waitUntil: "commit" });
    await page.waitForSelector("html[data-buttons]");
    await expect(page.locator("html")).toHaveAttribute("data-buttons", "small");
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.waitForLoadState("load");

    await gear.click();
    await menu(page).getByRole("button", { name: "Reset display settings" }).click();
    await expect(page.locator("html")).not.toHaveAttribute("data-buttons", /.+/);
    expect(await page.evaluate(() => localStorage.getItem("epa:button-size"))).toBeNull();
    expect(await gear.evaluate((el) => el.getBoundingClientRect().height)).toBe(44);
  });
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
