import { cloneTree, parseXml, serializeXml, walk, type XmlElement } from "./xml";

/**
 * Redaction for plans that leave the browser (share links, LLM calls, test corpus).
 *
 * Always: replaces string, numeric and binary literals in statement text and
 * expressions, replaces compiled/runtime parameter values with stable tokens
 * (so "compiled differs from runtime" survives), and blanks comments.
 * Optionally: renames databases, schemas, tables, indexes, statistics, columns,
 * functions and procedures to D1, S1, T1, IX1, ST1, C1, F1, P1.
 */
export interface RedactOptions {
  renameObjects?: boolean;
}

export interface RedactSummary {
  literals: number;
  parameterValues: number;
  comments: number;
  renamedObjects: number;
}

export interface RedactResult {
  xml: string;
  tree: XmlElement;
  summary: RedactSummary;
  /** original (unbracketed) name -> token; empty unless renameObjects. */
  renames: Record<string, string>;
}

/** Attributes whose value is SQL text that can contain literals. */
const TEXT_ATTRS = new Set([
  "StatementText",
  "ScalarString",
  "Expression",
  "ConstValue",
  "ParameterizedText",
  "FunctionName",
  "ProcName",
  "CursorName",
]);
const PARAM_VALUE_ATTRS = new Set(["ParameterCompiledValue", "ParameterRuntimeValue", "ParameterValue"]);
const KEEP_SCHEMAS = new Set(["dbo", "sys", "information_schema"]);

/** Type names whose (n) / (p,s) arguments are lengths, not data. */
const TYPE_WORDS = new Set([
  "char", "varchar", "nchar", "nvarchar", "binary", "varbinary", "decimal", "numeric",
  "datetime2", "datetimeoffset", "time", "float",
]);

/** Words never renamed in free text even when an object has the same name. */
const SQL_WORDS = new Set(
  (
    "select from where and or not in is null join inner outer left right full cross apply on as by order group having top distinct " +
    "insert update delete merge into values set exec execute declare begin end if else case when then with option union all exists " +
    "like between convert cast convert_implicit isnull coalesce count sum min max avg date time datetime int bigint smallint tinyint bit " +
    "char varchar nchar nvarchar decimal numeric float real money text ntext xml image uniqueidentifier key index table view procedure " +
    "function return returns output nolock recompile asc desc over partition row rows range first next only offset fetch percent"
  ).split(" "),
);

class Renamer {
  readonly map = new Map<string, string>();
  private counters: Record<string, number> = {};
  add(name: string | undefined, prefix: string): void {
    const key = norm(name);
    if (!key || this.map.has(key) || key.startsWith("@")) return;
    if (prefix === "S" && KEEP_SCHEMAS.has(key)) return;
    this.counters[prefix] = (this.counters[prefix] ?? 0) + 1;
    this.map.set(key, `${prefix}${this.counters[prefix]}`);
  }
  get(name: string): string | undefined {
    return this.map.get(norm(name));
  }
}

const norm = (s: string | undefined) => (s ?? "").replace(/^\[|\]$/g, "").trim().toLowerCase();

