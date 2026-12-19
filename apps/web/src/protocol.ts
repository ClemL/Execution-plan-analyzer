import type { AnalysisResult, PlanModel, RedactSummary } from "@epa/engine";

export type WorkerRequest =
  | { type: "analyze"; id: number; text?: string; bytes?: ArrayBuffer }
  | { type: "redact"; id: number; renameObjects: boolean };

export type WorkerResponse =
  | { type: "analyzed"; id: number; plan: PlanModel; result: AnalysisResult; parseMs: number; analyzeMs: number; chars: number }
  | { type: "redacted"; id: number; xml: string; summary: RedactSummary }
  | { type: "error"; id: number; message: string; hint?: string };
