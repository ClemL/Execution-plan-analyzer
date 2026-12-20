import { fmtInt, logScale, nodeLabel } from "../format";
import type { PlanNode } from "../model";
import { executionsForEstimate } from "../parser";
import type { FindingDraft, Rule, RuleContext } from "./types";

// ---------------------------------------------------------------------------
// 2. No join predicate
// ---------------------------------------------------------------------------

export const noJoinPredicate: Rule = {
  id: "no-join-predicate",
  number: 2,
  name: "No join predicate",
  severity: "high",
  requiresActual: false,
  description:
    "A join has no condition linking its two inputs, so every row on one side is paired with every row on the other (a Cartesian product). It is usually a missing ON clause or a predicate the optimizer moved elsewhere; occasionally it is intentional.",
  defaults: {},
  thresholdHelp: {},
  run(ctx) {
    return ctx.nodes
      .filter((n) => n.warnings.noJoinPredicate)
      .map((n): FindingDraft => {
        const [outer, inner] = n.children;
        const evidence: Record<string, string | number> = {
          Operator: `${nodeLabel(n)} (node ${n.nodeId})`,
          Warning: "NoJoinPredicate",
          EstimateRows: n.estimateRows,
        };
        if (outer) evidence.OuterInput = `${nodeLabel(outer)} (node ${outer.nodeId})`;
        if (inner) evidence.InnerInput = `${nodeLabel(inner)} (node ${inner.nodeId})`;
        if (n.runtime) evidence.ActualRows = n.runtime.actualRows;
        return {
          nodeId: n.nodeId,
          title: `Join without a predicate at node ${n.nodeId} (${n.physicalOp})`,
          evidence,
          why: "Every outer row is combined with every inner row, so the output grows as the product of both inputs. Rows that a filter later discards still cost CPU, memory and I/O.",
          fix: "-- Check the FROM/JOIN clauses for a missing or wrong ON condition between these inputs.\n-- If the cross join is intended (e.g. a single-row lookup), make it explicit with CROSS JOIN and keep one side to one row.",
          magnitude: 1,
        };
      });
  },
};

// ---------------------------------------------------------------------------
// 3. Row estimate skew
// ---------------------------------------------------------------------------

interface Skew {
  ratio: number;
  direction: "under" | "over";
  actual: number;
  estimated: number;
}

export function skewOf(n: PlanNode, minRows: number): Skew | undefined {
  const rt = n.runtime;
  const execs = executionsForEstimate(n);
  if (!rt || execs <= 0) return undefined;
  const estimated = n.estimateRows * execs;
  const actual = rt.actualRows;
  if (Math.max(actual, estimated) < minRows) return undefined;
  const hi = Math.max(actual, estimated);
  const lo = Math.max(Math.min(actual, estimated), 1);
  return { ratio: hi / lo, direction: actual > estimated ? "under" : "over", actual, estimated };
}

/** Pass-through operators inherit their input's estimate; reporting them adds noise. */
const PASS_THROUGH = new Set(["Compute Scalar", "Parallelism", "Segment", "Sequence Project", "Bitmap", "Assert"]);

export function rowEstimateSkews(ctx: RuleContext): { node: PlanNode; skew: Skew; inheritedBy: number }[] {
  const minRows = ctx.thresholds.minRows ?? rowEstimateSkew.defaults.minRows;
  const factor = ctx.thresholds.ratio ?? rowEstimateSkew.defaults.ratio;
  const skews = new Map<number, Skew>();
  for (const n of ctx.nodes) {
    const s = skewOf(n, minRows);
    if (s && s.ratio >= factor) skews.set(n.nodeId, s);
  }
  const out: { node: PlanNode; skew: Skew; inheritedBy: number }[] = [];
  for (const n of ctx.nodes) {
    const s = skews.get(n.nodeId);
    if (!s || PASS_THROUGH.has(n.physicalOp)) continue;
    // Report where the misestimate originates: no skewed child in the same direction,
    // or the skew grows by another `factor` over the worst such child.
    const childRatios = n.children
      .map((c) => skews.get(c.nodeId) ?? descendSkew(c, skews))
      .filter((cs): cs is Skew => !!cs && cs.direction === s.direction)
      .map((cs) => cs.ratio);
    const worstChild = childRatios.length ? Math.max(...childRatios) : 0;
    if (worstChild && s.ratio / worstChild < factor) continue;
    let inheritedBy = 0;
    for (let p = ctx.parent(n); p; p = ctx.parent(p)) {
      const ps = skews.get(p.nodeId);
      if (ps && ps.direction === s.direction) inheritedBy++;
      else if (!PASS_THROUGH.has(p.physicalOp)) break;
    }
    out.push({ node: n, skew: s, inheritedBy });
  }
  return out;
}

