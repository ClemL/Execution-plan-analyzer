# Execution Plan Analyzer

A browser-based tool that reads a SQL Server execution plan (`.sqlplan` / ShowPlanXML), ranks the problems most likely to make the query slow, and explains each one with evidence quoted from the XML and a concrete fix. Plans are parsed in a Web Worker in the browser and never uploaded.

This is **V1** of the spec: one plan in, ranked findings out.

| V1 scope item | Status |
|---|---|
| Paste, file drop or file picker (UTF-8 and SSMS's UTF-16 files) | Done |
| Parser in a Web Worker; typed model with per-thread runtime counters | Done |
| 15-rule catalog, per-rule thresholds in the engine API | Done (no settings UI yet) |
| Findings panel ranked by severity, then impact | Done |
| Plan tree (right-to-left, row-scaled arrows, badges) and operator drawer | Done |
| Glossary on hover for operators and warnings | Done |
| Markdown export (redacted by default) and redacted `.sqlplan` export | Done |
| Redaction function and CLI | Done |
| Multi-statement picker (spec lists it under V2; needed for batches) | Done |
| Plan diff, index consolidation, share links | Not started (V2) |

## Run it

```bash
npm ci
```

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run build
```

## Deploy to Vercel

`vercel.json` at the repository root sets the install and build commands, the output folder (`apps/web/dist`) and a strict Content-Security-Policy (`connect-src 'self'`), so the deployed page cannot send plan data to another origin. Import the repository in Vercel with the root directory left at `/`, or from a terminal:

```bash
npx vercel --prod
```

## Layout

```
packages/engine   Parser, 15 rules, ranking, redaction, Markdown export, glossary. No DOM dependency:
                  runs in a Web Worker, in Node and (later) in a CLI / CI gate.
  src/rules       One pure function per rule: (statement context) -> FindingDraft[]
  test/fixtures   Sample corpus + manifest.json (expected findings per plan)
  bin/redact.ts   npm run redact -- <file|folder> [outdir] [--rename]
apps/web          Vite + React single-page app; worker.ts runs the engine off the main thread.
scripts           Export-QueryStorePlans.ps1: top Query Store plans by CPU into .\results
```

## Rule catalog (V1 defaults)

| # | Rule id | Severity | Needs actual plan | Default thresholds |
|---|---|---|---|---|
| 1 | implicit-conversion | High (Medium for cardinality-only warnings) | No | |
| 2 | no-join-predicate | High | No | |
| 3 | row-estimate-skew | High | Yes | ratio 10, minRows 1,000 |
| 4 | spill-to-tempdb | High | Yes | |
| 5 | memory-grant-misfit | Medium | Yes | minGrantMb 100, maxUsedPct 10 |
| 6 | parameter-sniffing | Medium | Yes | uses rule 3's defaults |
| 7 | key-lookup-at-volume | Medium | No | executions 1,000 |
| 8 | scan-residual-predicate | Medium | No | ratio 100, minRowsRead 10,000 |
| 9 | nested-loops-large-input | Medium | No | innerExecutions 10,000, outerRatio 10, minOuterRows 1,000 |
| 10 | eager-index-spool | Medium | No | |
| 11 | scalar-udf | Medium | No | |
| 12 | missing-or-stale-statistics | Medium | No | modificationRatio 0.2, minModifications 1,000, absoluteModifications 1,000,000, minSamplingPercent 1 |
| 13 | optimizer-timeout | Low | No | |
| 14 | missing-index-request | Low | No | minImpact 10 |
| 15 | parallel-thread-skew | Low | Yes | maxShare 0.5, minRows 10,000 |

Override per rule through the engine:

```ts
analyzePlan(plan, { rules: { "key-lookup-at-volume": { thresholds: { executions: 5000 } }, "missing-index-request": { enabled: false } } });
```

Ranking: severity first, then `impactScore = 0.6 × operator share + 0.4 × rule magnitude`. Operator share is its own elapsed time over statement elapsed on actual plans (row-mode elapsed is cumulative, so the children's time is subtracted), and its own estimated cost share otherwise.

## Decisions and deviations from the spec

Open questions decided for V1 (easy to revisit):

1. **Framework: Vite SPA**, not Next.js. V1 is fully static and the CSP can forbid all outbound connections. Vercel Functions for share links (V2) and the opt-in explanation (V3) can be added as `/api` functions to this project without moving to Next.js.
2. **Tree layout: no library.** SSMS's layout (first child on the parent's row, each further child below) is about 15 lines. Revisit elkjs if very wide plans become unreadable.
3. **Name:** "Execution Plan Analyzer" is a working title.

Deviations, each made to keep findings accurate or quiet on healthy plans:

1. **No DOMParser.** `DOMParser` is not available inside Web Workers, so the engine uses `saxes` (a streaming XML parser) to build a small tree. A 12 MB synthetic plan parses and analyzes in about 0.5 s in Node.
2. **Row estimate skew reports the origin.** A misestimate propagates up the tree; the rule reports the lowest operator where it appears (or grows by another 10x) and lists how many ancestors inherit it.
3. **Parallel operators:** EstimateRows is not multiplied by the thread count when each thread executed once (the estimate already covers all threads).
4. **Implicit conversion:** a `PlanAffectingConvert` of kind *Cardinality Estimate* with no matching predicate is Medium, not High; these are common in healthy plans (conversions in the SELECT list).
5. **Scan with residual predicate** has a `minRowsRead` floor of 10,000 so small-table scans do not fire.
6. **Nested loops** skips loops whose inner side is a Key/RID Lookup; rule 7 covers those.
7. **Parallel thread skew** fires above 50% on one thread and at least 10,000 rows, and reports the lowest skewed operator.
8. **Missing/stale statistics** compares ModificationCount with the TableCardinality of an operator reading the same table; thresholds above are first guesses to calibrate against the real corpus.

## Sample corpus

`packages/engine/test/fixtures` holds **10 synthetic plans** written to exercise each rule family, two healthy plans and a multi-statement batch. They are not captured from a server, so they test the engine against my reading of the ShowPlanXML schema, not against SQL Server's output. The V1 exit criterion still needs **real** plans:

1. Export candidates with `scripts/Export-QueryStorePlans.ps1` (estimated) or save actual plans from SSMS.
2. Redact: `npm run redact -- .\results --rename` (literals, comments and parameter values removed; objects renamed to T1, C1, ...).
3. Copy the `.redacted.sqlplan` files into `packages/engine/test/fixtures` and add an entry to `manifest.json` with the one-line note and the expected rule ids.
4. `npm test` asserts each plan produces exactly its expected rules, no High finding on healthy plans, and the same findings after redaction.

## Privacy

1. Parsing, analysis and redaction run in a Web Worker in the page; nothing is sent to a server. The production CSP (`connect-src 'self'`) blocks connections to other origins.
2. Markdown export redacts literals and parameter values by default; the redacted `.sqlplan` export strips literals, comments and parameter values, and can rename objects.
3. No analytics are included.
