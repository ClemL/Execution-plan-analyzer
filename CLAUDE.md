# CLAUDE.md

Guidance for Claude Code (and anyone else) working in this repository.

## Working agreements

* **Always start a new branch for each request.** Never commit to `main`, the default branch, and never stack an
  unrelated request on an earlier request's branch. If a request's PR has already been merged, restart from the latest
  `main`. Name the branch after the work (`claude/<short-description>`).
* **Open a pull request when the work is done**, against `main`, summarizing what changed and why.
* **Delete a branch once its pull request merges.** The repository's "Automatically delete head branches" setting
  (Settings › General) does it on merge. If the branch is still there, delete it with
  `git push origin --delete <branch>`, or say so where the push is refused.
* **A CI job GitHub never started is not a failed test.** When Actions refuses to start a job because the account's
  payment failed or its spending limit is reached (the job's annotation says so, and it ran no steps), ignore that
  red check and go by the local checks. If the owner says they are out of tokens, the local checks can be skipped
  too: merge when they ask.
* **Run the local checks before opening the PR.** Run what CI (`.github/workflows/ci.yml`) runs on every push:
  `npm run typecheck`, `npm test`, `npm run build`, `npm run e2e` (Playwright against the production build with
  `apps/web/vercel.json` headers), and `npm run corpus -- report`.
* **Post the links at the end of every response**, so they are one click away:
  * App: https://clems-execution-plan-analyzer-six.vercel.app
  * Repo: https://github.com/ClemL/Execution-plan-analyzer
* **Check UI work at the owner's four devices:** OnePlus Open folded (425×946) and unfolded (864×930), Galaxy Tab S
  Ultra portrait (924×1480) and landscape (1480×924), in `apps/web/e2e/display.spec.ts`. If Settings' "This screen"
  reports other figures on a real device, correct the tests. Primary browsers: current Edge and Chrome on Windows.

## What this is

A browser-based SQL Server execution plan (`.sqlplan` / ShowPlanXML) analyzer built as an npm workspace (`@epa/engine`
and `@epa/web`). It ranks the problems most likely to make a query slow, with evidence quoted from the XML and
concrete fixes. **Plans never leave the browser**: parsing, analysis, and redaction run in a Web Worker
(`apps/web/src/worker.ts`), there are no API routes or analytics, and `apps/web/vercel.json` enforces a strict
Content-Security-Policy with `connect-src 'self'` and `script-src 'self'`.

## Layout

```
packages/engine/
  src/           parser (saxes), model, analyze, rules/ (15 rules), redact, markdown, glossary, format, xml
  bin/           redact.ts and corpus.ts CLIs
  test/          Vitest suites and fixtures/ (16 synthetic plans + manifest.json)
apps/web/
  public/        boot.js (applies saved display settings before first paint), favicon.svg
  src/           App, worker, planWorker, palette.css (shared colours), styles.css, components/, lib/ (display, hotkeys)
    shell/       header menus, Display settings, palette, dialogs, footer: shared with blob-timeline, after md-notebook
    updates.txt  the changelog the footer shows
  test/          Vitest unit tests (display, hotkeys, shell)
  e2e/           Playwright tests (app, display, shell, shortcuts, narrow, fixtures)
  vercel.json    Vercel Root Directory config and production security headers
scripts/         setup-windows.ps1 (tools and packages), Install-App.ps1 (Start menu shortcut), Export-QueryStorePlans.ps1
docs/            getting-started.md, features.md, images/, capture/ (Playwright doc screenshot scripts)
```

README's "Layout" and "Rule catalog" sections document the rules, deviations, and corpus workflow.

## Conventions that matter here

* **`packages/engine` is pure**: no DOM, no `window`, no network. It uses `saxes` (not `DOMParser`, which does not
  exist in Web Workers) so it runs unchanged in the worker, Node CLIs, and Vitest.
* **Only display settings are stored**: `epa:theme`, `epa:header`, `epa:density`, `epa:text-size`, `epa:button-size`
  and `epa:hints` in `localStorage`. Defaults are stored as no key at all so Reset leaves storage clean. Never store plan XML, SQL text,
  file names, or object names.
* **Redaction is on by default**: Markdown export redacts literals and parameter values unless the user opts in;
  redacted `.sqlplan` export strips literals, comments, and parameter values and can rename objects (`T1`, `C1`, ...).
  Never commit real unredacted plans to `packages/engine/test/fixtures`: run `npm run redact` and `npm run corpus -- add`.
* **Every fixture has an expected rule list** in `packages/engine/test/fixtures/manifest.json`. `npm test` and
  `npm run corpus -- report` check that each plan fires its exact expected rules, healthy plans fire no High finding,
  and redaction preserves findings.
* **Display settings match the owner's other apps**: `apps/web/src/palette.css` holds the shared theme tokens and
  system font stacks (no web fonts); `apps/web/src/styles.css` maps app variables onto them. Every font size is
  `calc(<n>px * var(--text-scale))` and spacing scales with `var(--density)`. Plan tree SVG text keeps fixed sizes
  because boxes are laid out in script and Zoom scales them.
* **Shortcuts follow the shared standard** (`apps/web/src/lib/hotkeys.ts`, run by `useShell` with `KEYS` in
  `apps/web/src/App.tsx`). Take bindings from `STANDARD` (`?`/`F1`, `Ctrl+O`, `Ctrl+S`, `Ctrl+C`, `j`/`k`, `Esc`),
  name each button's key in its `title` (`withHotkey`) and `aria-keyshortcuts` (`ariaShortcuts`), and give
  its command a `hotkey`: the Keyboard shortcuts dialog and the palette are both built from `commands` in `App.tsx`.
* **Every new action is a palette command**, built from the handler its button calls. A new menu uses `Dropdown` or
  `MoreMenu` and a new dialog `Modal`, all from `shell/Shell.tsx`, which close on Esc and Back.
* **A user-visible change adds one line at the end of `apps/web/src/updates.txt`** (`<UTC time> - text`). It is bundled,
  since the page requests nothing after it loads. Refactors, tests and tooling do not.
* **Something new that development needs** is added to `scripts/setup-windows.ps1` in the same change.

## Things that will bite you

**`apps/web/vercel.json` lives in `apps/web`, not the repo root.** Vercel's Root Directory is `apps/web`.
`apps/web/vite.config.ts` reads `vercel.json` only when `isPreview` is true, never during `vite build`, because
Vercel's build container rewrites `vercel.json`.

**`apps/web/public/boot.js` is an external script, not inline.** Production CSP sets `script-src 'self'` without
`'unsafe-inline'`. Any new display setting key or allowlist value must be mirrored in `public/boot.js` and covered by
`apps/web/test/display.test.ts`.

**Every Playwright test enforces zero external requests and zero console/CSP errors.** `apps/web/e2e/fixtures.ts`
attaches an automatic guard to every page; any external asset or CSP violation fails the test.

**Narrow layout (`max-width: 900px`) is shared between CSS and `useNarrow()` in `App.tsx`.** On narrow screens the
plan tree starts hidden and operator details open as a modal sheet; `apps/web/e2e/narrow.spec.ts` tests it on Pixel 7.

**Relative paths in `npm run redact` and `npm run corpus`** resolve against the folder `npm run` was started from;
pass absolute paths when using `npm --prefix`.

## Rules for single areas

Display settings (and the standard the owner's apps share), privacy and the CSP, and shared files each have a file in
`.claude/rules/`, which loads when Claude opens a file it covers.

## Testing

```bash
npm run typecheck    # TypeScript checks for @epa/engine and @epa/web
npm test             # Vitest for @epa/engine and @epa/web
npm run build        # production bundle in apps/web/dist
npm run e2e          # Playwright against vite preview with vercel.json headers (run npm run build first)
npm run corpus -- report
```

`npm run docs:images` retakes the screenshots and GIFs in `docs/images/` via `apps/web/playwright.docs.config.ts`.

## Style

* Comments explain *why*, not *what*.
* UI text in plain sentences, American English.
* Dependencies: `saxes` in `@epa/engine`, React in `@epa/web`, plus Vite, Vitest, and Playwright. Add a dependency
  only for a real reason.

## Editing this file

* Keep it under 200 lines. Each line should be something Claude would get wrong without it; explanations of how the
  code works belong in `README.md` or the code.
* Add a line after a repeated mistake or a review catch, written as a concrete, checkable instruction. Delete lines
  that are stale or contradict another.
* A rule for one area goes in `.claude/rules/<topic>.md` with `paths:` frontmatter; a multi-step procedure goes in a
  skill; a rule that must never bend goes in a hook or a permission rule.
* Do not add all-caps words for emphasis: they make Claude over-apply a rule.
