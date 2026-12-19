import type { ColumnRef, ObjectRef, PlanNode } from "./model";

/** "[dbo]" -> "dbo" */
export const unbracket = (s: string | undefined): string => (s ?? "").replace(/^\[|\]$/g, "");

export function tableName(o: { schema?: string; table?: string } | undefined): string {
  if (!o?.table) return "";
  const schema = unbracket(o.schema);
  return schema ? `${schema}.${unbracket(o.table)}` : unbracket(o.table);
}

export function objectLabel(o: ObjectRef | undefined): string {
  if (!o) return "";
  const t = tableName(o);
  return o.index ? `${t}.${unbracket(o.index)}` : t;
}

export function columnLabel(c: ColumnRef): string {
  const t = tableName(c) || unbracket(c.alias);
  return t ? `${t}.${unbracket(c.column)}` : unbracket(c.column);
}

export function nodeLabel(n: PlanNode): string {
  const obj = objectLabel(n.object);
  const op = n.logicalOp && n.logicalOp !== n.physicalOp && n.physicalOp !== "Index Spool" ? `${n.physicalOp} (${n.logicalOp})` : n.physicalOp;
  return obj ? `${op} on ${obj}` : op;
}

export function fmtInt(n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n)) return "n/a";
  return Math.round(n).toLocaleString("en-US");
}

export function fmtNum(n: number | undefined, digits = 1): string {
  if (n === undefined || !Number.isFinite(n)) return "n/a";
  if (Math.abs(n) >= 100) return fmtInt(n);
  return n.toLocaleString("en-US", { maximumFractionDigits: digits });
}

export function fmtPct(share: number | undefined, digits = 0): string {
  if (share === undefined || !Number.isFinite(share)) return "n/a";
  return `${(share * 100).toFixed(digits)}%`;
}

export function fmtKb(kb: number | undefined): string {
  if (kb === undefined) return "n/a";
  if (kb >= 1024 * 1024) return `${(kb / 1024 / 1024).toFixed(2)} GB`;
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MB`;
  return `${fmtInt(kb)} KB`;
}

export function fmtMs(ms: number | undefined): string {
  if (ms === undefined) return "n/a";
  if (ms >= 1000) return `${(ms / 1000).toFixed(ms >= 10_000 ? 0 : 1)} s`;
  return `${fmtInt(ms)} ms`;
}

/** Strip brackets and keep only Table.Column for expressions such as [db].[dbo].[T].[C]. */
export function shortenExpression(expr: string): string {
  return expr.replace(/(?:\[[^\]]*\]\.){1,3}(\[[^\]]*\])\.(\[[^\]]*\])/g, (_m, t: string, c: string) => `${unbracket(t)}.${unbracket(c)}`);
}

/** Pretty-print a scalar expression: one AND/OR term per line, indented by parenthesis depth. */
export function prettyPredicate(expr: string): string {
  const out: string[] = [];
  let depth = 0;
  let line = "";
  let inStr = false;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === "'") inStr = !inStr;
    if (!inStr) {
      if (ch === "(") depth++;
      if (ch === ")") depth = Math.max(0, depth - 1);
      const rest = expr.slice(i);
      const m = /^ (AND|OR) /.exec(rest);
      if (m) {
        out.push(line);
        line = "  ".repeat(Math.min(depth, 8)) + m[1] + " ";
        i += m[0].length - 1;
        continue;
      }
    }
    line += ch;
  }
  out.push(line);
  return out.join("\n");
}

export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Map a positive magnitude onto 0..1 on a log scale between lo and hi. */
export function logScale(x: number, lo: number, hi: number): number {
  if (x <= lo) return 0;
  if (x >= hi) return 1;
  return Math.log(x / lo) / Math.log(hi / lo);
}