/** Skew of the first non-pass-through descendant along single-child chains. */
function descendSkew(n: PlanNode, skews: Map<number, Skew>): Skew | undefined {
  let cur: PlanNode | undefined = n;
  while (cur && PASS_THROUGH.has(cur.physicalOp) && cur.children.length === 1) {
    cur = cur.children[0];
    const s = skews.get(cur.nodeId);
    if (s) return s;
  }
  return undefined;
}

export const rowEstimateSkew: Rule = {
  id: "row-estimate-skew",
  number: 3,
  name: "Row estimate skew",
  severity: "high",
  requiresActual: true,
  description:
    "The optimizer's row estimate for an operator was off by an order of magnitude from what actually flowed through it. Every downstream choice (join type, memory grant, parallelism, index use) is made from these estimates, so a large miss is the most common root cause of a slow plan.",
  defaults: { ratio: 10, minRows: 1000 },
  thresholdHelp: {
    ratio: "Minimum actual/estimated (or estimated/actual) ratio",
    minRows: "Ignore operators where both actual and estimated rows are below this",
  },
  run(ctx) {
    return rowEstimateSkews(ctx).map(({ node: n, skew, inheritedBy }): FindingDraft => {
      const under = skew.direction === "under";
      const evidence: Record<string, string | number> = {
        Operator: `${nodeLabel(n)} (node ${n.nodeId})`,
        EstimateRows: n.estimateRows,
        ActualExecutions: n.runtime!.executions,
        ...(executionsForEstimate(n) !== n.runtime!.executions ? { ExecutionsForEstimate: `${executionsForEstimate(n)} (parallel: estimate covers all threads)` } : {}),
        EstimatedTotal: Math.round(skew.estimated),
        ActualRows: skew.actual,
        Ratio: `${Math.round(skew.ratio).toLocaleString("en-US")}x ${under ? "under" : "over"}-estimated`,
      };
      if (n.estimateRowsWithoutRowGoal !== undefined) evidence.EstimateRowsWithoutRowGoal = n.estimateRowsWithoutRowGoal;
      if (inheritedBy > 0) evidence.InheritedBy = `${inheritedBy} operator(s) above`;
      const pred = n.predicates.find((p) => p.kind === "Seek" || p.kind === "Predicate");
      if (pred) evidence[pred.kind] = pred.text;
      // A row goal (TOP, EXISTS, IN, FAST n) lowers the estimate on purpose: the optimizer expects to stop early.
      // When the estimate without the row goal matches reality, the problem is the row goal, not statistics.
      const factor = ctx.thresholds.ratio ?? rowEstimateSkew.defaults.ratio;
      const noGoal = n.estimateRowsWithoutRowGoal !== undefined ? n.estimateRowsWithoutRowGoal * Math.max(executionsForEstimate(n), 1) : undefined;
      if (under && noGoal !== undefined && noGoal * factor >= skew.actual) {
        return {
          nodeId: n.nodeId,
          title: `Row goal misfire: ${nodeLabel(n)} was expected to stop after ${fmtInt(skew.estimated)} rows and read ${fmtInt(skew.actual)}`,
          evidence,
          why: `A TOP, EXISTS, IN or FAST n gave the optimizer a row goal, so it costed this operator as if it would stop after ${fmtInt(skew.estimated)} rows (${fmtInt(noGoal)} without the goal). The rows it needed were rarer than assumed, so it read ${fmtInt(skew.actual)} rows through a plan chosen for a few.`,
          fix: [
            "-- Test the plan without the row goal (SQL Server 2016 SP1+):",
            "OPTION (USE HINT ('DISABLE_OPTIMIZER_ROWGOAL'));",
            "-- Durable fixes: an index that returns rows in the ORDER BY order already filtered,",
            "-- or fix the selectivity estimate of the filter that makes matches rarer than assumed (often on the inner side of the join).",
          ].join("\n"),
          magnitude: logScale(skew.ratio, 10, 10_000),
        };
      }
      return {
        nodeId: n.nodeId,
        title: `Row estimate ${under ? "too low" : "too high"} by ${Math.round(skew.ratio).toLocaleString("en-US")}x at ${nodeLabel(n)}`,
        evidence,
        why: under
          ? `The optimizer planned for ${fmtInt(skew.estimated)} rows and got ${fmtInt(skew.actual)}, so joins, memory grants and parallelism above this operator were sized for far less work. Typical symptoms are nested loops over large inputs, spills and key lookups at volume.`
          : `The optimizer planned for ${fmtInt(skew.estimated)} rows and got ${fmtInt(skew.actual)}, so it reserved memory and chose operators for far more work than needed. Overestimates waste memory grants and can block concurrent queries.`,
        fix: [
          n.object?.table
            ? `-- Refresh statistics on the table behind this operator:\nUPDATE STATISTICS ${n.object.schema ?? "[dbo]"}.${n.object.table} WITH FULLSCAN;`
            : "-- Refresh statistics on the tables feeding this operator (UPDATE STATISTICS ... WITH FULLSCAN).",
          "-- If statistics are current, look for: local variables or parameter sniffing, functions or conversions on columns,",
          "-- correlated predicates (multi-column statistics or a filtered statistic help), table variables or multi-statement TVFs.",
        ].join("\n"),
        magnitude: logScale(skew.ratio, 10, 10_000),
      };
    });
  },
};

