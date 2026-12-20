import { fmtInt, fmtKb, logScale, nodeLabel } from "../format";
import { executionsForEstimate } from "../parser";
import type { FindingDraft, Rule } from "./types";
import { rowEstimateSkew, rowEstimateSkews } from "./joinsAndEstimates";

// ---------------------------------------------------------------------------
// 4. Spill to tempdb
// ---------------------------------------------------------------------------

export const spillToTempdb: Rule = {
  id: "spill-to-tempdb",
  number: 4,
  name: "Spill to tempdb",
  severity: "high",
  requiresActual: true,
  description:
    "A sort, hash or exchange operator ran out of the memory granted to the query and wrote intermediate rows to tempdb, then read them back. Disk I/O replaces in-memory work, often making the operator many times slower.",
  defaults: {},
  thresholdHelp: {},
  run(ctx) {
    const out: FindingDraft[] = [];
    for (const n of ctx.nodes) {
      if (n.warnings.spills.length === 0) continue;
      const evidence: Record<string, string | number> = { Operator: `${nodeLabel(n)} (node ${n.nodeId})` };
      let writes = 0;
      let level = 0;
      for (const s of n.warnings.spills) {
        for (const [k, v] of Object.entries(s.attrs)) evidence[`${s.kind}.${k}`] = isFinite(Number(v)) ? Number(v) : v;
        writes += Number(s.attrs.WritesToTempDb ?? 0);
        level = Math.max(level, Number(s.attrs.SpillLevel ?? 0));
      }
      if (n.runtime) evidence.ActualRows = n.runtime.actualRows;
      evidence.EstimateRows = n.estimateRows;
      const underEstimated = n.runtime && n.runtime.actualRows > n.estimateRows * Math.max(executionsForEstimate(n), 1) * 2;
      const kind = n.warnings.spills.some((s) => s.kind === "HashSpillDetails") || /Hash/.test(n.physicalOp)
        ? "Hash"
        : n.warnings.spills.some((s) => s.kind === "ExchangeSpillDetails") || n.physicalOp === "Parallelism"
          ? "Exchange"
          : "Sort";
      out.push({
        nodeId: n.nodeId,
        title: `${n.physicalOp} spills to tempdb${level ? ` (level ${level})` : ""}${writes ? `, ${fmtInt(writes)} pages written` : ""}`,
        evidence,
        why: `The ${kind.toLowerCase()} did not fit in its memory grant and round-tripped rows through tempdb. ${underEstimated ? `It received ${fmtInt(n.runtime!.actualRows)} rows against an estimate of ${fmtInt(n.estimateRows)}, so the grant was sized too small.` : "Higher spill levels mean the data was written and re-read more than once."}`,
        fix: [
          "-- 1. Fix the row estimate feeding this operator (see any row-estimate findings below it); the grant is sized from estimates.",
          kind === "Sort"
            ? "-- 2. Remove the sort: an index whose key order matches the ORDER BY / GROUP BY / merge join columns avoids it entirely."
            : kind === "Exchange"
              ? "-- 2. Exchange spills come from order-preserving parallelism deadlock avoidance; try removing ORDER BY on the parallel branch or test OPTION (MAXDOP 1)."
              : "-- 2. Reduce the build input: filter earlier, select fewer columns, or join on a smaller input first.",
          "-- 3. Stopgap only: OPTION (MIN_GRANT_PERCENT = 10) or rely on memory grant feedback (compatibility level 140+).",
        ].join("\n"),
        magnitude: Math.max(logScale(writes || 1, 100, 1_000_000), Math.min(1, level / 4)),
      });
    }
    return out;
  },
};

// ---------------------------------------------------------------------------
// 5. Memory grant misfit
// ---------------------------------------------------------------------------

