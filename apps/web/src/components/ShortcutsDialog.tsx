import { useEffect, useRef } from "react";
import { STANDARD, allKeysLabel, shortcutGroups, type ShortcutItem } from "../lib/hotkeys";

interface Props {
  /** Every action with a key, grouped by `group`: the same list the page's bindings run. */
  items: ShortcutItem[];
  onClose(): void;
}

/**
 * Keyboard shortcuts: a modal listing every key by section. ? or F1 opens it, as in the owner's
 * other apps; Escape, × or a click on the backdrop closes it, and focus returns to the opener.
 */
export function ShortcutsDialog({ items, onClose }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.focus();
    // Capture phase, ahead of the page's shortcuts: j or k typed here must not move the findings.
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        close.current();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      opener?.focus();
    };
  }, []);

  const sections = [
    {
      group: "Everywhere",
      items: [
        { group: "Everywhere", label: "Search or run a command", hotkey: allKeysLabel(STANDARD.palette.keys) },
        { group: "Everywhere", label: "This list", hotkey: allKeysLabel(STANDARD.help.keys) },
        { group: "Everywhere", label: "Close a dialog, menu or the operator details", hotkey: "Esc" },
      ],
    },
    ...shortcutGroups(items),
  ];

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" tabIndex={-1} ref={panel}>
        <div className="modal-head">
          <h2>Keyboard shortcuts</h2>
          <button className="btn small" onClick={onClose} aria-label="Close" title="Close (Esc)">
            ×
          </button>
        </div>
        <div className="shortcuts-list">
          <p className="muted small">Single keys act when the cursor is not in a text box; keys with Ctrl, and F1, work anywhere. ⌘ works as Ctrl.</p>
          {sections.map((s) => (
            <section key={s.group} aria-label={s.group}>
              <h3>{s.group}</h3>
              <dl>
                {s.items.map((i) => (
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
      </div>
    </div>
  );
}
