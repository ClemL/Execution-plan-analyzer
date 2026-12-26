import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, test, vi } from "vitest";
import {
  BUTTON_SIZES,
  BUTTON_SIZE_KEY,
  DEFAULTS,
  DEFAULT_BUTTON_SIZE,
  DEFAULT_DENSITY,
  DEFAULT_TEXT_SIZE,
  DEFAULT_THEME,
  DENSITIES,
  DENSITY_KEY,
  HEADERS,
  HEADER_KEY,
  TEXT_SIZES,
  TEXT_SIZE_KEY,
  THEMES,
  THEME_KEY,
  applyDisplay,
  loadDisplay,
} from "../src/lib/display";

const script = readFileSync(new URL("../public/boot.js", import.meta.url), "utf8");

/** Runs public/boot.js against a stand-in document, as the browser does in <head>. */
function boot(stored: Record<string, string>, blocked = false): Record<string, string> {
  const attrs: Record<string, string> = {};
  const window = blocked
    ? Object.defineProperty({}, "localStorage", { get: () => { throw new Error("SecurityError"); } })
    : { localStorage: { getItem: (k: string) => (k in stored ? stored[k] : null) } };
  const document = { documentElement: { setAttribute: (n: string, v: string) => (attrs[n] = v) } };
  runInNewContext(script, { window, document });
  return attrs;
}

test("the shared themes, densities, text sizes and button sizes, in the standard order", () => {
  expect(THEMES.map((t) => t.label)).toEqual(["System", "Light", "Dark", "OLED", "High contrast", "Terminal", "Paper", "Fluent"]);
  expect(THEMES.map((t) => t.id)).toEqual(["system", "light", "dark", "oled", "contrast", "terminal", "paper", "fluent"]);
  expect(DENSITIES.map((d) => d.id)).toEqual(["compact", "normal", "cozy"]);
  expect([...TEXT_SIZES]).toEqual(["75", "90", "100", "115", "130"]);
  expect(BUTTON_SIZES.map((b) => b.label)).toEqual(["Auto", "Medium", "Small"]);
  expect(BUTTON_SIZES.map((b) => b.id)).toEqual(["auto", "medium", "small"]);
});

test("the boot script applies every value but the defaults, and nothing it does not know", () => {
  for (const t of THEMES) expect(boot({ [THEME_KEY]: t.id })).toEqual(t.id === DEFAULT_THEME ? {} : { "data-theme": t.id });
  for (const h of HEADERS) expect(boot({ [HEADER_KEY]: h.id })).toEqual(h.id === "standard" ? {} : { "data-header": h.id });
  for (const d of DENSITIES) expect(boot({ [DENSITY_KEY]: d.id })).toEqual(d.id === DEFAULT_DENSITY ? {} : { "data-density": d.id });
  for (const z of TEXT_SIZES) expect(boot({ [TEXT_SIZE_KEY]: z })).toEqual(z === DEFAULT_TEXT_SIZE ? {} : { "data-text": z });
  for (const b of BUTTON_SIZES) expect(boot({ [BUTTON_SIZE_KEY]: b.id })).toEqual(b.id === DEFAULT_BUTTON_SIZE ? {} : { "data-buttons": b.id });
  expect(boot({ [THEME_KEY]: "neon\"><script>", [HEADER_KEY]: "tall", [DENSITY_KEY]: "__proto__", [TEXT_SIZE_KEY]: "999", [BUTTON_SIZE_KEY]: "tiny" })).toEqual({});
  expect(boot({}, true)).toEqual({});
});

test("loadDisplay and applyDisplay persist non-defaults and clear defaults", () => {
  const store = new Map<string, string>();
  const attrs = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
  });
  vi.stubGlobal("document", {
    documentElement: {
      setAttribute: (k: string, v: string) => { attrs.set(k, v); },
      removeAttribute: (k: string) => { attrs.delete(k); },
    },
  });
  try {
    expect(loadDisplay()).toEqual(DEFAULTS);
    applyDisplay({ theme: "dark", header: "compact", density: "cozy", text: "115", buttons: "small" });
    expect(Object.fromEntries(attrs)).toEqual({
      "data-theme": "dark",
      "data-header": "compact",
      "data-density": "cozy",
      "data-text": "115",
      "data-buttons": "small",
    });
    expect(Object.fromEntries(store)).toEqual({
      [THEME_KEY]: "dark",
      [HEADER_KEY]: "compact",
      [DENSITY_KEY]: "cozy",
      [TEXT_SIZE_KEY]: "115",
      [BUTTON_SIZE_KEY]: "small",
    });
    expect(loadDisplay()).toEqual({ theme: "dark", header: "compact", density: "cozy", text: "115", buttons: "small" });

    applyDisplay(DEFAULTS);
    expect(attrs.size).toBe(0);
    expect(store.size).toBe(0);
    expect(loadDisplay()).toEqual(DEFAULTS);
  } finally {
    vi.unstubAllGlobals();
  }
});

test("palette.css is the shared copy", () => {
  const css = readFileSync(new URL("../src/palette.css", import.meta.url), "utf8");
  for (const p of ["light", "dark", "oled", "contrast"]) expect(css).toContain(`--${p}-accent:`);
  expect(css).toContain("--font-sans:");
  expect(css).toContain("--font-mono:");
});

test("looks.css defines every token palette.css defines for a theme, for each of md-notebook's looks", () => {
  const read = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
  const names = (css: string, p: string) => [...css.matchAll(new RegExp(`--${p}-([a-z0-9-]+):`, "g"))].map((m) => m[1]);
  for (const p of ["terminal", "paper", "fluent"]) expect(names(read("looks.css"), p)).toEqual(names(read("palette.css"), "dark"));
});
