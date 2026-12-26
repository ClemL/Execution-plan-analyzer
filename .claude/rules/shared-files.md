---
paths:
  - "apps/web/src/palette.css"
  - "apps/web/src/lib/hotkeys.ts"
  - "apps/web/test/hotkeys.test.ts"
  - "apps/web/src/shell/*"
  - "scripts/setup-windows.ps1"
  - "apps/web/src/looks.css"
---

# Files shared with the owner's other apps

**These files are shared verbatim with ZipToContext and the owner's other apps:**

- `apps/web/src/palette.css` (the shared themes' colour tokens and system font stacks, variables only): identical in
  csv-analysis, md-notebook, release-logs, vercel-prompts, and ZipToContext (`app/palette.css`), blob-timeline
  (`packages/ui/src/palette.css`), notepad-zero
  (`packages/core/src/palette.css`), excel-lite (`src/palette.css`), and here (`apps/web/src/palette.css`).
- `apps/web/src/lib/hotkeys.ts` (and its tests in `apps/web/test/hotkeys.test.ts`, differing only in the test runner's
  import): identical in csv-analysis, md-notebook, release-logs, vercel-prompts, ZipToContext (`lib/hotkeys.ts`),
  blob-timeline (`packages/ui/src/hotkeys.ts`), and here.

Keep these files byte-identical and free of app-specific imports, and update every copy together when a shared change
is needed.

## The `shell/` folder

`apps/web/src/shell/` is md-notebook's header, menus, Display settings, command palette, dialogs and footer for a Vite app.
`Shell.tsx` (header menus, Display settings, the palette, dialogs, footer) and `shell.css` are identical here and in blob-timeline (`packages/ui/src/shell/`); `backToClose.ts`, `changelog.ts`,
`commands.ts`, `easternTime.ts` and `install.ts` are identical in md-notebook too (`app/` and `lib/`). Only `app.ts`
is this app's own: its name, version, links, changelog, and which `display.ts` and `hotkeys.ts` the shell uses. Put
anything app-specific there or in the app, not in the shared files, and change every copy together.

`looks.css` (the colours of Terminal, Paper and Fluent; variables only) is identical in Execution-plan-analyzer,
blob-timeline, excel-lite, Local-zero-sql and notepad-zero. The last three draw their header and palette from their own
copies of `chrome.css` and `CommandPalette`; here `shell/` does that work.

`scripts/setup-windows.ps1` has the same switches in every one of the owner's repositories; only the tools and commands
it runs differ.
