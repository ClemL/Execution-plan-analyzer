/**
 * Manage the sample plan corpus that calibrates the rules.
 *
 *   npm run corpus -- add <plan.sqlplan> --note "what is known to be wrong" [--expect rule-a,rule-b] [--healthy]
 *   npm run corpus -- report [--verbose]
 *
 * `add` refuses plans that still contain literals, parameter values or real object names:
 * the repository is public. Run `npm run redact -- <file> --rename` first.
 * `report` lists, per plan, the rules expected vs. fired and the numbers behind each finding,
 * which is what you read when calibrating thresholds.
 *
 * Relative paths resolve against the folder `npm run` was started from (npm's INIT_CWD).
 * With `npm --prefix <repo>`, that is the repository root, so pass absolute paths there.
 */
import { copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { analyzePlan, checkRedaction, decodePlanBytes, parsePlan, RULES, RULES_BY_ID } from "../src";

// EPA_FIXTURES points the tool at another corpus folder (used to try it without touching the repository).
const FIXTURES = process.env.EPA_FIXTURES
  ? resolve(process.env.INIT_CWD ?? process.cwd(), process.env.EPA_FIXTURES)
  : join(dirname(fileURLToPath(import.meta.url)), "..", "test", "fixtures");
const MANIFEST = join(FIXTURES, "manifest.json");
const base = process.env.INIT_CWD ?? process.cwd();

interface Entry {
  file: string;
  note: string;
  actual: boolean;
  expect: string[];
  [k: string]: unknown;
}

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const readManifest = () => JSON.parse(readFileSync(MANIFEST, "utf8")) as { $comment?: string; plans: Entry[] };

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

function add() {
  const input = args[1];
  const note = option("note");
  if (!input || input.startsWith("--")) fail("Usage: npm run corpus -- add <plan.sqlplan> --note \"...\" [--expect a,b] [--healthy]");
  if (!note) fail("--note is required: one line on what is known to be wrong (or 'Healthy: ...').");
  const path = resolve(base, input);
  if (!existsSync(path)) fail(`Not found: ${path}`);
  const text = decodePlanBytes(readFileSync(path));
  const { plan, tree } = parsePlan(text);

  const check = checkRedaction(tree);
  if (!check.ok) {
    fail(`Refusing: the plan still contains literals or parameter values (the repository is public).\n  ${check.literals.slice(0, 5).join("\n  ")}\nRun: npm run redact -- "${input}" --rename`);
  }
  if (check.names.length && !flag("allow-names")) {
    fail(`Refusing: object names are not renamed: ${check.names.slice(0, 8).join(", ")}${check.names.length > 8 ? ", ..." : ""}\nRun: npm run redact -- "${input}" --rename   (or pass --allow-names for names you may publish)`);
  }

  const fired = [...new Set(analyzePlan(plan).findings.map((f) => f.ruleId))].sort();
  let expect: string[];
  if (flag("healthy")) expect = [];
  else if (option("expect")) {
    expect = option("expect")!.split(",").map((s) => s.trim()).filter(Boolean);
    const unknown = expect.filter((r) => !RULES_BY_ID[r]);
    if (unknown.length) fail(`Unknown rule id(s): ${unknown.join(", ")}\nKnown: ${RULES.map((r) => r.id).join(", ")}`);
  } else {
    fail(`Say what the plan should produce: --expect rule-a,rule-b or --healthy.\nThe engine currently fires: ${fired.join(", ") || "(nothing)"}`);
  }

  const m = readManifest();
  const next = Math.max(0, ...readdirSync(FIXTURES).map((f) => Number(/^(\d+)-/.exec(f)?.[1] ?? 0))) + 1;
  const slug = basename(path).replace(/\.redacted/, "").replace(/\.(sqlplan|xml)$/i, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const file = `${String(next).padStart(2, "0")}-real-${slug}.sqlplan`;
  copyFileSync(path, join(FIXTURES, file));
  m.plans.push({ file, note, actual: plan.isActual, expect });
  writeFileSync(MANIFEST, JSON.stringify(m, null, 2) + "\n");
  console.log(`Added ${file} (${plan.isActual ? "actual" : "estimated"}, ${plan.statements.length} statement(s)).`);
  const missing = expect.filter((r) => !fired.includes(r));
  const extra = fired.filter((r) => !expect.includes(r));
  if (missing.length || extra.length) {
    console.log(`The engine does not match yet; npm test will fail until thresholds or rules change.`);
    if (missing.length) console.log(`  missed: ${missing.join(", ")}`);
    if (extra.length) console.log(`  extra:  ${extra.join(", ")}`);
  } else console.log("The engine already produces exactly the expected findings.");
}

function report() {
  const verbose = flag("verbose");
  const m = readManifest();
  const fires = new Map<string, number>();
  let mismatches = 0;
  for (const e of m.plans) {
    const { plan } = parsePlan(readFileSync(join(FIXTURES, e.file), "utf8"));
    const r = analyzePlan(plan);
    const fired = [...new Set(r.findings.map((f) => f.ruleId))].sort();
    fired.forEach((id) => fires.set(id, (fires.get(id) ?? 0) + 1));
    const missing = e.expect.filter((x) => !fired.includes(x));
    const extra = fired.filter((x) => !e.expect.includes(x));
    const ok = !missing.length && !extra.length;
    if (!ok) mismatches++;
    console.log(`${ok ? "OK  " : "DIFF"} ${e.file}${e.file.includes("-real-") ? "" : "  (synthetic)"}`);
    console.log(`     ${e.note}`);
    if (missing.length) console.log(`     missed: ${missing.join(", ")}`);
    if (extra.length) console.log(`     extra:  ${extra.join(", ")}`);
    for (const f of r.findings) {
      console.log(`     [${f.severity.padEnd(6)}] ${f.ruleId} @${f.nodeId}  ${f.title}`);
      if (verbose) for (const [k, v] of Object.entries(f.evidence)) console.log(`              ${k}: ${String(v).slice(0, 140)}`);
    }
  }
  console.log(`\n${m.plans.length} plans, ${mismatches} mismatch(es), ${m.plans.filter((p) => p.file.includes("-real-")).length} real.`);
  console.log("Plans each rule fired on:");
  for (const rule of RULES) console.log(`  ${String(rule.number).padStart(2)} ${rule.id.padEnd(28)} ${fires.get(rule.id) ?? 0}`);
  if (mismatches) process.exitCode = 1;
}

if (args[0] === "add") add();
else if (args[0] === "report") report();
else fail("Usage: npm run corpus -- add <plan.sqlplan> --note \"...\" --expect a,b | --healthy\n       npm run corpus -- report [--verbose]");
