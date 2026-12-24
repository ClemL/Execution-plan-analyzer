---
paths:
  - "apps/web/vercel.json"
  - "apps/web/vite.config.ts"
  - "apps/web/index.html"
  - "apps/web/e2e/fixtures.ts"
  - "packages/engine/src/redact.ts"
  - "packages/engine/src/markdown.ts"
  - "packages/engine/bin/corpus.ts"
  - "packages/engine/bin/redact.ts"
---

# Privacy and the Content-Security-Policy

Nothing the person opens, pastes, or drops leaves the browser: parsing, analysis, and redaction run in a Web Worker,
with no API routes, no analytics, and `connect-src 'self'` in `apps/web/vercel.json`. Adding any external origin is a
decision for the owner, not a change to make in passing.

* **Production headers are defined in `apps/web/vercel.json`** (including `script-src 'self'`, `connect-src 'self'`,
  `worker-src 'self' blob:`, `frame-ancestors 'none'`). `apps/web/vite.config.ts` serves those exact headers during
  `vite preview` (`isPreview` only — never during `vite build`, because Vercel rewrites `vercel.json`).
* **Playwright enforces the local-only contract**: `apps/web/e2e/fixtures.ts` fails any test that triggers an external
  request, a console error, an uncaught page error, or a CSP violation.
* **Redaction protects shared plans and reports**: Markdown export redacts literals and parameter values by default;
  `npm run corpus -- add` refuses fixtures that still contain literals, parameter values, or real object names. Never
  commit an unredacted real plan to the repository.
