import { columnLabel, fmtInt, fmtMs, nodeLabel, tableName, unbracket } from "../format";
import type { ColumnRef, PlanNode, StatsInfo } from "../model";
import type { FindingDraft, Rule } from "./types";

// ---------------------------------------------------------------------------
// 11. Scalar UDF
// ---------------------------------------------------------------------------

export const scalarUdf: Rule = {
  id: "scalar-udf",
  number: 11,
  name: "Scalar UDF",
  severity: "medium",
  requiresActual: false,
  description:
    "A T-SQL scalar user-defined function runs once per row, in its own context, and its cost is hidden from the plan (it shows near zero). Before SQL Server 2019 inlining, any such function also forces the whole query to run serially.",
  defaults: {},
  thresholdHelp: {},
  run(ctx) {
    const out: FindingDraft[] = [];
    const reason = ctx.stmt.nonParallelPlanReason ?? "";
    const udfReason = /UserDefinedFunction|UDF/i.test(reason);
    let reasonUsed = false;
    for (const n of ctx.nodes) {
      if (n.udfs.length === 0) continue;
      const evidence: Record<string, string | number> = {
        Operator: `${nodeLabel(n)} (node ${n.nodeId})`,
        UserDefinedFunction: n.udfs.join(", "),
      };
      if (udfReason && !reasonUsed) {
        evidence.NonParallelPlanReason = reason;
        reasonUsed = true;
      }
      if (ctx.stmt.udfCpuTimeMs !== undefined) evidence.UdfCpuTime = ctx.stmt.udfCpuTimeMs;
      if (ctx.stmt.udfElapsedTimeMs !== undefined) evidence.UdfElapsedTime = ctx.stmt.udfElapsedTimeMs;
      const rows = n.runtime?.actualRows ?? n.estimateRows * n.estimateExecutions;
      evidence[n.runtime ? "ActualRows" : "EstimateRows"] = Math.round(rows);
      out.push({
        nodeId: n.nodeId,
        title: `Scalar UDF ${n.udfs.map(shortFn).join(", ")} runs per row in ${n.physicalOp}`,
        evidence,
        why: `The function is invoked once for each of about ${fmtInt(rows)} rows and its cost is not shown in the plan's estimates${udfReason ? "; it also prevents a parallel plan" : ""}. ${ctx.stmt.udfElapsedTimeMs !== undefined && ctx.stmt.elapsedTimeMs ? `UDF time was ${fmtMs(ctx.stmt.udfElapsedTimeMs)} of ${fmtMs(ctx.stmt.elapsedTimeMs)} elapsed.` : "Row-by-row execution scales linearly with the row count."}`,
        fix: [
          "-- SQL Server 2019+ (compat 150+) inlines eligible scalar UDFs automatically; check:",
          `SELECT is_inlineable FROM sys.sql_modules WHERE object_id = OBJECT_ID('${unbracketFn(n.udfs[0])}');`,
          "-- Otherwise rewrite the function as an inline table-valued function and use CROSS APPLY,",
          "-- or move its logic into the query (a join or CASE expression).",
        ].join("\n"),
        magnitude: udfReason ? 0.8 : 0.5,
      });
    }
    if (udfReason && !reasonUsed && ctx.stmt.root) {
      out.push({
        nodeId: ctx.stmt.root.nodeId,
        title: "A scalar UDF forces a serial plan",
        evidence: { NonParallelPlanReason: reason, DegreeOfParallelism: ctx.stmt.dop ?? "n/a" },
        why: "The optimizer could not consider a parallel plan because of a T-SQL scalar function. The function is also executed once per row.",
        fix: "-- Find the function in the statement text; make it inlineable (SQL Server 2019+) or rewrite it as an inline table-valued function.",
        magnitude: 0.6,
      });
    }
    return out;
  },
};

const shortFn = (f: string) => f.split(".").slice(-2).map(unbracket).join(".");
const unbracketFn = (f: string) => f.split(".").map(unbracket).join(".");

// ---------------------------------------------------------------------------
// 12. Missing or stale statistics
// ---------------------------------------------------------------------------

