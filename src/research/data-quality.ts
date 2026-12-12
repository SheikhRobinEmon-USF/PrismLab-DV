import { z } from "zod";
import type { QualityInput } from "../reliability";
import type { CaseSlug } from "./cases";

const isoDay = z.iso.date();
const year = z.number().int().min(1000).max(9999);
const number = z.number();
const optionalNumber = number.nullable();
const name = z.string().trim().min(1);
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const warming = z.object({
  rows: z.array(z.tuple([year, number]).rest(optionalNumber).refine(row => row.length === 14)).min(2),
});
const connectivity = z.object({
  release: isoDay,
  rows: z.array(z.object({
    id: name, name, region: z.string(),
    values: z.record(z.string().regex(/^\d{4}$/), number.min(0).max(100).nullable()),
  })).min(2).refine(rows => rows.some(row => row.id === "WLD") && rows.some(row => row.id === "IND"), "World and India series are required"),
});
const transit = z.object({
  modes: z.array(z.tuple([name, name])).min(1).max(5),
  rows: z.array(z.tuple([isoDay, z.boolean(), z.array(z.tuple([optionalNumber, optionalNumber]))])).min(1),
}).refine(data => data.modes.some(([id]) => id === "subway") && data.rows.every(row => row[2].length === data.modes.length),
  "Each date needs an entry for every mode, including subway");
const seismic = z.object({
  rows: z.array(z.tuple([name, isoDay, number, optionalNumber, number.min(-180).max(180), number.min(-90).max(90), z.string()])).min(1),
});
const area = z.object({
  code: name, name, continent: z.string(),
  rows: z.array(z.tuple([year, number.positive(), number, number, optionalNumber]).rest(optionalNumber).refine(row => row.length === 14)).min(1),
});
const grid = z.array(area).min(2);

function duplicates(keys: (string | number)[]) {
  return keys.length - new Set(keys).size;
}

const endOfYear = (value: number) => `${value}-12-31`;
type Shape = Partial<Omit<QualityInput, "schemaIssues" | "missingKeys">>;

function collect<S extends z.ZodType>(schema: S, data: unknown, summarize: (value: z.infer<S>) => Shape) {
  const result = schema.safeParse(data);
  const issues = result.success ? [] : result.error.issues.map(issue => {
    const path = issue.path.join(" → ");
    return path ? path + ": " + issue.message : issue.message;
  });
  const shape = result.success ? summarize(result.data) : {};
  return {
    latest: null, dateLabel: "Latest observation", coverage: [], duplicateKeys: null, missingKeys: 0, ...shape,
    schemaIssues: issues.length > 3 ? [...issues.slice(0, 3), `${issues.length - 3} more schema issues`] : issues,
  } satisfies QualityInput;
}

function missing<T>(rows: T[], field: string, absent: (row: T) => boolean) {
  return { field, missing: rows.filter(absent).length, total: rows.length };
}

export function inspectCase(slug: CaseSlug, data: unknown): QualityInput {
  switch (slug) {
    case "warming": return collect(warming, data, ({ rows }) => ({
      latest: endOfYear(Math.max(...rows.map(row => row[0]))),
      duplicateKeys: duplicates(rows.map(row => row[0])),
      coverage: months.map((label, index) => missing(rows, label, row => row[index + 2] == null)),
    }));
    case "digital-divide": return collect(connectivity, data, ({ rows, release }) => ({
      latest: release, dateLabel: "World Bank release",
      duplicateKeys: duplicates(rows.map(row => row.id)),
      coverage: Array.from({ length: 25 }, (_, index) => String(2000 + index))
        .map(year => missing(rows.filter(row => row.id !== "WLD"), year, row => row.values[year] == null)),
    }));
    case "transit-recovery": return collect(transit, data, ({ rows, modes }) => ({
      latest: rows.reduce((last, row) => row[0] > last ? row[0] : last, ""),
      duplicateKeys: duplicates(rows.map(row => row[0])) + duplicates(modes.map(mode => mode[0])),
      coverage: modes.flatMap(([, label], index) => [
        missing(rows, label + " volume", row => row[2][index][0] == null),
        missing(rows, label + " recovery", row => row[2][index][1] == null),
      ]),
    }));
    case "seismic-atlas": return collect(seismic, data, ({ rows }) => ({
      latest: rows.reduce((last, row) => row[1] > last ? row[1] : last, ""),
      duplicateKeys: duplicates(rows.map(row => row[0])),
      coverage: [missing(rows, "Depth", row => row[3] == null)],
    }));
    case "grid-atlas": return collect(grid, data, areas => {
      const rows = areas.flatMap(item => item.rows);
      return {
        latest: endOfYear(Math.max(...rows.map(row => row[0]))),
        duplicateKeys: duplicates(areas.map(item => item.code)) + areas.reduce((total, item) => total + duplicates(item.rows.map(row => row[0])), 0),
        coverage: ["Wind and solar", "Coal", "Gas", "Other fossil", "Hydro", "Solar", "Wind", "Nuclear", "Bioenergy", "Other renewables"]
          .map((field, index) => missing(rows, field, row => row[index + 4] == null)),
      };
    });
  }
}

export const unsafeCaseData = (report: QualityInput) => report.schemaIssues.length > 0 || (report.duplicateKeys ?? 0) > 0;
