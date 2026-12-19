import { describe, expect, it } from "vitest";
import { analyzePlan, flattenNodes, glossaryFor, parsePlan, RULES } from "../src";
import { manifest, readFixture } from "./helpers";

describe("sample corpus", () => {
  for (const entry of manifest) {
    describe(entry.file, () => {
      const { plan } = parsePlan(readFixture(entry.file));
      const result = analyzePlan(plan);
      const fired = [...new Set(result.findings.map((f) => f.ruleId))].sort();

      it(`finds exactly the known issues: ${entry.note}`, () => {
        expect(fired).toEqual([...entry.expect].sort());
      });

      it("detects actual vs estimated", () => {
        expect(plan.isActual).toBe(entry.actual);
      });

      if (entry.expect.length === 0) {
        it("raises no High finding on a healthy plan", () => {
          expect(result.findings.filter((f) => f.severity === "high")).toEqual([]);
        });
      }

      if (entry.statements !== undefined) {
        it("parses every statement", () => {
          expect(plan.statements).toHaveLength(entry.statements!);
          expect(plan.statements.filter((s) => s.hasPlan)).toHaveLength(entry.statementsWithPlan!);
        });
      }

      if (entry.topRule) {
        it(`ranks ${entry.topRule} first`, () => {
          expect(result.findings[0]?.ruleId).toBe(entry.topRule);
        });
      }

      if (!entry.actual) {
        it("skips runtime-only rules and says so", () => {
          const skipped = new Set(result.skipped.map((s) => s.ruleId));
          for (const r of RULES.filter((r) => r.requiresActual)) expect(skipped.has(r.id)).toBe(true);
          expect(result.skipped.every((s) => /estimated plan/i.test(s.reason))).toBe(true);
        });
      }

      it("ties every finding to an operator that exists, with evidence", () => {
        const ids = new Set<number>();
        for (const s of plan.statements) {
          const visit = (n: NonNullable<typeof s.root>) => {
            ids.add(n.nodeId);
            n.children.forEach(visit);
          };
          if (s.root) visit(s.root);
        }
        for (const f of result.findings) {
          expect(ids.has(f.nodeId), `${f.ruleId} node ${f.nodeId}`).toBe(true);
          expect(Object.keys(f.evidence).length).toBeGreaterThan(0);
          expect(f.why.length).toBeGreaterThan(40);
          expect(f.impactScore).toBeGreaterThanOrEqual(0);
          expect(f.impactScore).toBeLessThanOrEqual(1);
        }
      });

      it("ranks by severity, then impact", () => {
        const rank = { high: 3, medium: 2, low: 1 } as const;
        for (let i = 1; i < result.findings.length; i++) {
          const a = result.findings[i - 1];
          const b = result.findings[i];
          expect(rank[a.severity] > rank[b.severity] || (rank[a.severity] === rank[b.severity] && a.impactScore >= b.impactScore)).toBe(true);
        }
      });
    });
  }
});

