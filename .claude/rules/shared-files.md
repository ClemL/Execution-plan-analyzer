---
paths:
  - "apps/web/src/palette.css"
  - "apps/web/src/lib/hotkeys.ts"
  - "apps/web/test/hotkeys.test.ts"
  - "apps/web/src/looks.css"
  - "apps/web/src/chrome.css"
  - "apps/web/src/components/CommandPalette.tsx"
  - "apps/web/src/lib/commands.ts"
  - "apps/web/src/backToClose.ts"
---

# Files shared with the owner's other apps

**These files are shared verbatim with ZipToContext and the owner's other apps:**

- `apps/web/src/palette.css` (the shared themes' colour tokens and system font stacks, variables only): identical in
  csv-analysis, md-notebook, release-logs, and ZipToContext (`app/palette.css`), notepad-zero
  (`packages/core/src/palette.css`), excel-lite (`src/palette.css`), and here (`apps/web/src/palette.css`).
- `apps/web/src/lib/hotkeys.ts` (and its tests in `apps/web/test/hotkeys.test.ts`, differing only in the test runner's
  import): identical in csv-analysis, md-notebook, release-logs, ZipToContext (`lib/hotkeys.ts`), and here.

Keep these files byte-identical and free of app-specific imports, and update every copy together when a shared change
is needed.

## The md-notebook look

md-notebook is the reference for how the owner's apps look and work. Execution-plan-analyzer, excel-lite,
Local-zero-sql and notepad-zero share these files; a change to one is made in all four:

- `apps/web/src/looks.css`: the colours and fonts of Terminal, Paper and Fluent (`--terminal-*`, `--paper-*`, `--fluent-*`), taken from
  md-notebook's `app/themes.css`. Variables only; the app's own stylesheet maps them, as it maps `palette.css`.
- `apps/web/src/chrome.css`: the header's search box, the command palette, the skip link and `kbd`, drawn from `--ui-*`
  variables the app sets.
- `apps/web/src/components/CommandPalette.tsx`: the palette itself (the same markup in the apps that use React components for it).
- `apps/web/src/lib/commands.ts`: the palette's filter, identical to md-notebook's `lib/commands.ts`.
- `apps/web/src/backToClose.ts`: Back closes an open menu or dialog; md-notebook's `app/backToClose.ts` without its
  `"use client"` line. A new menu or dialog calls `useBackToClose(open, close)`.
