import { fmtInt, logScale, nodeLabel, objectLabel, tableName, unbracket } from "../format";
import type { ColumnRef, MissingIndex, PlanNode } from "../model";
import { executionsForEstimate, flattenNodes } from "../parser";
import type { FindingDraft, Rule } from "./types";

const sameTable = (a: { table?: string; schema?: string }, b: { table?: string; schema?: string }) =>
  !!a.table && !!b.table && unbracket(a.table).toLowerCase() === unbracket(b.table).toLowerCase() &&
  (!a.schema || !b.schema || unbracket(a.schema).toLowerCase() === unbracket(b.schema).toLowerCase());

const uniqueCols = (cols: ColumnRef[]): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of cols) {
    const name = unbracket(c.column);
    if (!c.table || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out;
};

const ident = (s: string) => `[${unbracket(s)}]`;
const ixName = (table: string, keys: string[]) =>
  `IX_${unbracket(table)}_${keys.map(unbracket).join("_")}`.replace(/[^A-Za-z0-9_]/g, "").slice(0, 120);

// ---------------------------------------------------------------------------
// 7. Key lookup at volume
// ---------------------------------------------------------------------------

export const keyLookupAtVolume: Rule = {
  id: "key-lookup-at-volume",
  number: 7,
  name: "Key lookup at volume",
  severity: "medium",
  requiresActual: false,
  description:
    "A Key Lookup (or RID Lookup on a heap) fetches columns the nonclustered index did not have, one row at a time, by seeking into the clustered index. A few lookups are cheap; thousands of them cost a random read each and often dominate the query.",
  defaults: { executions: 1000 },
  thresholdHelp: { executions: "Flag lookups executed more than this many times" },
  run(ctx) {
    const t = { ...keyLookupAtVolume.defaults, ...ctx.thresholds };
    const out: FindingDraft[] = [];
    for (const n of ctx.nodes) {
      if (!n.lookup) continue;
      const execs = n.runtime ? n.runtime.executions : n.estimateExecutions;
      if (execs <= t.executions) continue;
      const lookupTable = n.object ?? {};
      const fetched = uniqueCols(n.output.filter((c) => sameTable(c, lookupTable)));
      const residual = uniqueCols(n.predicateColumns.filter((c) => sameTable(c, lookupTable)));
      const include = [...new Set([...fetched, ...residual])];
      const seek = pairedSeek(n, ctx.parent);
      const keys = seek ? uniqueCols(seek.seekColumns) : [];
      const tbl = tableName(lookupTable) || "the table";
      const evidence: Record<string, string | number> = {
        Operator: `${nodeLabel(n)} (node ${n.nodeId})`,
        [n.runtime ? "ActualExecutions" : "EstimatedExecutions"]: Math.round(execs),
        OutputList: fetched.join(", ") || "(none)",
      };
      if (residual.length) evidence.LookupPredicateColumns = residual.join(", ");
      if (n.runtime?.logicalReads !== undefined) evidence.ActualLogicalReads = n.runtime.logicalReads;
      if (seek) evidence.SeekIndex = `${objectLabel(seek.object)} (node ${seek.nodeId})`;
      const indexToExtend = seek?.object?.index ? unbracket(seek.object.index) : undefined;
      const keyList = keys.length ? keys.map(ident).join(", ") : "<existing key columns>";
      const fix = include.length
        ? [
            indexToExtend
              ? `-- Cover the lookup by adding the fetched columns to ${indexToExtend} (keep its existing key columns and filter):`
              : "-- Cover the lookup with an index that includes the fetched columns:",
            `CREATE NONCLUSTERED INDEX ${ident(indexToExtend ?? ixName(tbl.split(".").pop()!, keys.length ? keys : ["Covering"]))}`,
            `    ON ${seek?.object?.schema ?? lookupTable.schema ?? "[dbo]"}.${ident(lookupTable.table ?? "Table")} (${keyList})`,
            `    INCLUDE (${include.map(ident).join(", ")})`,
            indexToExtend ? "    WITH (DROP_EXISTING = ON, ONLINE = ON);" : "    WITH (ONLINE = ON);",
            "-- Or remove the columns from the SELECT list if the caller does not need them.",
          ].join("\n")
        : "-- The lookup returns no columns beyond the key; check whether a residual predicate on the clustered index forces it.";
      out.push({
        nodeId: n.nodeId,
        title: `${n.physicalOp} runs ${fmtInt(execs)} times on ${tbl}`,
        evidence,
        why: `Each row from the seek costs another clustered-index seek to fetch ${include.length ? include.join(", ") : "the remaining columns"}, ${fmtInt(execs)} times in all. Random single-row reads at this volume often cost more than the rest of the query.`,
        fix,
        magnitude: logScale(execs, t.executions, 1_000_000),
      });
    }
    return out;
  },
};

/** The index seek or scan on the same table that feeds a lookup through its Nested Loops. */
function pairedSeek(lookup: PlanNode, parent: (n: PlanNode) => PlanNode | undefined): PlanNode | undefined {
  let p = parent(lookup);
  while (p && p.physicalOp !== "Nested Loops") p = parent(p);
  if (!p || p.children.length < 2) return undefined;
  const outer = flattenNodes(p.children[0]);
  return outer.find((x) => !x.lookup && x.object && sameTable(x.object, lookup.object ?? {}));
}

// ---------------------------------------------------------------------------
// 8. Scan with residual predicate
// ---------------------------------------------------------------------------

export const scanResidualPredicate: Rule = {
  id: "scan-residual-predicate",
  number: 8,
  name: "Scan with residual predicate",
  severity: "medium",
  requiresActual: false,
  description:
    "A scan reads every row of a table or index and then tests each one against a predicate. When the predicate keeps only a small fraction, most of the reading is wasted; an index that matches the predicate would let SQL Server seek straight to the rows it needs.",
  defaults: { ratio: 100, minRowsRead: 10_000 },
  thresholdHelp: {
    ratio: "Flag when rows read exceed rows returned by this factor",
    minRowsRead: "Ignore scans that read fewer rows than this",
  },
  run(ctx) {
    const t = { ...scanResidualPredicate.defaults, ...ctx.thresholds };
    const out: FindingDraft[] = [];
    for (const n of ctx.nodes) {
      if (!/Scan$/.test(n.physicalOp) || n.physicalOp === "Constant Scan" || n.physicalOp === "Remote Scan") continue;
      const pred = n.predicates.find((p) => p.kind === "Predicate");
      if (!pred) continue;
      const actual = !!n.runtime;
      const read =
        n.runtime?.actualRowsRead ??
        (n.estimatedRowsRead !== undefined ? n.estimatedRowsRead * executionsForEstimate(n) : undefined) ??
        (n.tableCardinality !== undefined ? n.tableCardinality * executionsForEstimate(n) : undefined);
      if (read === undefined) continue;
      const returned = n.runtime ? n.runtime.actualRows : n.estimateRows * n.estimateExecutions;
      const ratio = read / Math.max(returned, 1);
      if (read < t.minRowsRead || ratio < t.ratio) continue;
      const cols = uniqueCols(n.predicateColumns.filter((c) => sameTable(c, n.object ?? {})));
      const hasFunction = /CONVERT_IMPLICIT|CONVERT\(|CAST\(|isnull\(|upper\(|lower\(|datepart\(|substring\(|ltrim\(|rtrim\(|like/i.test(pred.text);
      const evidence: Record<string, string | number> = {
        Operator: `${nodeLabel(n)} (node ${n.nodeId})`,
        Predicate: pred.text,
        [n.runtime?.actualRowsRead !== undefined ? "ActualRowsRead" : n.estimatedRowsRead !== undefined ? "EstimatedRowsRead" : "TableCardinality"]: Math.round(read),
        [actual ? "ActualRows" : "EstimateRows"]: Math.round(returned),
        RowsReadPerRowReturned: Math.round(ratio),
      };
      if (n.runtime?.logicalReads !== undefined) evidence.ActualLogicalReads = n.runtime.logicalReads;
      const tbl = n.object?.table ?? "[Table]";
      const output = uniqueCols(n.output.filter((c) => sameTable(c, n.object ?? {}))).filter((c) => !cols.includes(c));
      const columnstore = /columnstore/i.test(n.physicalOp) || /columnstore/i.test(n.object?.storage ?? "");
      if (columnstore) {
        out.push({
          nodeId: n.nodeId,
          severity: "low",
          title: `Columnstore scan reads ${fmtInt(read)} rows to return ${fmtInt(returned)} on ${tableName(n.object) || "a table"}`,
          evidence,
          why: `Segment elimination skipped less data than it could: the scan still read ${fmtInt(ratio)} rows per row returned. Columnstore scans are cheap per row, so this matters mainly on large tables or frequent queries.`,
          fix: [
            "-- Improve segment elimination rather than adding a rowstore index:",
            `--   * keep rows ordered by the filter column (${cols.join(", ") || "the predicate column"}): rebuild as an ordered columnstore (SQL Server 2022+ / Azure SQL)`,
            "--     or load data in that order; check min/max overlap in sys.column_store_segments,",
            "--   * partition by the filter column, or add a nonclustered rowstore index only for highly selective lookups.",
          ].join("\n"),
          magnitude: logScale(ratio, t.ratio, 1_000_000) * 0.5,
        });
        continue;
      }
      out.push({
        nodeId: n.nodeId,
        title: `${n.physicalOp} reads ${fmtInt(read)} rows to return ${fmtInt(returned)} on ${tableName(n.object) || "a table"}`,
        evidence,
        why: `The scan touches ${fmtInt(ratio)} rows for every row it keeps, so its cost tracks the table size rather than the result size. ${hasFunction ? "The predicate applies a function or conversion to a column, which also prevents a seek." : "An index keyed on the predicate columns would turn this into a seek."}`,
        fix: cols.length
          ? [
              hasFunction ? "-- First make the predicate SARGable: no functions or conversions on the column side." : "-- Index the predicate columns (equality columns first, then range columns):",
              `CREATE NONCLUSTERED INDEX ${ident(ixName(tbl, cols))}`,
              `    ON ${n.object?.schema ?? "[dbo]"}.${ident(tbl)} (${cols.map(ident).join(", ")})${output.length ? `\n    INCLUDE (${output.map(ident).join(", ")})` : ""};`,
            ].join("\n")
          : "-- Make the predicate SARGable and add an index keyed on the filtered columns.",
        magnitude: logScale(ratio, t.ratio, 1_000_000),
      });
    }
    return out;
  },
};

// ---------------------------------------------------------------------------
// 10. Eager index spool
// ---------------------------------------------------------------------------

export const eagerIndexSpool: Rule = {
  id: "eager-index-spool",
  number: 10,
  name: "Eager index spool",
  severity: "medium",
  requiresActual: false,
  description:
    "The optimizer wanted an index that does not exist, so it builds a temporary one in tempdb at run time (an Eager Index Spool) and throws it away afterwards. The build reads the whole input every execution and runs single-threaded.",
  defaults: {},
  thresholdHelp: {},
  run(ctx) {
    const out: FindingDraft[] = [];
    for (const n of ctx.nodes) {
      if (n.physicalOp !== "Index Spool" || !/Eager/i.test(n.logicalOp)) continue;
      const source = flattenNodes(n).find((x) => x !== n && x.object?.table);
      const keys = uniqueCols(n.seekColumns);
      const include = uniqueCols(n.output).filter((c) => !keys.includes(c));
      const tbl = source?.object?.table ?? "[Table]";
      const evidence: Record<string, string | number> = {
        Operator: `Index Spool (Eager Spool) (node ${n.nodeId})`,
        SpoolSeek: n.predicates.find((p) => p.kind === "Seek")?.text ?? "(none)",
        EstimateRows: n.estimateRows,
      };
      if (source) evidence.SourceTable = `${tableName(source.object)} via ${source.physicalOp} (node ${source.nodeId})`;
      if (n.runtime) {
        evidence.ActualRebindsOrExecutions = n.runtime.executions;
        if (n.runtime.elapsedMs !== undefined) evidence.ActualElapsedms = n.runtime.elapsedMs;
      }
      out.push({
        nodeId: n.nodeId,
        title: `Eager index spool builds a temporary index on ${tableName(source?.object) || "an input"}`,
        evidence,
        why: "SQL Server copies the input into a temporary index in tempdb because no suitable permanent index exists. The build runs serially and repeats on every execution, and a permanent index removes it.",
        fix: keys.length
          ? [
              "-- Create the index the spool is standing in for:",
              `CREATE NONCLUSTERED INDEX ${ident(ixName(tbl, keys))}`,
              `    ON ${source?.object?.schema ?? "[dbo]"}.${ident(tbl)} (${keys.map(ident).join(", ")})${include.length ? `\n    INCLUDE (${include.map(ident).join(", ")})` : ""};`,
            ].join("\n")
          : "-- Create an index on the source table keyed on the spool's seek columns, including its output columns.",
        magnitude: Math.max(n.costShare, 0.5),
      });
    }
    return out;
  },
};

// ---------------------------------------------------------------------------
// 14. Missing index request
// ---------------------------------------------------------------------------

interface MergedRequest extends MissingIndex {
  impact: number;
  merged: number;
}

/** Merge requests on the same table whose key columns are equal or one is a prefix of the other. */
export function mergeMissingIndexes(groups: { impact: number; indexes: MissingIndex[] }[]): MergedRequest[] {
  const reqs: MergedRequest[] = groups.flatMap((g) => g.indexes.map((ix) => ({ ...ix, impact: g.impact, merged: 1 })));
  const keyOf = (r: MissingIndex) => [...r.equality, ...r.inequality].map((c) => unbracket(c).toLowerCase());
  const out: MergedRequest[] = [];
  for (const r of reqs.sort((a, b) => keyOf(b).length - keyOf(a).length)) {
    const k = keyOf(r);
    const host = out.find((o) => {
      if (!sameTable(o, r)) return false;
      const ok = keyOf(o);
      return k.every((c, i) => ok[i] === c);
    });
    if (host) {
      host.include = [...new Set([...host.include, ...r.include, ...[...r.equality, ...r.inequality].filter((c) => !keyOf(host).includes(unbracket(c).toLowerCase()))])];
      host.impact = Math.max(host.impact, r.impact);
      host.merged++;
    } else out.push({ ...r, include: [...r.include] });
  }
  return out.sort((a, b) => b.impact - a.impact);
}

export const missingIndexRequest: Rule = {
  id: "missing-index-request",
  number: 14,
  name: "Missing index request",
  severity: "low",
  requiresActual: false,
  description:
    "While compiling, the optimizer noted an index that would have lowered its estimated cost. These hints ignore existing indexes, column order beyond equality vs. inequality, and write overhead, so treat them as a starting point, never apply them as-is.",
  defaults: { minImpact: 10 },
  thresholdHelp: { minImpact: "Ignore requests with an estimated impact below this percent" },
  run(ctx) {
    const t = { ...missingIndexRequest.defaults, ...ctx.thresholds };
    const merged = mergeMissingIndexes(ctx.stmt.missingIndexGroups).filter((m) => m.impact >= t.minImpact);
    return merged.map((m): FindingDraft => {
      const host = ctx.nodes.find((n) => n.object && sameTable(n.object, m)) ?? ctx.stmt.root!;
      const keys = [...m.equality, ...m.inequality];
      const tbl = tableName(m);
      return {
        nodeId: host.nodeId,
        title: `Missing index on ${tbl} (${keys.map(unbracket).join(", ")}), estimated impact ${m.impact.toFixed(0)}%`,
        evidence: {
          Impact: m.impact,
          Table: tbl,
          Equality: m.equality.map(unbracket).join(", ") || "(none)",
          Inequality: m.inequality.map(unbracket).join(", ") || "(none)",
          Include: m.include.map(unbracket).join(", ") || "(none)",
          ...(m.merged > 1 ? { MergedRequests: m.merged } : {}),
          ReadBy: `${nodeLabel(host)} (node ${host.nodeId})`,
        },
        why: `The optimizer estimates this index would cut the statement's cost by about ${m.impact.toFixed(0)}%. The request does not consider indexes that already exist or the cost of maintaining another index on writes.`,
        fix: [
          "-- Hint only: compare with existing indexes on this table (sys.indexes / sp_helpindex) before creating.",
          `CREATE NONCLUSTERED INDEX ${ident(ixName(m.table ?? "Table", keys))}`,
          `    ON ${m.schema ?? "[dbo]"}.${m.table} (${keys.map(ident).join(", ")})${m.include.length ? `\n    INCLUDE (${m.include.map(ident).join(", ")})` : ""};`,
        ].join("\n"),
        magnitude: m.impact / 100,
      };
    });
  },
};
