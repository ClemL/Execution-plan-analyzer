/** What the shared shell needs to know about this app: its name, links, changelog, settings and keys. */
import updates from "../updates.txt?raw";
import type { Setting } from "./Shell.tsx";

export * from "../lib/display.ts";
export * from "../lib/hotkeys.ts";

/** The version in package.json and the build's time, put here by vite.config.ts. */
declare const __APP_VERSION__: string;
declare const __BUILT_AT__: string;

export const APP: { name: string; version: string; built: string; links: [label: string, href: string][]; updates: string } = {
  name: "Execution Plan Analyzer",
  version: __APP_VERSION__,
  built: __BUILT_AT__,
  links: [["GitHub", "https://github.com/ClemL/Execution-plan-analyzer"]],
  updates,
};

/** Display settings only this app has: none. blob-timeline adds its layouts here. */
export const APP_SETTINGS: readonly Setting[] = [];