const isWordChar = (ch: string | undefined) => !!ch && /[A-Za-z0-9_@#$]/.test(ch);

interface TextStats {
  literals: number;
  comments: number;
}

/**
 * Replace literals in a fragment of T-SQL. Identifiers in [brackets] and
 * words are kept unless a renamer maps them.
 */
export function redactText(text: string, renamer?: { get(name: string): string | undefined }, stats?: TextStats): string {
  let out = "";
  let i = 0;
  const n = text.length;
  let prevToken = "";
  let keepNumbersDepth = -1;
  let depth = 0;
  const lit = () => stats && stats.literals++;
  while (i < n) {
    const ch = text[i];
    const next = text[i + 1];
    const prev = text[i - 1];
    // Comments
    if (ch === "-" && next === "-") {
      const end = text.indexOf("\n", i);
      out += "-- [redacted]";
      if (stats) stats.comments++;
      i = end < 0 ? n : end;
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      out += "/* [redacted] */";
      if (stats) stats.comments++;
      i = end < 0 ? n : end + 2;
      continue;
    }
    // Bracketed identifier
    if (ch === "[") {
      let j = i + 1;
      let name = "";
      while (j < n) {
        if (text[j] === "]" && text[j + 1] === "]") {
          name += "]";
          j += 2;
          continue;
        }
        if (text[j] === "]") break;
        name += text[j++];
      }
      const mapped = renamer?.get(name);
      out += `[${mapped ?? name}]`;
      prevToken = name.toLowerCase();
      i = j + 1;
      continue;
    }
    // String literal (optionally N-prefixed)
    if (ch === "'" || ((ch === "N" || ch === "n") && next === "'" && !isWordChar(prev))) {
      const prefix = ch === "'" ? "" : ch;
      let j = i + (prefix ? 2 : 1);
      while (j < n) {
        if (text[j] === "'" && text[j + 1] === "'") {
          j += 2;
          continue;
        }
        if (text[j] === "'") break;
        j++;
      }
      out += `${prefix}'?'`;
      lit();
      prevToken = "'";
      i = j + 1;
      continue;
    }
    // Binary literal
    if (ch === "0" && (next === "x" || next === "X") && !isWordChar(prev)) {
      let j = i + 2;
      if (text[j] === "?") j++; // already redacted
      else while (j < n && /[0-9a-fA-F]/.test(text[j])) j++;
      out += "0x?";
      lit();
      prevToken = "0x";
      i = j;
      continue;
    }
    // Number
    if ((/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(next ?? ""))) && !isWordChar(prev) && prev !== ".") {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(text.slice(i, i + 64));
      const numText = m ? m[0] : ch;
      if (keepNumbersDepth >= 0 && depth === keepNumbersDepth) out += numText;
      else {
        out += "?";
        lit();
      }
      prevToken = "#";
      i += numText.length;
      continue;
    }
    // Word
    if (/[A-Za-z_@#]/.test(ch)) {
      let j = i;
      while (j < n && isWordChar(text[j])) j++;
      const word = text.slice(i, j);
      const lower = word.toLowerCase();
      const mapped = !word.startsWith("@") && !SQL_WORDS.has(lower) ? renamer?.get(word) : undefined;
      out += mapped ?? word;
      prevToken = lower;
      i = j;
      continue;
    }
    if (ch === "(") {
      depth++;
      if (TYPE_WORDS.has(prevToken)) keepNumbersDepth = depth;
    } else if (ch === ")") {
      if (depth === keepNumbersDepth) keepNumbersDepth = -1;
      depth = Math.max(0, depth - 1);
    }
    if (!/\s/.test(ch)) prevToken = ch;
    out += ch;
    i++;
  }
  return out;
}

function collectNames(tree: XmlElement): Renamer {
  const r = new Renamer();
  walk(tree, (el, parent) => {
    const a = el.attrs;
    r.add(a.Database, "D");
    r.add(a.Schema, "S");
    r.add(a.Table, "T");
    r.add(a.Index, "IX");
    r.add(a.Statistics, "ST");
    if (el.local === "ColumnReference" && a.Table) r.add(a.Column, "C");
    if (el.local === "Column" && parent?.local === "ColumnGroup") r.add(a.Name, "C");
    if (a.FunctionName) r.add(a.FunctionName.split(".").pop(), "F");
    if (a.ProcName) r.add(a.ProcName.split(".").pop(), "P");
    return true;
  });
  return r;
}

const NAME_ATTRS = ["Database", "Schema", "Table", "Index", "Statistics"];

/** Redact a parsed plan. The input tree is not modified. */
export function redactPlan(tree: XmlElement, options: RedactOptions = {}): RedactResult {
  const copy = cloneTree(tree);
  const renamer = options.renameObjects ? collectNames(copy) : undefined;
  const stats = { literals: 0, comments: 0 };
  let parameterValues = 0;
  const paramTokens = new Map<string, string>();

  walk(copy, (el, parent) => {
    const a = el.attrs;
    for (const k of Object.keys(a)) {
      if (PARAM_VALUE_ATTRS.has(k)) {
        let tok = paramTokens.get(a[k]);
        if (!tok) paramTokens.set(a[k], (tok = `(?${paramTokens.size + 1})`));
        a[k] = tok;
        parameterValues++;
      } else if (TEXT_ATTRS.has(k)) {
        a[k] = redactText(a[k], renamer, stats);
      } else if (renamer && NAME_ATTRS.includes(k)) {
        a[k] = renameValue(a[k], renamer);
      }
    }
    if (renamer) {
      if (el.local === "ColumnReference" && a.Table && a.Column) a.Column = renameValue(a.Column, renamer);
      if (el.local === "Column" && parent?.local === "ColumnGroup" && a.Name) a.Name = renameValue(a.Name, renamer);
    }
    // Text content (rare in ShowPlanXML) is treated as SQL text.
    el.children = el.children.map((c) => (typeof c === "string" ? redactText(c, renamer, stats) : c));
    return true;
  });

  return {
    xml: serializeXml(copy),
    tree: copy,
    summary: {
      literals: stats.literals,
      parameterValues,
      comments: stats.comments,
      renamedObjects: renamer?.map.size ?? 0,
    },
    renames: renamer ? Object.fromEntries(renamer.map) : {},
  };
}

function renameValue(v: string, renamer: Renamer): string {
  const mapped = renamer.get(v);
  if (!mapped) return v;
  return v.startsWith("[") ? `[${mapped}]` : mapped;
}

/** Convenience: XML text in, redacted XML text out. */
export function redactPlanXml(xmlText: string, options: RedactOptions = {}): RedactResult {
  return redactPlan(parseXml(xmlText), options);
}

const PARAM_TOKEN = /^\(\?\d+\)$/;
const RENAMED = /^\[?(?:D|S|T|IX|ST|C|F|P)\d+\]?$/;

export interface RedactionCheck {
  ok: boolean;
  /** Literals or parameter values still present. */
  literals: string[];
  /** Object names that were not renamed (only matters if the plan will be published). */
  names: string[];
}

/**
 * Check whether a plan is already redacted: no literal survives another redaction pass,
 * every parameter value is a token, and (for `names`) every object name is a T1/C1-style token.
 */
export function checkRedaction(tree: XmlElement): RedactionCheck {
  const literals = new Set<string>();
  const names = new Set<string>();
  walk(tree, (el, parent) => {
    for (const [k, v] of Object.entries(el.attrs)) {
      if (PARAM_VALUE_ATTRS.has(k) && !PARAM_TOKEN.test(v)) literals.add(`${k}=${v}`);
      else if (TEXT_ATTRS.has(k) && k !== "FunctionName" && k !== "ProcName" && redactText(v) !== v) literals.add(`${k}: ${v.slice(0, 80)}`);
      else if (NAME_ATTRS.includes(k) && !RENAMED.test(v) && !KEEP_SCHEMAS.has(norm(v))) names.add(v);
    }
    if (el.local === "ColumnReference" && el.attrs.Table && el.attrs.Column && !RENAMED.test(el.attrs.Column)) names.add(el.attrs.Column);
    if (el.local === "Column" && parent?.local === "ColumnGroup" && el.attrs.Name && !RENAMED.test(el.attrs.Name)) names.add(el.attrs.Name);
    return true;
  });
  return { ok: literals.size === 0, literals: [...literals], names: [...names] };
}
