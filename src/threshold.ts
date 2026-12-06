import type { Point, Project, Threshold } from "./contracts";
import { datasetRevision } from "./query";

export function thresholdScope({ dataset, query }: Project) {
  const { x, group, measure, aggregate, missing, unit, grain, timezone, chart } = query;
  const domain = chart === "map" || chart === "histogram" ? chart : "cartesian";
  return JSON.stringify([datasetRevision(dataset), domain, x, group, measure, aggregate, missing, unit, grain, timezone]);
}

export function activeThreshold(project: Project) {
  return project.threshold?.scope === thresholdScope(project) ? project.threshold : undefined;
}

export function thresholdPoint(point: Point, rule: Threshold) {
  const value = point.value;
  if (value === null || !Number.isFinite(value)) return { status: "No value", margin: null } as const;
  const margin = rule.operator === "at_least" ? value - rule.target : rule.target - value;
  return { status: margin >= 0 ? "Meets rule" : "Outside rule", margin: Number.isFinite(margin) ? margin : null } as const;
}

export function thresholdCounts(points: Point[], rule: Threshold) {
  let meets = 0;
  let outside = 0;
  let unavailable = 0;
  for (const point of points) {
    const { status } = thresholdPoint(point, rule);
    if (status === "Meets rule") meets++;
    else if (status === "Outside rule") outside++;
    else unavailable++;
  }
  return { meets, outside, unavailable };
}
