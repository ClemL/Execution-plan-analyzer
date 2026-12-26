/**
 * The frame every one of the owner's apps shares with md-notebook: the search-and-command box, header
 * menus, Display settings, the command palette, Keyboard shortcuts, the changelog footer and the skip
 * link. This file and shell.css are identical in Execution-plan-analyzer (apps/web/src/shell) and
 * blob-timeline (packages/ui/src/shell): change both copies together. What differs between the apps
 * (name, links, changelog, storage keys, extra settings) comes from app.ts beside it.
 *
 * Nothing here writes a style attribute into HTML: positions are set through the DOM, which a strict
 * style-src 'self' allows.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  APP,
  APP_SETTINGS,
  BUTTON_SIZES,
  DEFAULTS,
  DENSITIES,
  HEADERS,
  STANDARD,
  TEXT_SIZES,
  THEMES,
  allKeysLabel,
  applyDisplay,
  ariaShortcuts,
  currentDisplay,
  listenForHotkeys,
  shortcutGroups,
  shortcutLabel,
  shortcutsQuery,
  withHotkey,
  type Binding,
  type Display,
} from "./app.ts";
import { useBackToClose, whenSettled } from "./backToClose.ts";
import { parseChangelog } from "./changelog.ts";
import { filterCommands, type Command } from "./commands.ts";
import { easternTime, formatChangelogEntry } from "./easternTime.ts";
import { INSTALL_EVENT, installHelp, promptInstall, readInstallStatus, type InstallStatus } from "./install.ts";

export type { Command } from "./commands.ts";
export { MAX_ITEMS, matchesAll } from "./commands.ts";

/* ------------------------------------------------------------------ menus */

const GAP = 6;
const MARGIN = 8;
const MIN_HEIGHT = 160;

export interface DropdownProps {
  label: ReactNode;
  /** The button's accessible name, when its label is a symbol. */
  name?: string;
  tip: string;
  className?: string;
  children: (close: () => void) => ReactNode;
}

/**
 * A header menu that always fits the screen: placed against the visible viewport, scrolling inside
 * itself. Rendered into document.body, because the bar's backdrop-filter would otherwise be the
 * containing block of a fixed panel. Escape, Back, the button or a press outside closes it.
 */
export function Dropdown({ label, name, tip, className = "", children }: DropdownProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useBackToClose(open, () => setOpen(false));

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const menu = panel.current;
      const b = button.current?.getBoundingClientRect();
      if (!menu || !b) return;
      const vw = Math.min(window.innerWidth, window.visualViewport?.width ?? Infinity);
      const vh = Math.min(window.innerHeight, window.visualViewport?.height ?? Infinity);
      menu.style.maxWidth = `${vw - MARGIN * 2}px`;
      menu.style.maxHeight = `${Math.max(MIN_HEIGHT, vh - b.bottom - GAP - MARGIN)}px`;
      const width = menu.offsetWidth;
      menu.style.left = `${Math.min(Math.max(MARGIN, b.right - width), Math.max(MARGIN, vw - width - MARGIN))}px`;
      menu.style.top = `${b.bottom + GAP}px`;
    };
    place();
    // The panel sits at the end of the document, so without this Tab would not reach it.
    panel.current?.focus({ preventScroll: true });
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    window.visualViewport?.addEventListener("resize", place);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      window.visualViewport?.removeEventListener("resize", place);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!panel.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // The button takes focus back, so a dialog opened from the menu returns it there when it closes.
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  return (
    <>
      <button ref={button} type="button" className="btn" aria-label={name} aria-expanded={open} aria-haspopup="dialog" title={tip} onClick={() => setOpen((v) => !v)}>
        {label}
      </button>
      {open &&
        createPortal(
          <div ref={panel} className={`menu ${className}`} role="dialog" aria-label={name ?? (typeof label === "string" ? label : undefined)} tabIndex={-1}>
            {children(close)}
          </div>,
          document.body,
        )}
    </>
  );
}

