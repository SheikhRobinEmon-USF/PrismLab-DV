import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

async function openRetail(page: Page) {
  await page.goto("studio/datasets/");
  await page.getByRole("button", { name: "Load retail demo" }).click();
  await expect(page.getByText("Retail performance loaded.")).toBeVisible();
  await page.getByRole("link", { name: "Linked analysis" }).click();
  return page.getByRole("region", { name: "Driver decomposition" });
}

test("retail sales change decomposes by region and channel, reconciles, exports and survives reload", async ({ page }) => {
  const panel = await openRetail(page);
  await expect(panel.getByLabel("Baseline from")).toHaveValue("2024-01-01");
  await expect(panel.getByLabel("Baseline to")).toHaveValue("2024-06-16");
  await expect(panel.getByLabel("Current from")).toHaveValue("2024-06-17");
  await expect(panel.getByLabel("Current to")).toHaveValue("2024-12-01");
  await expect(panel.getByLabel("Decomposition measure")).toHaveValue("sales_usd");
  await expect(panel.getByLabel("Decomposition aggregation").locator("option")).toHaveText(["Sum", "Count"]);
  await panel.getByLabel("Second dimension").selectOption("channel");
  await panel.getByRole("button", { name: "Decompose change" }).click();

  const summary = panel.getByLabel("Decomposition summary");
  await expect(summary).toContainText("681,924");
  await expect(summary).toContainText("886,548");
  await expect(summary).toContainText("+204,624");
  await expect(panel.getByText(/^Totals check passed: every level adds up/)).toBeVisible();
  // Retail's missing return rates keep the upstream reliability warning visible beside the result.
  await expect(panel.getByRole("link", { name: /Data reliability/ })).toContainText("Review required");

  const tree = panel.getByRole("region", { name: "Contribution tree" });
  const regionRows = tree.locator('tr[data-level="1"]');
  await expect(regionRows).toHaveCount(4);
  await expect(regionRows.first()).toContainText("East");
  await expect(regionRows.first()).toContainText("+62,712");
  await expect(regionRows.first()).toContainText("+30.6%");
  await expect(tree.locator('tr[data-level="2"]')).toHaveCount(0);

  // Expand with the keyboard, then inspect a child segment's source rows.
  const expand = tree.getByRole("button", { name: "Expand East" });
  await expand.focus();
  await page.keyboard.press("Enter");
  await expect(tree.getByRole("button", { name: "Collapse East" })).toHaveAttribute("aria-expanded", "true");
  await expect(tree.locator('tr[data-level="2"]')).toHaveText([/Online.*\+31,356/, /Store.*\+31,356/]);
  await tree.getByRole("button", { name: "Inspect source rows for East › Online" }).click();
  const records = panel.getByRole("region", { name: "Source rows for East › Online" });
  await expect(records.locator("tbody tr")).toHaveCount(12);
  await expect(records.locator("tbody tr").filter({ hasText: "Baseline" })).toHaveCount(6);

  const csvDownload = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Export decomposition CSV" }).click();
  const csv = (await readFile(await (await csvDownload).path(), "utf8")).split("\r\n").map(line => line.split(","));
  expect(csv[0].slice(0, 6)).toEqual(['"Level"', '"region"', '"channel"', '"Baseline"', '"Current"', '"Change"']);
  expect(csv[1].slice(3, 6)).toEqual(['"681924"', '"886548"', '"204624"']);
  const regions = csv.filter(row => row[0] === '"1"');
  expect(regions).toHaveLength(4);
  expect(regions.reduce((sum, row) => sum + Number(row[5].replaceAll('"', "")), 0)).toBe(204624);
  expect(csv.filter(row => row[0] === '"2"')).toHaveLength(8);

  const contextDownload = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Export query context" }).click();
  const context = JSON.parse(await readFile(await (await contextDownload).path(), "utf8"));
  expect(context.dataset.digest).toMatch(/^[0-9a-f]{64}$/);
  expect(context.settings).toMatchObject({ aggregate: "sum", measure: "sales_usd", period: "month", dimensions: ["region", "channel"] });
  expect(context.totals).toMatchObject({ baseline: 681924, current: 886548, change: 204624 });
  expect(context.reconciliation.reconciled).toBe(true);
  expect(context.interpretation).toContain("does not identify causes");

  await page.getByRole("button", { name: "Save workspace", exact: true }).click();
  await expect(page.getByText("Workspace saved on this device.")).toBeVisible();
  await page.reload();
  await expect(panel.getByLabel("Second dimension")).toHaveValue("channel");
  await expect(panel.getByLabel("Decomposition summary")).toContainText("+204,624");
});

