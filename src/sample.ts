import type { z } from "zod";
import { sampleSettings, type Point, type Project, type Query } from "./contracts";

/**
 * Small-sample guardrail. A rate or an average computed from a handful of observations can look decisive
 * while being mostly noise. Each decision-facing rate gets its sample size and one of four checks. Meeting
 * the minimum only means there are enough observations to read the value. It is not a significance test.
 */
export type SampleSettings = z.infer<typeof sampleSettings>;
export type SampleStatus = "sufficient" | "insufficient" | "empty" | "unknown";
export type SampleCheck = { size: number | null; status: SampleStatus; detail: string };

export const defaultSample: SampleSettings = { minimum: 30, basis: "rows", rankSufficientOnly: false };
export const sampleFor = (project: Pick<Project, "sample">): SampleSettings => project.sample ?? defaultSample;
export const significanceNote = "Meeting the minimum sample size does not make a value or a difference statistically significant.";

const labels: Record<SampleStatus, string> = {
  sufficient: "Sufficient sample", insufficient: "Below minimum sample", empty: "No observations", unknown: "Sample unknown",
};
export const sampleLabel = (status: SampleStatus) => labels[status];
const count = (value: number) => value.toLocaleString("en-US");

/** Classify a sample size against the minimum. `null` means the size could not be determined. */
export function checkSample(size: number | null, minimum: number, unit = "observations", reason = ""): SampleCheck {
  if (size === null || !Number.isFinite(size)) return { size: null, status: "unknown", detail: reason || "The sample size could not be determined." };
  if (size <= 0) return { size: 0, status: "empty", detail: `No ${unit}, so there is nothing to base a value on.` };
  if (size < minimum) return { size, status: "insufficient", detail: `${count(size)} ${unit}, below the minimum of ${count(minimum)}.` };
  return { size, status: "sufficient", detail: `${count(size)} ${unit}, at least the minimum of ${count(minimum)}.` };
}

/** Only averages are rates in the chart. Sums, counts, minimums and maximums are not checked. */
export const isRateQuery = (query: Pick<Query, "aggregate">) => query.aggregate === "average";

/** An average's sample is the number of valid measure values behind it. */
export function pointSample(point: Pick<Point, "denominator" | "rows">, minimum: number) {
  return checkSample(point.denominator, minimum, point.denominator === 1 ? "valid value" : "valid values");
}

/**
 * A group rate's sample. With `rows`, the size is the number of source rows in the group. With `denominator`,
 * it is the rate's own denominator, such as visitors or orders, which must be a whole count. A group without a
 * valid rate has no sample to check unless it has no observations at all.
 */
export function rateSample(rows: number, rate: { status: string; denominator: number | null }, settings: SampleSettings): SampleCheck {
  if (rows <= 0) return checkSample(0, settings.minimum, "rows");
  if (settings.basis === "denominator") {
    const value = rate.denominator;
    if (value === 0) return checkSample(0, settings.minimum, "denominator units");
    if (rate.status !== "valid") return checkSample(null, settings.minimum, "", "No valid rate, so there is no sample to check.");
    if (value === null || value < 0 || !Number.isInteger(value)) {
      return checkSample(null, settings.minimum, "", "The denominator is not a whole count, so it cannot be used as a sample size.");
    }
    return checkSample(value, settings.minimum, value === 1 ? "denominator unit" : "denominator units");
  }
  if (rate.status !== "valid") return checkSample(null, settings.minimum, "", "No valid rate, so there is no sample to check.");
  return checkSample(rows, settings.minimum, rows === 1 ? "row" : "rows");
}

/** Counts for a summary line. Documented checks are those whose sample size is known. */
export function sampleSummary(checks: SampleCheck[]) {
  const by = (status: SampleStatus) => checks.filter(check => check.status === status).length;
  return { total: checks.length, sufficient: by("sufficient"), insufficient: by("insufficient"), empty: by("empty"), unknown: by("unknown"),
    documented: checks.length - by("unknown") };
}

/** One sentence for a summary: how many values meet the minimum and how many do not. */
export function summaryText(checks: SampleCheck[], minimum: number, noun: string) {
  const counts = sampleSummary(checks);
  if (!counts.total) return `No ${noun}s to check.`;
  const parts = [`${count(counts.sufficient)} of ${count(counts.total)} ${noun}${counts.total === 1 ? "" : "s"} meet the minimum sample of ${count(minimum)}`];
  if (counts.insufficient) parts.push(`${count(counts.insufficient)} below it`);
  if (counts.empty) parts.push(`${count(counts.empty)} with no observations`);
  if (counts.unknown) parts.push(`${count(counts.unknown)} with an unknown sample`);
  return parts.join(", ") + ".";
}