describe("specific findings", () => {
  const run = (file: string) => {
    const { plan } = parsePlan(readFixture(file));
    return { plan, findings: analyzePlan(plan).findings };
  };

  it("implicit conversion names the column and the target type", () => {
    const f = run("03-implicit-conversion.sqlplan").findings.find((x) => x.ruleId === "implicit-conversion")!;
    expect(f.severity).toBe("high");
    expect(f.title).toContain("dbo.Claims.NDC");
    expect(f.evidence.ConvertedTo).toBe("nvarchar(22)");
    expect(f.evidence.ConvertIssue).toBe("Seek Plan");
    expect(f.nodeId).toBe(0);
  });

  it("key lookup fix lists the INCLUDE columns and extends the seek's index", () => {
    const f = run("05-key-lookup-volume.sqlplan").findings.find((x) => x.ruleId === "key-lookup-at-volume")!;
    expect(f.nodeId).toBe(2);
    expect(f.evidence.ActualExecutions).toBe(52340);
    expect(f.fix).toContain("INCLUDE ([PaidAmount], [Quantity], [PharmacyId])");
    expect(f.fix).toContain("IX_Claims_FillDate");
    expect(f.fix).toContain("DROP_EXISTING");
  });

  it("row estimate skew reports the origin, not every inheriting ancestor", () => {
    const skews = run("06-parameter-sniffing.sqlplan").findings.filter((x) => x.ruleId === "row-estimate-skew");
    expect(skews.map((s) => s.nodeId)).toEqual([1]);
    expect(String(skews[0].evidence.InheritedBy)).toContain("1 operator");
  });

  it("parameter sniffing quotes compiled and runtime values", () => {
    const f = run("06-parameter-sniffing.sqlplan").findings.find((x) => x.ruleId === "parameter-sniffing")!;
    expect(f.evidence["@State.ParameterCompiledValue"]).toBe("'VT'");
    expect(f.evidence["@State.ParameterRuntimeValue"]).toBe("'CA'");
  });

  it("spill evidence quotes the SortSpillDetails attributes", () => {
    const f = run("04-sort-spill-stale-stats.sqlplan").findings.find((x) => x.ruleId === "spill-to-tempdb")!;
    expect(f.severity).toBe("high");
    expect(f.evidence["SortSpillDetails.WritesToTempDb"]).toBe(18240);
    expect(f.evidence["SpillToTempDb.SpillLevel"]).toBe(2);
  });

  it("memory grant misfit reports granted vs used", () => {
    const f = run("09-excessive-grant-thread-skew.sqlplan").findings.find((x) => x.ruleId === "memory-grant-misfit")!;
    expect(f.title).toMatch(/2\.38 GB with 59\.6 MB used/);
    expect(f.evidence.GrantWarningKind).toBe("Excessive Grant");
  });

  it("does not multiply a parallel operator's estimate by its thread count", () => {
    const f = run("09-excessive-grant-thread-skew.sqlplan").findings.filter((x) => x.ruleId === "row-estimate-skew");
    expect(f.map((x) => x.nodeId)).toEqual([2]);
    expect(f[0].evidence.EstimatedTotal).toBe(900000);
    expect(f[0].title).toContain("by 22x");
  });

  it("thread skew points at the repartition, not the operators above it", () => {
    const f = run("09-excessive-grant-thread-skew.sqlplan").findings.filter((x) => x.ruleId === "parallel-thread-skew");
    expect(f.map((x) => x.nodeId)).toEqual([3]);
    expect(f[0].evidence.BusiestThreadShare).toBe("93%");
  });

  it("statistics rule reports both missing and low-sample statistics, per table", () => {
    const f = run("08-cartesian-timeout-estimated.sqlplan").findings.filter((x) => x.ruleId === "missing-or-stale-statistics");
    expect(f).toHaveLength(2);
    expect(f.map((x) => x.title).join("\n")).toContain("no statistics on State");
    expect(f.map((x) => x.title).join("\n")).toContain("low-sample");
  });

  it("eager spool fix proposes the index the spool stands in for", () => {
    const f = run("07-eager-spool-scalar-udf-estimated.sqlplan").findings.find((x) => x.ruleId === "eager-index-spool")!;
    expect(f.fix).toMatch(/ON \[dbo\]\.\[Claims\] \(\[PrescriberId\]\)/);
  });

  it("scalar UDF finding names the function and the serial-plan reason", () => {
    const f = run("07-eager-spool-scalar-udf-estimated.sqlplan").findings.find((x) => x.ruleId === "scalar-udf")!;
    expect(f.title).toContain("dbo.fn_FormatNPI");
    expect(f.evidence.NonParallelPlanReason).toBe("TSQLUserDefinedFunctionsNotParallelizable");
  });

  it("thresholds can be changed per rule", () => {
    const { plan } = parsePlan(readFixture("05-key-lookup-volume.sqlplan"));
    const strict = analyzePlan(plan, { rules: { "key-lookup-at-volume": { thresholds: { executions: 100_000 } } } });
    expect(strict.findings.some((f) => f.ruleId === "key-lookup-at-volume")).toBe(false);
    const off = analyzePlan(plan, { rules: { "missing-index-request": { enabled: false } } });
    expect(off.findings.some((f) => f.ruleId === "missing-index-request")).toBe(false);
  });

  it("labels a row goal misfire instead of blaming statistics", () => {
    const f = run("12-row-goal-misfire.sqlplan").findings.find((x) => x.nodeId === 2)!;
    expect(f.ruleId).toBe("row-estimate-skew");
    expect(f.title).toMatch(/^Row goal misfire/);
    expect(f.evidence.EstimateRowsWithoutRowGoal).toBe(2400000);
    expect(f.fix).toContain("DISABLE_OPTIMIZER_ROWGOAL");
  });

  it("sums inner executions across threads in parallel nested loops", () => {
    const { findings } = run("13-parallel-nested-loops.sqlplan");
    expect(findings.some((x) => x.ruleId === "row-estimate-skew")).toBe(false);
    expect(findings.find((x) => x.ruleId === "nested-loops-large-input")!.evidence.InnerActualExecutions).toBe(48000);
  });

  it("recognizes SQL Server 2022 PSP variants", () => {
    const { plan, findings } = run("14-psp-variant-sniffing.sqlplan");
    expect(plan.statements[0].queryVariantId).toBe(1);
    expect(plan.statements[0].parameterSensitivePredicates[0].highBoundary).toBe(100000);
    const f = findings.find((x) => x.ruleId === "parameter-sniffing")!;
    expect(f.evidence.QueryVariantID).toBe(1);
    expect(f.fix).toContain("Parameter Sensitive Plan variant 1");
  });

  it("computes batch-mode elapsed shares per operator", () => {
    const { plan } = run("11-healthy-batch-adaptive-columnstore.sqlplan");
    const nodes = flattenNodes(plan.statements[0].root);
    const scan = nodes.find((n) => n.physicalOp === "Columnstore Index Scan")!;
    expect(scan.ownElapsedMs).toBe(95);
    expect(nodes.find((n) => n.physicalOp === "Adaptive Join")!.children).toHaveLength(3);
  });

  it("gives columnstore scans segment-elimination advice, at low severity", () => {
    const { plan } = parsePlan(readFixture("11-healthy-batch-adaptive-columnstore.sqlplan"));
    const f = analyzePlan(plan, { rules: { "scan-residual-predicate": { thresholds: { ratio: 10 } } } }).findings.find((x) => x.ruleId === "scan-residual-predicate")!;
    expect(f.severity).toBe("low");
    expect(f.fix).toContain("segment elimination");
    expect(f.fix).not.toContain("CREATE NONCLUSTERED INDEX");
  });

  it("works on plans without QueryTimeStats, rows read or elapsed counters", () => {
    const { plan, findings } = run("16-legacy-2014-scan.sqlplan");
    const s = plan.statements[0];
    expect(plan.version).toBe("1.2");
    expect(s.isActual).toBe(true);
    expect(s.elapsedTimeMs).toBeUndefined();
    expect(findings[0].evidence.TableCardinality).toBe(2400000);
  });

  it("has a glossary entry for every operator in the corpus", () => {
    const ops = new Set<string>();
    for (const e of manifest) {
      for (const s of parsePlan(readFixture(e.file)).plan.statements) for (const n of flattenNodes(s.root)) ops.add(n.physicalOp);
    }
    expect([...ops].filter((op) => !glossaryFor(op))).toEqual([]);
  });
});