export const missingOrStaleStatistics: Rule = {
  id: "missing-or-stale-statistics",
  number: 12,
  name: "Missing or stale statistics",
  severity: "medium",
  requiresActual: false,
  description:
    "Statistics are histograms of column values that the optimizer uses to estimate row counts. Missing statistics force a guess; statistics built from a small sample or before many changes to the table describe data that no longer exists.",
  defaults: { modificationRatio: 0.2, minModifications: 1000, absoluteModifications: 1_000_000, minSamplingPercent: 1 },
  thresholdHelp: {
    modificationRatio: "Flag when modifications since the last update exceed this fraction of table rows",
    minModifications: "Ignore fewer modifications than this",
    absoluteModifications: "Flag this many modifications when the table size is unknown",
    minSamplingPercent: "Flag statistics sampled below this percent",
  },
  run(ctx) {
    const t = { ...missingOrStaleStatistics.defaults, ...ctx.thresholds };
    interface Issue {
      noStats: ColumnRef[];
      stale: { s: StatsInfo; reason: string }[];
    }
    const byTable = new Map<string, Issue & { ref: { schema?: string; table?: string } }>();
    const get = (ref: { schema?: string; table?: string }) => {
      const key = tableName(ref).toLowerCase() || "?";
      let v = byTable.get(key);
      if (!v) byTable.set(key, (v = { ref, noStats: [], stale: [] }));
      return v;
    };
    const noStats = [...ctx.stmt.warnings.columnsWithNoStatistics, ...ctx.nodes.flatMap((n) => n.warnings.columnsWithNoStatistics)];
    for (const c of noStats) {
      const issue = get(c);
      if (!issue.noStats.some((x) => x.column === c.column)) issue.noStats.push(c);
    }
    for (const s of ctx.stmt.statsUsage) {
      const card = cardinalityOf(ctx.nodes, s);
      const mods = s.modificationCount ?? 0;
      const reasons: string[] = [];
      if (mods >= t.minModifications) {
        if (card !== undefined && card > 0 && mods / card >= t.modificationRatio) {
          reasons.push(`${fmtInt(mods)} modifications since last update (${Math.round((mods / card) * 100)}% of ${fmtInt(card)} rows)`);
        } else if (card === undefined && mods >= t.absoluteModifications) {
          reasons.push(`${fmtInt(mods)} modifications since last update`);
        }
      }
      if (s.samplingPercent !== undefined && s.samplingPercent < t.minSamplingPercent) {
        reasons.push(`sampled ${s.samplingPercent}%`);
      }
      if (reasons.length) get(s).stale.push({ s, reason: reasons.join(", ") });
    }
    const out: FindingDraft[] = [];
    for (const issue of byTable.values()) {
      if (!issue.noStats.length && !issue.stale.length) continue;
      const host = ctx.nodes.find((n) => n.object && tableName(n.object).toLowerCase() === tableName(issue.ref).toLowerCase()) ?? ctx.stmt.root;
      if (!host) continue;
      const tbl = tableName(issue.ref) || "a table";
      const evidence: Record<string, string | number> = { Table: tbl };
      if (issue.noStats.length) evidence.ColumnsWithNoStatistics = issue.noStats.map(columnLabel).join(", ");
      for (const { s, reason } of issue.stale) {
        evidence[`${unbracket(s.statistics) || "stats"}`] = `${reason}${s.lastUpdate ? `; LastUpdate ${s.lastUpdate}` : ""}`;
      }
      const parts: string[] = [];
      if (issue.noStats.length) parts.push(`no statistics on ${issue.noStats.map((c) => unbracket(c.column)).join(", ")}`);
      if (issue.stale.length) parts.push(`${issue.stale.length} stale or low-sample statistic${issue.stale.length > 1 ? "s" : ""}`);
      const schemaTable = `${issue.ref.schema ?? "[dbo]"}.${issue.ref.table ?? "[Table]"}`;
      out.push({
        nodeId: host.nodeId,
        title: `Statistics problem on ${tbl}: ${parts.join("; ")}`,
        evidence,
        why: "Row estimates for this table come from statistics that are missing, out of date or built from a small sample. Wrong estimates lead to the wrong join types, memory grants and index choices.",
        fix: [
          issue.noStats.length
            ? `-- Auto-create statistics appears to be off, or the column is in a read-only database. Create them explicitly:\nCREATE STATISTICS ${`[st_${unbracket(issue.ref.table)}_${unbracket(issue.noStats[0].column)}]`} ON ${schemaTable} (${issue.noStats.map((c) => `[${unbracket(c.column)}]`).join(", ")});`
            : "",
          issue.stale.length ? `UPDATE STATISTICS ${schemaTable} WITH FULLSCAN;  -- or a larger SAMPLE n PERCENT on very large tables` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        magnitude: issue.noStats.length ? 0.7 : 0.4,
      });
    }
    return out;
  },
};

function cardinalityOf(nodes: PlanNode[], s: StatsInfo): number | undefined {
  const name = tableName(s).toLowerCase();
  const n = nodes.find((x) => x.tableCardinality !== undefined && x.object && tableName(x.object).toLowerCase() === name);
  return n?.tableCardinality;
}

// ---------------------------------------------------------------------------
// 13. Optimizer timeout
// ---------------------------------------------------------------------------

export const optimizerTimeout: Rule = {
  id: "optimizer-timeout",
  number: 13,
  name: "Optimizer timeout",
  severity: "low",
  requiresActual: false,
  description:
    "The optimizer stopped searching for better plans because it hit its time budget and returned the best plan found so far. For complex queries (many joins, views on views) the chosen plan may be far from the best available one.",
  defaults: {},
  thresholdHelp: {},
  run(ctx) {
    if (ctx.stmt.earlyAbortReason !== "TimeOut" || !ctx.stmt.root) return [];
    return [
      {
        nodeId: ctx.stmt.root.nodeId,
        title: "Optimizer timed out and returned a good-enough plan",
        evidence: {
          StatementOptmEarlyAbortReason: ctx.stmt.earlyAbortReason,
          StatementOptmLevel: ctx.stmt.optmLevel ?? "n/a",
          Operators: ctx.stmt.nodeCount,
          ...(ctx.stmt.compileTimeMs !== undefined ? { CompileTime: ctx.stmt.compileTimeMs } : {}),
        },
        why: "Optimization ended on its time budget, not because it found the best plan, so small changes to the query or statistics can flip it to a very different plan. The risk grows with the number of joins and nested views.",
        fix: "-- Reduce what the optimizer must search: break the query into steps with #temp tables, remove unneeded joins and nested views,\n-- and replace long IN lists with a joined table.",
        magnitude: Math.min(1, ctx.stmt.nodeCount / 200),
      },
    ];
  },
};
