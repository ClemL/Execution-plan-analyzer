// The same tests as in the owner's other apps, which share lib/hotkeys.ts; only this import differs.
import { test } from "vitest";
import assert from "node:assert/strict";
import {
  STANDARD,
  ariaShortcuts,
  hotkeyFor,
  keyLabel,
  matches,
  allKeysLabel,
  shortcutGroups,
  shortcutLabel,
  shortcutsQuery,
  withHotkey,
  type Binding,
  type KeyContext,
  type KeyPress,
} from "../src/lib/hotkeys";

/** A press on a US layout: the code is the physical key the character sits on. */
const press = (key: string, mods: Partial<KeyPress> = {}): KeyPress => ({
  key,
  code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : "",
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});
const ctrl = (key: string, mods: Partial<KeyPress> = {}) => press(key, { ctrlKey: true, ...mods });
const idle: KeyContext = { typing: false };
const typing: KeyContext = { typing: true };
const dialog: KeyContext = { typing: false, dialog: true };
const selected: KeyContext = { typing: false, selection: true };
const onButton: KeyContext = { typing: false, control: true };

const bindings: Binding[] = [
  { action: "palette", ...STANDARD.palette },
  { action: "help", ...STANDARD.help },
  { action: "open", ...STANDARD.open },
  { action: "save", ...STANDARD.save },
  { action: "copy", ...STANDARD.copy },
  { action: "paste", ...STANDARD.paste },
  { action: "next", keys: ["j", "ArrowDown"], repeat: true },
  { action: "previous", ...STANDARD.previous },
  { action: "merge", keys: ["Shift+M"] },
  { action: "undo", keys: ["Ctrl+Z"], field: true },
  { action: "move-up", keys: ["Alt+ArrowUp"] },
  { action: "copy-all", keys: ["Ctrl+Alt+C"] },
  { action: "evidence", keys: ["Enter"] },
  { action: "close", keys: ["Escape"] },
];
const action = (p: KeyPress, context: KeyContext = idle) => hotkeyFor(p, context, bindings)?.action ?? null;

test("the palette opens with Ctrl+K, ⌘K, Ctrl+Shift+P or /", () => {
  assert.equal(action(ctrl("k")), "palette");
  assert.equal(action(press("k", { metaKey: true })), "palette");
  assert.equal(action(ctrl("P", { shiftKey: true })), "palette");
  assert.equal(action(press("/")), "palette");
  // On a German layout / takes Shift.
  assert.equal(action(press("/", { shiftKey: true, code: "Digit7" })), "palette");
});

test("Ctrl keys act while typing, bare keys type", () => {
  assert.equal(action(ctrl("k"), typing), "palette");
  assert.equal(action(ctrl("o"), typing), "open");
  assert.equal(action(ctrl("s"), typing), "save");
  assert.equal(action(press("/"), typing), null);
  assert.equal(action(press("?", { shiftKey: true }), typing), null);
  assert.equal(action(press("j"), typing), null);
  assert.equal(action(press("Enter"), typing), null);
  assert.equal(action(press("Escape"), typing), null);
  assert.equal(action(press("ArrowUp", { altKey: true }), typing), "move-up");
});

test("a field keeps its own edit keys unless a binding claims them", () => {
  assert.equal(action(ctrl("c"), typing), null);
  assert.equal(action(ctrl("V", { shiftKey: true }), typing), null);
  assert.equal(action(ctrl("V", { shiftKey: true })), "paste");
  // Ctrl+Z is the notebook's own undo, so md-notebook claims it in fields too.
  assert.equal(action(ctrl("z"), typing), "undo");
});

test("Ctrl+C copies the item only when no text is highlighted", () => {
  assert.equal(action(ctrl("c")), "copy");
  assert.equal(action(ctrl("c"), selected), null);
  assert.equal(action(ctrl("c", { shiftKey: true })), null);
});

test("inside a dialog or menu only Open and Save act", () => {
  assert.equal(action(ctrl("k"), dialog), null);
  assert.equal(action(press("/"), dialog), null);
  assert.equal(action(ctrl("c"), dialog), null);
  assert.equal(action(press("j"), dialog), null);
  assert.equal(action(ctrl("o"), dialog), "open");
  assert.equal(action(ctrl("s"), dialog), "save");
});

test("Enter presses a focused button; elsewhere it is a shortcut", () => {
  assert.equal(action(press("Enter")), "evidence");
  assert.equal(action(press("Enter"), onButton), null);
  // Other keys still act from a button.
  assert.equal(action(press("j"), onButton), "next");
});

test("? opens the shortcuts list, however the layout types it", () => {
  assert.equal(action(press("?", { shiftKey: true, code: "Slash" })), "help");
  // French AZERTY: Shift+, types ?.
  assert.equal(action(press("?", { shiftKey: true, code: "KeyM" })), "help");
});

test("F1 opens the shortcuts list even while typing, where ? types", () => {
  assert.equal(action(press("F1")), "help");
  assert.equal(action(press("F1"), typing), "help");
  assert.equal(action(press("?", { shiftKey: true, code: "Slash" }), typing), null);
  // Shift+F1 is another key, and a dialog keeps its own keys.
  assert.equal(action(press("F1", { shiftKey: true })), null);
  assert.equal(action(press("F1"), dialog), null);
});

test("a letter's Shift must match: j is not J, Shift+M is not m", () => {
  assert.equal(action(press("J", { shiftKey: true })), null);
  assert.equal(action(press("M", { shiftKey: true })), "merge");
  assert.equal(action(press("m")), null);
  // Caps Lock types J without Shift: still j.
  assert.equal(action(press("J")), "next");
});