/** The ⋯ menu: commands from the palette's own list, so a menu row, a key and the palette never disagree. */
export function MoreMenu({ commands, ids }: { commands: () => Command[]; ids: readonly (string | "-")[] }) {
  return (
    <Dropdown label="⋯" name="More actions" tip="More actions">
      {(close) => {
        const byId = new Map(commands().map((c) => [c.id, c]));
        return ids.map((id, i) => {
          if (id === "-") return <hr key={i} />;
          const c = byId.get(id);
          return (
            c && (
              <button key={id} type="button" className="btn" disabled={c.disabled} onClick={() => { close(); void whenSettled().then(c.run); }}>
                {c.label} {c.hotkey && <kbd>{c.hotkey}</kbd>}
              </button>
            )
          );
        });
      }}
    </Dropdown>
  );
}

/* ------------------------------------------------------- display settings */

function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
      <path fill="none" stroke="currentColor" strokeWidth="2" d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"
      />
    </svg>
  );
}

const TEXT_ITEMS = TEXT_SIZES.map((id) => ({ id, label: `${id}%`, tip: `Text at ${id}%` }));

/** A setting's choices, for the menu's rows and the palette's commands. */
export interface Setting {
  key: keyof Display;
  label: string;
  items: readonly { id: string; label: string; tip: string }[];
  /** The choices go under the label, for a setting with many. */
  stacked?: boolean;
}

/** The settings every app has, then the app's own from app.ts. */
const SETTINGS: readonly Setting[] = [
  { key: "theme", label: "Theme", items: THEMES, stacked: true },
  { key: "header", label: "Header", items: HEADERS },
  { key: "density", label: "Density", items: DENSITIES },
  { key: "text", label: "Text size", items: TEXT_ITEMS },
  { key: "buttons", label: "Button size", items: BUTTON_SIZES },
  ...APP_SETTINGS,
];

const displayWith = (key: keyof Display, value: string): Display => ({ ...currentDisplay(), [key]: value }) as Display;

/** Every display choice as a palette command. */
function displayCommands(): Command[] {
  const now = currentDisplay();
  return [
    ...SETTINGS.flatMap((s) =>
      s.items.map((i) => ({
        id: `${s.key}-${i.id}`,
        group: s.label,
        label: now[s.key] === i.id ? `${i.label} (in use)` : i.label,
        disabled: now[s.key] === i.id,
        run: () => applyDisplay(displayWith(s.key, i.id)),
      })),
    ),
    {
      id: "hints",
      group: "View",
      label: now.hints === "off" ? "Show the shortcut hints" : "Hide the shortcut hints",
      run: () => applyDisplay(displayWith("hints", now.hints === "off" ? "on" : "off")),
    },
    { id: "reset-display", group: "View", label: "Reset display settings", run: () => applyDisplay(DEFAULTS) },
  ];
}

