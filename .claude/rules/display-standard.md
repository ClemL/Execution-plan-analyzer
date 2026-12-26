---
paths:
  - "apps/web/src/lib/display.ts"
  - "apps/web/public/boot.js"
  - "apps/web/src/components/DisplaySettings.tsx"
  - "apps/web/index.html"
---

# Display settings: the standard shared by the owner's apps

The owner's apps (climbing-training, csv-analysis, md-notebook, release-logs, vercel-prompts, MtgaDash, ZipToContext,
and Execution-plan-analyzer) offer the same display settings in the same place. A change to the standard is made in
all of them.

- One entry point: a gear in the header named "Display settings" (`aria-label`), with a `title` listing what it holds.
- Sections in this order: Theme, Layout, Header, Density, Text size, Button size, the app's own display settings,
  Install as an app, This screen, Usage report, Keyboard shortcuts, Reset display settings (omitting sections an app
  does not have).
- Keyboard shortcuts is a button that opens a dialog listing every shortcut by section; `?` and `F1` open it too
  (`STANDARD.help` in `apps/web/src/lib/hotkeys.ts`).
- Themes start with the shared five, in this order and with these ids: System (`system`, the default: Light or Dark
  by the device), Light (`light`), Dark (`dark`), OLED (`oled`) and High contrast (`contrast`).
- The shared five take their colours from `apps/web/src/palette.css` (`--{light,dark,oled,contrast}-*` tokens),
  identical across repos; each app maps its own variable names onto them. Change a colour there in every copy, and
  keep text at 4.5:1 (High contrast 7:1) on its background.
- Fonts are the system's: `var(--font-sans)` (Segoe UI Variable) for the interface and `var(--font-mono)` (Cascadia
  Code, Consolas) for code, both from `palette.css`. No web fonts.
- The app's own looks follow the shared five, in this order: Terminal (`terminal`), Paper (`paper`) and Fluent
  (`fluent`), from `looks.css`.
- Header, after Theme: Standard (`standard`, the default) or Compact (`compact`), set as `data-header` before first
  paint.
- The command palette opens from the header's search box and with `Ctrl+K` or `Ctrl+Shift+P`, and lists every action
  with its key. A new action or setting is also a palette command.
- Density ids are `compact`, `normal` (the default) and `cozy`; labels Compact, Normal, Cozy.
- Text sizes are `75`, `90`, `100` (the default), `115` and `130`.
- Button size, right after Text size: ids `auto` (the default: density and pointer decide), `medium` (32px) and
  `small` (24px, the WCAG 2.2 minimum), set as `data-buttons` by the boot script.
- Renaming a stored id needs a migration in the boot script and wherever the setting is read, so a saved value keeps
  working; test it.

Here: the gear is `DisplaySettings`, and its sections run Theme, Header, Density, Text size, Button size, This screen,
Keyboard shortcuts, and Reset display settings. System follows the device between Light and Dark.