// ---------------------------------------------------------------------------
// 9. Nested loops over large input
// ---------------------------------------------------------------------------

export const nestedLoopsLargeInput: Rule = {
  id: "nested-loops-large-input",
  number: 9,
  name: "Nested loops over large input",
  severity: "medium",
  requiresActual: false,
  description:
    "Nested Loops runs its inner (lower) input once for every row of its outer (upper) input. It is the fastest join for a few outer rows, and one of the slowest when the outer input is large, because the inner seek or scan repeats thousands of times.",
  defaults: { innerExecutions: 10_000, outerRatio: 10, minOuterRows: 1000 },
  thresholdHelp: {
    innerExecutions: "Flag when the inner side runs more than this many times",
    outerRatio: "Flag when the outer input is this many times above its estimate",
    minOuterRows: "Ignore outer inputs smaller than this for the ratio test",
  },
  run(ctx) {
    const t = { ...nestedLoopsLargeInput.defaults, ...ctx.thresholds };
    const out: FindingDraft[] = [];
    for (const n of ctx.nodes) {
      if (n.physicalOp !== "Nested Loops" || n.children.length < 2) continue;
      const [outer, inner] = n.children;
      // Key and RID lookups have their own rule (7); don't report the same loop twice.
      if (inner.lookup || firstNonPassThrough(inner)?.lookup) continue;
      const innerExecs = inner.runtime ? inner.runtime.executions : inner.estimateExecutions;
      const outerActual = outer.runtime?.actualRows;
      const outerEst = outer.estimateRows * Math.max(executionsForEstimate(outer), 1);
      const outerRatio = outerActual !== undefined ? outerActual / Math.max(outerEst, 1) : 0;
      const manyExecs = innerExecs > t.innerExecutions;
      const outerSkew = outerActual !== undefined && outerActual >= t.minOuterRows && outerRatio >= t.outerRatio;
      if (!manyExecs && !outerSkew) continue;
      const evidence: Record<string, string | number> = {
        Operator: `Nested Loops (${n.logicalOp}) (node ${n.nodeId})`,
        OuterInput: `${nodeLabel(outer)} (node ${outer.nodeId})`,
        InnerInput: `${nodeLabel(inner)} (node ${inner.nodeId})`,
        [inner.runtime ? "InnerActualExecutions" : "InnerEstimatedExecutions"]: Math.round(innerExecs),
        OuterEstimateRows: Math.round(outerEst),
      };
      if (outerActual !== undefined) evidence.OuterActualRows = outerActual;
      out.push({
        nodeId: n.nodeId,
        title: `Nested loops runs its inner side ${fmtInt(innerExecs)} times`,
        evidence,
        why: `The inner input (${nodeLabel(inner)}) is executed once per outer row${outerSkew ? `, and the outer input returned ${fmtInt(outerActual)} rows against an estimate of ${fmtInt(outerEst)}` : ""}. Repeated seeks multiply logical reads and CPU; a hash or merge join reads each input once.`,
        fix: [
          "-- Fix the outer row estimate first (statistics, parameter sniffing); the optimizer picks hash joins for large inputs on its own.",
          "-- Make the inner side cheaper: a covering index on the inner table's join columns.",
          "-- As a test only, compare with: OPTION (HASH JOIN) and check reads and elapsed time.",
        ].join("\n"),
        magnitude: Math.max(logScale(innerExecs, t.innerExecutions, 10_000_000), outerSkew ? logScale(outerRatio, t.outerRatio, 10_000) : 0),
      });
    }
    return out;
  },
};