/** The real figures on whatever device is reading, so the device test sizes can be checked against it. */
function ScreenReadout() {
  const describe = () => `${window.innerWidth} × ${window.innerHeight} CSS pixels at ${Math.round(window.devicePixelRatio * 1000) / 1000}×`;
  const [screen, setScreen] = useState(describe);
  useEffect(() => {
    const onResize = () => setScreen(describe());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return (
    <p className="menu-note">
      This screen: <span data-testid="screen-size">{screen}</span>
    </p>
  );
}

function InstallApp() {
  const [status, setStatus] = useState<InstallStatus>(() => readInstallStatus(window));
  useEffect(() => {
    const read = () => setStatus(readInstallStatus(window));
    window.addEventListener(INSTALL_EVENT, read);
    return () => window.removeEventListener(INSTALL_EVENT, read);
  }, []);
  return (
    <div className="menu-row stacked" role="group" aria-label="Install as an app">
      <span>Install as an app</span>
      {status === "available" ? (
        <span className="view-group">
          <button type="button" className="btn" title={`Adds ${APP.name} to your apps; it opens without the address bar`} onClick={async () => setStatus(await promptInstall(window))}>
            Install app
          </button>
        </span>
      ) : (
        <p className="menu-note">
          {status === "installed" ? "Running as an installed app." : status === "done" ? `Installed. Open ${APP.name} from your app list.` : installHelp(navigator.userAgent)}
        </p>
      )}
    </div>
  );
}

/**
 * The gear every one of the owner's apps puts in its header, its rows in the same order. A choice
 * applies at once and leaves the menu open, so several can be set in one visit.
 */
export function DisplaySettings({ onShortcuts, install = true }: { onShortcuts: () => void; install?: boolean }) {
  return (
    <Dropdown label={<GearIcon />} name="Display settings" tip={`Display settings: ${SETTINGS.map((s) => s.label.toLowerCase()).join(", ")}, this screen and the keyboard shortcuts`} className="display-menu">
      {(close) => <DisplayRows close={close} onShortcuts={onShortcuts} install={install} />}
    </Dropdown>
  );
}

function DisplayRows({ close, onShortcuts, install }: { close: () => void; onShortcuts: () => void; install: boolean }) {
  // Read on every opening: the palette can change these while the menu is shut.
  const [display, setDisplay] = useState<Display>(currentDisplay);
  const set = (next: Display) => {
    setDisplay(next);
    applyDisplay(next);
  };
  return (
    <>
      {SETTINGS.map((s) => (
        <div key={s.key} className={`menu-row${s.stacked ? " stacked" : ""}`} role="group" aria-label={s.label}>
          <span>{s.label}</span>
          <span className="view-group">
            {s.items.map((i) => (
              <button key={i.id} type="button" className="btn" title={i.tip} aria-pressed={display[s.key] === i.id} onClick={() => set({ ...display, [s.key]: i.id } as Display)}>
                {i.label}
              </button>
            ))}
          </span>
        </div>
      ))}
      <label>
        <input type="checkbox" checked={display.hints !== "off"} onChange={(e) => set({ ...display, hints: e.target.checked ? "on" : "off" })} />
        Show the shortcut hints
      </label>
      {install && <InstallApp />}
      <ScreenReadout />
      <span className="menu-label">Keyboard</span>
      <button type="button" className="btn" aria-keyshortcuts={ariaShortcuts(STANDARD.help.keys)} title={`Every key, by section (${allKeysLabel(STANDARD.help.keys)})`} onClick={() => { close(); onShortcuts(); }}>
        Keyboard shortcuts… <kbd>{allKeysLabel(STANDARD.help.keys)}</kbd>
      </button>
      <hr />
      <button type="button" className="btn" title="Every setting in this menu back to its default" onClick={() => set(DEFAULTS)}>
        Reset display settings
      </button>
    </>
  );
}

/* ---------------------------------------------------------------- dialogs */

/** A titled panel over a dimmed page. Escape, Back, ✕ or a click on the backdrop closes it. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const [big, setBig] = useState(false);
  useBackToClose(true, onClose);
  const panel = useRef<HTMLDivElement>(null);
  const pressedBackdrop = useRef(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    // Capture phase, ahead of the page's shortcuts: a j or k typed here must not act underneath.
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current();
      }
    };
    document.addEventListener("keydown", onKey, true);
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey, true);
      opener?.focus();
    };
  }, []);

  return createPortal(
    <div
      className={`modal-backdrop${big ? " big" : ""}`}
      onMouseDown={(e) => { pressedBackdrop.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (pressedBackdrop.current && e.target === e.currentTarget) onClose(); }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={panel}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="btn" aria-label="Larger" aria-pressed={big} title={big ? "Back to the usual size" : "Larger: fill most of the window"} onClick={() => setBig((b) => !b)}>
            {big ? "⤡" : "⤢"}
          </button>
          <button type="button" className="btn" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

const EVERYWHERE = [
  ["Search or run a command", allKeysLabel(STANDARD.palette.keys)],
  ["This list", allKeysLabel(STANDARD.help.keys)],
  ["Close a dialog, menu or panel", "Esc"],
] as const;

/** Every command with a key, from the list the palette runs, so the two never disagree. */
function ShortcutsDialog({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const groups = [
    { group: "Everywhere", items: EVERYWHERE.map(([label, hotkey]) => ({ label, hotkey })) },
    ...shortcutGroups(commands.filter((c) => c.id !== "shortcuts")),
  ];
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose}>
      <div className="shortcuts-panel">
        <p>Single keys act when the cursor is not in a text box; keys with Ctrl or Alt, and F1, work anywhere. ⌘ works as Ctrl.</p>
        {groups.map((g) => (
          <section key={g.group} aria-label={g.group}>
            <h3>{g.group}</h3>
            <dl>
              {g.items.map((i) => (
                <div key={i.label}>
                  <dt>{i.label}</dt>
                  <dd>
                    <kbd>{i.hotkey}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}

const CHANGES = parseChangelog(APP.updates).map(formatChangelogEntry);

function ChangelogDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Changelog" onClose={onClose}>
      <ul className="changelog-list">
        {[...CHANGES].reverse().map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </Modal>
  );
}

/* ---------------------------------------------------------------- palette */

/**
 * One box that runs any action and finds any item. Type to filter, ↑ and ↓ to choose, Enter to run,
 * Esc to close. Commands come first, then what `search` finds. A query that starts with "?" lists
 * only the commands with a shortcut.
 */
function CommandPalette({ commands, search, placeholder, onClose }: { commands: Command[]; search?: (query: string) => Command[]; placeholder: string; onClose: () => void }) {
  useBackToClose(true, onClose);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const shown = useMemo(() => {
    const keysOnly = shortcutsQuery(query);
    if (keysOnly !== null) return filterCommands(commands.filter((c) => c.hotkey), keysOnly);
    return [...filterCommands(commands, query), ...(search && query.trim() ? search(query.trim()) : [])];
  }, [commands, search, query]);

  useEffect(() => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    input.current?.focus();
  }, []);
  useEffect(() => { setActive(0); }, [query]);
  useEffect(() => {
    // In braces: newer browsers return a promise from scrollIntoView, which React would take for a cleanup.
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const close = () => {
    onClose();
    opener.current?.focus();
  };
  const run = (command?: Command) => {
    if (!command || command.disabled) return;
    onClose();
    // Once the palette is gone and its Back has landed, so a command that moves focus keeps it.
    requestAnimationFrame(() => void whenSettled().then(command.run));
  };
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") close();
    else if (e.key === "Enter") run(shown[active]);
    else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && shown.length) setActive((i) => (i + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <input
          ref={input}
          type="text"
          role="combobox"
          aria-expanded="true"
          value={query}
          placeholder={placeholder}
          aria-label="Search and commands"
          aria-controls="palette-list"
          aria-activedescendant={shown[active] && `cmd-${active}`}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <ul id="palette-list" ref={list} role="listbox" aria-label="Commands and results">
          {!shown.length && <li className="palette-empty">Nothing matches.</li>}
          {shown.map((c, i) => (
            <li key={c.id} id={`cmd-${i}`} data-index={i} role="option" aria-selected={i === active} aria-disabled={c.disabled || undefined} onMouseMove={() => setActive(i)} onClick={() => run(c)}>
              <span className="palette-group">{c.group}</span>
              <span className="palette-label">{c.label}</span>
              {c.hotkey && <kbd>{c.hotkey}</kbd>}
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}

/* -------------------------------------------------------------- the frame */

export interface ShellOptions<A extends string> {
  /** The app's own commands, commonest first. Read whenever they are shown. */
  commands: () => Command[];
  /** Items matching a palette query, listed after the commands. */
  search?: (query: string) => Command[];
  /** The palette's placeholder: what it searches. */
  placeholder: string;
  /** The app's keys beside the palette's and the shortcut list's, which the shell binds. */
  keys: readonly Binding<A>[];
  /** Runs a key. False when it had nothing to act on: the key then keeps its default. */
  run: (action: A, event: KeyboardEvent) => boolean | void;
}

export interface Shell {
  /** The app's commands and the shell's own. */
  commands: () => Command[];
  openPalette: () => void;
  openShortcuts: () => void;
  openChangelog: () => void;
  /** The open dialog, if any: render it once, anywhere. */
  overlay: ReactNode;
}

export function useShell<A extends string>(options: ShellOptions<A>): Shell {
  const [open, setOpen] = useState<"palette" | "shortcuts" | "changelog">();
  const latest = useRef(options);
  latest.current = options;

  useEffect(
    () =>
      listenForHotkeys<A | "palette" | "help">(
        () => [{ action: "palette", ...STANDARD.palette }, { action: "help", ...STANDARD.help }, ...latest.current.keys],
        (action, event) => {
          if (action === "palette") setOpen("palette");
          else if (action === "help") setOpen("shortcuts");
          else return latest.current.run(action as A, event);
        },
      ),
    [],
  );

  const commands = useCallback(
    (): Command[] => [
      ...latest.current.commands(),
      ...displayCommands(),
      { id: "shortcuts", group: "Help", label: "Keyboard shortcuts…", hotkey: shortcutLabel(STANDARD.help.keys), run: () => setOpen("shortcuts") },
      { id: "changelog", group: "Help", label: "Changelog…", run: () => setOpen("changelog") },
    ],
    [],
  );
  // Fixed while a dialog is open, so the list does not change under the pointer.
  const listed = useMemo(() => (open ? commands() : []), [open, commands]);
  const close = () => setOpen(undefined);

  return {
    commands,
    openPalette: () => setOpen("palette"),
    openShortcuts: () => setOpen("shortcuts"),
    openChangelog: () => setOpen("changelog"),
    overlay:
      open === "palette" ? <CommandPalette commands={listed} search={options.search} placeholder={options.placeholder} onClose={close} />
      : open === "shortcuts" ? <ShortcutsDialog commands={listed} onClose={close} />
      : open === "changelog" ? <ChangelogDialog onClose={close} />
      : null,
  };
}

/** The header's main control: drawn as a search field, it opens the palette, where the typing happens. */
export function Omnibox({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="btn omnibox" aria-label="Search or run a command" aria-haspopup="dialog" aria-keyshortcuts={ariaShortcuts(STANDARD.palette.keys)} title={withHotkey("Search or run a command", STANDARD.palette.keys)} onClick={onOpen}>
      <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
        <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M10.4 10.4L14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      <span>Search or run a command…</span>
      <kbd>{shortcutLabel(STANDARD.palette.keys)}</kbd>
    </button>
  );
}

/** The dim line under the bar. Hidden by the compact header and by Display settings. */
export function HintLine({ children }: { children: ReactNode }) {
  return <p className="hint">{children}</p>;
}

/** The first Tab stop. It moves focus itself: following the hash would add a history entry for Back to spend. */
export function SkipLink() {
  return (
    <a
      className="skip-link"
      href="#main"
      onClick={(e) => {
        e.preventDefault();
        document.getElementById("main")?.focus();
      }}
    >
      Skip to content
    </a>
  );
}

/** The build, where the code lives, and the newest change, which opens the whole changelog. */
export function Footer({ onChangelog }: { onChangelog: () => void }) {
  const latest = CHANGES.at(-1);
  return (
    <footer className="build-info">
      <div>
        {APP.name} · v{APP.version}
        {APP.built && ` · built ${easternTime(APP.built)}`}
        {APP.links.map(([label, href]) => (
          <span key={href}>
            {" · "}
            <a href={href} target="_blank" rel="noreferrer">
              {label}
            </a>
          </span>
        ))}
      </div>
      {latest && (
        <button type="button" className="changelog-trigger" title={latest} aria-haspopup="dialog" onClick={onChangelog}>
          {latest}
        </button>
      )}
    </footer>
  );
}
