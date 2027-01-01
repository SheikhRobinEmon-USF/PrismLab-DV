import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

async function openRetail(page: Page) {
  await page.goto("studio/datasets/");
  await page.getByRole("button", { name: "Load retail demo" }).click();
  await expect(page.getByText("Retail performance loaded.")).toBeVisible();
}

/** Every exported cell is quoted, and headers can contain commas. */
const parseCsv = (text: string) => text.split("\r\n").map(line => line.slice(1, -1).split('","'));
const settings = (page: Page) => page.getByRole("region", { name: "Minimum sample" });

test("group rates show their sample, switch to the denominator and leave small samples unranked", async ({ page }) => {
  await openRetail(page);
  await page.getByRole("link", { name: "Linked analysis" }).click();
  const panel = page.getByRole("region", { name: "Denominator sensitivity" });
  await panel.getByRole("button", { name: "Compare denominators" }).click();

  // Each region has 24 monthly rows, below the default minimum of 30.
  const check = panel.getByRole("group", { name: "Sample check" });
  await expect(check).toContainText("0 of 4 rates meet the minimum sample of 30, 4 below it.");
  await expect(check).toContainText("does not make a value or a difference statistically significant");
  await expect(panel.getByLabel("Denominator findings")).toContainText("North has the highest rate, but it rests on 24 rows, below the minimum of 30.");
  const table = panel.getByRole("region", { name: "Denominator comparison" });
  await expect(table.locator('td[data-sample="insufficient"]')).toHaveCount(4);
  await expect(table.locator('tr[data-level="1"]').first()).toContainText("24 (below minimum sample)");
  await expect(panel.getByRole("list", { name: "Ranking by sales_usd per orders" }).getByRole("listitem").first()).toContainText("small sample");

  // Each row already counts many orders, so the orders total is the better sample.
  await settings(page).getByLabel("Sample for group rates").selectOption("denominator");
  await settings(page).getByRole("button", { name: "Apply minimum" }).click();
  await expect(check).toContainText("4 of 4 rates meet the minimum sample of 30.");
  await expect(table.locator('tr[data-level="1"]').filter({ hasText: "North" })).toContainText("3,650 (sufficient sample)");
  await expect(panel.getByLabel("Denominator findings")).not.toContainText("rests on");

  // A minimum of 4,500 orders keeps East (5,661) and West (4,991); North (3,650) and South (4,321) drop out of the ranking.
  await settings(page).getByLabel("Minimum sample size").fill("4500");
  await settings(page).getByLabel("Rank only rates that meet the minimum").check();
  await settings(page).getByRole("button", { name: "Apply minimum" }).click();
  await expect(check).toContainText("2 of 4 rates meet the minimum sample of 4,500, 2 below it.");
  await expect(panel.getByRole("list", { name: "Ranking by sales_usd per orders" }).getByRole("listitem"))
    .toHaveText([/West \(up 1\).*84\.2044/, /East \(down 1\).*84\.1823/]);
  await expect(panel.getByText("Not ranked: South (sample below minimum), North (sample below minimum).")).toBeVisible();
  await expect(panel.getByLabel("Denominator findings")).toContainText("2 groups with fewer than 4,500 orders are not ranked.");

  const csvDownload = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Export rates CSV" }).click();
  const csv = parseCsv(await readFile(await (await csvDownload).path(), "utf8"));
  expect(csv[0].slice(-2)).toEqual(["Denominator 1 (orders, sum of rows) sample size", "Denominator 1 (orders, sum of rows) sample check"]);
  expect(csv.slice(2).map(row => [row[0], ...row.slice(-2)])).toEqual([
    ["East", "5661", "Sufficient sample"], ["West", "4991", "Sufficient sample"],
    ["South", "4321", "Below minimum sample"], ["North", "3650", "Below minimum sample"],
  ]);

  const definitionDownload = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Export calculation definition" }).click();
  const definition = JSON.parse(await readFile(await (await definitionDownload).path(), "utf8"));
  expect(definition.sample).toEqual({ minimum: 4500, basis: "denominator", rankSufficientOnly: true });
  expect(definition.groups.find((group: { label: string }) => group.label === "North").rates[0].sample)
    .toEqual({ size: 3650, status: "insufficient", detail: "3,650 denominator units, below the minimum of 4,500." });

  await page.getByRole("button", { name: "Save workspace", exact: true }).click();
  await expect(page.getByText("Workspace saved on this device.")).toBeVisible();
  await page.reload();
  await expect(settings(page).getByLabel("Minimum sample size")).toHaveValue("4500");
  await expect(settings(page).getByLabel("Sample for group rates")).toHaveValue("denominator");
  await expect(settings(page).getByLabel("Rank only rates that meet the minimum")).toBeChecked();
  await expect(panel.getByRole("group", { name: "Sample check" })).toContainText("2 of 4 rates meet the minimum sample of 4,500");
});

