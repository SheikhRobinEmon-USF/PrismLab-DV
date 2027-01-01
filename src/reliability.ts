export type QualityRules = { maxAgeDays: number; maxMissingPercent: number };
export const defaultQualityRules: QualityRules = { maxAgeDays: 730, maxMissingPercent: 10 };
export type QualityInput = {
  latest: string | null;
  dateLabel: string;
  coverage: { field: string; missing: number; total: number }[];
  duplicateKeys: number | null;
  missingKeys: number;
  schemaIssues: string[];
};
export type QualityCheck = { label: string; detail: string; state: "passed" | "review" | "unchecked" };

export function evaluateQuality(input: QualityInput, rules: QualityRules, now: number): QualityCheck[] {
  const age = input.latest === null ? null : Math.floor((now - Date.parse(input.latest)) / 86_400_000);
  const freshnessIssue = age !== null && (age < 0 || age > rules.maxAgeDays);
  const gaps = input.coverage.filter(entry => entry.total > 0 && entry.missing * 100 > rules.maxMissingPercent * entry.total);
  return [
    { label: "Schema consistency", state: input.schemaIssues.length ? "review" : "passed",
      detail: input.schemaIssues.length ? input.schemaIssues.join("; ") : "Values match the declared fields and types." },
    { label: "Duplicate keys", state: input.duplicateKeys === null ? "unchecked" : input.duplicateKeys || input.missingKeys ? "review" : "passed",
      detail: input.duplicateKeys === null ? "Choose a unique key field to verify identifiers." :
        `${input.duplicateKeys} duplicate ${input.duplicateKeys === 1 ? "row" : "rows"} and ${input.missingKeys} without a key.` },
    { label: "Missing-value coverage", state: gaps.length ? "review" : input.coverage.length ? "passed" : "unchecked",
      detail: gaps.length ? gaps.map(entry => `${entry.field}: ${entry.missing} of ${entry.total} missing`).join("; ") :
        input.coverage.length ? `Every checked field is within the ${rules.maxMissingPercent}% missing-value limit.` : "No usable records to check." },
    { label: "Data freshness", state: age === null ? "unchecked" : freshnessIssue ? "review" : "passed",
      detail: age === null ? `No valid date available for ${input.dateLabel}.` :
        `${input.dateLabel}: ${input.latest}. ${age < 0 ? "This date is in the future." : `${age} days old, and the limit is ${rules.maxAgeDays} days.`}` },
  ];
}
