/**
 * Redact .sqlplan files before they leave the company (test corpus, tickets, vendors).
 *
 *   npm run redact -- <input.sqlplan|folder> [output folder] [--rename]
 *
 * Writes <name>.redacted.sqlplan next to each input, or into the output folder.
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { decodePlanBytes, redactPlanXml } from "../src";

const args = process.argv.slice(2);
const rename = args.includes("--rename");
const [input, outDir] = args.filter((a) => !a.startsWith("--"));
if (!input) {
  console.error("Usage: npm run redact -- <input.sqlplan|folder> [output folder] [--rename]");
  process.exit(1);
}

const inputPath = resolve(input);
const files = statSync(inputPath).isDirectory()
  ? readdirSync(inputPath)
      .filter((f) => /\.(sqlplan|xml)$/i.test(f) && !f.includes(".redacted."))
      .map((f) => join(inputPath, f))
  : [inputPath];
if (outDir) mkdirSync(resolve(outDir), { recursive: true });

for (const file of files) {
  const text = decodePlanBytes(readFileSync(file));
  const r = redactPlanXml(text, { renameObjects: rename });
  const name = `${basename(file, extname(file))}.redacted.sqlplan`;
  const target = outDir ? join(resolve(outDir), name) : join(resolve(file, ".."), name);
  writeFileSync(target, r.xml, "utf8");
  const s = r.summary;
  console.log(`${target}  literals=${s.literals} parameterValues=${s.parameterValues} comments=${s.comments} renamed=${s.renamedObjects}`);
}
