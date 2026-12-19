import { describe, expect, it } from "vitest";
import { analyzePlan, decodePlanBytes, flattenNodes, parsePlan, PlanParseError } from "../src";
import { readFixture } from "./helpers";

describe("parser", () => {
  it("reads statement header values", () => {
    const { plan } = parsePlan(readFixture("09-excessive-grant-thread-skew.sqlplan"));
    const s = plan.statements[0];
    expect(s.statementId).toBe(1);
    expect(s.dop).toBe(8);
    expect(s.cpuTimeMs).toBe(9800);
    expect(s.elapsedTimeMs).toBe(2450);
    expect(s.ceModelVersion).toBe(160);
    expect(s.memoryGrant?.grantedKb).toBe(2_500_000);
    expect(s.memoryGrant?.maxUsedKb).toBe(61_000);
    expect(s.waits.map((w) => w.waitType).slice(0, 2)).toEqual(["CXPACKET", "CXCONSUMER"]);
    expect(s.nodeCount).toBe(5);
  });

  it("sums actual counters across threads and keeps per-thread detail", () => {
    const { plan } = parsePlan(readFixture("09-excessive-grant-thread-skew.sqlplan"));
    const repart = flattenNodes(plan.statements[0].root).find((n) => n.nodeId === 3)!;
    expect(repart.runtime!.actualRows).toBe(1_950_000);
    expect(repart.runtime!.threads).toHaveLength(9);
    expect(repart.parallel).toBe(true);
    expect(repart.predicates.find((p) => p.kind === "PartitionColumns")?.text).toBe("[Claims].[PharmacyId]");
  });

  it("builds the operator tree in order with parents", () => {
    const { plan } = parsePlan(readFixture("05-key-lookup-volume.sqlplan"));
    const root = plan.statements[0].root!;
    expect(root.physicalOp).toBe("Nested Loops");
    expect(root.children.map((c) => c.physicalOp)).toEqual(["Index Seek", "Key Lookup"]);
    const lookup = root.children[1];
    expect(lookup.lookup).toBe(true);
    expect(lookup.parentNodeId).toBe(0);
    expect(lookup.estimateExecutions).toBe(51000);
    expect(lookup.object?.index).toBe("[PK_Claims]");
    expect(lookup.predicates[0]).toEqual({ kind: "Seek", text: "[Claims].[ClaimId] = [PharmacyDW].[dbo].[Claims].[ClaimId] as [c].[ClaimId]" });
  });

  it("computes cost shares that sum to about 100%", () => {
    const { plan } = parsePlan(readFixture("02-healthy-parallel-hash.sqlplan"));
    const total = flattenNodes(plan.statements[0].root).reduce((s, n) => s + n.costShare, 0);
    expect(total).toBeGreaterThan(0.95);
    expect(total).toBeLessThanOrEqual(1.0001);
  });

  it("handles multi-statement batches, statements without plans and IF blocks", () => {
    const { plan } = parsePlan(readFixture("10-multi-statement-batch.sqlplan"));
    expect(plan.statements.map((s) => s.statementId)).toEqual([1, 2, 3, 4]);
    expect(plan.statements.map((s) => s.statementType)).toEqual(["ASSIGN", "SELECT", "COND", "UPDATE"]);
    expect(plan.statements.filter((s) => s.hasPlan)).toHaveLength(2);
    expect(plan.statements[3].root?.physicalOp).toBe("Clustered Index Update");
  });

  it("decodes UTF-16 LE files with a BOM, as SSMS saves them", () => {
    const xml = readFixture("01-healthy-covering-seek.sqlplan").replace('encoding="utf-8"', 'encoding="utf-16"');
    const bytes = new Uint8Array(2 + xml.length * 2);
    bytes[0] = 0xff;
    bytes[1] = 0xfe;
    for (let i = 0; i < xml.length; i++) {
      const c = xml.charCodeAt(i);
      bytes[2 + i * 2] = c & 0xff;
      bytes[3 + i * 2] = c >> 8;
    }
    const { plan } = parsePlan(decodePlanBytes(bytes));
    expect(plan.statements[0].root?.physicalOp).toBe("Index Seek");
  });

  it("accepts XML pasted with surrounding text", () => {
    const xml = "query_plan\n-----------\n" + readFixture("01-healthy-covering-seek.sqlplan").replace(/^<\?xml[^>]*>\s*/, "") + "\n(1 row affected)";
    expect(parsePlan(xml).plan.statements).toHaveLength(1);
  });

  it("explains truncated and non-plan input", () => {
    const xml = readFixture("01-healthy-covering-seek.sqlplan");
    expect(() => parsePlan(xml.slice(0, xml.length / 2))).toThrow(PlanParseError);
    expect(() => parsePlan(xml.slice(0, xml.length / 2))).toThrow(/truncated/);
    expect(() => parsePlan("<html></html>")).toThrow(/No <ShowPlanXML>/);
  });

  it("parses and analyzes a large plan (about 12 MB) quickly", () => {
    const big = makeLargePlan(400, 25);
    expect(big.length).toBeGreaterThan(10_000_000);
    const t0 = performance.now();
    const { plan } = parsePlan(big);
    const result = analyzePlan(plan);
    const ms = performance.now() - t0;
    expect(plan.statements).toHaveLength(400);
    expect(plan.statements[0].nodeCount).toBe(49); // 25 chained operators + 24 constant scans
    expect(result.findings.length).toBeGreaterThan(0);
    // Generous bound for slow CI machines; typical is well under this.
    expect(ms).toBeLessThan(10_000);
  });
});

