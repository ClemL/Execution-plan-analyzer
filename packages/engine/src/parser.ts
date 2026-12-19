import type {
  ColumnRef,
  ImplicitConvert,
  MissingIndexGroup,
  NodeWarnings,
  ObjectRef,
  Parameter,
  PlanModel,
  PlanNode,
  PredicateText,
  RuntimeTotals,
  Statement,
  StatementWarnings,
  StatsInfo,
  ThreadCounters,
  WaitStat,
} from "./model";
import { child, childEls, descendants, isEl, num, parseXml, walk, type XmlElement } from "./xml";

const STATEMENT_ELEMENTS = new Set(["StmtSimple", "StmtCond", "StmtCursor", "StmtReceive", "StmtUseDb"]);
const STOP_AT_RELOP = new Set(["RelOp"]);
const PREDICATE_KINDS = new Set([
  "Predicate",
  "ProbeResidual",
  "Residual",
  "PassThru",
  "StartupExpression",
]);

/** Parse ShowPlanXML text into the typed model. Returns the XML tree as well, for redaction. */
export function parsePlan(xmlText: string): { plan: PlanModel; tree: XmlElement } {
  const tree = parseXml(xmlText);
  return { plan: buildModel(tree), tree };
}

export function buildModel(tree: XmlElement): PlanModel {
  const statements: Statement[] = [];
  const batches = descendants(tree, "Batch");
  batches.forEach((batch, batchIndex) => {
    walk(batch, (el) => {
      if (STATEMENT_ELEMENTS.has(el.local) && el.attrs.StatementId !== undefined) {
        statements.push(parseStatement(el, batchIndex));
      }
      return true;
    });
  });
  return {
    version: tree.attrs.Version,
    build: tree.attrs.Build,
    isActual: statements.some((s) => s.isActual),
    statements,
  };
}

// ---------------------------------------------------------------------------
// Statement
// ---------------------------------------------------------------------------

/** First QueryPlan under a statement element, without entering nested statements. */
function findQueryPlan(stmt: XmlElement): XmlElement | undefined {
  let found: XmlElement | undefined;
  for (const c of stmt.children) {
    if (!isEl(c) || found) continue;
    walk(c, (e) => {
      if (found) return false;
      if (STATEMENT_ELEMENTS.has(e.local)) return false;
      if (e.local === "QueryPlan") {
        found = e;
        return false;
      }
      return true;
    });
  }
  return found;
}

