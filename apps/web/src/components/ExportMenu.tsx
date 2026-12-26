import { useEffect, useRef, useState } from "react";
import { useBackToClose } from "../backToClose";
import { STANDARD, ariaShortcuts, shortcutLabel, withHotkey } from "../lib/hotkeys";
import type { PlanWorker } from "../planWorker";
import { baseName, downloadText, stamp } from "../util";

export type ExportScope = "statement" | "all";

interface Props {
  name: string;
  worker: PlanWorker;
  /** Export's choices live in the page, so Ctrl+C and Ctrl+S copy and download what this menu would. */
  scope: ExportScope;
  onScope(scope: ExportScope): void;
  includeValues: boolean;
  onIncludeValues(include: boolean): void;
  /** Copy and Download .md, the same functions the keys run. */
  onCopy(): Promise<boolean>;
  onDownload(): void;
}

export function ExportMenu({ name, worker, scope, onScope, includeValues, onIncludeValues, onCopy, onDownload }: Props) {
  const [open, setOpen] = useState(false);
  const [rename, setRename] = useState(false);
  const [status, setStatus] = useState<string>("");
  const ref = useRef<HTMLDivElement>(null);
  useBackToClose(open, () => setOpen(false));

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const flash = (s: string) => {
    setStatus(s);
    setTimeout(() => setStatus(""), 2500);
  };

  return (
    <div className="export" ref={ref}>
      <button
        className="btn"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="true"
        title={`Copy or download the findings as Markdown (${shortcutLabel(STANDARD.copy.keys)}, ${shortcutLabel(STANDARD.save.keys)}), or a redacted plan`}
      >
        Export
      </button>
      {open && (
        <div className="export-menu" role="menu">
          <fieldset>
            <legend>Findings as Markdown</legend>
            <label><input type="radio" checked={scope === "statement"} onChange={() => onScope("statement")} /> This statement</label>
            <label><input type="radio" checked={scope === "all"} onChange={() => onScope("all")} /> All statements</label>
            <label><input type="checkbox" checked={includeValues} onChange={(e) => onIncludeValues(e.target.checked)} /> Include literal and parameter values</label>
            <div className="row">
              <button
                className="btn primary small"
                title={withHotkey("Copy the findings as Markdown", STANDARD.copy.keys)}
                aria-keyshortcuts={ariaShortcuts(STANDARD.copy.keys)}
                onClick={async () => flash((await onCopy()) ? "Markdown copied" : "Copy failed; use Download")}
              >
                Copy <kbd>{shortcutLabel(STANDARD.copy.keys)}</kbd>
              </button>
              <button
                className="btn small"
                title={withHotkey("Download the findings as a Markdown file", STANDARD.save.keys)}
                aria-keyshortcuts={ariaShortcuts(STANDARD.save.keys)}
                onClick={onDownload}
              >
                Download .md <kbd>{shortcutLabel(STANDARD.save.keys)}</kbd>
              </button>
            </div>
          </fieldset>
          <hr />
          <fieldset>
            <legend>Redacted plan</legend>
            <p className="muted small">Literals, comments and parameter values are removed.</p>
            <label><input type="checkbox" checked={rename} onChange={(e) => setRename(e.target.checked)} /> Also rename tables, columns and indexes (T1, C1)</label>
            <button
              className="btn small"
              onClick={async () => {
                const r = await worker.redact(rename);
                if (r.type === "redacted") {
                  downloadText(`${baseName(name)}_redacted_${stamp()}.sqlplan`, r.xml, "application/xml");
                  flash(`Redacted ${r.summary.literals} literals, ${r.summary.parameterValues} parameter values${rename ? `, ${r.summary.renamedObjects} names` : ""}`);
                } else if (r.type === "error") flash(r.message);
              }}
            >
              Download .sqlplan
            </button>
          </fieldset>
          {status && <p className="status" role="status">{status}</p>}
        </div>
      )}
    </div>
  );
}
