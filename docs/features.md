# Execution Plan Analyzer features

A tour of what the analyzer does, with pictures. New to it? Start with
[Getting started](getting-started.md). The [README](../README.md) has the rule thresholds and the
design decisions.

## Contents

- [How it works](#how-it-works)
- [Findings](#findings)
- [The rules](#the-rules)
- [The plan tree](#the-plan-tree)
- [Operator details and the glossary](#operator-details-and-the-glossary)
- [Batches and statements](#batches-and-statements)
- [Exporting and redacting](#exporting-and-redacting)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Search and commands](#search-and-commands)
- [Display settings and themes](#display-settings-and-themes)
- [Phones and narrow screens](#phones-and-narrow-screens)
- [The sample corpus](#the-sample-corpus)

---

## How it works

```mermaid
flowchart TB
    subgraph page["Browser tab"]
        ui["Page<br/>findings, tree, details"]
        subgraph worker["Web Worker"]
            parse["saxes streaming parser<br/>→ typed plan model"]
            rules["15 rules<br/>one pure function each"]
            rank["Rank<br/>severity, then impact score"]
            redact["Redaction<br/>literals, comments, parameters, names"]
        end
        ui -- "plan XML" --> parse --> rules --> rank -- "findings" --> ui
        ui -- "export" --> redact
    end
    server["Any other origin"]
    ui -. "blocked by connect-src 'self'" .-> server
```

The engine (`packages/engine`) has no DOM dependency, so the same code runs in the worker, in Node for
the tests and in the corpus tools. A 15,000-operator plan loads in under a second; the tree draws only
what is on screen.

## Findings

Each finding names the problem in numbers, links to its operator, and carries the evidence from the
XML and a suggested fix. Findings are ranked by severity, then by an impact score: 60% the operator's
share of the statement's time (or cost, on an estimated plan) and 40% how far past the rule's threshold
it is.

![Stepping through findings with j and k](images/findings.gif)

![A finding with its evidence and fix](images/finding-evidence.png)

## The rules

| Rule | Severity | Needs an actual plan |
| --- | --- | --- |
| Implicit conversion | High (Medium for cardinality-only) | No |
| No join predicate | High | No |
| Row estimate skew | High | Yes |
| Spill to tempdb | High | Yes |
| Memory grant misfit | Medium | Yes |
| Parameter sniffing | Medium | Yes |
| Key lookup at volume | Medium | No |
| Scan with residual predicate | Medium (Low on columnstore) | No |
| Nested loops over a large input | Medium | No |
| Eager index spool | Medium | No |
| Scalar UDF | Medium | No |
| Missing or stale statistics | Medium | No |
| Optimizer timeout | Low | No |
| Missing index request | Low | No |
| Parallel thread skew | Low | Yes |

The rules also understand batch mode, adaptive joins, columnstore, row goals, Parameter Sensitive
Plan variants (SQL Server 2022), cursors and 2014-era plans. Every threshold can be overridden through
the engine API; the README lists the defaults.

## The plan tree

The tree reads right to left, as in SSMS, with arrows scaled by rows. Each operator shows its own time
and share, actual against estimated rows, and a badge for each finding on it. Zoom with **−**, **+**
and **Fit**.

![A batch-mode plan over columnstore: hash match, adaptive join, columnstore and clustered index scans](images/plan-tree-batch.png)

## Operator details and the glossary

Clicking an operator, or a finding, opens its details: rows and cost, executions, reads, own elapsed
time, CPU, execution mode, output columns, warnings and the findings on it.

![Operator details](images/operator-details.png)

Terms with a dotted underline (operators, warnings, rule names) explain themselves on hover.

<img src="images/glossary.png" alt="The glossary tip for spill-to-tempdb" width="420">

## Batches and statements

A plan with several statements gets a picker above the header, listing each statement with its time
and finding count.

![The statement picker on a multi-statement batch](images/statement-picker.png)

## Exporting and redacting

**Export** offers:

- **Findings as Markdown**: this statement or all of them, copied (**Ctrl+C**) or downloaded
  (**Ctrl+S**) as `<plan>_findings_yyyyMMdd_HHmm.md`. Literal and parameter values are left out unless
  ticked in.
- **Redacted plan**: a `.sqlplan` with literals, comments and parameter values removed, optionally
  with tables, columns and indexes renamed to T1, C1.

<img src="images/export.png" alt="The Export menu" width="480">

The same redaction runs from the command line: `npm run redact -- .\results --rename`.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| **/**, **Ctrl+K**, **Ctrl+Shift+P** | Search or run a command |
| **?**, **F1** | Keyboard shortcuts |
| **Ctrl+O** | Open a plan file |
| **Ctrl+Shift+V**, or **Ctrl+V** outside a text box | Analyze a plan on the clipboard |
| **j**, **k** | Next and previous finding |
| **Ctrl+C** | Copy the findings as Markdown |
| **Ctrl+S** | Download the findings as Markdown |
| **Esc** | Close a dialog, a menu or the operator details |

<img src="images/shortcuts.png" alt="The Keyboard shortcuts dialog" width="480">

The keys follow the standard shared with the other apps of this family (md-notebook, CSV Inspector,
Release Log Analytics, ZipToContext, excel lite and Scratchpad).

## Search and commands

**Search or run a command** in the header runs any action by name and finds what is in the open plan: findings,
operators, statements, and the sample plans. A query that starts with `?` lists only the actions with a key.
The **⋯** menu holds the less common ones, such as **Print or save the findings as PDF**.

## Display settings and themes

The gear holds the theme (System, Light, Dark, OLED, High contrast, Terminal, Paper, Fluent), the header
(Standard or Compact), density, text size, button size, the shortcut hints, installing as an app, this
screen's size, the keyboard shortcuts and a reset. Choices are kept in this browser and applied before the first
paint.

<img src="images/display-settings.png" alt="Display settings" width="420">

![A key lookup plan in the Dark theme, with the operator details open](images/theme-dark.png)

## Phones and narrow screens

On a narrow screen the findings come first, the tree is one button away (**Show plan tree**), and
operator details open as a sheet.

<img src="images/phone.png" alt="The analyzer on a folded phone, 425 pixels wide" width="320">

## The sample corpus

`packages/engine/test/fixtures` holds sixteen synthetic plans, each with the rules it should fire in
`manifest.json`. They are the samples on the home page and the tests' ground truth. `npm run corpus`
adds a real, redacted plan with what you know is wrong with it, and `npm run corpus -- report` lists
every difference between the expected and the fired rules. The README describes the process.
