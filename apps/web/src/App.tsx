import { indexNodes, type AnalysisResult, type Finding, type PlanModel } from "@epa/engine";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ExportMenu } from "./components/ExportMenu";
import { FindingsPanel } from "./components/FindingsPanel";
import { GlossaryProvider } from "./components/Glossary";
import { InputScreen } from "./components/InputScreen";
import { OperatorDrawer } from "./components/OperatorDrawer";
import { PlanTree } from "./components/PlanTree";
import { StatementHeader } from "./components/StatementHeader";
import { PlanWorker } from "./planWorker";
import { fmtSize, SEVERITY_ORDER } from "./util";

interface Loaded {
  name: string;
  plan: PlanModel;
  result: AnalysisResult;
  parseMs: number;
  analyzeMs: number;
  chars: number;
}

const worker = new PlanWorker();

function useNarrow() {
  const q = "(max-width: 900px)";
  const [narrow, setNarrow] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return narrow;
}

/** Default statement: most severe findings first, then the most expensive. */
function pickStatement(plan: PlanModel, findings: Finding[]): number | undefined {
  const withPlan = plan.statements.filter((s) => s.hasPlan);
  const score = (id: number) => {
    const f = findings.filter((x) => x.statementId === id);
    return SEVERITY_ORDER.map((s) => f.filter((x) => x.severity === s).length);
  };
  return [...withPlan].sort((a, b) => {
    const sa = score(a.statementId);
    const sb = score(b.statementId);
    for (let i = 0; i < 3; i++) if (sa[i] !== sb[i]) return sb[i] - sa[i];
    return (b.elapsedTimeMs ?? b.subtreeCost) - (a.elapsedTimeMs ?? a.subtreeCost);
  })[0]?.statementId;
}