test("named keys need their exact modifiers", () => {
  assert.equal(action(press("ArrowDown")), "next");
  assert.equal(action(press("ArrowDown", { shiftKey: true })), null);
  assert.equal(action(press("ArrowUp", { altKey: true })), "move-up");
  assert.equal(action(press("ArrowUp")), null);
  assert.equal(action(press("Escape")), "close");
});

test("AltGr, which Windows reports as Ctrl+Alt, never sets off a shortcut by accident", () => {
  // Polish: AltGr+C types ć, AltGr+S types ś, AltGr+O types ó.
  assert.equal(action(ctrl("ć", { altKey: true, code: "KeyC" })), null);
  assert.equal(action(ctrl("ś", { altKey: true, code: "KeyS" })), null);
  assert.equal(action(ctrl("ó", { altKey: true, code: "KeyO" })), null);
  // German: AltGr+Q types @, AltGr+E types €.
  assert.equal(action(ctrl("@", { altKey: true, code: "KeyQ" })), null);
  assert.equal(action(ctrl("€", { altKey: true, code: "KeyE" })), null);
  // German: AltGr+S types nothing, so the browser reports a plain s; it is still not Ctrl+S.
  assert.equal(action(ctrl("s", { altKey: true })), null);
  // A Ctrl shortcut never fires with Alt held.
  assert.equal(action(ctrl("k", { altKey: true })), null);
  assert.equal(action(ctrl("o", { altKey: true })), null);
  // A real Ctrl+Alt shortcut still does, on a layout whose AltGr+C types no letter.
  assert.equal(action(ctrl("c", { altKey: true })), "copy-all");
});

test("on a Cyrillic or Greek layout the physical key decides", () => {
  assert.equal(action(ctrl("л", { code: "KeyK" })), "palette");
  assert.equal(action(ctrl("щ", { code: "KeyO" })), "open");
  assert.equal(action(ctrl("ы", { code: "KeyS" })), "save");
  assert.equal(action(ctrl("σ", { code: "KeyS" })), "save");
  assert.equal(action(press("о", { code: "KeyJ" })), "next");
  assert.equal(action(press("л", { code: "KeyK" })), "previous");
  assert.equal(action(press("Ь", { shiftKey: true, code: "KeyM" })), "merge");
  // Dvorak's ' sits on the Q key: a symbol is never read as a letter.
  assert.equal(matches(press("'", { code: "KeyQ" }), "q"), false);
  // Dvorak's K sits on the V key: the typed letter wins.
  assert.equal(action(ctrl("k", { code: "KeyV" })), "palette");
});

test("keys with nothing bound are left to the browser", () => {
  for (const key of ["a", "v", "x", "y", "f", "p", "w"]) assert.equal(action(ctrl(key)), null);
  assert.equal(action(press("p")), null);
  assert.equal(action(press("Tab")), null);
  assert.equal(action(press(" ")), null);
});

test("the first binding that matches wins", () => {
  const first: Binding[] = [
    { action: "a", keys: ["j"] },
    { action: "b", keys: ["j"] },
  ];
  assert.equal(hotkeyFor(press("j"), idle, first)?.action, "a");
});

test("labels, tooltips and aria-keyshortcuts are written the same way in every app", () => {
  assert.equal(keyLabel("Alt+ArrowUp"), "Alt+↑");
  assert.equal(keyLabel("Escape"), "Esc");
  assert.equal(shortcutLabel(STANDARD.palette.keys), "Ctrl+K");
  assert.equal(shortcutLabel([]), "");
  assert.equal(withHotkey("Open a file", STANDARD.open.keys), "Open a file (Ctrl+O)");
  assert.equal(withHotkey("Help", []), "Help");
  assert.equal(ariaShortcuts(STANDARD.palette.keys), "Control+K Control+Shift+P /");
  assert.equal(ariaShortcuts(["Ctrl+Alt+C", "Alt+ArrowUp"]), "Control+Alt+C Alt+ArrowUp");
});

test("every key of a binding is listed in words", () => {
  assert.equal(allKeysLabel(STANDARD.help.keys), "? or F1");
  assert.equal(allKeysLabel(STANDARD.palette.keys), "Ctrl+K, Ctrl+Shift+P or /");
  assert.equal(allKeysLabel(["Alt+ArrowUp"]), "Alt+↑");
  assert.equal(allKeysLabel([]), "");
});

test("the shortcuts dialog lists commands with a key, by group, each once", () => {
  const groups = shortcutGroups([
    { group: "File", label: "Open", hotkey: "Ctrl+O" },
    { group: "View", label: "Wide mode" },
    { group: "Edit", label: "Undo", hotkey: "Ctrl+Z" },
    { group: "File", label: "Save", hotkey: "Ctrl+S" },
    { group: "File", label: "Open", hotkey: "Ctrl+O" },
  ]);
  assert.deepEqual(
    groups.map((g) => [g.group, g.items.map((i) => i.label)]),
    [
      ["File", ["Open", "Save"]],
      ["Edit", ["Undo"]],
    ],
  );
  assert.deepEqual(shortcutGroups([]), []);
});

test("a query that starts with ? lists the shortcuts", () => {
  assert.equal(shortcutsQuery("?"), "");
  assert.equal(shortcutsQuery(" ?copy"), "copy");
  assert.equal(shortcutsQuery("copy"), null);
  assert.equal(shortcutsQuery(""), null);
});