function parseStatement(el: XmlElement, batchIndex: number): Statement {
  const a = el.attrs;
  const qp = findQueryPlan(el);
  const stmt: Statement = {
    statementId: num(a.StatementId) ?? 0,
    batchIndex,
    statementType: a.StatementType ?? el.local,
    text: a.StatementText ?? "",
    subtreeCost: num(a.StatementSubTreeCost) ?? 0,
    estRows: num(a.StatementEstRows),
    optmLevel: a.StatementOptmLevel,
    earlyAbortReason: a.StatementOptmEarlyAbortReason,
    ceModelVersion: num(a.CardinalityEstimationModelVersion),
    queryHash: a.QueryHash,
    queryPlanHash: a.QueryPlanHash,
    queryVariantId: num(a.QueryVariantID) ?? pspVariantFromText(a.StatementText),
    parameterSensitivePredicates: descendants(el, "ParameterSensitivePredicate", STATEMENT_ELEMENTS).map((p) => {
      const pred = child(p, "Predicate");
      return {
        predicate: pred ? scalarText(pred) : "",
        lowBoundary: num(p.attrs.LowBoundary),
        highBoundary: num(p.attrs.HighBoundary),
      };
    }),
    hasPlan: !!qp,
    isActual: false,
    waits: [],
    parameters: [],
    statsUsage: [],
    missingIndexGroups: [],
    warnings: { planAffectingConverts: [], columnsWithNoStatistics: [], names: [] },
    attributes: { ...a },
    nodeCount: 0,
  };
  if (!qp) return stmt;

  const q = qp.attrs;
  stmt.dop = num(q.DegreeOfParallelism);
  stmt.nonParallelPlanReason = q.NonParallelPlanReason;
  stmt.compileTimeMs = num(q.CompileTime);
  stmt.compileCpuMs = num(q.CompileCPU);
  stmt.compileMemoryKb = num(q.CompileMemory);

  const mg = child(qp, "MemoryGrantInfo");
  if (mg) {
    const m = mg.attrs;
    stmt.memoryGrant = {
      serialRequiredKb: num(m.SerialRequiredMemory),
      serialDesiredKb: num(m.SerialDesiredMemory),
      requiredKb: num(m.RequiredMemory),
      desiredKb: num(m.DesiredMemory),
      requestedKb: num(m.RequestedMemory),
      grantedKb: num(m.GrantedMemory),
      maxUsedKb: num(m.MaxUsedMemory),
      grantWaitTime: num(m.GrantWaitTime),
      maxQueryMemoryKb: num(m.MaxQueryMemory),
      feedbackAdjusted: m.IsMemoryGrantFeedbackAdjusted,
    };
  }

  const qts = child(qp, "QueryTimeStats");
  if (qts) {
    stmt.cpuTimeMs = num(qts.attrs.CpuTime);
    stmt.elapsedTimeMs = num(qts.attrs.ElapsedTime);
    stmt.udfCpuTimeMs = num(qts.attrs.UdfCpuTime);
    stmt.udfElapsedTimeMs = num(qts.attrs.UdfElapsedTime);
  }

  stmt.waits = childEls(child(qp, "WaitStats") ?? qp, "Wait")
    .map(
      (w): WaitStat => ({
        waitType: w.attrs.WaitType ?? "?",
        waitTimeMs: num(w.attrs.WaitTimeMs) ?? 0,
        waitCount: num(w.attrs.WaitCount) ?? 0,
      }),
    )
    .sort((x, y) => y.waitTimeMs - x.waitTimeMs);

  stmt.parameters = childEls(child(qp, "ParameterList") ?? qp, "ColumnReference").map(
    (p): Parameter => ({
      name: p.attrs.Column ?? "?",
      dataType: p.attrs.ParameterDataType,
      compiledValue: p.attrs.ParameterCompiledValue,
      runtimeValue: p.attrs.ParameterRuntimeValue,
    }),
  );

  stmt.statsUsage = childEls(child(qp, "OptimizerStatsUsage") ?? qp, "StatisticsInfo").map(
    (s): StatsInfo => ({
      database: s.attrs.Database,
      schema: s.attrs.Schema,
      table: s.attrs.Table,
      statistics: s.attrs.Statistics,
      modificationCount: num(s.attrs.ModificationCount),
      samplingPercent: num(s.attrs.SamplingPercent),
      lastUpdate: s.attrs.LastUpdate,
    }),
  );

  stmt.missingIndexGroups = childEls(child(qp, "MissingIndexes") ?? qp, "MissingIndexGroup").map(
    (g): MissingIndexGroup => ({
      impact: num(g.attrs.Impact) ?? 0,
      indexes: childEls(g, "MissingIndex").map((mi) => {
        const cols = (usage: string) =>
          childEls(mi, "ColumnGroup")
            .filter((cg) => cg.attrs.Usage === usage)
            .flatMap((cg) => childEls(cg, "Column").map((c) => c.attrs.Name ?? "?"));
        return {
          database: mi.attrs.Database,
          schema: mi.attrs.Schema,
          table: mi.attrs.Table,
          equality: cols("EQUALITY"),
          inequality: cols("INEQUALITY"),
          include: cols("INCLUDE"),
        };
      }),
    }),
  );

  stmt.warnings = parseStatementWarnings(child(qp, "Warnings"));

  const rootRelOp = child(qp, "RelOp");
  if (rootRelOp) {
    const ctx: BuildCtx = { count: 0 };
    stmt.root = parseRelOp(rootRelOp, undefined, 0, ctx);
    stmt.nodeCount = ctx.count;
  }
  stmt.isActual = !!qts || (stmt.root ? hasRuntime(stmt.root) : false);
  if (!stmt.subtreeCost && stmt.root) stmt.subtreeCost = stmt.root.subtreeCost;
  if (stmt.root) computeShares(stmt);
  return stmt;
}

