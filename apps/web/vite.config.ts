import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

interface VercelJson {
  headers?: { source: string; headers: { key: string; value: string }[] }[];
}

/**
 * `vite preview` serves the same security headers as production (apps/web/vercel.json), so the browser
 * tests fail if a change needs a resource the Content-Security-Policy blocks.
 * Read only for preview: Vercel's build container rewrites vercel.json, so `vite build` must not depend on it.
 */
function productionHeaders(): Record<string, string> {
  const vercel = JSON.parse(readFileSync(new URL("./vercel.json", import.meta.url), "utf8")) as VercelJson;
  const headers = (vercel.headers ?? []).flatMap((h) => h.headers);
  if (!headers.some((h) => h.key === "Content-Security-Policy")) {
    throw new Error("vercel.json has no Content-Security-Policy header; preview would not match production.");
  }
  return Object.fromEntries(headers.map((h) => [h.key, h.value]));
}

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

export default defineConfig(({ isPreview }) => ({
  plugins: [react()],
  // The footer's version and build time (src/shell/app.ts).
  define: { __APP_VERSION__: JSON.stringify(version), __BUILT_AT__: JSON.stringify(new Date().toISOString()) },
  worker: { format: "es" },
  build: {
    target: "es2022",
    sourcemap: false,
    chunkSizeWarningLimit: 800,
  },
  preview: {
    port: 4173,
    strictPort: true,
    headers: isPreview ? productionHeaders() : undefined,
  },
}));