function firstNonPassThrough(n: PlanNode): PlanNode | undefined {
  let cur: PlanNode | undefined = n;
  while (cur && (cur.physicalOp === "Compute Scalar" || cur.physicalOp === "Parallelism") && cur.children.length === 1) cur = cur.children[0];
  return cur;
}

// ---------------------------------------------------------------------------
// 15. Parallel thread skew
// ---------------------------------------------------------------------------

export const parallelThreadSkew: Rule = {
  id: "parallel-thread-skew",
  number: 15,
  name: "Parallel thread skew",
  severity: "low",
  requiresActual: true,
  description:
    "A parallel operator splits rows across worker threads. When one thread receives most of the rows, the others finish early and wait, so the query runs nearly serially while still paying the overhead of parallelism.",
  defaults: { maxShare: 0.5, minRows: 10_000 },
  thresholdHelp: {
    maxShare: "Flag when one thread carries more than this share of rows (0-1)",
    minRows: "Ignore operators with fewer rows than this",
  },
  run(ctx) {
    const t = { ...parallelThreadSkew.defaults, ...ctx.thresholds };
    const skewed = new Map<number, { share: number; thread: number; rows: number; threads: number }>();
    for (const n of ctx.nodes) {
      if (!n.parallel || !n.runtime) continue;
      const workers = n.runtime.threads.filter((th) => th.thread > 0);
      if (workers.length < 2) continue;
      const total = workers.reduce((s, th) => s + th.actualRows, 0);
      if (total < t.minRows) continue;
      const top = workers.reduce((a, b) => (b.actualRows > a.actualRows ? b : a));
      const share = top.actualRows / total;
      if (share > t.maxShare && share > 1.5 / workers.length) skewed.set(n.nodeId, { share, thread: top.thread, rows: total, threads: workers.length });
    }
    const out: FindingDraft[] = [];
    for (const [id, s] of skewed) {
      const n = ctx.node(id)!;
      // Report the lowest skewed operator; skew flows up the tree from there.
      if (n.children.some((c) => skewed.has(c.nodeId))) continue;
      out.push({
        nodeId: id,
        title: `Thread ${s.thread} carries ${Math.round(s.share * 100)}% of rows at ${nodeLabel(n)}`,
        evidence: {
          Operator: `${nodeLabel(n)} (node ${id})`,
          Threads: s.threads,
          TotalRows: s.rows,
          BusiestThread: s.thread,
          BusiestThreadShare: `${Math.round(s.share * 100)}%`,
          ...(n.predicates.find((p) => p.kind === "PartitionColumns") ? { PartitionColumns: n.predicates.find((p) => p.kind === "PartitionColumns")!.text } : {}),
        },
        why: `With ${s.threads} threads an even split gives each about ${Math.round(100 / s.threads)}% of rows; here one thread does most of the work while the others wait. Elapsed time approaches that of a serial plan.`,
        fix: "-- Common causes: a skewed partitioning column (many rows with one value), a small table driving a parallel scan, or a parallel nested loops with uneven outer rows.\n-- Check the distribution of the partitioning/join column; consider a different join order, OPTION (MAXDOP 1) for comparison, or pre-aggregating the hot value.",
        magnitude: s.share,
      });
    }
    return out;
  },
};

