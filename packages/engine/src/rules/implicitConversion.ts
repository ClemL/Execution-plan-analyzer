import { columnLabel, nodeLabel, unbracket } from "../format";
import type { PlanNode } from "../model";
import type { FindingDraft, Rule } from "./types";

const FILTER_KINDS = new Set(["Seek", "Predicate", "ProbeResidual", "Residual"]);

/** Does a PlanAffectingConvert expression mention this column? */
const mentions = (expr: string, column: string) => expr.toLowerCase().includes(`[${unbracket(column).toLowerCase()}]`);

export const implicitConversion: Rule = {
  id: "implicit-conversion",
  number: 1,
  name: "Implicit conversion",
  severity: "high",
  requiresActual: false,
  description:
    "SQL Server converted a column to another data type to compare it with a value of a different type (for example a varchar column against an nvarchar parameter). Because the conversion is applied to the column, the optimizer cannot use an index seek on it and its row estimates degrade.",
  defaults: {},
  thresholdHelp: {},
  run(ctx) {
    const out: FindingDraft[] = [];
    const seen = new Set<string>();
    const pacs = ctx.stmt.warnings.planAffectingConverts;
    const usedPac = new Set<number>();

    // 1. CONVERT_IMPLICIT on a column inside a seek or filter predicate.
    for (const n of ctx.nodes) {
      for (const ic of n.implicitConverts) {
        if (!FILTER_KINDS.has(ic.inPredicate)) continue;
        const col = columnLabel(ic.column);
        const key = `${n.nodeId}|${col.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const related = pacs.map((p, i) => ({ p, i })).filter(({ p }) => mentions(p.expression, ic.column.column));
        related.forEach(({ i }) => usedPac.add(i));
        const pac = (related.find(({ p }) => /seek/i.test(p.convertIssue)) ?? related[0])?.p;
        const blocksSeek = ic.inPredicate !== "Seek" && /scan/i.test(n.physicalOp);
        const evidence: Record<string, string | number> = {
          Operator: `${nodeLabel(n)} (node ${n.nodeId})`,
          Column: col,
          ConvertedTo: ic.toType,
          FoundIn: ic.inPredicate,
        };
        if (ic.expression) evidence.Expression = ic.expression;
        if (pac) {
          evidence.ConvertIssue = pac.convertIssue;
          evidence.PlanAffectingConvert = pac.expression;
        }
        out.push({
          nodeId: n.nodeId,
          title: blocksSeek
            ? `Implicit conversion blocks a seek on ${col}`
            : `Implicit conversion on ${col} in a ${ic.inPredicate.toLowerCase()} predicate`,
          evidence,
          why: `${col} is converted to ${ic.toType} on every row before the comparison, so an index on ${col} cannot be used for a seek and the row estimate falls back to a guess. The cost grows with the table, not with the number of rows you need.`,
          fix: fixFor(col, ic.toType),
          magnitude: blocksSeek ? 1 : 0.7,
        });
      }
    }

    // 2. PlanAffectingConvert warnings not tied to a predicate above.
    pacs.forEach((p, i) => {
      if (usedPac.has(i)) return;
      const isSeek = /seek/i.test(p.convertIssue);
      const host = findHost(ctx.nodes, p.expression) ?? ctx.stmt.root;
      if (!host) return;
      const colMatch = /CONVERT_IMPLICIT\(([^,]+(?:\([^)]*\))?),([^,]+),/i.exec(p.expression);
      const colText = colMatch ? colMatch[2].replace(/\[|\]/g, "") : "a column";
      out.push({
        nodeId: host.nodeId,
        severity: isSeek ? "high" : "medium",
        title: isSeek
          ? `Implicit conversion may block a seek on ${colText}`
          : `Implicit conversion may distort the row estimate (${colText})`,
        evidence: { ConvertIssue: p.convertIssue, Expression: p.expression },
        why: isSeek
          ? `The optimizer reports that a type conversion on ${colText} affects whether it can seek. A scan replaces the seek, and the cost grows with the table size.`
          : `The optimizer reports that a type conversion affects its cardinality estimate. When the conversion sits in the SELECT list this is often harmless; when it feeds a join or filter it can mislead the plan choice.`,
        fix: colMatch ? fixFor(colText, colMatch[1]) : "Compare columns with values of the same data type.",
        magnitude: isSeek ? 0.9 : 0.3,
      });
    });
    return out;
  },
};

function findHost(nodes: PlanNode[], expression: string): PlanNode | undefined {
  const needle = expression.replace(/\s+/g, "").toLowerCase();
  return nodes.find((n) => n.predicates.some((p) => p.text.replace(/\s+/g, "").toLowerCase().includes(needle)));
}

function fixFor(col: string, toType: string): string {
  return [
    `-- ${col} is being converted to ${toType}. Make the other side match the column's declared type instead:`,
    `--   * declare the parameter or variable with the column's type (e.g. varchar instead of nvarchar),`,
    `--   * or CAST the value, never the column:  WHERE ${col.split(".").pop()} = CAST(@value AS <column type>)`,
    `--   * for client code, set the parameter type explicitly (e.g. SqlDbType.VarChar with a length).`,
  ].join("\n");
}
