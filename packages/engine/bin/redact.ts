/**
 * Redact .sqlplan files before they leave the company (test corpus, tickets, vendors).
 *
 *   npm run redact -- <input.sqlplan|folder> [output folder] [--rename]
 *
 * Writes <name>.redacted.sqlplan next to each input, or into the output folder.
 *
 * Relative paths resolve against the folder `npm run` was started from (npm's INIT_CWD).
 * With `npm --prefix <repo>`, that is the repository root, so pass absolute paths there.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { decodePlanBytes, redactPlanXml } from "../src";

const args = process.argv.slice(2);
const rename = args.includes("--rename");
const [input, outDir] = args.filter((a) => !a.startsWith("--"));
if (!input) {
  console.error("Usage: npm run redact -- <input.sqlplan|folder> [output folder] [--rename]");
  process.exit(1);
}

// npm runs workspace scripts from the package folder; resolve paths against where the user ran npm.
const base = process.env.INIT_CWD ?? process.cwd();
const inputPath = resolve(base, input);
if (!existsSync(inputPath)) {
  console.error(`Not found: ${inputPath}`);
  process.exit(1);
}
const files = statSync(inputPath).isDirectory()
  ? readdirSync(inputPath)
      .filter((f) => /\.(sqlplan|xml)$/i.test(f) && !f.includes(".redacted."))
      .map((f) => join(inputPath, f))
  : [inputPath];
const out = outDir ? resolve(base, outDir) : undefined;
if (out) mkdirSync(out, { recursive: true });

for (const file of files) {
  const text = decodePlanBytes(readFileSync(file));
  const r = redactPlanXml(text, { renameObjects: rename });
  const name = `${basename(file, extname(file))}.redacted.sqlplan`;
  const target = out ? join(out, name) : join(resolve(file, ".."), name);
  writeFileSync(target, r.xml, "utf8");
  const s = r.summary;
  console.log(`${target}  literals=${s.literals} parameterValues=${s.parameterValues} comments=${s.comments} renamed=${s.renamedObjects}`);
}
