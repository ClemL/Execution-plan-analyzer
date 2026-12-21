import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, test } from "vitest";
import { DEFAULT_DENSITY, DEFAULT_TEXT_SIZE, DEFAULT_THEME, DENSITIES, DENSITY_KEY, TEXT_SIZES, TEXT_SIZE_KEY, THEMES, THEME_KEY } from "../src/lib/display";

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

test("the shared themes, densities and text sizes, in the standard order", () => {
  expect(THEMES.map((t) => t.label)).toEqual(["System", "Light", "Dark", "OLED", "High contrast"]);
  expect(THEMES.map((t) => t.id)).toEqual(["system", "light", "dark", "oled", "contrast"]);
  expect(DENSITIES.map((d) => d.id)).toEqual(["compact", "normal", "cozy"]);
  expect([...TEXT_SIZES]).toEqual(["75", "90", "100", "115", "130"]);
});

test("the boot script applies every value but the defaults, and nothing it does not know", () => {
  for (const t of THEMES) expect(boot({ [THEME_KEY]: t.id })).toEqual(t.id === DEFAULT_THEME ? {} : { "data-theme": t.id });
  for (const d of DENSITIES) expect(boot({ [DENSITY_KEY]: d.id })).toEqual(d.id === DEFAULT_DENSITY ? {} : { "data-density": d.id });
  for (const z of TEXT_SIZES) expect(boot({ [TEXT_SIZE_KEY]: z })).toEqual(z === DEFAULT_TEXT_SIZE ? {} : { "data-text": z });
  expect(boot({ [THEME_KEY]: "neon\"><script>", [DENSITY_KEY]: "__proto__", [TEXT_SIZE_KEY]: "999" })).toEqual({});
  expect(boot({}, true)).toEqual({});
});

test("palette.css is the shared copy", () => {
  const css = readFileSync(new URL("../src/palette.css", import.meta.url), "utf8");
  for (const p of ["light", "dark", "oled", "contrast"]) expect(css).toContain(`--${p}-accent:`);
  expect(css).toContain("--font-sans:");
  expect(css).toContain("--font-mono:");
});
