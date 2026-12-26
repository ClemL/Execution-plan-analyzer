import { findingsToMarkdown, indexNodes, nodeLabel, type AnalysisResult, type Finding, type PlanModel } from "@epa/engine";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ExportMenu, type ExportScope } from "./components/ExportMenu";
import { FindingsPanel } from "./components/FindingsPanel";
import { GlossaryProvider } from "./components/Glossary";
import { InputScreen } from "./components/InputScreen";
import { OperatorDrawer } from "./components/OperatorDrawer";
import { PlanTree } from "./components/PlanTree";
import { StatementHeader } from "./components/StatementHeader";
import { PlanWorker } from "./planWorker";
import { STANDARD, ariaShortcuts, shortcutLabel, withHotkey, type Binding } from "./lib/hotkeys";
import { SAMPLES } from "./samples";
import { useBackToClose } from "./shell/backToClose.ts";
import { DisplaySettings, Footer, HintLine, MAX_ITEMS, MoreMenu, Omnibox, SkipLink, matchesAll, useShell, type Command } from "./shell/Shell.tsx";
import { baseName, copyText, downloadText, fmtSize, SEVERITY_LABEL, SEVERITY_ORDER, stamp } from "./util";

type Action = "open" | "paste" | "save" | "copy" | "next" | "previous" | "close";

/** The page's keys, beside the palette's and the shortcut list's, which the shell binds: the standard ones (lib/hotkeys.ts). */
const KEYS: readonly Binding<Action>[] = [
  { action: "open", ...STANDARD.open },
  { action: "paste", ...STANDARD.paste },
  { action: "save", ...STANDARD.save },
  { action: "copy", ...STANDARD.copy },
  { action: "next", ...STANDARD.next },
  { action: "previous", ...STANDARD.previous },
  // The narrow layout's details sheet is a dialog, so Escape must reach it there too.
  { action: "close", ...STANDARD.close, dialog: true },
];

/** The ⋯ menu: what the bar has no room for. The ids are the palette's commands. */
const MORE = ["restart", "print", "tree", "-", "changelog", "shortcuts"] as const;

