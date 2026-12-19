// Parsing and analysis run here so 10-20 MB plans do not freeze the page.
// The plan never leaves this worker except as the parsed model sent back to the page.
import { analyzePlan, decodePlanBytes, parsePlan, PlanParseError, redactPlan, type XmlElement } from "@epa/engine";
import type { WorkerRequest, WorkerResponse } from "./protocol";

const ctx = self as unknown as {
  postMessage(msg: WorkerResponse): void;
  onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null;
};

let lastTree: XmlElement | undefined;

ctx.onmessage = (e) => {
  const req = e.data;
  try {
    if (req.type === "analyze") {
      const text = req.text ?? decodePlanBytes(req.bytes!);
      const t0 = performance.now();
      const { plan, tree } = parsePlan(text);
      const t1 = performance.now();
      const result = analyzePlan(plan);
      const t2 = performance.now();
      lastTree = tree;
      ctx.postMessage({ type: "analyzed", id: req.id, plan, result, parseMs: t1 - t0, analyzeMs: t2 - t1, chars: text.length });
    } else if (req.type === "redact") {
      if (!lastTree) throw new Error("No plan loaded.");
      const r = redactPlan(lastTree, { renameObjects: req.renameObjects });
      ctx.postMessage({ type: "redacted", id: req.id, xml: r.xml, summary: r.summary });
    }
  } catch (err) {
    const e2 = err as Error;
    ctx.postMessage({
      type: "error",
      id: req.id,
      message: e2.message || String(err),
      hint: err instanceof PlanParseError ? err.hint : undefined,
    });
  }
};
