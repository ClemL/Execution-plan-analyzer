import { useState } from "react";
import { STANDARD, ariaShortcuts, shortcutLabel, withHotkey } from "../lib/hotkeys";
import { Dropdown } from "../shell/Shell.tsx";

export type ExportScope = "statement" | "all";

interface Props {
  /** Export's choices live in the page, so Ctrl+C, Ctrl+S and the palette copy and download what this menu would. */
  scope: ExportScope;
  onScope(scope: ExportScope): void;
  includeValues: boolean;
  onIncludeValues(include: boolean): void;
  /** Copy and Download .md, the same functions the keys run. */
  onCopy(): Promise<boolean>;
  onDownload(): void;
  /** Downloads the redacted plan and says what it removed. */
  onRedact(rename: boolean): Promise<string>;
}

export function ExportMenu(props: Props) {
  return (
    <Dropdown
      label="Export"
      tip={`Copy or download the findings as Markdown (${shortcutLabel(STANDARD.copy.keys)}, ${shortcutLabel(STANDARD.save.keys)}), or a redacted plan`}
      className="export-menu"
    >
      {() => <ExportChoices {...props} />}
    </Dropdown>
  );
}

function ExportChoices({ scope, onScope, includeValues, onIncludeValues, onCopy, onDownload, onRedact }: Props) {
  const [rename, setRename] = useState(false);
  const [status, setStatus] = useState("");
  const flash = (s: string) => {
    setStatus(s);
    setTimeout(() => setStatus(""), 2500);
  };

  return (
    <>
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
          onClick={async () => flash(await onRedact(rename))}
        >
          Download .sqlplan
        </button>
      </fieldset>
      {status && <p className="status" role="status">{status}</p>}
    </>
  );
}
