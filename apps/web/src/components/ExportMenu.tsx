import { findingsToMarkdown, type Finding, type PlanModel, type SkippedRule } from "@epa/engine";
import { useEffect, useRef, useState } from "react";
import type { PlanWorker } from "../planWorker";
import { baseName, copyText, downloadText, stamp } from "../util";

interface Props {
  plan: PlanModel;
  name: string;
  findings: Finding[];
  skipped: SkippedRule[];
  statementId: number;
  worker: PlanWorker;
}

export function ExportMenu({ plan, name, findings, skipped, statementId, worker }: Props) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<"statement" | "all">("statement");
  const [includeValues, setIncludeValues] = useState(false);
  const [rename, setRename] = useState(false);
  const [status, setStatus] = useState<string>("");
  const ref = useRef<HTMLDivElement>(null);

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

  const markdown = () => {
    const list = scope === "all" ? findings : findings.filter((f) => f.statementId === statementId);
    const sk = scope === "all" ? skipped : skipped.filter((s) => s.statementId === statementId);
    return findingsToMarkdown(plan, list, { redact: !includeValues, skipped: sk, title: `Execution plan findings: ${baseName(name)}` });
  };

  const flash = (s: string) => {
    setStatus(s);
    setTimeout(() => setStatus(""), 2500);
  };

  return (
    <div className="export" ref={ref}>
      <button className="btn" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="true">
        Export
      </button>
      {open && (
        <div className="export-menu" role="menu">
          <fieldset>
            <legend>Findings as Markdown</legend>
            <label><input type="radio" checked={scope === "statement"} onChange={() => setScope("statement")} /> This statement</label>
            <label><input type="radio" checked={scope === "all"} onChange={() => setScope("all")} /> All statements</label>
            <label><input type="checkbox" checked={includeValues} onChange={(e) => setIncludeValues(e.target.checked)} /> Include literal and parameter values</label>
            <div className="row">
              <button className="btn primary small" onClick={async () => flash((await copyText(markdown())) ? "Markdown copied" : "Copy failed; use Download")}>
                Copy
              </button>
              <button className="btn small" onClick={() => downloadText(`${baseName(name)}_findings_${stamp()}.md`, markdown(), "text/markdown")}>
                Download .md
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