test("chart averages show valid values and a sample check in the table, evidence and export", async ({ page }) => {
  await openRetail(page);
  await page.getByRole("link", { name: "Chart composer" }).click();
  await page.getByRole("combobox", { name: "Measure", exact: true }).selectOption("return_rate");
  await page.getByLabel("Aggregation").selectOption("average");
  await page.getByRole("link", { name: "Linked analysis" }).click();

  const table = page.getByRole("region", { name: "Chart data table" });
  await expect(table.getByRole("columnheader")).toContainText(["X", "Group", "Value", "Rows", "Valid values", "Sample"]);
  const cells = table.locator("td[data-sample]");
  await expect(cells.first()).toHaveText("Below minimum sample");
  const count = await cells.count();
  expect(count).toBeGreaterThan(0);
  await expect(settings(page).getByRole("status")).toHaveText(`0 of ${count} chart averages meet the minimum sample of 30, ${count} below it.`);

  await table.getByRole("button", { name: /^Inspect / }).first().click();
  await expect(page.getByRole("complementary", { name: "Evidence" })).toContainText(/Sample check\s*Below minimum sample: \d+ valid values, below the minimum of 30\./);

  await settings(page).getByLabel("Minimum sample size").fill("1");
  await settings(page).getByRole("button", { name: "Apply minimum" }).click();
  await expect(settings(page).getByRole("status")).toHaveText(`${count} of ${count} chart averages meet the minimum sample of 1.`);
  await expect(table.locator('td[data-sample="sufficient"]').first()).toHaveText("Sufficient sample");

  await page.getByRole("link", { name: "Export & provenance" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download aggregates CSV" }).click();
  const csv = parseCsv(await readFile(await (await download).path(), "utf8"));
  expect(csv[0].slice(0, 7)).toEqual(["Key", "Group", "Value", "Rows", "Denominator", "Minimum sample", "Sample check"]);
  expect(csv.slice(1).every(row => row[5] === "1" && row[6] === "Sufficient sample")).toBe(true);
});

test("sums are not checked, invalid minimums are refused, and the panel is accessible", async ({ page }) => {
  await openRetail(page);
  await page.getByRole("link", { name: "Linked analysis" }).click();
  await expect(settings(page).getByRole("status")).toHaveText(/which is not an average, so no sample check applies to it\./);
  await expect(page.getByRole("region", { name: "Chart data table" }).getByRole("columnheader", { name: "Sample" })).toHaveCount(0);

  for (const value of ["0", "2.5"]) {
    await settings(page).getByLabel("Minimum sample size").fill(value);
    await settings(page).getByRole("button", { name: "Apply minimum" }).click();
    await expect(settings(page).getByRole("alert")).toHaveText("Enter a whole number of at least 1.");
  }
  await expect(settings(page).getByRole("button", { name: /Reset to 30/ })).toHaveCount(0);

  await settings(page).getByLabel("Minimum sample size").fill("12");
  await settings(page).getByRole("button", { name: "Apply minimum" }).click();
  await expect(settings(page).getByRole("alert")).toHaveCount(0);
  await settings(page).getByRole("button", { name: "Reset to 30" }).click();
  await expect(settings(page).getByLabel("Minimum sample size")).toHaveValue("30");

  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const { violations } = await new AxeBuilder({ page }).include(".sample-panel").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(violations).toEqual([]);
  }
});
