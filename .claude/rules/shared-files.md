---
paths:
  - "apps/web/src/palette.css"
  - "apps/web/src/lib/hotkeys.ts"
  - "apps/web/test/hotkeys.test.ts"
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
