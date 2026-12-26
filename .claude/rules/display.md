---
paths:
  - "apps/web/src/styles.css"
  - "apps/web/src/palette.css"
  - "apps/web/public/boot.js"
  - "apps/web/src/lib/display.ts"
  - "apps/web/src/components/DisplaySettings.tsx"
  - "apps/web/test/display.test.ts"
  - "apps/web/e2e/display.spec.ts"
---

# Display settings, sizes and themes

* **Every font size is `calc(<n>px * var(--text-scale))`** and spacing uses `var(--density)` (`compact` 0.7, `cozy`
  1.3). The plan tree's SVG labels keep fixed sizes because boxes are laid out in script and Zoom scales them.
* **Touch targets and Button size**: on a coarse pointer (`@media (hover: none), (pointer: coarse)`), buttons and
  controls (`.btn`, `.stmt-picker select`) are at least 44px tall at Auto in any density. Display settings → Button
  size (`data-buttons="medium"` caps touch/cozy buttons to 32px; `data-buttons="small"` brings buttons/controls to
  24px) sits at the end of `apps/web/src/styles.css` and must outrank every density and touch rule.
* **Display settings are applied before first paint** by `apps/web/public/boot.js` (an external script because
  production CSP sets `script-src 'self'` without `'unsafe-inline'`), reading `epa:theme`, `epa:header`, `epa:density`,
  `epa:text-size`, and `epa:button-size`. Changing how a setting is stored means updating `public/boot.js` and
  `apps/web/test/display.test.ts`.
* **Light, Dark, OLED and High contrast take their colours from `apps/web/src/palette.css`**, shared verbatim with the
  owner's other repos and mapped onto this app's variables in `apps/web/src/styles.css`; never edit a colour there for
  this app alone. System (the default, stored as no key) leaves `data-theme` unset and follows `prefers-color-scheme`.
