import { describe, expect, it } from "vitest";
import { filterCommands, isPaletteKey, matchesAll, snippet, type Command } from "../src/shell/commands";

const cmd = (id: string, group: string, label: string): Command => ({ id, group, label, run: () => {} });
const ALL = [
  cmd("copy-all", "Notebook", "Copy all"),
  cmd("tsv", "Table", "Copy as TSV"),
  cmd("rich", "Entry", "Copy as rich text"),
  cmd("print", "Notebook", "Print / save as PDF"),
];

describe("command palette filter", () => {
  it("lists everything for an empty query", () => {
    expect(filterCommands(ALL, "  ")).toEqual(ALL);
  });

  it("needs every term, matched in group or label", () => {
    expect(filterCommands(ALL, "table copy").map((c) => c.id)).toEqual(["tsv"]);
    expect(filterCommands(ALL, "pdf").map((c) => c.id)).toEqual(["print"]);
    expect(filterCommands(ALL, "nothing")).toEqual([]);
  });

  it("puts labels that start with the query first, keeping order otherwise", () => {
    expect(filterCommands(ALL, "copy as").map((c) => c.id)).toEqual(["tsv", "rich"]);
    expect(filterCommands(ALL, "print").map((c) => c.id)).toEqual(["print"]);
    expect(filterCommands(ALL, "rich").map((c) => c.id)).toEqual(["rich"]);
  });
});

// lib/commands.ts is the same file in the owner's other apps; these mirror their tests.
describe("the shared palette helpers", () => {
  it("matchesAll needs every term and a non-empty query", () => {
    expect(matchesAll("Umbra SFTP rotation", "sftp umbra")).toBe(true);
    expect(matchesAll("Umbra SFTP rotation", "sftp beacon")).toBe(false);
    expect(matchesAll("anything", " ")).toBe(false);
  });

  it("the snippet picks the line with the first term and strips markers", () => {
    expect(snippet("# Title\n\n- [ ] the needle is here", "needle")).toBe("the needle is here");
    expect(snippet("> quoted needle", "needle")).toBe("quoted needle");
    expect(snippet("", "x")).toBe("");
  });

  it("the palette keys are Ctrl+K, Cmd+K and Ctrl+Shift+P", () => {
    const base = { key: "k", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false };
    expect(isPaletteKey({ ...base, ctrlKey: true })).toBe(true);
    expect(isPaletteKey({ ...base, metaKey: true, key: "K" })).toBe(true);
    expect(isPaletteKey({ ...base, ctrlKey: true, shiftKey: true, key: "P" })).toBe(true);
    expect(isPaletteKey({ ...base, ctrlKey: true, key: "p" })).toBe(false);
    expect(isPaletteKey({ ...base, ctrlKey: true, altKey: true })).toBe(false);
  });
});