/** A batch of `stmts` statements, each a left-deep chain of `ops` nested loops with long expressions. */
function makeLargePlan(stmts: number, ops: number): string {
  const pad = "x".repeat(900);
  const parts: string[] = [];
  for (let s = 1; s <= stmts; s++) {
    let rel = "";
    for (let i = ops - 1; i >= 0; i--) {
      const leaf = i === ops - 1;
      const rt = `<RunTimeInformation><RunTimeCountersPerThread Thread="0" ActualRows="${leaf ? 500 : 5000}" ActualExecutions="1" ActualElapsedms="${ops - i}" ActualCPUms="1" ActualLogicalReads="10" /></RunTimeInformation>`;
      const pred = `<Predicate><ScalarOperator ScalarString="[db].[dbo].[T${i}].[C${i}]=N'${pad}'"><Identifier><ColumnReference Database="[db]" Schema="[dbo]" Table="[T${i}]" Column="[C${i}]" /></Identifier></ScalarOperator></Predicate>`;
      rel = leaf
        ? `<RelOp NodeId="${i}" PhysicalOp="Clustered Index Scan" LogicalOp="Clustered Index Scan" EstimateRows="50000" EstimatedRowsRead="1000000" EstimatedTotalSubtreeCost="${ops - i}" Parallel="0" EstimateRebinds="0" EstimateRewinds="0"><OutputList><ColumnReference Database="[db]" Schema="[dbo]" Table="[T${i}]" Column="[C${i}]" /></OutputList>${rt}<IndexScan><Object Database="[db]" Schema="[dbo]" Table="[T${i}]" Index="[PK_T${i}]" />${pred}</IndexScan></RelOp>`
        : `<RelOp NodeId="${i}" PhysicalOp="Hash Match" LogicalOp="Inner Join" EstimateRows="5000" EstimatedTotalSubtreeCost="${ops - i}" Parallel="0" EstimateRebinds="0" EstimateRewinds="0"><OutputList><ColumnReference Column="Expr${i}" /></OutputList>${rt}<Hash><HashKeysBuild><ColumnReference Column="Expr${i}" /></HashKeysBuild><ProbeResidual><ScalarOperator ScalarString="${pad}" /></ProbeResidual>${rel}<RelOp NodeId="${1000 + i}" PhysicalOp="Constant Scan" LogicalOp="Constant Scan" EstimateRows="1" EstimatedTotalSubtreeCost="0.000001" Parallel="0" EstimateRebinds="0" EstimateRewinds="0"><OutputList /><ConstantScan /></RelOp></Hash></RelOp>`;
    }
    parts.push(`<StmtSimple StatementId="${s}" StatementText="SELECT ${s}" StatementType="SELECT" StatementSubTreeCost="${ops}"><QueryPlan DegreeOfParallelism="1"><QueryTimeStats CpuTime="10" ElapsedTime="${ops}" />${rel}</QueryPlan></StmtSimple>`);
  }
  return `<ShowPlanXML xmlns="http://schemas.microsoft.com/sqlserver/2004/07/showplan" Version="1.564"><BatchSequence><Batch><Statements>${parts.join("")}</Statements></Batch></BatchSequence></ShowPlanXML>`;
}
