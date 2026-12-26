/** The boot script carries a copy of the install capture, and the shell's modules are pure enough to test without a page. */
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { formatChangelogEntry } from "../src/shell/easternTime.ts";
import { INSTALL_CAPTURE_SCRIPT } from "../src/shell/install.ts";
import { parseChangelog } from "../src/shell/changelog.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the boot script keeps the browser's install offer", () => {
  expect(read("../public/boot.js")).toContain(INSTALL_CAPTURE_SCRIPT);
});

test("every changelog line has a UTC time the footer can show in Eastern time, oldest first", () => {
  const lines = parseChangelog(read("../src/updates.txt"));
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) {
    expect(line).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:00Z - \S/);
    expect(formatChangelogEntry(line)).toMatch(/E[SD]T - /);
  }
  expect([...lines].sort()).toEqual(lines);
});
