# Execution Plan Analyzer

A browser-based tool that reads a SQL Server execution plan (`.sqlplan` / ShowPlanXML), ranks the problems most likely to make the query slow, and explains each one with evidence quoted from the XML and a concrete fix. Plans are parsed in a Web Worker in the browser and never uploaded.

This is **V1** of the spec: one plan in, ranked findings out.

**New here?** [Getting started](docs/getting-started.md) walks through your first plan.
[Features](docs/features.md) is a tour of the findings, the tree and the exports, with pictures.

![A plan with two High findings beside the plan tree](docs/images/plan.png)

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
| Large plans (tree draws only what is on screen; 15,000 operators load in under 1 s) | Done |
| Batch mode, adaptive joins, columnstore, row goals, Parameter Sensitive Plan variants, cursors, 2014-era plans | Done (synthetic fixtures) |
| Corpus tooling: redaction check, `corpus add`, `corpus report` | Done |
| Browser tests (Playwright) in CI, against production headers | Done |
| **Exit criterion on real plans** | **Open: needs real plans (see Sample corpus)** |
| Plan diff, index consolidation, share links | Not started (V2) |

## Keyboard shortcuts

`?` or `F1` (or Display settings → Keyboard shortcuts) lists them. The keys follow the standard the owner's other apps share
(`apps/web/src/lib/hotkeys.ts`, the same file as md-notebook's): `/`, `Ctrl+K` or `Ctrl+Shift+P` opens the search and
commands box, `Ctrl+O` opens a plan file, `Ctrl+V` or `Ctrl+Shift+V` analyzes a plan on the clipboard, `j` and `k` step
through the findings, `Ctrl+C` copies and `Ctrl+S` downloads the findings as Markdown with the Export menu's choices, and
`Esc` closes whatever is open. Each button names its key in its tooltip.

## Header, menus and search

The header, menus, dialogs and footer are md-notebook's (`apps/web/src/shell/`). **Search or run a command** finds any
action, and the open plan's findings, operators and statements, or a sample plan; a query that starts with `?` lists only
the actions that have a key. The **⋯** menu holds the less common actions, **Print or save the findings as PDF** among them, which
prints every finding with its evidence and fix. On Android, Back closes the open menu, dialog or operator sheet instead of
leaving the page. The footer shows the version, and its newest changelog line opens the whole list.

## Display settings

The header's gear holds what every one of the owner's apps offers, in the same order and with the same ids:
**Theme** (System, the default, follows the device's light or dark mode; Light; Dark; OLED, true black for AMOLED
screens; High contrast, 7:1 or better; then md-notebook's Terminal, Paper and Fluent), **Header** (Standard, or Compact: one
slim bar), **Density** (Compact, Normal, Cozy), **Text size** (75% to 130%), **Button size** (Auto, Medium, Small), the
shortcut hints, **Install as an app**, **This screen** (the window's size in CSS pixels), **Keyboard shortcuts** and **Reset
display settings**. Choices are kept in this browser (`epa:theme`, `epa:header`, `epa:density`, `epa:text-size`,
`epa:button-size`, `epa:hints`) and applied before first paint by `public/boot.js`, a file because the
Content-Security-Policy blocks inline scripts. The themes' colours and the fonts (Segoe UI Variable, Cascadia Code) come
from `apps/web/src/palette.css`, identical in all of those repos. The plan tree's labels keep their size, since Zoom
enlarges them.

## Run it

On a new Windows PC, one script installs what is missing (Git, Node.js) and the packages, then checks and starts the
app. `-CheckOnly` reports what is missing and changes nothing, `-InstallOnly` skips the packages, and `-Browser` adds
Chromium for the browser tests. It is safe to run again.

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1 -Check -Run
```

`scripts/Install-App.ps1` adds the deployed app (or `-Url "http://localhost:5173"`) to the Start menu in its own window.
By hand, or on another system:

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

Browser tests run against the production build, served by `vite preview` with the `apps/web/vercel.json` headers. Each test fails on a console error, an uncaught exception, a CSP violation or any request to another origin. First run only: `npx playwright install chromium` in `apps/web`.

```bash
npm run e2e
```

`npm run docs:images` retakes the screenshots and GIFs in `docs/images` from the production build (`docs/capture`,
run by `apps/web/playwright.docs.config.ts`; the GIFs need ffmpeg on the PATH, `winget install Gyan.FFmpeg`).

## Deploy to Vercel

`apps/web/vercel.json` sets the install and build commands, the output folder (`dist`) and a strict Content-Security-Policy (`connect-src 'self'`), so the deployed page cannot send plan data to another origin. In the Vercel project, set **Root Directory** to `apps/web` (Vercel reads `vercel.json` only from the Root Directory, and installs the npm workspace from the repository root). Or from a terminal in `apps/web`:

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
  bin/corpus.ts   npm run corpus -- add <plan> --note "..." (--expect a,b | --healthy) | report
apps/web          Vite + React single-page app; worker.ts runs the engine off the main thread.
  src/lib         hotkeys.ts: the shortcut rules shared with the owner's other apps; display.ts: Display settings
  src/shell       header menus, Display settings, palette, dialogs and footer, shared with blob-timeline
  src/updates.txt the changelog
  src/palette.css the shared themes' colours and fonts, identical in the owner's other apps
  public/boot.js  applies saved display settings before first paint
  e2e             Playwright tests (desktop and phone layouts)
scripts           setup-windows.ps1: Windows setup; Install-App.ps1: Start menu shortcut; Export-QueryStorePlans.ps1: top Query Store plans by CPU into .\results
docs              getting-started.md and features.md; images/ (their pictures) and capture/ (the scripts that take them)
```

## Rule catalog (V1 defaults)

| # | Rule id | Severity | Needs actual plan | Default thresholds |
|---|---|---|---|---|
| 1 | implicit-conversion | High (Medium for cardinality-only warnings) | No | |
| 2 | no-join-predicate | High | No | |
| 3 | row-estimate-skew | High | Yes | ratio 10, minRows 1,000; reports a row goal misfire when the estimate without the row goal covers the actual rows |
| 4 | spill-to-tempdb | High | Yes | |
| 5 | memory-grant-misfit | Medium | Yes | minGrantMb 100, maxUsedPct 10 |
| 6 | parameter-sniffing | Medium | Yes | uses rule 3's defaults |
| 7 | key-lookup-at-volume | Medium | No | executions 1,000 |
| 8 | scan-residual-predicate | Medium (Low on columnstore) | No | ratio 100, minRowsRead 10,000 |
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
8. **Columnstore scans** with a residual predicate are Low, with segment-elimination advice instead of a CREATE INDEX: reading many rows and keeping few is normal for batch-mode scans.
9. **Parameter Sensitive Plan (SQL Server 2022+):** rule 6 names the plan variant (`QueryVariantID`) and the dispatcher's predicate and boundaries, and adjusts the fix, because recompiling one variant does not change the others.
10. **Missing/stale statistics** compares ModificationCount with the TableCardinality of an operator reading the same table; thresholds above are first guesses to calibrate against the real corpus.

## Sample corpus

`packages/engine/test/fixtures` holds **16 synthetic plans**: one or more per rule family, three healthy plans (row mode, parallel hash, batch mode over columnstore), a multi-statement batch, a cursor with IF EXISTS, a row goal misfire, a PSP variant and a 2014-era (schema 1.2) plan. They are not captured from a server, so they test the engine against my reading of the ShowPlanXML schema, not against SQL Server's output. **V1 is not done until real plans pass.** The process:

1. Export candidates with `scripts/Export-QueryStorePlans.ps1` (estimated) or save actual plans from SSMS. Aim for 20 to 30: each rule family at least twice, plus at least five healthy plans from busy, fast queries.
2. Redact and rename: `npm run redact -- .\results --rename` (literals, comments and parameter values removed; objects renamed to T1, C1, ...).
3. Add each plan with what you know is wrong with it:

   ```bash
   npm run corpus -- add .\results\proc_slow.redacted.sqlplan --note "Stale stats on Claims cause a sort spill" --expect spill-to-tempdb,missing-or-stale-statistics
   ```

   ```bash
   npm run corpus -- add .\results\member_lookup.redacted.sqlplan --note "Busy, fast lookup" --healthy
   ```

   `add` refuses a plan that still holds literals, parameter values or real object names (the repository is public; `--allow-names` overrides the names check only). It copies the plan as `NN-real-<slug>.sqlplan`, appends it to `manifest.json` and prints any difference between the expected and the fired rules.
4. Calibrate: `npm run corpus -- report --verbose` lists, per plan, the missed and extra rules and the numbers behind each finding, then the count per rule. Change thresholds or rules until it reports no differences. It exits non-zero on any difference and runs in CI.
5. `npm test` asserts each plan produces exactly its expected rules, no High finding on healthy plans, and the same findings after redaction.

Relative paths in `redact` and `corpus` resolve against the folder `npm run` was started from. With `npm --prefix <repo>`, that is the repository root, so pass absolute paths.

## Privacy

1. Parsing, analysis and redaction run in a Web Worker in the page; nothing is sent to a server. The production CSP (`connect-src 'self'`) blocks connections to other origins.
2. Markdown export redacts literals and parameter values by default; the redacted `.sqlplan` export strips literals, comments and parameter values, and can rename objects.
3. No analytics are included.
4. The browser tests fail if the page requests anything from another origin.
