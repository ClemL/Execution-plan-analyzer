import { SaxesParser } from "saxes";

/**
 * Lightweight XML tree. The engine deliberately avoids DOMParser: it is not
 * exposed inside Web Workers, and a plain tree is cheaper to walk, clone and
 * re-serialize (for redaction) than a DOM.
 */
export interface XmlElement {
  /** Qualified name as written in the source, e.g. "RelOp". */
  name: string;
  /** Local name without any namespace prefix. */
  local: string;
  attrs: Record<string, string>;
  children: XmlNode[];
}

export type XmlNode = XmlElement | string;

export class PlanParseError extends Error {
  constructor(
    message: string,
    readonly hint?: string,
  ) {
    super(message);
    this.name = "PlanParseError";
  }
}

const localName = (qname: string): string => {
  const i = qname.indexOf(":");
  return i < 0 ? qname : qname.slice(i + 1);
};

/**
 * Decode raw file bytes. SSMS saves .sqlplan files as UTF-16 LE with a BOM;
 * DMV output pasted into a file is usually UTF-8.
 */
export function decodePlanBytes(input: ArrayBuffer | Uint8Array): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  }
  // No BOM: "<\0" means UTF-16 LE, "\0<" means UTF-16 BE.
  if (bytes.length >= 2 && bytes[0] !== 0 && bytes[1] === 0) {
    return new TextDecoder("utf-16le").decode(bytes);
  }
  if (bytes.length >= 2 && bytes[0] === 0 && bytes[1] !== 0) {
    return new TextDecoder("utf-16be").decode(bytes);
  }
  return new TextDecoder("utf-8").decode(bytes);
}

/**
 * Isolate the ShowPlanXML element: drops BOMs, XML declarations (which may
 * claim utf-16 for text that is already decoded) and anything around the
 * document, such as grid headers copied from SSMS.
 */
export function extractShowPlan(text: string): string {
  const start = text.indexOf("<ShowPlanXML");
  if (start < 0) {
    throw new PlanParseError(
      "No <ShowPlanXML> element found.",
      "Paste the XML of an execution plan (a .sqlplan file, SET STATISTICS XML ON output, or the query_plan column of a DMV or Query Store view).",
    );
  }
  const endTag = "</ShowPlanXML>";
  const end = text.lastIndexOf(endTag);
  if (end < 0) {
    // A self-closing root is legal but useless; anything else is truncated.
    throw new PlanParseError(
      "The plan XML is truncated: </ShowPlanXML> is missing.",
      "SSMS truncates XML in grid results. Set Tools > Options > Query Results > SQL Server > Results to Grid > XML data to Unlimited, or save the plan from the graphical plan with Save Execution Plan As.",
    );
  }
  return text.slice(start, end + endTag.length);
}

export function parseXml(text: string): XmlElement {
  const src = extractShowPlan(text);
  const parser = new SaxesParser({ xmlns: false, position: true });
  const stack: XmlElement[] = [];
  let root: XmlElement | undefined;

  parser.on("error", (err) => {
    throw new PlanParseError(`Invalid XML: ${err.message}`);
  });
  parser.on("opentag", (tag) => {
    const el: XmlElement = {
      name: tag.name,
      local: localName(tag.name),
      attrs: tag.attributes as Record<string, string>,
      children: [],
    };
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(el);
    else root ??= el;
    stack.push(el);
  });
  parser.on("closetag", () => {
    stack.pop();
  });
  parser.on("text", (t) => {
    const parent = stack[stack.length - 1];
    if (parent && t.trim().length > 0) parent.children.push(t);
  });

  parser.write(src).close();
  if (!root || root.local !== "ShowPlanXML") {
    throw new PlanParseError("The document root is not <ShowPlanXML>.");
  }
  return root;
}

// ---------------------------------------------------------------------------
// Tree helpers
// ---------------------------------------------------------------------------

export const isEl = (n: XmlNode): n is XmlElement => typeof n !== "string";

export function childEls(el: XmlElement, local?: string): XmlElement[] {
  const out: XmlElement[] = [];
  for (const c of el.children) {
    if (isEl(c) && (local === undefined || c.local === local)) out.push(c);
  }
  return out;
}

export function child(el: XmlElement | undefined, local: string): XmlElement | undefined {
  if (!el) return undefined;
  for (const c of el.children) if (isEl(c) && c.local === local) return c;
  return undefined;
}

export function path(el: XmlElement | undefined, ...locals: string[]): XmlElement | undefined {
  let cur = el;
  for (const l of locals) cur = child(cur, l);
  return cur;
}

/**
 * Depth-first walk. The visitor returns false to skip an element's subtree.
 * `parent` is the element that contains `el`.
 */
export function walk(
  el: XmlElement,
  visit: (el: XmlElement, parent: XmlElement | undefined) => boolean | void,
  parent?: XmlElement,
): void {
  if (visit(el, parent) === false) return;
  for (const c of el.children) if (isEl(c)) walk(c, visit, el);
}

/** All descendants with a given local name, optionally not descending into `stopAt` names. */
export function descendants(el: XmlElement, local: string, stopAt?: Set<string>): XmlElement[] {
  const out: XmlElement[] = [];
  for (const c of el.children) {
    if (!isEl(c)) continue;
    walk(c, (e) => {
      if (e.local === local) out.push(e);
      if (stopAt?.has(e.local)) return false;
      return true;
    });
  }
  return out;
}

export function num(v: string | undefined): number | undefined {
  if (v === undefined || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export function cloneTree(el: XmlElement): XmlElement {
  return {
    name: el.name,
    local: el.local,
    attrs: { ...el.attrs },
    children: el.children.map((c) => (isEl(c) ? cloneTree(c) : c)),
  };
}

// ---------------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------------

const escAttr = (v: string): string =>
  v
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\r/g, "&#xD;")
    .replace(/\n/g, "&#xA;")
    .replace(/\t/g, "&#x9;");

const escText = (v: string): string =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Serialize to UTF-8 XML text (the declaration says utf-8; SSMS opens it fine). */
export function serializeXml(root: XmlElement): string {
  const parts: string[] = ['<?xml version="1.0" encoding="utf-8"?>\n'];
  const emit = (el: XmlElement, depth: number) => {
    const pad = "  ".repeat(depth);
    parts.push(pad, "<", el.name);
    for (const [k, v] of Object.entries(el.attrs)) parts.push(" ", k, '="', escAttr(v), '"');
    if (el.children.length === 0) {
      parts.push(" />\n");
      return;
    }
    const onlyText = el.children.every((c) => !isEl(c));
    if (onlyText) {
      parts.push(">", el.children.map((c) => escText(c as string)).join(""), "</", el.name, ">\n");
      return;
    }
    parts.push(">\n");
    for (const c of el.children) {
      if (isEl(c)) emit(c, depth + 1);
      else parts.push("  ".repeat(depth + 1), escText(c), "\n");
    }
    parts.push(pad, "</", el.name, ">\n");
  };
  emit(root, 0);
  return parts.join("");
}
