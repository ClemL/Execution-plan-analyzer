import { fmtKb, fmtMs, fmtPct, type Finding, type Statement } from "@epa/engine";
import { useState } from "react";
import { maxSeverity, SEVERITY_LABEL } from "../util";

interface Props {
  statements: Statement[];
  stmt: Statement;
  findingsByStmt: Map<number, Finding[]>;
  onSelect(id: number): void;
}

function Metric({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <div className={`metric${warn ? " warn" : ""}`}>
      <span className="metric-label">{label}</span>
      <span className="metric-value">{value}</span>
      {sub && <span className="metric-sub">{sub}</span>}
    </div>
  );
}

export function StatementHeader({ statements, stmt, findingsByStmt, onSelect }: Props) {
  const [showText, setShowText] = useState(false);
  const withPlan = statements.filter((s) => s.hasPlan);
  const sorted = [...withPlan].sort((a, b) =>
    a.isActual && b.isActual ? (b.elapsedTimeMs ?? 0) - (a.elapsedTimeMs ?? 0) : b.subtreeCost - a.subtreeCost,
  );
  const mg = stmt.memoryGrant;
  const usedPct = mg?.grantedKb && mg.maxUsedKb !== undefined ? mg.maxUsedKb / Math.max(mg.grantedKb, 1) : undefined;

  return (
    <section className="stmt-header">
      <div className="stmt-row">
        {withPlan.length > 1 ? (
          <label className="stmt-picker">
            <span className="visually-hidden">Statement</span>
            <select value={stmt.statementId} onChange={(e) => onSelect(Number(e.target.value))}>
              {sorted.map((s) => {
                const f = findingsByStmt.get(s.statementId) ?? [];
                const sev = maxSeverity(f);
                const metric = s.isActual && s.elapsedTimeMs !== undefined ? fmtMs(s.elapsedTimeMs) : `cost ${s.subtreeCost.toFixed(2)}`;
                return (
                  <option key={s.statementId} value={s.statementId}>
                    {`#${s.statementId} ${s.statementType} · ${metric} · ${f.length ? `${f.length} finding${f.length > 1 ? "s" : ""}${sev ? ` (${SEVERITY_LABEL[sev]})` : ""}` : "no findings"} · ${s.text.replace(/\s+/g, " ").slice(0, 60)}`}
                  </option>
                );
              })}
            </select>
          </label>
        ) : (
          <span className="stmt-title">
            Statement {stmt.statementId} · {stmt.statementType}
          </span>
        )}
        <span className={`chip ${stmt.isActual ? "actual" : "estimated"}`}>{stmt.isActual ? "Actual plan" : "Estimated plan"}</span>
        {stmt.queryVariantId !== undefined && (
          <span className="chip estimated" title="SQL Server 2022 Parameter Sensitive Plan optimization chose this variant for the parameter's row-count range">
            PSP variant {stmt.queryVariantId}
          </span>
        )}
        <button className="link-btn" onClick={() => setShowText((v) => !v)} aria-expanded={showText}>
          {showText ? "Hide" : "Show"} statement text
        </button>
      </div>
      {showText && <pre className="stmt-text">{stmt.text.trim()}</pre>}
      <div className="metrics">
        <Metric label="Elapsed" value={stmt.elapsedTimeMs !== undefined ? fmtMs(stmt.elapsedTimeMs) : "n/a"} />
        <Metric label="CPU" value={stmt.cpuTimeMs !== undefined ? fmtMs(stmt.cpuTimeMs) : "n/a"} />
        <Metric label="DOP" value={stmt.dop !== undefined ? String(stmt.dop) : "n/a"} sub={stmt.nonParallelPlanReason} />
        <Metric
          label="Memory grant"
          value={mg?.grantedKb !== undefined ? fmtKb(mg.grantedKb) : "none"}
          sub={mg?.maxUsedKb !== undefined ? `used ${fmtKb(mg.maxUsedKb)} (${fmtPct(usedPct)})` : undefined}
          warn={usedPct !== undefined && (mg?.grantedKb ?? 0) > 100 * 1024 && usedPct < 0.1}
        />
        <Metric label="Compile" value={stmt.compileTimeMs !== undefined ? fmtMs(stmt.compileTimeMs) : "n/a"} sub={stmt.earlyAbortReason ? `abort: ${stmt.earlyAbortReason}` : undefined} warn={!!stmt.earlyAbortReason} />
        <Metric label="CE model" value={stmt.ceModelVersion !== undefined ? String(stmt.ceModelVersion) : "n/a"} />
        <Metric label="Est. cost" value={stmt.subtreeCost.toFixed(stmt.subtreeCost < 1 ? 4 : 2)} sub={`${stmt.nodeCount} operators`} />
        <div className="metric waits">
          <span className="metric-label">Top waits</span>
          {stmt.waits.length === 0 ? (
            <span className="metric-sub">{stmt.isActual ? "none recorded" : "n/a (estimated)"}</span>
          ) : (
            <ol>
              {stmt.waits.slice(0, 5).map((w) => (
                <li key={w.waitType}>
                  <span className="mono">{w.waitType}</span> <span className="muted">{fmtMs(w.waitTimeMs)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </section>
  );
}
