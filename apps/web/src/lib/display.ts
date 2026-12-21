/**
 * Display settings: the theme, density and text size every one of the owner's apps offers, with the
 * same ids, labels and order. public/boot.js applies the saved choices before first paint from the
 * same keys; keep its lists in step with these (test/display.test.ts checks).
 */
export const THEMES = [
  { id: "system", label: "System", tip: "Light or dark, following the device setting" },
  { id: "light", label: "Light", tip: "Dark text on a light background" },
  { id: "dark", label: "Dark", tip: "Light text on a dark background" },
  { id: "oled", label: "OLED", tip: "True black for AMOLED screens, with dimmed text" },
  { id: "contrast", label: "High contrast", tip: "Black on white, strong borders and focus rings" },
] as const;
export const DENSITIES = [
  { id: "compact", label: "Compact" },
  { id: "normal", label: "Normal" },
  { id: "cozy", label: "Cozy" },
] as const;
export const TEXT_SIZES = ["75", "90", "100", "115", "130"] as const;

export type ThemeId = (typeof THEMES)[number]["id"];
export type DensityId = (typeof DENSITIES)[number]["id"];
export type TextSizeId = (typeof TEXT_SIZES)[number];

export const DEFAULT_THEME: ThemeId = "system";
export const DEFAULT_DENSITY: DensityId = "normal";
export const DEFAULT_TEXT_SIZE: TextSizeId = "100";

export const THEME_KEY = "epa:theme";
export const DENSITY_KEY = "epa:density";
export const TEXT_SIZE_KEY = "epa:text-size";

export interface Display {
  theme: ThemeId;
  density: DensityId;
  text: TextSizeId;
}

export const DEFAULTS: Display = { theme: DEFAULT_THEME, density: DEFAULT_DENSITY, text: DEFAULT_TEXT_SIZE };

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string, fallback: string): void {
  try {
    // A default is stored as no key, so Reset leaves storage clean.
    if (value === fallback) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the choice lasts until the tab closes.
  }
}

const pick = <T extends string>(value: string | null, ids: readonly T[], fallback: T): T =>
  ids.includes(value as T) ? (value as T) : fallback;

export function loadDisplay(): Display {
  return {
    theme: pick(read(THEME_KEY), THEMES.map((t) => t.id), DEFAULT_THEME),
    density: pick(read(DENSITY_KEY), DENSITIES.map((d) => d.id), DEFAULT_DENSITY),
    text: pick(read(TEXT_SIZE_KEY), TEXT_SIZES, DEFAULT_TEXT_SIZE),
  };
}

/** Sets the attributes public/boot.js sets, and stores the choice. A default sets no attribute. */
export function applyDisplay(display: Display): void {
  const root = document.documentElement;
  const set = (name: string, value: string, fallback: string) => {
    if (value === fallback) root.removeAttribute(name);
    else root.setAttribute(name, value);
  };
  set("data-theme", display.theme, DEFAULT_THEME);
  set("data-density", display.density, DEFAULT_DENSITY);
  set("data-text", display.text, DEFAULT_TEXT_SIZE);
  write(THEME_KEY, display.theme, DEFAULT_THEME);
  write(DENSITY_KEY, display.density, DEFAULT_DENSITY);
  write(TEXT_SIZE_KEY, display.text, DEFAULT_TEXT_SIZE);
}