export default function App() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);
  const [stmtId, setStmtId] = useState<number | undefined>();
  const [selectedNode, setSelectedNode] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [treeOpenNarrow, setTreeOpenNarrow] = useState(false);
  const [dragging, setDragging] = useState(false);
  const narrow = useNarrow();

  const accept = useCallback((res: Awaited<ReturnType<PlanWorker["analyzeText"]>>, name: string) => {
    setBusy(null);
    if (res.type === "error") {
      setError({ message: res.message, hint: res.hint });
      return;
    }
    if (res.type !== "analyzed") return;
    if (!res.plan.statements.some((s) => s.hasPlan)) {
      setError({ message: "The document has no statements with a query plan.", hint: "Statements such as SET or DECLARE carry no plan; capture the plan of the query itself." });
      return;
    }
    setError(null);
    setLoaded({ name, plan: res.plan, result: res.result, parseMs: res.parseMs, analyzeMs: res.analyzeMs, chars: res.chars });
    setStmtId(pickStatement(res.plan, res.result.findings));
    setSelectedNode(null);
    setDrawerOpen(false);
    setTreeOpenNarrow(false);
  }, []);

  const loadFile = useCallback(
    async (file: File) => {
      setBusy(`Parsing ${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)…`);
      accept(await worker.analyzeBytes(await file.arrayBuffer()), file.name);
    },
    [accept],
  );
  const loadText = useCallback(
    async (text: string, name: string) => {
      setBusy("Parsing plan…");
      accept(await worker.analyzeText(text), name);
    },
    [accept],
  );

  // Drop a file anywhere; paste XML anywhere outside a text field.
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) {
        e.preventDefault();
        setDragging(true);
      }
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const f = e.dataTransfer?.files?.[0];
      if (f) void loadFile(f);
    };
    const paste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT")) return;
      const text = e.clipboardData?.getData("text") ?? "";
      if (text.includes("<ShowPlanXML")) {
        e.preventDefault();
        void loadText(text, "pasted-plan");
      }
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
      window.removeEventListener("paste", paste);
    };
  }, [loadFile, loadText]);

  const stmt = loaded?.plan.statements.find((s) => s.statementId === stmtId);
  const stmtFindings = useMemo(() => loaded?.result.findings.filter((f) => f.statementId === stmtId) ?? [], [loaded, stmtId]);
  const stmtSkipped = useMemo(() => loaded?.result.skipped.filter((s) => s.statementId === stmtId) ?? [], [loaded, stmtId]);
  const findingsByStmt = useMemo(() => {
    const m = new Map<number, Finding[]>();
    for (const f of loaded?.result.findings ?? []) m.set(f.statementId, [...(m.get(f.statementId) ?? []), f]);
    return m;
  }, [loaded]);
  const nodes = useMemo(() => indexNodes(stmt?.root), [stmt]);
  const selected = selectedNode !== null ? nodes.get(selectedNode) : undefined;

  const selectNode = (id: number) => {
    setSelectedNode(id);
    setDrawerOpen(true);
  };
  const selectFinding = (f: Finding) => {
    setSelectedNode(f.nodeId);
    // Wide screens: the tree scrolls to the operator and the drawer below it shows the details.
    // Narrow screens keep to header and findings; the tree opens on demand.
    setDrawerOpen(!narrow);
  };

  const showTree = !narrow || treeOpenNarrow;

  return (
    <GlossaryProvider>
      <div className="app">
        <header className="appbar">
          <button className="brand" onClick={() => { setLoaded(null); setError(null); }} aria-label="Start over">
            <img src="/favicon.svg" alt="" width={22} height={22} />
            <span>Execution Plan Analyzer</span>
          </button>
          {loaded && <span className="file-name" title={loaded.name}>{loaded.name}</span>}
          <span className="privacy" title="Parsing and analysis run in a Web Worker in this tab. The site sends no plan data anywhere; its Content-Security-Policy blocks third-party connections.">
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
            Local only
          </span>
          <div className="spacer" />
          {loaded && stmtId !== undefined && (
            <>
              <span className="timing muted" title="Parse and analysis time in the worker">
                {fmtSize(loaded.chars)} · {Math.round(loaded.parseMs + loaded.analyzeMs)} ms
              </span>
              <ExportMenu plan={loaded.plan} name={loaded.name} findings={loaded.result.findings} skipped={loaded.result.skipped} statementId={stmtId} worker={worker} />
              <button className="btn" onClick={() => { setLoaded(null); setError(null); }}>Open another</button>
            </>
          )}
        </header>

        {busy && (
          <div className="busy" role="status">
            <span className="spinner" aria-hidden="true" /> {busy}
          </div>
        )}
        {dragging && <div className="drop-overlay">Drop the plan to analyze it</div>}

        {!loaded || !stmt ? (
          <InputScreen onFile={loadFile} onText={loadText} error={error} />
        ) : (
          <main className="analyzer">
            {error && (
              <div className="error-box" role="alert">
                <strong>{error.message}</strong>
                {error.hint && <p>{error.hint}</p>}
                <button className="link-btn" onClick={() => setError(null)}>Dismiss</button>
              </div>
            )}
            <StatementHeader
              statements={loaded.plan.statements}
              stmt={stmt}
              findingsByStmt={findingsByStmt}
              onSelect={(id) => {
                setStmtId(id);
                setSelectedNode(null);
                setDrawerOpen(false);
              }}
            />
            <div className="workspace">
              <FindingsPanel findings={stmtFindings} skipped={stmtSkipped} selectedNode={selectedNode} onSelect={selectFinding} />
              {narrow && !treeOpenNarrow && (
                <button className="btn wide" onClick={() => setTreeOpenNarrow(true)}>Show plan tree ({stmt.nodeCount} operators)</button>
              )}
              {showTree && (
                <section className="right">
                  {narrow && <button className="btn wide" onClick={() => setTreeOpenNarrow(false)}>Hide plan tree</button>}
                  <PlanTree stmt={stmt} findings={stmtFindings} selectedNode={selectedNode} onSelect={selectNode} />
                  {drawerOpen && selected && !narrow && (
                    <OperatorDrawer
                      stmt={stmt}
                      node={selected}
                      findings={stmtFindings.filter((f) => f.nodeId === selected.nodeId)}
                      onClose={() => setDrawerOpen(false)}
                      onSelectNode={selectNode}
                    />
                  )}
                </section>
              )}
              {drawerOpen && selected && narrow && (
                <div className="sheet" role="dialog" aria-modal="true">
                  <OperatorDrawer
                    stmt={stmt}
                    node={selected}
                    findings={stmtFindings.filter((f) => f.nodeId === selected.nodeId)}
                    onClose={() => setDrawerOpen(false)}
                    onSelectNode={selectNode}
                  />
                </div>
              )}
            </div>
          </main>
        )}
      </div>
    </GlossaryProvider>
  );
}
