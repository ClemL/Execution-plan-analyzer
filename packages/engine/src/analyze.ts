import type { AnalysisResult, Finding, PlanModel, PlanNode, Severity, SkippedRule, Statement } from "./model";
import { flattenNodes } from "./parser";
import { RULES } from "./rules";
import type { Rule, RuleContext, Thresholds } from "./rules/types";

export interface AnalyzeOptions {
  /** Per-rule overrides: { "row-estimate-skew": { enabled: true, thresholds: { ratio: 20 } } } */
  rules?: Record<string, { enabled?: boolean; thresholds?: Thresholds }>;
  /** Restrict to these statements (StatementId). Default: all statements with a plan. */
  statementIds?: number[];
}

export const SEVERITY_RANK: Record<Severity, number> = { high: 3, medium: 2, low: 1 };

/** Run the rule catalog over every statement and return ranked findings. */
export function analyzePlan(plan: PlanModel, options: AnalyzeOptions = {}, rules: Rule[] = RULES): AnalysisResult {
  const findings: Finding[] = [];
  const skipped: SkippedRule[] = [];
  for (const stmt of plan.statements) {
    if (!stmt.root) continue;
    if (options.statementIds && !options.statementIds.includes(stmt.statementId)) continue;
    const r = analyzeStatement(plan, stmt, options, rules);
    findings.push(...r.findings);
    skipped.push(...r.skipped);
  }
  return { findings: rankFindings(findings), skipped };
}

export function analyzeStatement(plan: PlanModel, stmt: Statement, options: AnalyzeOptions = {}, rules: Rule[] = RULES): AnalysisResult {
  const nodes = flattenNodes(stmt.root);
  const byId = new Map<number, PlanNode>(nodes.map((n) => [n.nodeId, n]));
  const findings: Finding[] = [];
  const skipped: SkippedRule[] = [];
  for (const rule of rules) {
    const cfg = options.rules?.[rule.id];
    if (cfg?.enabled === false) continue;
    if (rule.requiresActual && !stmt.isActual) {
      skipped.push({ ruleId: rule.id, statementId: stmt.statementId, reason: "Needs runtime counters; this is an estimated plan." });
      continue;
    }
    const ctx: RuleContext = {
      plan,
      stmt,
      nodes,
      node: (id) => byId.get(id),
      parent: (n) => (n.parentNodeId === undefined ? undefined : byId.get(n.parentNodeId)),
      thresholds: { ...rule.defaults, ...cfg?.thresholds },
    };
    let drafts;
    try {
      drafts = rule.run(ctx);
    } catch (err) {
      skipped.push({ ruleId: rule.id, statementId: stmt.statementId, reason: `Rule failed: ${(err as Error).message}` });
      continue;
    }
    for (const d of drafts) {
      const node = byId.get(d.nodeId);
      const share = operatorShare(stmt, node);
      findings.push({
        ruleId: rule.id,
        severity: d.severity ?? rule.severity,
        statementId: stmt.statementId,
        nodeId: d.nodeId,
        title: d.title,
        evidence: d.evidence,
        why: d.why,
        fix: d.fix,
        impactScore: round3(0.6 * share + 0.4 * clamp(d.magnitude)),
      });
    }
  }
  return { findings: rankFindings(findings), skipped };
}

/** Operator's share of elapsed time on actual plans, of estimated cost otherwise. */
export function operatorShare(stmt: Statement, node: PlanNode | undefined): number {
  if (!node) return 0;
  if (stmt.isActual && node.elapsedShare !== undefined) {
    // Cost share still matters when elapsed is tiny (fast operators that read a lot).
    return Math.max(node.elapsedShare, node.costShare * 0.5);
  }
  return node.costShare;
}

export function rankFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) =>
      SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
      b.impactScore - a.impactScore ||
      a.statementId - b.statementId ||
      a.nodeId - b.nodeId,
  );
}

const clamp = (x: number) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);
const round3 = (x: number) => Math.round(x * 1000) / 1000;
