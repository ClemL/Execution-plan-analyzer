/** Typed model of a ShowPlanXML document. Serializable (no cycles, no XML references). */

export interface ObjectRef {
  database?: string;
  schema?: string;
  table?: string;
  index?: string;
  alias?: string;
  indexKind?: string;
  storage?: string;
}

export interface ColumnRef {
  database?: string;
  schema?: string;
  table?: string;
  alias?: string;
  column: string;
}

export interface ThreadCounters {
  thread: number;
  actualRows: number;
  actualRowsRead?: number;
  actualExecutions: number;
  actualEndOfScans?: number;
  actualElapsedMs?: number;
  actualCpuMs?: number;
  actualLogicalReads?: number;
  actualPhysicalReads?: number;
  actualReadAheads?: number;
  actualScans?: number;
  executionMode?: string;
  batches?: number;
}

export interface RuntimeTotals {
  /** Per-thread counters, merged when a thread has several entries (columnstore BrickId). */
  threads: ThreadCounters[];
  actualRows: number;
  actualRowsRead?: number;
  executions: number;
  /** Max across threads. Row-mode elapsed includes children; batch-mode does not. */
  elapsedMs?: number;
  cpuMs?: number;
  logicalReads?: number;
  physicalReads?: number;
  executionMode?: string;
}

export interface SpillInfo {
  /** Element name: SpillToTempDb, SortSpillDetails, HashSpillDetails, ExchangeSpillDetails. */
  kind: string;
  attrs: Record<string, string>;
}

export interface NodeWarnings {
  noJoinPredicate: boolean;
  spills: SpillInfo[];
  columnsWithNoStatistics: ColumnRef[];
  /** Every warning name present on the node, attribute flags and child elements alike. */
  names: string[];
}

export interface PredicateText {
  /** Seek, Predicate, ProbeResidual, Residual, HashKeysBuild, HashKeysProbe, OuterReferences, ... */
  kind: string;
  text: string;
}

export interface ImplicitConvert {
  /** Column wrapped in CONVERT_IMPLICIT. */
  column: ColumnRef;
  /** Target type of the conversion, e.g. "nvarchar(20)". */
  toType: string;
  /** ScalarString of the conversion when present. */
  expression?: string;
  /** Which predicate kind it was found in. */
  inPredicate: string;
}

export interface PlanNode {
  nodeId: number;
  parentNodeId?: number;
  depth: number;
  physicalOp: string;
  logicalOp: string;
  /** Local name of the operator element inside RelOp, e.g. IndexScan, Hash, NestedLoops. */
  opElement?: string;
  estimateRows: number;
  estimateRowsWithoutRowGoal?: number;
  estimatedRowsRead?: number;
  /** 1 + EstimateRebinds + EstimateRewinds. */
  estimateExecutions: number;
  subtreeCost: number;
  ownCost: number;
  /** Own cost / statement cost, 0..1. */
  costShare: number;
  parallel: boolean;
  estimatedExecutionMode?: string;
  tableCardinality?: number;
  object?: ObjectRef;
  /** IndexScan Lookup="1", or a Key/RID Lookup operator. */
  lookup: boolean;
  predicates: PredicateText[];
  /** Columns referenced by the residual Predicate element (for index suggestions). */
  predicateColumns: ColumnRef[];
  /** Columns used as seek keys. */
  seekColumns: ColumnRef[];
  output: ColumnRef[];
  warnings: NodeWarnings;
  implicitConverts: ImplicitConvert[];
  /** Scalar UDFs referenced by this operator's expressions. */
  udfs: string[];
  runtime?: RuntimeTotals;
  ownElapsedMs?: number;
  /** Own elapsed / statement elapsed, 0..1, actual plans only. */
  elapsedShare?: number;
  /** Raw RelOp attributes. */
  attributes: Record<string, string>;
  /** Raw attributes of the operator element. */
  opAttributes: Record<string, string>;
  children: PlanNode[];
}

export interface MemoryGrantInfo {
  serialRequiredKb?: number;
  serialDesiredKb?: number;
  requiredKb?: number;
  desiredKb?: number;
  requestedKb?: number;
  grantedKb?: number;
  maxUsedKb?: number;
  grantWaitTime?: number;
  maxQueryMemoryKb?: number;
  feedbackAdjusted?: string;
}

export interface MemoryGrantWarning {
  kind: string;
  requestedKb?: number;
  grantedKb?: number;
  maxUsedKb?: number;
}

export interface WaitStat {
  waitType: string;
  waitTimeMs: number;
  waitCount: number;
}

export interface Parameter {
  name: string;
  dataType?: string;
  compiledValue?: string;
  runtimeValue?: string;
}

export interface StatsInfo {
  database?: string;
  schema?: string;
  table?: string;
  statistics?: string;
  modificationCount?: number;
  samplingPercent?: number;
  lastUpdate?: string;
}

export interface MissingIndex {
  database?: string;
  schema?: string;
  table?: string;
  equality: string[];
  inequality: string[];
  include: string[];
}

export interface MissingIndexGroup {
  impact: number;
  indexes: MissingIndex[];
}

export interface PlanAffectingConvert {
  convertIssue: string;
  expression: string;
}

export interface StatementWarnings {
  planAffectingConverts: PlanAffectingConvert[];
  columnsWithNoStatistics: ColumnRef[];
  memoryGrantWarning?: MemoryGrantWarning;
  names: string[];
}

export interface Statement {
  statementId: number;
  batchIndex: number;
  statementType: string;
  text: string;
  subtreeCost: number;
  estRows?: number;
  optmLevel?: string;
  earlyAbortReason?: string;
  ceModelVersion?: number;
  queryHash?: string;
  queryPlanHash?: string;
  /** SQL Server 2022 Parameter Sensitive Plan optimization: this plan is variant N of a dispatcher. */
  queryVariantId?: number;
  /** PSP predicates and boundaries that route parameter values to variants. */
  parameterSensitivePredicates: { predicate: string; lowBoundary?: number; highBoundary?: number }[];
  hasPlan: boolean;
  isActual: boolean;
  dop?: number;
  nonParallelPlanReason?: string;
  compileTimeMs?: number;
  compileCpuMs?: number;
  compileMemoryKb?: number;
  cpuTimeMs?: number;
  elapsedTimeMs?: number;
  udfCpuTimeMs?: number;
  udfElapsedTimeMs?: number;
  memoryGrant?: MemoryGrantInfo;
  waits: WaitStat[];
  parameters: Parameter[];
  statsUsage: StatsInfo[];
  missingIndexGroups: MissingIndexGroup[];
  warnings: StatementWarnings;
  /** Raw StmtSimple (or StmtCond, ...) attributes. */
  attributes: Record<string, string>;
  root?: PlanNode;
  nodeCount: number;
}

export interface PlanModel {
  version?: string;
  build?: string;
  /** True when any statement carries runtime counters. */
  isActual: boolean;
  statements: Statement[];
}

export type Severity = "high" | "medium" | "low";

export interface Finding {
  ruleId: string;
  severity: Severity;
  statementId: number;
  nodeId: number;
  title: string;
  evidence: Record<string, string | number>;
  why: string;
  fix?: string;
  impactScore: number;
}

export interface SkippedRule {
  ruleId: string;
  statementId: number;
  reason: string;
}

export interface AnalysisResult {
  findings: Finding[];
  skipped: SkippedRule[];
}
