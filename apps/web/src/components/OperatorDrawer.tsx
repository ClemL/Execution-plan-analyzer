import { columnLabel, executionsForEstimate, fmtInt, fmtMs, fmtNum, fmtPct, glossaryFor, nodeLabel, prettyPredicate, shortenExpression, type Finding, type PlanNode, type Statement } from "@epa/engine";
import { SEVERITY_LABEL } from "../util";
import { Term } from "./Glossary";

interface Props {
  stmt: Statement;
  node: PlanNode;
  findings: Finding[];
  onClose(): void;
  onSelectNode(id: number): void;
}

export function OperatorDrawer({ stmt, node, findings, onClose, onSelectNode }: Props) {
  const rt = node.runtime;
  const est = node.estimateRows * Math.max(executionsForEstimate(node), 1);
  const threads = rt?.threads ?? [];
  const showThreads = threads.length > 1 || node.parallel;
  const glossary = glossaryFor(node.physicalOp);

  return (
    <section className="drawer" aria-label={`Operator ${node.nodeId} details`}>
      <header className="drawer-head">
        <div>
          <h3>
            <Term term={node.physicalOp} />
            {node.logicalOp && node.logicalOp !== node.physicalOp && <span className="muted"> ({node.logicalOp})</span>}
            <span className="muted"> · node {node.nodeId}</span>
          </h3>
          <div className="muted small">{nodeLabel(node)}</div>
        </div>
        <button className="btn small" onClick={onClose} aria-label="Close operator details">
          Close
        </button>
      </header>
      <div className="drawer-body">
        {glossary && <p className="glossary-inline">{glossary}</p>}

        {findings.length > 0 && (
          <div className="drawer-section">
            <h4>Findings on this operator</h4>
            <ul className="mini-findings">
              {findings.map((f, i) => (
                <li key={i}>
                  <span className={`sev ${f.severity}`}>{SEVERITY_LABEL[f.severity]}</span> {f.title}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="drawer-section">
          <h4>Rows and cost</h4>
          <table className="kv">
            <tbody>
              <tr><th>Estimated rows (per execution)</th><td>{fmtNum(node.estimateRows, 2)}</td></tr>
              <tr><th>Estimated executions</th><td>{fmtInt(node.estimateExecutions)}</td></tr>
              {node.estimatedRowsRead !== undefined && <tr><th>Estimated rows read</th><td>{fmtInt(node.estimatedRowsRead)}</td></tr>}
              {node.tableCardinality !== undefined && <tr><th>Table cardinality</th><td>{fmtInt(node.tableCardinality)}</td></tr>}
              {rt && (
                <>
                  <tr><th>Actual rows</th><td>{fmtInt(rt.actualRows)} <span className="muted">vs {fmtInt(est)} estimated total</span></td></tr>
                  {rt.actualRowsRead !== undefined && <tr><th>Actual rows read</th><td>{fmtInt(rt.actualRowsRead)}</td></tr>}
                  <tr><th>Actual executions</th><td>{fmtInt(rt.executions)}</td></tr>
                  {rt.logicalReads !== undefined && <tr><th>Logical reads</th><td>{fmtInt(rt.logicalReads)}</td></tr>}
                  {rt.physicalReads !== undefined && <tr><th>Physical reads</th><td>{fmtInt(rt.physicalReads)}</td></tr>}
                  {rt.elapsedMs !== undefined && <tr><th>Elapsed (max thread{rt.executionMode === "Batch" ? ", own" : ", incl. children"})</th><td>{fmtMs(rt.elapsedMs)}</td></tr>}
                  {node.ownElapsedMs !== undefined && <tr><th>Own elapsed (approx.)</th><td>{fmtMs(node.ownElapsedMs)} · {fmtPct(node.elapsedShare)}</td></tr>}
                  {rt.cpuMs !== undefined && <tr><th>CPU (all threads)</th><td>{fmtMs(rt.cpuMs)}</td></tr>}
                  {rt.executionMode && <tr><th>Execution mode</th><td>{rt.executionMode}</td></tr>}
                </>
              )}
              <tr><th>Estimated subtree cost</th><td>{fmtNum(node.subtreeCost, 4)}</td></tr>
              <tr><th>Own cost share</th><td>{fmtPct(node.costShare, 1)}</td></tr>
            </tbody>
          </table>
        </div>

        {node.predicates.length > 0 && (
          <div className="drawer-section">
            <h4>Predicates</h4>
            {node.predicates.map((p, i) => (
              <div key={i} className="predicate">
                <span className="pred-kind">{p.kind}</span>
                <pre className="mono">{prettyPredicate(shortenExpression(p.text))}</pre>
              </div>
            ))}
          </div>
        )}

        {node.output.length > 0 && (
          <div className="drawer-section">
            <h4>Output columns ({node.output.length})</h4>
            <p className="mono cols">{node.output.map(columnLabel).join(", ")}</p>
          </div>
        )}

        {(node.warnings.names.length > 0 || node.udfs.length > 0) && (
          <div className="drawer-section">
            <h4>Warnings</h4>
            <ul className="plain">
              {node.warnings.names.map((w) => (
                <li key={w}><Term term={w} /></li>
              ))}
              {node.udfs.map((u) => (
                <li key={u}><Term term="scalar-udf">Scalar UDF</Term>: <span className="mono">{u}</span></li>
              ))}
            </ul>
            {node.warnings.spills.map((s, i) => (
              <table className="kv" key={i}>
                <caption>{s.kind}</caption>
                <tbody>
                  {Object.entries(s.attrs).map(([k, v]) => (
                    <tr key={k}><th>{k}</th><td className="mono">{v}</td></tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
        )}

        {showThreads && threads.length > 0 && (
          <div className="drawer-section">
            <h4>Per-thread counters</h4>
            <div className="table-scroll">
              <table className="grid">
                <thead>
                  <tr><th>Thread</th><th>Rows</th><th>Share</th><th>Executions</th><th>Rows read</th><th>Logical reads</th><th>Elapsed</th><th>CPU</th></tr>
                </thead>
                <tbody>
                  {threads.map((t) => (
                    <tr key={t.thread}>
                      <td>{t.thread}</td>
                      <td>{fmtInt(t.actualRows)}</td>
                      <td>{rt && rt.actualRows ? fmtPct(t.actualRows / rt.actualRows) : "n/a"}</td>
                      <td>{fmtInt(t.actualExecutions)}</td>
                      <td>{t.actualRowsRead !== undefined ? fmtInt(t.actualRowsRead) : ""}</td>
                      <td>{t.actualLogicalReads !== undefined ? fmtInt(t.actualLogicalReads) : ""}</td>
                      <td>{t.actualElapsedMs !== undefined ? fmtMs(t.actualElapsedMs) : ""}</td>
                      <td>{t.actualCpuMs !== undefined ? fmtMs(t.actualCpuMs) : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {node.children.length > 0 && (
          <div className="drawer-section">
            <h4>Inputs</h4>
            <ul className="plain">
              {node.children.map((c) => (
                <li key={c.nodeId}>
                  <button className="link-btn" onClick={() => onSelectNode(c.nodeId)}>#{c.nodeId} {nodeLabel(c)}</button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="drawer-section">
          <h4>All attributes</h4>
          <table className="kv attrs">
            <tbody>
              {Object.entries(node.attributes).map(([k, v]) => (
                <tr key={`r-${k}`}><th>{k}</th><td className="mono">{v}</td></tr>
              ))}
              {Object.entries(node.opAttributes).map(([k, v]) => (
                <tr key={`o-${k}`}><th>{node.opElement}.{k}</th><td className="mono">{v}</td></tr>
              ))}
              {node.object &&
                Object.entries(node.object)
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <tr key={`obj-${k}`}><th>Object.{k}</th><td className="mono">{v}</td></tr>
                  ))}
            </tbody>
          </table>
          {stmt.isActual && !rt && <p className="muted small">No runtime counters on this operator (common for Compute Scalar in row mode).</p>}
        </div>
      </div>
    </section>
  );
}
