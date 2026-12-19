import { executionsForEstimate, fmtInt, fmtMs, fmtPct, type Finding, type PlanNode, type Severity, type Statement } from "@epa/engine";

export const SEVERITY_ORDER: Severity[] = ["high", "medium", "low"];
export const SEVERITY_LABEL: Record<Severity, string> = { high: "High", medium: "Medium", low: "Low" };

export function maxSeverity(findings: Finding[]): Severity | undefined {
  return SEVERITY_ORDER.find((s) => findings.some((f) => f.severity === s));
}

export function rowsOf(n: PlanNode): number {
  return n.runtime ? n.runtime.actualRows : n.estimateRows * n.estimateExecutions;
}

export function rowsLabel(n: PlanNode): string {
  const est = n.estimateRows * Math.max(executionsForEstimate(n), 1);
  if (n.runtime) return `${fmtCompact(n.runtime.actualRows)} of ${fmtCompact(est)} est`;
  return `${fmtCompact(est)} est`;
}

/** Ratio of actual to estimated rows (>1 means under-estimated), undefined on estimated plans. */
export function estimateRatio(n: PlanNode): number | undefined {
  if (!n.runtime || n.runtime.executions === 0) return undefined;
  const est = n.estimateRows * Math.max(executionsForEstimate(n), 1);
  return n.runtime.actualRows / Math.max(est, 1);
}

export function shareLabel(stmt: Statement, n: PlanNode): string {
  if (stmt.isActual && n.ownElapsedMs !== undefined) {
    return `${fmtMs(n.ownElapsedMs)} · ${fmtPct(n.elapsedShare ?? 0)}`;
  }
  return `cost ${fmtPct(n.costShare)}`;
}

export function fmtSize(chars: number): string {
  return chars >= 1024 * 1024 ? `${(chars / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(chars / 1024))} KB`;
}

export function fmtCompact(n: number): string {
  if (!Number.isFinite(n)) return "n/a";
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(a >= 1e10 ? 0 : 1)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(0)}K`;
  if (a >= 100 || Number.isInteger(n)) return fmtInt(n);
  return n.toFixed(1);
}

export function downloadText(name: string, text: string, type = "text/plain") {
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function stamp(): string {
  const d = new Date();
  const p = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

export function baseName(name: string): string {
  return name.replace(/\.(sqlplan|xml|txt)$/i, "").replace(/[^\w.-]+/g, "_") || "plan";
}
