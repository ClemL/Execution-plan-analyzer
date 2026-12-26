import { useEffect, useRef, useState } from "react";
import {
  BUTTON_SIZES,
  DEFAULTS,
  DENSITIES,
  HEADERS,
  TEXT_SIZES,
  THEMES,
  type Display,
} from "../lib/display";
import { STANDARD, allKeysLabel, ariaShortcuts } from "../lib/hotkeys";

interface Props {
  /** The settings and the open state live in the page, which the command palette also changes. */
  display: Display;
  onDisplay(next: Display): void;
  open: boolean;
  onOpen(open: boolean): void;
  /** Opens the Keyboard shortcuts dialog, as ? and F1 do. */
  onShortcuts(): void;
}

function screenText(): string {
  const dpr = Math.round(window.devicePixelRatio * 100) / 100;
  return `${window.innerWidth} × ${window.innerHeight} CSS pixels at ${dpr}× (screen ${window.screen.width} × ${window.screen.height})`;
}

/**
 * The gear every one of the owner's apps puts in its header: Theme, Header, Density, Text size, Button size,
 * This screen, Keyboard shortcuts and Reset, in that order. A setting applies at once and leaves the
 * menu open; Escape, the gear or a press outside closes it.
 */
export function DisplaySettings({ display, onDisplay, open, onOpen: setOpen, onShortcuts }: Props) {
  const [screen, setScreen] = useState(screenText);
  const [place, setPlace] = useState<{ top: number; left: number }>({ top: 0, left: 8 });
  const ref = useRef<HTMLDivElement>(null);
  const gear = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    // Fixed under the gear, clamped to the screen: the header wraps on a phone, and the gear can land
    // anywhere in it.
    const placeMenu = () => {
      const r = gear.current?.getBoundingClientRect();
      if (!r) return;
      const width = Math.min(400, window.innerWidth - 16);
      const left = Math.min(Math.max(8, r.right - width), window.innerWidth - width - 8);
      setPlace({ top: Math.round(r.bottom + 6), left: Math.round(left) });
    };
    placeMenu();
    setScreen(screenText());
    const onDoc = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      gear.current?.focus();
    };
    const onResize = () => {
      placeMenu();
      setScreen(screenText());
    };
    document.addEventListener("pointerdown", onDoc);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onDoc);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open, setOpen]);

  const choose = (next: Partial<Display>) => onDisplay({ ...display, ...next });

  const group = <T extends string>(label: string, items: readonly { id: T; label: string; tip?: string }[], current: T, set: (id: T) => void) => {
    const id = `display-${label.toLowerCase().replace(/\W+/g, "-")}`;
    return (
    <div className="display-group">
      <div className="display-legend" id={id}>{label}</div>
      <div className="seg" role="group" aria-labelledby={id}>
        {items.map((i) => (
          <button key={i.id} className="btn small" aria-pressed={current === i.id} title={i.tip} onClick={() => set(i.id)}>
            {i.label}
          </button>
        ))}
      </div>
    </div>
    );
  };

  return (
    <div className="display" ref={ref}>
      <button
        ref={gear}
        className="btn icon"
        aria-label="Display settings"
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Theme, header, density, text size, button size, this screen and the keyboard shortcuts"
        onClick={() => setOpen(!open)}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <path
            d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm7.4-2.5a7.5 7.5 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1l-.4-2.5h-4l-.4 2.5a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.5 7.5 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.6 7.6 0 0 0 1.7-1l2.4 1 2-3.4Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {open && (
        <div className="display-menu" role="dialog" aria-label="Display settings" style={{ top: place.top, left: place.left }}>
          {group("Theme", THEMES, display.theme, (theme) => choose({ theme }))}
          {group("Header", HEADERS, display.header, (header) => choose({ header }))}
          {group("Density", DENSITIES, display.density, (density) => choose({ density }))}
          {group("Text size", TEXT_SIZES.map((t) => ({ id: t, label: `${t}%` })), display.text, (text) => choose({ text }))}
          {group("Button size", BUTTON_SIZES, display.buttons, (buttons) => choose({ buttons }))}
          <div className="display-group">
            <div className="display-legend">This screen</div>
            <p className="small muted" data-testid="screen-size">{screen}</p>
          </div>
          <button
            className="btn wide"
            aria-keyshortcuts={ariaShortcuts(STANDARD.help.keys)}
            title={`Every key, by section (${allKeysLabel(STANDARD.help.keys)})`}
            onClick={() => {
              setOpen(false);
              // The dialog gives focus back to whatever had it: the gear, not this button, which goes.
              gear.current?.focus();
              onShortcuts();
            }}
          >
            Keyboard shortcuts… <kbd>{allKeysLabel(STANDARD.help.keys)}</kbd>
          </button>
          <button className="btn wide" onClick={() => choose(DEFAULTS)}>
            Reset display settings
          </button>
        </div>
      )}
    </div>
  );
}
