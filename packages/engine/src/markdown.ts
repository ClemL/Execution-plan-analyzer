import { fmtKb, fmtMs, fmtPct } from "./format";
import type { Finding, PlanModel, SkippedRule, Statement } from "./model";
import { redactText } from "./redact";
import { RULES_BY_ID } from "./rules";

export interface MarkdownOptions {
  /** Replace literals and parameter values in statement text and evidence. Default true. */
  redact?: boolean;
  /** Characters of statement text to include. Default 400; 0 omits it. */
  statementChars?: number;
  /** Title line. */
  title?: string;
  skipped?: SkippedRule[];
}

const SEV = { high: "High", medium: "Medium", low: "Low" } as const;
const PARAM_KEY = /Parameter(Compiled|Runtime)Value$/;
/** Evidence keys whose values are T-SQL text that can carry literals. */
const SQL_TEXT_KEY = /^(Expression|PlanAffectingConvert|Predicate|Seek|SpoolSeek|ProbeResidual|Residual|StatementText)$/;

/** Findings as Markdown for an Azure DevOps work item, a PR or a Teams thread. */
export function findingsToMarkdown(plan: PlanModel, findings: Finding[], options: MarkdownOptions = {}): string {
  const redact = options.redact ?? true;
  const chars = options.statementChars ?? 400;
  // Parameter values can be identifiers such as MRNs: scrub them wherever they appear.
  const paramValues = redact
    ? [...new Set(plan.statements.flatMap((s) => s.parameters.flatMap((p) => [p.compiledValue, p.runtimeValue])))]
        .filter((v): v is string => !!v && v.length > 0)
        .sort((a, b) => b.length - a.length)
    : [];
  const scrub = (text: string) => paramValues.reduce((t, v) => t.split(v).join("(redacted)"), text);
  const clean = (key: string, v: string | number) => {
    if (typeof v === "number" || !redact) return String(v);
    if (PARAM_KEY.test(key)) return "(redacted)";
    return scrub(SQL_TEXT_KEY.test(key) ? redactText(v) : v);
  };
  const lines: string[] = [];
  lines.push(`## ${options.title ?? "Execution plan findings"}`, "");
  lines.push(
    `${plan.isActual ? "Actual" : "Estimated"} plan · ${plan.statements.filter((s) => s.hasPlan).length} statement(s) · ${findings.length} finding(s)` +
      ` (${countBy(findings, "high")} High, ${countBy(findings, "medium")} Medium, ${countBy(findings, "low")} Low)` +
      (redact ? " · literals redacted" : ""),
    "",
  );

  const stmtIds = [...new Set(findings.map((f) => f.statementId))];
  for (const id of stmtIds) {
    const stmt = plan.statements.find((s) => s.statementId === id);
    if (!stmt) continue;
    if (stmtIds.length > 1 || plan.statements.length > 1) lines.push(`### Statement ${id}`, "");
    lines.push(...statementSummary(stmt));
    if (chars > 0 && stmt.text) {
      const text = (redact ? redactText(stmt.text) : stmt.text).trim();
      lines.push("```sql", text.length > chars ? text.slice(0, chars) + " …" : text, "```", "");
    }
    findings
      .filter((f) => f.statementId === id)
      .forEach((f, i) => {
        const rule = RULES_BY_ID[f.ruleId];
        lines.push(`${stmtIds.length > 1 ? "####" : "###"} ${i + 1}. [${SEV[f.severity]}] ${redact ? scrub(f.title) : f.title}`, "");
        lines.push(`*Rule ${rule?.number ?? "?"}: ${rule?.name ?? f.ruleId} · node ${f.nodeId} · impact ${f.impactScore.toFixed(2)}*`, "");
        lines.push(redact ? scrub(f.why) : f.why, "");
        const ev = Object.entries(f.evidence);
        if (ev.length) {
          lines.push("| Evidence | Value |", "|---|---|");
          for (const [k, v] of ev) {
            const val = clean(k, v);
            lines.push(`| ${k} | \`${val.replace(/\|/g, "\\|").replace(/`/g, "'")}\` |`);
          }
          lines.push("");
        }
        if (f.fix) lines.push("**Fix**", "", "```sql", redact ? scrub(f.fix) : f.fix, "```", "");
      });
  }
  if (options.skipped?.length) {
    const names = [...new Set(options.skipped.map((s) => RULES_BY_ID[s.ruleId]?.name ?? s.ruleId))];
    lines.push(`_Skipped on this plan (needs an actual plan): ${names.join(", ")}._`, "");
  }
  return lines.join("\n");
}

function statementSummary(s: Statement): string[] {
  const parts: string[] = [];
  if (s.cpuTimeMs !== undefined) parts.push(`CPU ${fmtMs(s.cpuTimeMs)}`);
  if (s.elapsedTimeMs !== undefined) parts.push(`elapsed ${fmtMs(s.elapsedTimeMs)}`);
  if (s.dop !== undefined) parts.push(`DOP ${s.dop}`);
  if (s.memoryGrant?.grantedKb !== undefined) {
    const used = s.memoryGrant.maxUsedKb;
    parts.push(`grant ${fmtKb(s.memoryGrant.grantedKb)}${used !== undefined ? ` (used ${fmtKb(used)}, ${fmtPct(used / Math.max(s.memoryGrant.grantedKb, 1))})` : ""}`);
  }
  parts.push(`est. cost ${s.subtreeCost.toFixed(2)}`);
  if (s.ceModelVersion) parts.push(`CE ${s.ceModelVersion}`);
  const waits = s.waits.slice(0, 3).map((w) => `${w.waitType} ${fmtMs(w.waitTimeMs)}`);
  if (waits.length) parts.push(`top waits: ${waits.join(", ")}`);
  return [parts.join(" · "), ""];
}

const countBy = (f: Finding[], sev: Finding["severity"]) => f.filter((x) => x.severity === sev).length;
