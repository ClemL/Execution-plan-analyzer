# Getting started with Execution Plan Analyzer

Execution Plan Analyzer reads a SQL Server execution plan (`.sqlplan`, the ShowPlanXML that SSMS
saves) and tells you **why the query is slow**: a ranked list of findings, each tied to an operator in
the plan, with the XML that proves it and a fix you can copy.

The plan is parsed in your browser. It is never uploaded.

![A plan with two High findings: a sort that spills to tempdb and a row estimate 229 times too low, beside the plan tree](images/plan.png)

**Other pages:** [Features](features.md) · [README](../README.md)

---

## What you need

- A current version of Edge or Chrome.
- The app: run it locally (below) or open your team's deployment.
- An execution plan. To get one:
  - **Actual plan** (best: it has real row counts, times and spills): in SSMS, press **Ctrl+M**
    (Include Actual Execution Plan), run the query, then right-click the plan and choose **Save
    Execution Plan As…**
  - **Estimated plan** (no runtime counters, but needs no run): **Ctrl+L** in SSMS, then save it.
  - **Many plans at once**: `scripts/Export-QueryStorePlans.ps1` saves the top Query Store plans by
    CPU into `.\results`.

### Run it locally

On Windows, with PowerShell 7:

```powershell
.\scripts\Setup-Dev.ps1 -Start     # http://localhost:5173
```

It installs Node.js if it is missing, then the packages and the test browser. Add `-WhatIf` to see the steps
first. If scripts are blocked on your PC, run `pwsh -ExecutionPolicy Bypass -File .\scripts\Setup-Dev.ps1 -Start`.
By hand, or on another system, `npm ci` and `npm run dev` do the same.

### Install it as an app

Open the app, then the gear, then **Install as an app**. For a PC where the browser does not offer that,
`.\scripts\Install-App.ps1` adds it to the Start menu, in its own window.

## How a plan is read

```mermaid
flowchart LR
    plan[".sqlplan<br/>pasted, dropped or picked"] --> worker
    subgraph worker["Web Worker, in your browser"]
        direction TB
        parse["Parse ShowPlanXML<br/>(UTF-8 or SSMS's UTF-16)"]
        rules["Run 15 rules<br/>per statement"]
        rank["Rank: severity,<br/>then impact"]
        parse --> rules --> rank
    end
    worker --> findings["Findings<br/>evidence + fix"]
    worker --> tree["Plan tree<br/>and operator details"]
    findings --> export["Markdown export<br/>(redacted by default)"]
```

## Your first plan

![Opening a plan file, selecting the first finding, then an operator in the tree](images/first-run.gif)

### 1. Open the plan

Drop the `.sqlplan` file on the page, click the drop zone to choose it (**Ctrl+O**), or paste the XML
into the box and press **Analyze**. **Paste** in the
header (**Ctrl+Shift+V**), or **Ctrl+V** anywhere on the page, analyzes a plan on the clipboard.

No plan to hand? **Try a sample plan** lists sixteen synthetic plans, one per problem family.

![The home page: the drop zone, the paste box and the sample plans](images/home.png)

### 2. Read the statement header

The header sums up the statement: elapsed time, CPU, degree of parallelism, memory grant (and how much
was used), compile time, cardinality estimator model, estimated cost and the top waits.
**Actual plan** or **Estimated plan** says whether runtime counters were captured.

![The statement header of an actual plan](images/statement-header.png)

### 3. Work through the findings

Findings are ranked **High**, **Medium**, **Low**, then by impact. Each one says what happened, in
numbers. **Evidence from the plan XML** shows the attributes behind it, and **Suggested fix** gives
T-SQL to copy.

![A High finding with its evidence and suggested fix](images/finding-evidence.png)

Press `j` and `k` to step through the findings. **Search or run a command** (`/` or **Ctrl+K**) finds a finding,
an operator or a table by name.

### 4. Look at the operator

Clicking a finding selects its operator in the tree and opens its details: estimated against actual
rows, executions, reads, own elapsed time and cost share, and every finding on it.

![The operator details for the Sort that spilled](images/operator-details.png)

### 5. Share it safely

**Export** copies or downloads the findings as Markdown, with literal and parameter values left out
unless you tick them in. **Download .sqlplan** writes a redacted plan, and can rename tables and
columns to T1, C1, so you can send it to someone outside your team.

**⋯ → Print or save the findings as PDF** prints every finding with its evidence and fix. The printout is **not redacted**:
it shows literal and parameter values as the page does.

## Tips for a first week

- **Prefer actual plans.** Five rules need runtime counters (row estimate skew, spills, memory grant,
  parameter sniffing, thread skew); on an estimated plan the app says which ones it skipped.
- **Hover a term** with a dotted underline for a plain-language explanation.
- **Batches**: a plan with several statements gets a statement picker above the header.
- **Press F1** (or `?`) for the keyboard shortcuts.

## Common questions

**Is the plan uploaded?**
No. Parsing, analysis and redaction run in a Web Worker in the page. The production
Content-Security-Policy (`connect-src 'self'`) blocks connections to other origins, and the browser
tests fail if the page requests anything from another origin.

**It found nothing. Is the plan healthy?**
Possibly. "No issues found by the 15 rules" means none of the rules fired; the plan's estimates, memory
use and access paths look reasonable for the statement. The rules cannot see blocking, server load or
anything outside the plan.

**My plan file is in UTF-16.**
That is what SSMS writes. It is read as is.

---

Next: [Features](features.md), the rules, the tree and the exports in detail.