/** "option (PLAN PER VALUE(... QueryVariantID = 2 ...))" appears in the text of PSP variant statements. */
function pspVariantFromText(text: string | undefined): number | undefined {
  const m = text ? /PLAN PER VALUE\([^)]*QueryVariantID\s*=\s*(\d+)/i.exec(text) : null;
  return m ? Number(m[1]) : undefined;
}

function hasRuntime(n: PlanNode): boolean {
  if (n.runtime) return true;
  return n.children.some(hasRuntime);
}

function parseStatementWarnings(w: XmlElement | undefined): StatementWarnings {
  const out: StatementWarnings = { planAffectingConverts: [], columnsWithNoStatistics: [], names: [] };
  if (!w) return out;
  for (const [k, v] of Object.entries(w.attrs)) if (v === "true" || v === "1") out.names.push(k);
  for (const c of childEls(w)) {
    out.names.push(c.local);
    if (c.local === "PlanAffectingConvert") {
      out.planAffectingConverts.push({
        convertIssue: c.attrs.ConvertIssue ?? "",
        expression: c.attrs.Expression ?? "",
      });
    } else if (c.local === "ColumnsWithNoStatistics") {
      out.columnsWithNoStatistics.push(...childEls(c, "ColumnReference").map(colRef));
    } else if (c.local === "MemoryGrantWarning") {
      out.memoryGrantWarning = {
        kind: c.attrs.GrantWarningKind ?? "",
        requestedKb: num(c.attrs.RequestedMemory),
        grantedKb: num(c.attrs.GrantedMemory),
        maxUsedKb: num(c.attrs.MaxUsedMemory),
      };
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Operators
// ---------------------------------------------------------------------------

interface BuildCtx {
  count: number;
}

export function colRef(el: XmlElement): ColumnRef {
  return {
    database: el.attrs.Database,
    schema: el.attrs.Schema,
    table: el.attrs.Table,
    alias: el.attrs.Alias,
    column: el.attrs.Column ?? "?",
  };
}

function objRef(el: XmlElement): ObjectRef {
  return {
    database: el.attrs.Database,
    schema: el.attrs.Schema,
    table: el.attrs.Table,
    index: el.attrs.Index,
    alias: el.attrs.Alias,
    indexKind: el.attrs.IndexKind,
    storage: el.attrs.Storage,
  };
}

const SCAN_TYPE: Record<string, string> = {
  EQ: "=",
  GT: ">",
  GE: ">=",
  LT: "<",
  LE: "<=",
  IS: "IS",
  ISNOT: "IS NOT",
  IS_NOT: "IS NOT",
  IS_NULL: "IS NULL",
  IS_NOT_NULL: "IS NOT NULL",
};

const colName = (c: ColumnRef): string =>
  [c.table ?? c.alias, c.column].filter(Boolean).join(".");

/** Render SeekPredicateNew / SeekPredicate / SeekPredicatePart as readable text. */
function renderSeek(seekEl: XmlElement): { text: string; columns: ColumnRef[] } {
  const parts: string[] = [];
  const columns: ColumnRef[] = [];
  walk(seekEl, (e) => {
    if (e.local === "Prefix" || e.local === "StartRange" || e.local === "EndRange") {
      const op = SCAN_TYPE[e.attrs.ScanType ?? ""] ?? e.attrs.ScanType ?? "?";
      const cols = descendants(child(e, "RangeColumns") ?? e, "ColumnReference").map(colRef);
      const exprs = childEls(child(e, "RangeExpressions") ?? e, "ScalarOperator").map(
        (s) => s.attrs.ScalarString ?? "?",
      );
      columns.push(...cols);
      cols.forEach((c, i) => {
        const rhs = exprs[i] ?? "";
        parts.push(`${colName(c)} ${op}${rhs ? " " + rhs : ""}`);
      });
      return false;
    }
    return true;
  });
  return { text: parts.join(" AND "), columns };
}

function scalarText(el: XmlElement): string {
  const so = el.local === "ScalarOperator" ? el : child(el, "ScalarOperator");
  if (so?.attrs.ScalarString) return so.attrs.ScalarString;
  const refs = descendants(el, "ColumnReference").map(colRef).map(colName);
  return refs.join(", ");
}

function parseNodeWarnings(w: XmlElement | undefined): NodeWarnings {
  const out: NodeWarnings = { noJoinPredicate: false, spills: [], columnsWithNoStatistics: [], names: [] };
  if (!w) return out;
  for (const [k, v] of Object.entries(w.attrs)) {
    if (v === "true" || v === "1") {
      out.names.push(k);
      if (k === "NoJoinPredicate") out.noJoinPredicate = true;
    }
  }
  for (const c of childEls(w)) {
    out.names.push(c.local);
    if (
      c.local === "SpillToTempDb" ||
      c.local === "SortSpillDetails" ||
      c.local === "HashSpillDetails" ||
      c.local === "ExchangeSpillDetails"
    ) {
      out.spills.push({ kind: c.local, attrs: { ...c.attrs } });
    } else if (c.local === "ColumnsWithNoStatistics") {
      out.columnsWithNoStatistics.push(...childEls(c, "ColumnReference").map(colRef));
    } else if (c.local === "NoJoinPredicate") {
      out.noJoinPredicate = true;
    }
  }
  return out;
}

function parseRuntime(rt: XmlElement | undefined): RuntimeTotals | undefined {
  if (!rt) return undefined;
  const byThread = new Map<number, ThreadCounters>();
  for (const c of childEls(rt, "RunTimeCountersPerThread")) {
    const a = c.attrs;
    const thread = num(a.Thread) ?? 0;
    const cur = byThread.get(thread);
    const next: ThreadCounters = {
      thread,
      actualRows: num(a.ActualRows) ?? 0,
      actualRowsRead: num(a.ActualRowsRead),
      actualExecutions: num(a.ActualExecutions) ?? 0,
      actualEndOfScans: num(a.ActualEndOfScans),
      actualElapsedMs: num(a.ActualElapsedms),
      actualCpuMs: num(a.ActualCPUms),
      actualLogicalReads: num(a.ActualLogicalReads),
      actualPhysicalReads: num(a.ActualPhysicalReads),
      actualReadAheads: num(a.ActualReadAheads),
      actualScans: num(a.ActualScans),
      executionMode: a.ActualExecutionMode,
      batches: num(a.Batches),
    };
    if (!cur) {
      byThread.set(thread, next);
      continue;
    }
    // Several entries for one thread (columnstore bricks): sum counters, max elapsed.
    const add = (x?: number, y?: number) => (x === undefined && y === undefined ? undefined : (x ?? 0) + (y ?? 0));
    byThread.set(thread, {
      ...cur,
      actualRows: cur.actualRows + next.actualRows,
      actualRowsRead: add(cur.actualRowsRead, next.actualRowsRead),
      actualExecutions: Math.max(cur.actualExecutions, next.actualExecutions),
      actualElapsedMs: Math.max(cur.actualElapsedMs ?? 0, next.actualElapsedMs ?? 0),
      actualCpuMs: add(cur.actualCpuMs, next.actualCpuMs),
      actualLogicalReads: add(cur.actualLogicalReads, next.actualLogicalReads),
      actualPhysicalReads: add(cur.actualPhysicalReads, next.actualPhysicalReads),
      actualReadAheads: add(cur.actualReadAheads, next.actualReadAheads),
      actualScans: add(cur.actualScans, next.actualScans),
    });
  }
  const threads = [...byThread.values()].sort((x, y) => x.thread - y.thread);
  if (threads.length === 0) return undefined;
  const sum = (f: (t: ThreadCounters) => number | undefined) => {
    let any = false;
    let s = 0;
    for (const t of threads) {
      const v = f(t);
      if (v !== undefined) {
        any = true;
        s += v;
      }
    }
    return any ? s : undefined;
  };
  const elapsed = threads.map((t) => t.actualElapsedMs).filter((v): v is number => v !== undefined);
  return {
    threads,
    actualRows: sum((t) => t.actualRows) ?? 0,
    actualRowsRead: sum((t) => t.actualRowsRead),
    executions: sum((t) => t.actualExecutions) ?? 0,
    elapsedMs: elapsed.length ? Math.max(...elapsed) : undefined,
    cpuMs: sum((t) => t.actualCpuMs),
    logicalReads: sum((t) => t.actualLogicalReads),
    physicalReads: sum((t) => t.actualPhysicalReads),
    executionMode: threads.find((t) => t.executionMode)?.executionMode,
  };
}

const RELOP_META = new Set([
  "OutputList",
  "Warnings",
  "MemoryFractions",
  "RunTimeInformation",
  "RunTimePartitionSummary",
  "InternalInfo",
]);

function parseRelOp(el: XmlElement, parentNodeId: number | undefined, depth: number, ctx: BuildCtx): PlanNode {
  ctx.count++;
  const a = el.attrs;
  const opEl = childEls(el).find((c) => !RELOP_META.has(c.local));
  const nodeId = num(a.NodeId) ?? -ctx.count;

  const node: PlanNode = {
    nodeId,
    parentNodeId,
    depth,
    physicalOp: a.PhysicalOp ?? opEl?.local ?? "?",
    logicalOp: a.LogicalOp ?? "",
    opElement: opEl?.local,
    estimateRows: num(a.EstimateRows) ?? 0,
    estimateRowsWithoutRowGoal: num(a.EstimateRowsWithoutRowGoal),
    estimatedRowsRead: num(a.EstimatedRowsRead),
    estimateExecutions: 1 + (num(a.EstimateRebinds) ?? 0) + (num(a.EstimateRewinds) ?? 0),
    subtreeCost: num(a.EstimatedTotalSubtreeCost) ?? 0,
    ownCost: 0,
    costShare: 0,
    parallel: a.Parallel === "1" || a.Parallel === "true",
    estimatedExecutionMode: a.EstimatedExecutionMode,
    tableCardinality: num(a.TableCardinality),
    lookup: a.PhysicalOp === "Key Lookup" || a.PhysicalOp === "RID Lookup",
    predicates: [],
    predicateColumns: [],
    seekColumns: [],
    output: childEls(child(el, "OutputList") ?? el, "ColumnReference").map(colRef),
    warnings: parseNodeWarnings(child(el, "Warnings")),
    implicitConverts: [],
    udfs: [],
    runtime: parseRuntime(child(el, "RunTimeInformation")),
    attributes: { ...a },
    opAttributes: opEl ? { ...opEl.attrs } : {},
    children: [],
  };
  if (!opEl) return node;

  if (opEl.attrs.Lookup === "1" || opEl.attrs.Lookup === "true") node.lookup = true;
  const obj = child(opEl, "Object");
  if (obj) node.object = objRef(obj);

  // Predicates, seeks, converts and UDFs, without entering child operators.
  const predicates: PredicateText[] = [];
  const visitExpr = (root: XmlElement, kind: string) => {
    walk(root, (e, parent) => {
      if (e.local === "RelOp") return false;
      if (e.local === "Convert" && (e.attrs.Implicit === "1" || e.attrs.Implicit === "true")) {
        const inner = child(e, "ScalarOperator");
        const ident = inner ? child(inner, "Identifier") : undefined;
        const cref = ident ? child(ident, "ColumnReference") : undefined;
        if (cref && cref.attrs.Table) {
          const len = e.attrs.Length ? `(${e.attrs.Length === "-1" ? "max" : e.attrs.Length})` : "";
          const prec = e.attrs.Precision && !len ? `(${e.attrs.Precision},${e.attrs.Scale ?? 0})` : "";
          const ic: ImplicitConvert = {
            column: colRef(cref),
            toType: `${e.attrs.DataType ?? "?"}${len}${prec}`,
            expression: parent?.local === "ScalarOperator" ? parent.attrs.ScalarString : undefined,
            inPredicate: kind,
          };
          node.implicitConverts.push(ic);
        }
      }
      if (e.local === "UserDefinedFunction" && e.attrs.FunctionName) {
        if (!node.udfs.includes(e.attrs.FunctionName)) node.udfs.push(e.attrs.FunctionName);
      }
      return true;
    });
  };

  walk(opEl, (e) => {
    if (e === opEl) return true;
    if (e.local === "RelOp") return false;
    if (e.local === "SeekPredicates" || e.local === "SeekPredicateNew" || e.local === "SeekPredicate") {
      const r = renderSeek(e);
      if (r.text) predicates.push({ kind: "Seek", text: r.text });
      node.seekColumns.push(...r.columns);
      visitExpr(e, "Seek");
      return false;
    }
    if (PREDICATE_KINDS.has(e.local)) {
      predicates.push({ kind: e.local, text: scalarText(e) });
      if (e.local === "Predicate") node.predicateColumns.push(...descendants(e, "ColumnReference", STOP_AT_RELOP).map(colRef));
      visitExpr(e, e.local);
      return false;
    }
    if (e.local === "HashKeysBuild" || e.local === "HashKeysProbe" || e.local === "OuterReferences" ||
        e.local === "InnerSideJoinColumns" || e.local === "OuterSideJoinColumns" || e.local === "GroupBy" ||
        e.local === "PartitionColumns") {
      const cols = childEls(e, "ColumnReference").map(colRef).map(colName);
      if (cols.length) predicates.push({ kind: e.local, text: cols.join(", ") });
      return false;
    }
    if (e.local === "DefinedValues" || e.local === "ScalarOperator") {
      visitExpr(e, "DefinedValues");
      return false;
    }
    return true;
  });
  node.predicates = predicates;

  for (const r of descendants(opEl, "RelOp", STOP_AT_RELOP)) {
    node.children.push(parseRelOp(r, nodeId, depth + 1, ctx));
  }
  return node;
}

// ---------------------------------------------------------------------------
// Cost and elapsed shares
// ---------------------------------------------------------------------------

/** Elapsed time of a subtree: row-mode operators report it cumulatively, batch-mode ones report their own. */
function cumulativeElapsed(n: PlanNode, memo: Map<PlanNode, number>): number {
  const hit = memo.get(n);
  if (hit !== undefined) return hit;
  const rt = n.runtime;
  const childSum = n.children.reduce((s, c) => s + cumulativeElapsed(c, memo), 0);
  let v: number;
  if (!rt || rt.elapsedMs === undefined) v = childSum;
  else if ((rt.executionMode ?? "Row") === "Batch") v = rt.elapsedMs + childSum;
  else v = Math.max(rt.elapsedMs, childSum);
  memo.set(n, v);
  return v;
}

function computeShares(stmt: Statement): void {
  const root = stmt.root!;
  const total = stmt.subtreeCost || root.subtreeCost || 1;
  const memo = new Map<PlanNode, number>();
  const stmtElapsed = stmt.elapsedTimeMs ?? (stmt.isActual ? cumulativeElapsed(root, memo) : undefined);

  const visit = (n: PlanNode) => {
    const childCost = n.children.reduce((s, c) => s + c.subtreeCost, 0);
    n.ownCost = Math.max(0, n.subtreeCost - childCost);
    n.costShare = Math.min(1, n.ownCost / total);
    if (n.runtime?.elapsedMs !== undefined) {
      if ((n.runtime.executionMode ?? "Row") === "Batch") {
        n.ownElapsedMs = n.runtime.elapsedMs;
      } else {
        const childCum = n.children.reduce((s, c) => s + cumulativeElapsed(c, memo), 0);
        n.ownElapsedMs = Math.max(0, n.runtime.elapsedMs - childCum);
      }
      if (stmtElapsed && stmtElapsed > 0) n.elapsedShare = Math.min(1, n.ownElapsedMs / stmtElapsed);
    }
    n.children.forEach(visit);
  };
  visit(root);
}

// ---------------------------------------------------------------------------
// Navigation helpers used by rules and the UI
// ---------------------------------------------------------------------------

/**
 * Executions to multiply EstimateRows by when comparing with actual rows.
 * EstimateRows is per execution; on a parallel operator that each thread ran once,
 * the estimate already covers all threads, so the thread count must not multiply it.
 */
export function executionsForEstimate(n: PlanNode): number {
  const rt = n.runtime;
  if (!rt) return n.estimateExecutions;
  if (n.parallel && rt.threads.every((t) => t.actualExecutions <= 1)) return rt.executions > 0 ? 1 : 0;
  return rt.executions;
}

export function flattenNodes(root: PlanNode | undefined): PlanNode[] {
  const out: PlanNode[] = [];
  const visit = (n: PlanNode) => {
    out.push(n);
    n.children.forEach(visit);
  };
  if (root) visit(root);
  return out;
}

export function indexNodes(root: PlanNode | undefined): Map<number, PlanNode> {
  const m = new Map<number, PlanNode>();
  for (const n of flattenNodes(root)) m.set(n.nodeId, n);
  return m;
}

