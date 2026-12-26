/**
 * Display settings: the theme, header, density, text size and button size every one of the owner's apps
 * offers, with the same ids, labels and order. public/boot.js applies the saved choices before first
 * paint from the same keys; keep its lists in step with these (test/display.test.ts checks).
 */
export const THEMES = [
  { id: "system", label: "System", tip: "Light or dark, following the device setting" },
  { id: "light", label: "Light", tip: "Dark text on a light background" },
  { id: "dark", label: "Dark", tip: "Light text on a dark background" },
  { id: "oled", label: "OLED", tip: "True black for AMOLED screens, with dimmed text" },
  { id: "contrast", label: "High contrast", tip: "Black on white, strong borders and focus rings" },
  { id: "terminal", label: "Terminal", tip: "md-notebook's original: blue-black with fixed-width type" },
  { id: "paper", label: "Paper", tip: "Warm paper with a rust accent" },
  { id: "fluent", label: "Fluent", tip: "Neutral gray with a violet accent, as in Teams" },
] as const;
export const HEADERS = [
  { id: "standard", label: "Standard", tip: "The app's name, the plan's size and timing, and every button at full size" },
  { id: "compact", label: "Compact", tip: "One slimmer bar with the plan's name and the buttons only" },
] as const;
export const DENSITIES = [
  { id: "compact", label: "Compact" },
  { id: "normal", label: "Normal" },
  { id: "cozy", label: "Cozy" },
] as const;
export const TEXT_SIZES = ["75", "90", "100", "115", "130"] as const;
/**
 * How tall buttons and controls are. Auto leaves it to density and the pointer, which on a touch
 * screen means 44px; Medium and Small trade that finger-sized target for more on screen. Small stays
 * at 24px, the least WCAG 2.2 allows (2.5.8, AA). Set as `data-buttons` on <html> before first paint.
 */
export const BUTTON_SIZES = [
  { id: "auto", label: "Auto", tip: "Set by density and the screen: 44px tall on a touch screen" },
  { id: "medium", label: "Medium", tip: "No taller than about 32px, even on a touch screen or at Cozy" },
  { id: "small", label: "Small", tip: "About 24px tall, the smallest target the accessibility guidelines allow" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];
export type HeaderId = (typeof HEADERS)[number]["id"];
export type DensityId = (typeof DENSITIES)[number]["id"];
export type TextSizeId = (typeof TEXT_SIZES)[number];
export type ButtonSizeId = (typeof BUTTON_SIZES)[number]["id"];

export const DEFAULT_THEME: ThemeId = "system";
export const DEFAULT_HEADER: HeaderId = "standard";
export const DEFAULT_DENSITY: DensityId = "normal";
export const DEFAULT_TEXT_SIZE: TextSizeId = "100";
export const DEFAULT_BUTTON_SIZE: ButtonSizeId = "auto";

export const THEME_KEY = "epa:theme";
export const HEADER_KEY = "epa:header";
export const DENSITY_KEY = "epa:density";
export const TEXT_SIZE_KEY = "epa:text-size";
export const BUTTON_SIZE_KEY = "epa:button-size";

export interface Display {
  theme: ThemeId;
  header: HeaderId;
  density: DensityId;
  text: TextSizeId;
  buttons: ButtonSizeId;
}

export const DEFAULTS: Display = {
  theme: DEFAULT_THEME,
  header: DEFAULT_HEADER,
  density: DEFAULT_DENSITY,
  text: DEFAULT_TEXT_SIZE,
  buttons: DEFAULT_BUTTON_SIZE,
};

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
    header: pick(read(HEADER_KEY), HEADERS.map((h) => h.id), DEFAULT_HEADER),
    density: pick(read(DENSITY_KEY), DENSITIES.map((d) => d.id), DEFAULT_DENSITY),
    text: pick(read(TEXT_SIZE_KEY), TEXT_SIZES, DEFAULT_TEXT_SIZE),
    buttons: pick(read(BUTTON_SIZE_KEY), BUTTON_SIZES.map((b) => b.id), DEFAULT_BUTTON_SIZE),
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
  set("data-header", display.header, DEFAULT_HEADER);
  set("data-density", display.density, DEFAULT_DENSITY);
  set("data-text", display.text, DEFAULT_TEXT_SIZE);
  set("data-buttons", display.buttons, DEFAULT_BUTTON_SIZE);
  write(THEME_KEY, display.theme, DEFAULT_THEME);
  write(HEADER_KEY, display.header, DEFAULT_HEADER);
  write(DENSITY_KEY, display.density, DEFAULT_DENSITY);
  write(TEXT_SIZE_KEY, display.text, DEFAULT_TEXT_SIZE);
  write(BUTTON_SIZE_KEY, display.buttons, DEFAULT_BUTTON_SIZE);
}