const ACCEPT = ".sqlplan,.xml,.txt,application/xml,text/xml";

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
  const [printing, setPrinting] = useState(false);
  // The finding last chosen, by its place in the statement's list, for j and k.
  const [findingIndex, setFindingIndex] = useState<number | null>(null);
  const [exportScope, setExportScope] = useState<ExportScope>("statement");
  const [includeValues, setIncludeValues] = useState(false);
  const [note, setNote] = useState("");
  const noteTimer = useRef<number | undefined>(undefined);
  const fileRef = useRef<HTMLInputElement>(null);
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
    setFindingIndex(null);
    setDrawerOpen(false);
    setTreeOpenNarrow(false);
    // A sample chosen from down the start page must not leave the plan scrolled past its header.
    window.scrollTo(0, 0);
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
  // A printed or saved PDF has nothing to click, so it shows every finding in full.
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
  const nodes = useMemo(() => indexNodes(stmt?.root), [stmt]);
  const selected = selectedNode !== null ? nodes.get(selectedNode) : undefined;

  const selectNode = (id: number) => {
    setSelectedNode(id);
    setDrawerOpen(true);
  };
  const selectStatement = (id: number) => {
    setStmtId(id);
    setSelectedNode(null);
    setFindingIndex(null);
    setDrawerOpen(false);
  };
  const selectFinding = (f: Finding) => {
    // The palette also finds findings of the plan's other statements.
    setStmtId(f.statementId);
    setFindingIndex((findingsByStmt.get(f.statementId) ?? []).indexOf(f));
    setSelectedNode(f.nodeId);
    // Wide screens: the tree scrolls to the operator and the drawer below it shows the details.
    // Narrow screens keep to header and findings; the tree opens on demand.
    setDrawerOpen(!narrow);
  };

  // The narrow layout's details sheet covers the page, so Back closes it.
  useBackToClose(narrow && drawerOpen && selected !== undefined, () => setDrawerOpen(false));

  const showTree = !narrow || treeOpenNarrow;

  const say = (text: string) => {
    setNote(text);
    window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setNote(""), 2500);
  };
  const findingsMarkdown = () => {
    if (!loaded) return "";
    const all = exportScope === "all";
    return findingsToMarkdown(loaded.plan, all ? loaded.result.findings : stmtFindings, {
      redact: !includeValues,
      skipped: all ? loaded.result.skipped : stmtSkipped,
      title: `Execution plan findings: ${baseName(loaded.name)}`,
    });
  };
  const copyFindings = () => copyText(findingsMarkdown());
  const downloadFindings = () => {
    if (loaded) downloadText(`${baseName(loaded.name)}_findings_${stamp()}.md`, findingsMarkdown(), "text/markdown");
  };
  const downloadRedacted = async (rename: boolean): Promise<string> => {
    const r = await worker.redact(rename);
    if (r.type !== "redacted") return r.type === "error" ? r.message : "";
    downloadText(`${baseName(loaded?.name ?? "plan")}_redacted_${stamp()}.sqlplan`, r.xml, "application/xml");
    return `Redacted ${r.summary.literals} literals, ${r.summary.parameterValues} parameter values${rename ? `, ${r.summary.renamedObjects} names` : ""}`;
  };
  const focusFinding = (i: number) =>
    // Focus follows, so the finding scrolls into view and Enter opens it.
    requestAnimationFrame(() => document.querySelectorAll<HTMLButtonElement>(".finding-list .finding-main")[i]?.focus());
  const stepFinding = (delta: number) => {
    if (!stmtFindings.length) return false;
    const i = findingIndex === null ? (delta > 0 ? 0 : stmtFindings.length - 1) : Math.min(Math.max(findingIndex + delta, 0), stmtFindings.length - 1);
    selectFinding(stmtFindings[i]);
    focusFinding(i);
    return true;
  };

  const restart = () => {
    setLoaded(null);
    setError(null);
  };
  const openFile = () => fileRef.current?.click();
  const pastePlan = async () => {
    const text = await navigator.clipboard.readText().catch(() => null);
    if (text === null) say("The browser did not allow reading the clipboard; press Ctrl+V on the page instead.");
    else if (text.includes("<ShowPlanXML")) await loadText(text, "pasted-plan");
    else say("The clipboard has no execution plan: copy the plan's XML, starting at <ShowPlanXML.");
  };
  const copyAndSay = async () => say((await copyFindings()) ? "Findings copied as Markdown" : "Copy failed; use Export → Download .md");

  const commands = (): Command[] => {
    const none = !loaded;
    return [
      { id: "open", group: "Plan", label: "Open a plan file…", hotkey: shortcutLabel(STANDARD.open.keys), run: openFile },
      { id: "paste", group: "Plan", label: "Analyze the plan on the clipboard", hotkey: shortcutLabel(STANDARD.paste.keys), run: () => void pastePlan() },
      { id: "restart", group: "Plan", label: "Back to the start page", disabled: none, run: restart },
      { id: "tree", group: "Plan", label: treeOpenNarrow || !narrow ? "Hide the plan tree" : "Show the plan tree", disabled: none || !narrow, run: () => setTreeOpenNarrow((v) => !v) },
      { id: "next", group: "Findings", label: "Next finding", hotkey: shortcutLabel(STANDARD.next.keys), disabled: !stmtFindings.length, run: () => stepFinding(1) },
      { id: "previous", group: "Findings", label: "Previous finding", hotkey: shortcutLabel(STANDARD.previous.keys), disabled: !stmtFindings.length, run: () => stepFinding(-1) },
      { id: "copy", group: "Export", label: "Copy the findings as Markdown", hotkey: shortcutLabel(STANDARD.copy.keys), disabled: none, run: () => void copyAndSay() },
      { id: "save", group: "Export", label: "Download the findings as Markdown", hotkey: shortcutLabel(STANDARD.save.keys), disabled: none, run: downloadFindings },
      { id: "redact", group: "Export", label: "Download the redacted plan (.sqlplan)", disabled: none, run: () => void downloadRedacted(false).then(say) },
      { id: "print", group: "Export", label: "Print or save the findings as PDF…", disabled: none, run: () => window.print() },
    ];
  };

  /** The palette finds the open plan's findings, statements and operators, then the sample plans. */
  const search = (query: string): Command[] => {
    const found: Command[] = [];
    for (const f of loaded?.result.findings ?? []) {
      if (matchesAll(`${f.title} ${f.ruleId} ${SEVERITY_LABEL[f.severity]}`, query)) {
        found.push({
          id: `finding-${found.length}`,
          group: SEVERITY_LABEL[f.severity],
          label: f.title,
          run: () => {
            selectFinding(f);
            focusFinding((findingsByStmt.get(f.statementId) ?? []).indexOf(f));
          },
        });
      }
    }
    for (const s of loaded?.plan.statements.filter((x) => x.hasPlan) ?? []) {
      if (matchesAll(`statement ${s.statementId} ${s.text}`, query)) {
        found.push({ id: `statement-${s.statementId}`, group: "Statement", label: `${s.statementId}: ${s.text.replace(/\s+/g, " ").trim().slice(0, 90)}`, run: () => selectStatement(s.statementId) });
      }
    }
    for (const n of nodes.values()) {
      const label = `#${n.nodeId} ${nodeLabel(n)}`;
      if (matchesAll(label, query)) found.push({ id: `node-${n.nodeId}`, group: "Operator", label, run: () => selectNode(n.nodeId) });
    }
    for (const s of SAMPLES) {
      if (matchesAll(`sample ${s.title} ${s.note}`, query)) found.push({ id: `sample-${s.file}`, group: "Sample", label: s.title, run: () => void s.load().then((text) => loadText(text, s.file)) });
    }
    return found.slice(0, MAX_ITEMS);
  };

  const shell = useShell<Action>({
    commands,
    search,
    placeholder: "Command, finding, operator, statement or sample…",
    keys: KEYS,
    run: (action) => {
      switch (action) {
        case "open":
          openFile();
          return true;
        case "paste":
          void pastePlan();
          return true;
        case "save":
          // The browser's Save page means nothing here, so the key is kept even with no plan open.
          if (loaded) downloadFindings();
          else say("Open a plan first: Ctrl+O, or drop one on the page.");
          return true;
        case "copy":
          if (!loaded) return false;
          void copyAndSay();
          return true;
        case "next":
        case "previous":
          return loaded ? stepFinding(action === "next" ? 1 : -1) : false;
        case "close":
          // Menus and dialogs close themselves and keep the key.
          if (!drawerOpen) return false;
          setDrawerOpen(false);
          return true;
      }
    },
  });

  return (
    <GlossaryProvider>
      <div className="app">
        <SkipLink />
        <header className="bar">
          <button className="title brand" onClick={restart} aria-label="Start over" title="Back to the start page">
            <img src="/favicon.svg" alt="" width={20} height={20} />
            <span>Plan Analyzer</span>
          </button>
          <button className="btn primary" aria-keyshortcuts={ariaShortcuts(STANDARD.open.keys)} title={withHotkey("Open a plan file from this device", STANDARD.open.keys)} onClick={openFile}>
            Open
          </button>
          <button className="btn std" aria-keyshortcuts={ariaShortcuts(STANDARD.paste.keys)} title={withHotkey("Analyze the plan on the clipboard", STANDARD.paste.keys)} onClick={() => void pastePlan()}>
            Paste
          </button>
          <Omnibox onOpen={shell.openPalette} />
          {loaded && <span className="file-name" title={loaded.name}>{loaded.name}</span>}
          <span className="privacy std" title="Parsing and analysis run in a Web Worker in this tab. The site sends no plan data anywhere; its Content-Security-Policy blocks third-party connections.">
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
            Local only
          </span>
          <div className="spacer" />
          {loaded && stmtId !== undefined && (
            <>
              <span className="timing muted std" title="Parse and analysis time in the worker">
                {fmtSize(loaded.chars)} · {Math.round(loaded.parseMs + loaded.analyzeMs)} ms
              </span>
              <ExportMenu
                scope={exportScope}
                onScope={setExportScope}
                includeValues={includeValues}
                onIncludeValues={setIncludeValues}
                onCopy={copyFindings}
                onDownload={downloadFindings}
                onRedact={downloadRedacted}
              />
            </>
          )}
          <DisplaySettings onShortcuts={shell.openShortcuts} />
          <MoreMenu commands={shell.commands} ids={MORE} />
        </header>
        <HintLine>
          {loaded ? (
            <>
              <kbd>j</kbd> <kbd>k</kbd> next and previous finding · <kbd>Ctrl+C</kbd> copy the findings · <kbd>Ctrl+S</kbd> download them · <kbd>?</kbd> every shortcut
            </>
          ) : (
            <>
              Drop a plan anywhere, or paste its XML with <kbd>Ctrl+V</kbd> · <kbd>Ctrl+K</kbd> commands and samples · <kbd>?</kbd> every shortcut
            </>
          )}
        </HintLine>

        <input
          ref={fileRef}
          type="file"
          accept={ACCEPT}
          hidden
          data-testid="open-file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void loadFile(f);
            e.target.value = "";
          }}
        />
        {shell.overlay}
        {note && (
          <div className="toast" role="status">
            {note}
          </div>
        )}
        {busy && (
          <div className="busy" role="status">
            <span className="spinner" aria-hidden="true" /> {busy}
          </div>
        )}
        {dragging && <div className="drop-overlay">Drop the plan to analyze it</div>}

        {!loaded || !stmt ? (
          <InputScreen onText={loadText} error={error} openTip={withHotkey("Choose a plan file on this device", STANDARD.open.keys)} onChoose={openFile} />
        ) : (
          <main id="main" tabIndex={-1} className="analyzer">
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
              onSelect={selectStatement}
            />
            <div className="workspace">
              <FindingsPanel findings={stmtFindings} skipped={stmtSkipped} selectedNode={selectedNode} printing={printing} onSelect={selectFinding} />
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
        <Footer onChangelog={shell.openChangelog} />
      </div>
    </GlossaryProvider>
  );
}