export const memoryGrantMisfit: Rule = {
  id: "memory-grant-misfit",
  number: 5,
  name: "Memory grant misfit",
  severity: "medium",
  requiresActual: true,
  description:
    "Before it runs, a query reserves memory for its sorts and hashes based on estimated rows. An oversized grant wastes server memory and can make other queries wait in line (RESOURCE_SEMAPHORE); an undersized one causes spills.",
  defaults: { minGrantMb: 100, maxUsedPct: 10 },
  thresholdHelp: {
    minGrantMb: "Only judge usage on grants larger than this (MB)",
    maxUsedPct: "Flag when max used memory is below this percent of the grant",
  },
  run(ctx) {
    const t = { ...memoryGrantMisfit.defaults, ...ctx.thresholds };
    const mg = ctx.stmt.memoryGrant;
    const w = ctx.stmt.warnings.memoryGrantWarning;
    const root = ctx.stmt.root;
    if (!root || (!mg && !w)) return [];
    const granted = mg?.grantedKb ?? w?.grantedKb;
    const used = mg?.maxUsedKb ?? w?.maxUsedKb;
    const wait = mg?.grantWaitTime ?? 0;
    const reasons: string[] = [];
    const evidence: Record<string, string | number> = {};
    if (w) {
      reasons.push(`MemoryGrantWarning: ${w.kind}`);
      evidence.GrantWarningKind = w.kind;
    }
    const usedPct = granted && used !== undefined ? (used / granted) * 100 : undefined;
    const oversized = granted !== undefined && used !== undefined && granted > t.minGrantMb * 1024 && usedPct! < t.maxUsedPct;
    if (oversized) reasons.push(`used ${usedPct!.toFixed(1)}% of a ${fmtKb(granted)} grant`);
    if (wait > 0) reasons.push(`GrantWaitTime = ${wait}`);
    if (reasons.length === 0) return [];
    if (granted !== undefined) evidence.GrantedMemory = `${fmtInt(granted)} KB (${fmtKb(granted)})`;
    if (used !== undefined) evidence.MaxUsedMemory = `${fmtInt(used)} KB (${fmtKb(used)})`;
    if (mg?.requestedKb !== undefined) evidence.RequestedMemory = mg.requestedKb;
    if (mg?.desiredKb !== undefined) evidence.DesiredMemory = mg.desiredKb;
    if (mg?.grantWaitTime !== undefined) evidence.GrantWaitTime = mg.grantWaitTime;
    if (mg?.feedbackAdjusted) evidence.IsMemoryGrantFeedbackAdjusted = mg.feedbackAdjusted;
    const excessive = oversized || /excessive/i.test(w?.kind ?? "");
    return [
      {
        nodeId: root.nodeId,
        title: excessive && granted !== undefined && used !== undefined
          ? `Memory grant of ${fmtKb(granted)} with ${fmtKb(used)} used`
          : `Memory grant problem: ${reasons.join("; ")}`,
        evidence,
        why: excessive
          ? "The query reserved far more memory than it used, because the optimizer expected more rows (or wider rows) than arrived. Under concurrency, oversized grants make other queries wait on RESOURCE_SEMAPHORE."
          : "The query either waited for memory before it could start or was granted less than it needed. Waiting adds directly to elapsed time; too little memory leads to spills.",
        fix: [
          "-- Fix the over-estimate that drives the grant (statistics, parameter sniffing, wide varchar(max)/nvarchar(4000) columns in sorts).",
          "-- Memory grant feedback (compatibility level 140+ batch mode, 150+ row mode) adjusts repeated executions automatically.",
          "-- Per-query cap as a stopgap: OPTION (MAX_GRANT_PERCENT = 5)",
        ].join("\n"),
        magnitude: Math.max(
          granted && used !== undefined ? logScale((granted - used) / 1024, 100, 10_000) : 0,
          wait > 0 ? logScale(wait, 1, 60) : 0,
        ),
      },
    ];
  },
};

// ---------------------------------------------------------------------------
// 6. Parameter sniffing
// ---------------------------------------------------------------------------

export const parameterSniffing: Rule = {
  id: "parameter-sniffing",
  number: 6,
  name: "Parameter sniffing",
  severity: "medium",
  requiresActual: true,
  description:
    "SQL Server compiles a plan for the parameter values of the first call and reuses it for later calls. When later values select very different numbers of rows, the reused plan can be badly wrong for them.",
  defaults: {},
  thresholdHelp: {},
  run(ctx) {
    const differing = ctx.stmt.parameters.filter(
      (p) => p.compiledValue !== undefined && p.runtimeValue !== undefined && p.compiledValue !== p.runtimeValue,
    );
    if (differing.length === 0) return [];
    const skews = rowEstimateSkews({ ...ctx, thresholds: { ...rowEstimateSkew.defaults } });
    if (skews.length === 0) return [];
    const worst = skews.reduce((a, b) => (b.skew.ratio > a.skew.ratio ? b : a));
    const evidence: Record<string, string | number> = {};
    for (const p of differing) {
      evidence[`${p.name}.ParameterCompiledValue`] = p.compiledValue!;
      evidence[`${p.name}.ParameterRuntimeValue`] = p.runtimeValue!;
    }
    const psp = ctx.stmt.queryVariantId !== undefined;
    if (psp) {
      evidence.QueryVariantID = ctx.stmt.queryVariantId!;
      for (const p of ctx.stmt.parameterSensitivePredicates) {
        evidence.ParameterSensitivePredicate = `${p.predicate} (boundaries ${p.lowBoundary ?? "?"} / ${p.highBoundary ?? "?"} rows)`;
      }
    }
    evidence.WorstEstimate = `${nodeLabel(worst.node)} (node ${worst.node.nodeId}): ${fmtInt(worst.skew.estimated)} estimated vs ${fmtInt(worst.skew.actual)} actual`;
    const names = differing.map((p) => p.name).join(", ");
    return [
      {
        nodeId: worst.node.nodeId,
        title: `Plan compiled for different values of ${names} than it ran with`,
        evidence,
        why: `The cached plan was optimized for ${differing.map((p) => `${p.name} = ${p.compiledValue}`).join(", ")}, but this execution used ${differing.map((p) => `${p.runtimeValue}`).join(", ")}, and the row estimates are off by ${Math.round(worst.skew.ratio).toLocaleString("en-US")}x. A plan that suits one value can be very slow for another.`,
        fix: [
          ...(psp
            ? [
                `-- This is Parameter Sensitive Plan variant ${ctx.stmt.queryVariantId}: SQL Server 2022 already splits plans by the predicate's row count,`,
                "-- but values in the same bucket still differ enough to misestimate. The options below still apply; PSP is not a fix here.",
              ]
            : []),
          "-- Options, from narrowest to broadest:",
          "--   OPTION (RECOMPILE)                          -- fresh plan each call; costs compile CPU on frequent calls",
          `--   OPTION (OPTIMIZE FOR (${differing[0].name} = <typical value>))  -- one plan tuned for the common case`,
          `--   OPTION (OPTIMIZE FOR (${differing[0].name} UNKNOWN))           -- plan from average density, not a sniffed value`,
          "--   Split the procedure: route outlier values to a separate procedure with its own plan.",
          "--   SQL Server 2022 / compat 160: Parameter Sensitive Plan optimization may already create variants.",
        ].join("\n"),
        magnitude: logScale(worst.skew.ratio, 10, 10_000),
      },
    ];
  },
};
