import type { PlanModel, PlanNode, Severity, Statement } from "../model";

export type Thresholds = Record<string, number>;

export interface RuleContext {
  plan: PlanModel;
  stmt: Statement;
  /** All operators of the statement, pre-order. */
  nodes: PlanNode[];
  node(id: number): PlanNode | undefined;
  parent(n: PlanNode): PlanNode | undefined;
  thresholds: Thresholds;
}

/** What a rule returns; the engine adds ruleId, statementId, severity and impactScore. */
export interface FindingDraft {
  nodeId: number;
  title: string;
  evidence: Record<string, string | number>;
  why: string;
  fix?: string;
  /** Rule-specific magnitude, 0..1 (how bad, independent of the operator's share). */
  magnitude: number;
  /** Overrides the rule's default severity for this finding. */
  severity?: Severity;
}

export interface Rule {
  id: string;
  /** Catalog number from the spec (1-15). */
  number: number;
  name: string;
  severity: Severity;
  /** Rules that need runtime counters are skipped on estimated plans. */
  requiresActual: boolean;
  /** One-paragraph plain-language explanation, used by the glossary. */
  description: string;
  defaults: Thresholds;
  /** Human-readable description of each threshold, for the settings UI. */
  thresholdHelp: Record<string, string>;
  run(ctx: RuleContext): FindingDraft[];
}
