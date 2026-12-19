import { describe, expect, it } from "vitest";
import { analyzePlan, checkRedaction, findingsToMarkdown, parsePlan, redactPlanXml, redactText } from "../src";
import { manifest, readFixture } from "./helpers";

describe("redactText", () => {
  it("replaces string, numeric and binary literals but keeps identifiers and type lengths", () => {
    const sql = "SELECT TOP (10) c.[Col1] FROM dbo.T1 WHERE c.MRN = N'004512' AND c.Amt > 12.50 AND c.Hash = 0x0AFF AND x = CONVERT(nvarchar(20), @p1) AND d = 'O''Brien' AND Expr1002 = 1";
    const out = redactText(sql);
    expect(out).not.toContain("004512");
    expect(out).not.toContain("12.50");
    expect(out).not.toContain("0AFF");
    expect(out).not.toContain("Brien");
    expect(out).toContain("N'?'");
    expect(out).toContain("[Col1]");
    expect(out).toContain("T1");
    expect(out).toContain("nvarchar(20)");
    expect(out).toContain("@p1");
    expect(out).toContain("Expr1002 = ?");
  });

  it("blanks comments, which can hold anything", () => {
    expect(redactText("SELECT 1 -- patient 12345 Smith\nFROM t /* MRN 99 */")).toBe("SELECT ? -- [redacted]\nFROM t /* [redacted] */");
  });
});

describe("checkRedaction", () => {
  it("is idempotent, so a redacted plan passes the check", () => {
    const sql = "SELECT 1 FROM t WHERE a = N'x' AND b = 0x0AFF AND c = 1.5 -- note";
    expect(redactText(redactText(sql))).toBe(redactText(sql));
  });

  for (const entry of manifest) {
    it(`flags the raw plan and passes the redacted, renamed one: ${entry.file}`, () => {
      const raw = parsePlan(readFixture(entry.file)).tree;
      const r = redactPlanXml(readFixture(entry.file), { renameObjects: true });
      const after = checkRedaction(parsePlan(r.xml).tree);
      expect(after.literals).toEqual([]);
      expect(after.names).toEqual([]);
      expect(checkRedaction(raw).names.length).toBeGreaterThan(0);
    });
  }
});

describe("redactPlan", () => {
  it("strips parameter values but keeps compiled-vs-runtime differences detectable", () => {
    const r = redactPlanXml(readFixture("06-parameter-sniffing.sqlplan"));
    expect(r.xml).not.toContain("'VT'");
    expect(r.xml).not.toContain("'CA'");
    expect(r.summary.parameterValues).toBe(2);
    const { plan } = parsePlan(r.xml);
    const p = plan.statements[0].parameters[0];
    expect(p.compiledValue).not.toBe(p.runtimeValue);
    expect(analyzePlan(plan).findings.some((f) => f.ruleId === "parameter-sniffing")).toBe(true);
  });

  it("removes literals from statement text and expressions", () => {
    const r = redactPlanXml(readFixture("02-healthy-parallel-hash.sqlplan"));
    expect(r.xml).not.toContain("2026-01-01");
    expect(r.summary.literals).toBeGreaterThan(0);
  });

  it("renames objects consistently across attributes and text", () => {
    const r = redactPlanXml(readFixture("05-key-lookup-volume.sqlplan"), { renameObjects: true });
    for (const name of ["PharmacyDW", "Claims", "IX_Claims_FillDate", "PaidAmount", "FillDate"]) {
      expect(r.xml.includes(name), name).toBe(false);
    }
    expect(r.xml).toContain("[dbo]");
    const { plan } = parsePlan(r.xml);
    const tbl = plan.statements[0].root!.children[0].object!.table!;
    expect(tbl).toMatch(/^\[T\d+\]$/);
    expect(plan.statements[0].text).toContain(tbl.slice(1, -1));
  });

  for (const entry of manifest) {
    it(`keeps the same findings after redaction: ${entry.file}`, () => {
      const before = analyzePlan(parsePlan(readFixture(entry.file)).plan).findings.map((f) => `${f.ruleId}@${f.nodeId}`).sort();
      const redacted = redactPlanXml(readFixture(entry.file), { renameObjects: true }).xml;
      const after = analyzePlan(parsePlan(redacted).plan).findings.map((f) => `${f.ruleId}@${f.nodeId}`).sort();
      expect(after).toEqual(before);
    });
  }
});

describe("findingsToMarkdown", () => {
  it("renders ranked findings with evidence and fixes, redacting values by default", () => {
    const { plan } = parsePlan(readFixture("06-parameter-sniffing.sqlplan"));
    const result = analyzePlan(plan);
    const md = findingsToMarkdown(plan, result.findings, { skipped: result.skipped });
    expect(md).toContain("## Execution plan findings");
    expect(md).toContain("[High] Row estimate too low");
    expect(md).toContain("| Evidence | Value |");
    expect(md).toContain("```sql");
    expect(md).not.toContain("'VT'");
    expect(md).not.toContain("'CA'");
    const raw = findingsToMarkdown(plan, result.findings, { redact: false });
    expect(raw).toContain("'VT'");
  });
});
