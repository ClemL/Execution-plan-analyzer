import { RULES_BY_ID, type Finding, type SkippedRule } from "@epa/engine";
import { useState } from "react";
import { copyText, SEVERITY_LABEL } from "../util";
import { Term } from "./Glossary";

interface Props {
  findings: Finding[];
  skipped: SkippedRule[];
  selectedNode: number | null;
  /** While the page prints, every finding shows its explanation, evidence and fix. */
  printing: boolean;
  onSelect(f: Finding): void;
}

export function FindingsPanel({ findings, skipped, selectedNode, printing, onSelect }: Props) {
  const counts = { high: 0, medium: 0, low: 0 };
  for (const f of findings) counts[f.severity]++;
  const skippedNames = [...new Set(skipped.map((s) => RULES_BY_ID[s.ruleId]?.name ?? s.ruleId))];

  return (
    <aside className="findings" aria-label="Findings">
      <div className="findings-head">
        <h2>Findings</h2>
        <div className="sev-counts">
          {(["high", "medium", "low"] as const).map((s) => (
            <span key={s} className={`sev-count ${s}`} title={`${counts[s]} ${SEVERITY_LABEL[s]}`}>
              {counts[s]} {SEVERITY_LABEL[s]}
            </span>
          ))}
        </div>
      </div>
      {findings.length === 0 && (
        <div className="empty">
          <strong>No issues found by the 15 rules.</strong>
          <p>The plan's estimates, memory use and access paths look reasonable for this statement.</p>
        </div>
      )}
      <ol className="finding-list">
        {findings.map((f, i) => (
          <FindingCard key={`${f.ruleId}-${f.nodeId}-${i}`} f={f} index={i + 1} active={selectedNode === f.nodeId} printing={printing} onSelect={() => onSelect(f)} />
        ))}
      </ol>
      {skippedNames.length > 0 && (
        <p className="skipped">
          <strong>Skipped on this estimated plan:</strong> {skippedNames.join(", ")}. These rules need runtime counters; load an actual plan to run them.
        </p>
      )}
    </aside>
  );
}

function FindingCard({ f, index, active, printing, onSelect }: { f: Finding; index: number; active: boolean; printing: boolean; onSelect(): void }) {
  const [expanded, setOpen] = useState(index <= 2);
  const open = expanded || printing;
  const [copied, setCopied] = useState(false);
  const rule = RULES_BY_ID[f.ruleId];
  return (
    <li className={`finding ${f.severity}${active ? " active" : ""}`}>
      <button className="finding-main" onClick={() => { onSelect(); setOpen(true); }} aria-expanded={open}>
        <span className={`sev ${f.severity}`}>{SEVERITY_LABEL[f.severity]}</span>
        <span className="finding-title">{f.title}</span>
      </button>
      <div className="finding-meta">
        <Term term={f.ruleId}>{rule?.name ?? f.ruleId}</Term>
        <span>node {f.nodeId}</span>
        <span title="0-1: operator's share of cost or elapsed time, weighted with the problem's magnitude">impact {f.impactScore.toFixed(2)}</span>
        <button className="link-btn" onClick={() => setOpen((v) => !v)}>
          {open ? "Less" : "More"}
        </button>
      </div>
      {open && (
        <div className="finding-body">
          <p>{f.why}</p>
          <details className="evidence" open={printing || undefined}>
            <summary>Evidence from the plan XML</summary>
            <dl>
              {Object.entries(f.evidence).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd className="mono">{typeof v === "number" ? v.toLocaleString("en-US") : v}</dd>
                </div>
              ))}
            </dl>
          </details>
          {f.fix && (
            <div className="fix">
              <div className="fix-head">
                <span>Suggested fix</span>
                <button
                  className="link-btn"
                  onClick={async () => {
                    setCopied(await copyText(f.fix!));
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
              <pre className="mono">{f.fix}</pre>
            </div>
          )}
        </div>
      )}
    </li>
  );
}
