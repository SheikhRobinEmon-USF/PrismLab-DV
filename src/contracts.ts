import { z } from "zod";
export const types = ["text", "number", "date"] as const;
export const chartTypes = ["line", "bar", "scatter", "histogram", "heatmap", "map"] as const;
export const aggregates = ["sum", "average", "count", "min", "max"] as const;
export const columnSchema = z.object({ name: z.string().min(1), type: z.enum(types) });
export const datasetSchema = z.object({
  name: z.string().min(1), id: z.string().min(1), digest: z.string().regex(/^[0-9a-f]{64}$/),
  format: z.enum(["CSV", "Parquet"]), size: z.number().nonnegative(),
  rowCount: z.number().int().nonnegative(), source: z.string(), license: z.string(),
  columns: z.array(columnSchema).min(1),
});
const filterSchema = z.object({
  field: z.string(), kind: z.enum(["equals", "range", "window"]), value: z.string(), end: z.string().optional(),
});
export const querySchema = z.object({
  x: z.string(), measure: z.string(), group: z.string(), size: z.string(),
  aggregate: z.enum(aggregates), chart: z.enum(chartTypes), filters: z.array(filterSchema),
  missing: z.enum(["exclude", "zero"]), timezone: z.string(), unit: z.string(),
  sort: z.enum(["key", "descending"]), grain: z.enum(["raw", "day", "month", "year"]),
});
export const pointSchema = z.object({
  key: z.string(), group: z.string(), value: z.number().nullable(),
  rows: z.number().int(), denominator: z.number().int(), numerator: z.number().nullable(),
  size: z.number().nullable(),
});
export const factSchema = z.object({
  selection: z.object({ key: z.string(), group: z.string() }).optional(),
  datasetDigest: z.string(), datasetRevision: z.string().optional(), queryHash: z.string(), query: querySchema,
  value: z.number().nullable(), numerator: z.number().nullable(), denominator: z.number(),
  rows: z.number(), method: z.string(), limitations: z.string(),
});
export const cardSchema = z.object({
  id: z.string(), title: z.string(), claim: z.string(), caveat: z.string(), alternative: z.string(),
  datasetName: z.string(), evidence: factSchema, points: z.array(pointSchema).max(5000),
});
export const thresholdSchema = z.object({
  operator: z.enum(["at_least", "at_most"]), target: z.number(), scope: z.string(),
});
export type Threshold = z.infer<typeof thresholdSchema>;
const qualitySchema = z.object({
  key: z.string().optional(), date: z.string().optional(),
  maxAgeDays: z.number().int().min(0).max(36500),
  maxMissingPercent: z.number().int().min(0).max(100),
});
const decompositionPeriod = z.object({ start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
export const decompositionSettings = z.object({
  aggregate: z.enum(["sum", "count"]), measure: z.string(), period: z.string().min(1),
  baseline: decompositionPeriod, current: decompositionPeriod, dimensions: z.array(z.string().min(1)).min(1).max(2),
});
export const normalizationSettings = z.object({
  dimension: z.string().min(1), numerator: z.string().min(1),
  denominators: z.array(z.object({ field: z.string().min(1), mode: z.enum(["sum", "constant"]) })).min(1).max(2),
  scale: z.union([z.literal(1), z.literal(100), z.literal(1000), z.literal(100000)]),
});
export const sampleSettings = z.object({
  minimum: z.number().int().min(1).max(1_000_000_000), basis: z.enum(["rows", "denominator"]), rankSufficientOnly: z.boolean(),
});
export const projectSchema = z.object({
  version: z.literal(1), dataset: datasetSchema, query: querySchema, cards: z.array(cardSchema),
  comparison: querySchema.optional(), threshold: thresholdSchema.optional(), quality: qualitySchema.optional(),
  decomposition: decompositionSettings.optional(), normalization: normalizationSettings.optional(),
  sample: sampleSettings.optional(),
});
export type Dataset = z.infer<typeof datasetSchema>;
export type Query = z.infer<typeof querySchema>;
export type Filter = z.infer<typeof filterSchema>;
export type Point = z.infer<typeof pointSchema>;
export type Fact = z.infer<typeof factSchema>;
export type Card = z.infer<typeof cardSchema>;
export type Project = z.infer<typeof projectSchema>;
export type Profile = { name: string; type: Dataset["columns"][number]["type"]; nulls: number; invalid: number; distinct: number };
export type Row = Record<string, string | number | null>;
export type Result = { points: Point[]; summary: Point; records: Row[]; truncated: boolean };
