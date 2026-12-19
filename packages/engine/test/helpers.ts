import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

export interface ManifestEntry {
  file: string;
  note: string;
  actual: boolean;
  expect: string[];
  topRule?: string;
  statements?: number;
  statementsWithPlan?: number;
}

export const manifest: ManifestEntry[] = JSON.parse(readFileSync(join(FIXTURES, "manifest.json"), "utf8")).plans;

export const readFixture = (file: string): string => readFileSync(join(FIXTURES, file), "utf8");
