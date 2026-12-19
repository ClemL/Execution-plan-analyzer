import manifest from "../../../packages/engine/test/fixtures/manifest.json";

const files = import.meta.glob("../../../packages/engine/test/fixtures/*.sqlplan", {
  query: "?raw",
  import: "default",
}) as Record<string, () => Promise<string>>;

export interface Sample {
  file: string;
  title: string;
  note: string;
  actual: boolean;
  load: () => Promise<string>;
}

const titleOf = (file: string) =>
  file
    .replace(/^\d+-/, "")
    .replace(/\.sqlplan$/, "")
    .replace(/-/g, " ")
    .replace(/^./, (c) => c.toUpperCase());

/** Synthetic sample plans shipped with the engine's test corpus. */
export const SAMPLES: Sample[] = manifest.plans.map((p) => {
  const key = Object.keys(files).find((k) => k.endsWith("/" + p.file))!;
  return { file: p.file, title: titleOf(p.file), note: p.note, actual: p.actual, load: files[key] };
});
