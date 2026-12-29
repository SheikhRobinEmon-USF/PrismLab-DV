import { z } from "zod";
import { mean, signed } from "./format";

/** Archived warming revisions. Mirrors scripts/warming_archive.py; keep both in step. */
export const archiveRoot = "research/archive/warming/";
export const revisionPattern = /^gistemp-v4-[0-9a-f]{16}$/;
export const calculationVersion = "trailing-mean/1";

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const revision = z.object({
  id: z.string().regex(revisionPattern),
  data: z.object({ path: z.string(), sha256: digest, bytes: z.number().int().positive() }),
  evidence: z.object({ path: z.string(), sha256: digest }),
  source: z.object({
    name: z.string(), url: z.url(), page: z.url(), retrieved: z.iso.date(), inputs: z.record(z.string(), digest),
  }),
  baseline: z.string(),
  coverage: z.tuple([z.number().int(), z.number().int()]),
  calculation: z.object({ version: z.string(), description: z.string() }),
  finding: z.object({
    measure: z.string(), endYear: z.number().int(), window: z.tuple([z.number().int(), z.number().int()]),
    value: z.number(), display: z.string(), text: z.string(),
  }),
});
const manifest = z.object({ schema: z.literal(1), case: z.literal("warming"), revisions: z.array(revision) });

export type WarmingRevision = z.infer<typeof revision>;
export type WarmingManifest = z.infer<typeof manifest>;

/** Parse a manifest and reject duplicate IDs or entries whose files are not named after their own ID. */
export function parseManifest(raw: unknown): WarmingManifest {
  const parsed = manifest.parse(raw);
  const seen = new Set<string>();
  for (const entry of parsed.revisions) {
    if (seen.has(entry.id)) throw new Error("Duplicate revision ID " + entry.id);
    seen.add(entry.id);
    if (entry.data.path !== entry.id + ".json" || entry.evidence.path !== entry.id + ".csv") {
      throw new Error("Revision " + entry.id + " points outside its archive files");
    }
  }
  return parsed;
}

/** Resolve an untrusted snapshot ID. Only IDs listed in the manifest can name an archive path. */
export function resolveRevision(source: WarmingManifest, id: string | null | undefined) {
  if (!id || !revisionPattern.test(id)) return undefined;
  return source.revisions.find(entry => entry.id === id);
}

/** The text hashed into a revision ID; the Python archive uses the same lines. */
export function revisionText(entry: Pick<WarmingRevision, "data" | "source" | "baseline" | "calculation">) {
  return ["prismlab-warming-revision/1", "data-sha256:" + entry.data.sha256, "source-url:" + entry.source.url,
    "retrieved:" + entry.source.retrieved, "baseline:" + entry.baseline,
    ...Object.keys(entry.source.inputs).sort().map(name => "input-sha256:" + name + "=" + entry.source.inputs[name]),
    "calculation:" + entry.calculation.version].join("\n");
}

/** The current calculation of the cited finding, used to confirm that it still matches the published value. */
export function trailingMean(rows: readonly (readonly [number, number, ...unknown[]])[], endYear: number) {
  const index = rows.findIndex(row => row[0] === endYear);
  if (index < 9) return undefined;
  const value = mean(rows.slice(index - 9, index + 1).map(row => row[1]))!;
  return { window: [rows[index - 9][0], endYear] as const, value, display: signed(value, 2) + "°C" };
}

export const citationAnchor = "warming-citation";
