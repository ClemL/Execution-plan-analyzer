import { implicitConversion } from "./implicitConversion";
import { eagerIndexSpool, keyLookupAtVolume, missingIndexRequest, scanResidualPredicate } from "./indexes";
import { nestedLoopsLargeInput, noJoinPredicate, parallelThreadSkew, rowEstimateSkew } from "./joinsAndEstimates";
import { memoryGrantMisfit, parameterSniffing, spillToTempdb } from "./memory";
import { missingOrStaleStatistics, optimizerTimeout, scalarUdf } from "./optimizer";
import type { Rule } from "./types";

/** The V1 rule catalog, in spec order. */
export const RULES: Rule[] = [
  implicitConversion,
  noJoinPredicate,
  rowEstimateSkew,
  spillToTempdb,
  memoryGrantMisfit,
  parameterSniffing,
  keyLookupAtVolume,
  scanResidualPredicate,
  nestedLoopsLargeInput,
  eagerIndexSpool,
  scalarUdf,
  missingOrStaleStatistics,
  optimizerTimeout,
  missingIndexRequest,
  parallelThreadSkew,
];

export const RULES_BY_ID: Record<string, Rule> = Object.fromEntries(RULES.map((r) => [r.id, r]));

export { mergeMissingIndexes } from "./indexes";
export type { Rule, RuleContext, FindingDraft, Thresholds } from "./types";