test("shared filters narrow both periods, and invalid settings are refused", async ({ page }) => {
  const panel = await openRetail(page);
  await page.getByLabel("Filter field").selectOption("channel");
  await page.getByLabel("Value", { exact: true }).fill("Store");
  await page.getByRole("button", { name: "Add filter" }).click();
  await panel.getByRole("button", { name: "Decompose change" }).click();
  await expect(panel.getByText(/^1 shared filter from this view applies to both periods\./)).toBeVisible();
  await expect(panel.getByRole("region", { name: "Contribution tree" })).toContainText("+31,356");

  await panel.getByLabel("Current from").fill("2024-06-01");
  await panel.getByRole("button", { name: "Decompose change" }).click();
  await expect(panel.getByRole("alert")).toContainText("overlap");
  await panel.getByLabel("Current from").fill("2024-06-17");
  await panel.getByLabel("Decomposition measure").selectOption("");
  await panel.getByRole("button", { name: "Decompose change" }).click();
  await expect(panel.getByRole("alert")).toContainText("numeric measure to sum");
  await panel.getByLabel("Decomposition aggregation").selectOption("count");
  await panel.getByRole("button", { name: "Decompose change" }).click();
  await expect(panel.getByLabel("Decomposition summary")).toContainText("24");
  await expect(panel.getByRole("alert")).toHaveCount(0);
});

test("missing segments appear as Unknown and negative changes reconcile", async ({ page }) => {
  await page.goto("studio/datasets/");
  await page.locator('input[type="file"]').setInputFiles({ name: "segments.csv", mimeType: "text/csv", buffer: Buffer.from(
    "month,region,sales\n2024-01-01,North,100\n2024-01-15,,40\n2024-02-01,North,130\n2024-02-10,,10\n2024-02-20,South,-5\n") });
  await expect(page.getByText("segments.csv loaded.")).toBeVisible();
  await page.getByRole("link", { name: "Linked analysis" }).click();
  const panel = page.getByRole("region", { name: "Driver decomposition" });
  await panel.getByLabel("Baseline from").fill("2024-01-01");
  await panel.getByLabel("Baseline to").fill("2024-01-31");
  await panel.getByLabel("Current from").fill("2024-02-01");
  await panel.getByLabel("Current to").fill("2024-02-29");
  await panel.getByRole("button", { name: "Decompose change" }).click();
  await expect(panel.getByLabel("Decomposition summary")).toContainText("−5");
  await expect(panel.getByText(/^Totals check passed/)).toBeVisible();
  const rows = panel.getByRole("region", { name: "Contribution tree" }).locator('tr[data-level="1"]');
  await expect(rows).toHaveText([/North.*\+30.*−600\.0%/, /Unknown \(missing\).*−30.*\+600\.0%/, /South.*−5.*\+100\.0%/]);
  await panel.getByRole("button", { name: "Inspect source rows for Unknown" }).click();
  await expect(panel.getByRole("region", { name: "Source rows for Unknown" }).locator("tbody tr")).toHaveCount(2);
});

for (const width of [320, 1440]) {
  test(`decomposition keyboard and axe checks at ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const panel = await openRetail(page);
    await panel.getByLabel("Second dimension").selectOption("channel");
    await panel.getByRole("button", { name: "Decompose change" }).focus();
    await page.keyboard.press("Enter");
    const tree = panel.getByRole("region", { name: "Contribution tree" });
    await expect(tree).toBeVisible();
    await tree.getByRole("button", { name: "Expand East" }).focus();
    await page.keyboard.press("Space");
    await expect(tree.locator('tr[data-level="2"]')).toHaveCount(2);
    await page.keyboard.press("Tab");
    await expect(tree.getByRole("button", { name: "Inspect source rows for East", exact: true })).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const { violations } = await new AxeBuilder({ page }).include(".decomposition").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(violations).toEqual([]);
  });
}
