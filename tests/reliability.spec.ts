import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import type { TemperatureData } from "../src/research/temperature";

const snapshot = readFileSync("public/research/warming.json", "utf8");
const clock = new Date("2026-12-10T12:00:00Z");

for (const fixture of ["clean", "stale", "missing", "duplicate", "schema"] as const) {
  test(`climate reliability classifies the ${fixture} snapshot`, async ({ page }) => {
    const data = JSON.parse(snapshot) as TemperatureData;
    if (fixture === "stale") data.rows = data.rows.filter(row => row[0] <= 2020);
    if (fixture === "missing") data.rows.forEach(row => { row[2] = null; });
    if (fixture === "duplicate") data.rows.push(data.rows[0]);
    if (fixture === "schema") data.rows[0].splice(3, 1);
    await page.clock.setFixedTime(clock);
    await page.route("**/research/warming.json", route => route.fulfill({ json: data }));
    await page.goto("cases/warming/");
    const report = page.locator("#data-reliability");
    await report.locator("summary").click();
    const checks = report.locator("dt");
    const warnings = ({
      clean: [], stale: ["Data freshness"], missing: ["Missing-value coverage"],
      duplicate: ["Duplicate keys"], schema: ["Schema consistency"],
    })[fixture];
    await expect(report.locator("summary")).toContainText(fixture === "clean" ? "Checks passed" : "Review required");
    await expect(checks.filter({ hasText: "Review required" })).toHaveCount(warnings.length);
    for (const warning of warnings) await expect(checks.filter({ hasText: warning })).toContainText("Review required");
    if (fixture === "duplicate" || fixture === "schema") {
      await expect(page.getByRole("alert").filter({ hasText: "before viewing the charts" })).toBeVisible();
      await expect(page.getByRole("img", { name: /Annual global temperature/ })).toHaveCount(0);
    } else {
      const chart = page.getByRole("region", { name: "A warming trend through time" });
      await expect(chart.getByRole("img")).toBeVisible();
      await expect(chart.getByRole("link", { name: /Data reliability/ }))
        .toContainText(fixture === "clean" ? "Checks passed" : "Review required");
    }
    if (fixture === "missing") {
      await expect(report).toContainText("Jan: 146 of 146 missing");
      await report.getByLabel("Maximum missing values (%)").fill("100");
      await report.getByRole("button", { name: "Apply quality rules" }).click();
      await expect(report.locator("summary")).toContainText("Checks passed");
    }
  });
}

test("Studio checks exact keys, typed columns, latest date and missing coverage", async ({ page }) => {
  await page.clock.setFixedTime(clock);
  await page.goto("studio/datasets/");
  await page.locator('input[type="file"]').setInputFiles({
    name: "reliability.csv", mimeType: "text/csv",
    buffer: Buffer.from("Sample,Date,Value\nA,2020-01-01,10\nA,2020-01-02,bad\nB,2020-01-03,\n"),
  });
  await expect(page.getByText("reliability.csv loaded.")).toBeVisible();
  await page.getByRole("combobox", { name: "Type for Value" }).selectOption("number");
  const report = page.locator("#data-reliability");
  await report.locator("summary").click();
  await report.getByLabel("Unique key").selectOption("Sample");
  await expect(report).toContainText("1 duplicate row");
  await expect(report).toContainText("Value: 1 of 3 missing");
  await expect(report).toContainText("Value: 1 value does not match the number type");
  await expect(report).toContainText("Latest Date: 2020-01-03");
  await expect(report.locator('dt [data-state="review"]')).toHaveCount(4);
  await page.getByRole("link", { name: "Linked analysis" }).click();
  await expect(page.locator("figure.chart").first().getByRole("link", { name: /Data reliability/ })).toContainText("Review required");
  await page.getByRole("button", { name: "Save workspace", exact: true }).click();
  await expect(page.getByText("Workspace saved on this device.")).toBeVisible();
  await page.reload();
  await page.locator("#data-reliability summary").click();
  await expect(page.getByLabel("Unique key")).toHaveValue("Sample");
});
