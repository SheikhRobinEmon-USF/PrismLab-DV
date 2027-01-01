import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

async function openRetail(page: Page) {
  await page.goto("studio/datasets/");
  await page.getByRole("button", { name: "Load retail demo" }).click();
  await expect(page.getByText("Retail performance loaded.")).toBeVisible();
  await page.getByRole("link", { name: "Linked analysis" }).click();
  return page.getByRole("region", { name: "Denominator sensitivity" });
}

test("retail sales per order reverse the regional ranking, reconcile, export and survive reload", async ({ page }) => {
  const panel = await openRetail(page);
  await expect(panel.getByLabel("Rate group")).toHaveValue("region");
  await expect(panel.getByLabel("Rate numerator")).toHaveValue("sales_usd");
  await expect(panel.getByLabel("First denominator")).toHaveValue("orders");
  await panel.getByRole("button", { name: "Compare denominators" }).click();

  const findings = panel.getByLabel("Denominator findings");
  await expect(findings).toContainText("East leads in absolute sales_usd, while North leads in sales_usd per orders. 4 of 4 ranked groups change position.");
  await expect(findings).toContainText("The highest ranked rate is 0.13% above the lowest, a narrow gap that may not support a ranking.");
  await expect(panel.getByText(/^Totals check passed: the groups add up/)).toBeVisible();
  await expect(panel.getByRole("link", { name: /Data reliability/ })).toContainText("Review required");

  await expect(panel.getByRole("list", { name: "Ranking by Absolute sales_usd" }).getByRole("listitem"))
    .toHaveText([/East.*476,556/, /West.*420,264/, /South.*363,972/, /North.*307,680/]);
  await expect(panel.getByRole("list", { name: "Ranking by sales_usd per orders" }).getByRole("listitem"))
    .toHaveText([/North \(up 3\).*84\.2959/, /South \(up 1\).*84\.2333/, /West \(down 1\).*84\.2044/, /East \(down 3\).*84\.1823/]);
  const table = panel.getByRole("region", { name: "Denominator comparison" });
  await expect(table.locator('tr[data-level="0"]')).toContainText("1,568,472");
  await expect(table.locator('tr[data-level="0"]')).toContainText("84.2223");
  await expect(table.locator('tr[data-level="1"]').first()).toHaveText(/East.*24.*476,556.*1.*5,661.*84\.1823.*4 \(down 3\).*Valid/);

  await table.getByRole("button", { name: "Inspect source rows for North" }).click();
  await expect(panel.getByRole("region", { name: "Source rows for North" }).locator("tbody tr")).toHaveCount(24);

  const csvDownload = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Export rates CSV" }).click();
  const csv = (await readFile(await (await csvDownload).path(), "utf8")).split("\r\n").map(line => line.split(","));
  expect(csv[0].slice(0, 5)).toEqual(['"region"', '"Rows"', '"Absolute sales_usd"', '"Numerator valid rows"', '"Absolute rank"']);
  expect(csv[1].slice(0, 3)).toEqual(['"All groups"', '"96"', '"1568472"']);
  expect(csv.slice(2).map(row => [row[0], row[4], row[7], row[8]])).toEqual([
    ['"East"', '"1"', '"4"', '"-3"'], ['"West"', '"2"', '"3"', '"-1"'], ['"South"', '"3"', '"2"', '"1"'], ['"North"', '"4"', '"1"', '"3"'],
  ]);

  const definitionDownload = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Export calculation definition" }).click();
  const definition = JSON.parse(await readFile(await (await definitionDownload).path(), "utf8"));
  expect(definition.dataset.digest).toMatch(/^[0-9a-f]{64}$/);
  expect(definition.settings).toEqual({ dimension: "region", numerator: "sales_usd", denominators: [{ field: "orders", mode: "sum" }], scale: 1 });
  expect(definition.calculation.rate).toBe("numerator / denominator × 1");
  expect(definition.reconciliation.reconciled).toBe(true);
  expect(definition.groups.find((group: { label: string }) => group.label === "North").rates[0]).toMatchObject({ rank: 1, shift: 3, status: "valid" });
  expect(definition.sql.groups.sql).toContain("GROUP BY 1");

  await panel.getByLabel("Rate scale").selectOption("100");
  await panel.getByRole("button", { name: "Compare denominators" }).click();
  await expect(findings).toContainText("sales_usd per 100 orders");
  await page.getByRole("button", { name: "Save workspace", exact: true }).click();
  await expect(page.getByText("Workspace saved on this device.")).toBeVisible();
  await page.reload();
  await expect(panel.getByLabel("Rate scale")).toHaveValue("100");
  await expect(panel.getByRole("list", { name: "Ranking by sales_usd per 100 orders" }).getByRole("listitem").first()).toContainText("8,429.589");
});

test("zero, missing and conflicting denominators never produce a rate", async ({ page }) => {
  await page.goto("studio/datasets/");
  await page.locator('input[type="file"]').setInputFiles({ name: "regions.csv", mimeType: "text/csv", buffer: Buffer.from([
    "region,activity,eligible,population",
    "Region A,700,60000,500000", "Region A,500,40000,500000", "Region B,600,30000,90000", "Region C,450,10000,20000",
    "Region D,90,0,15000", "Region E,80,,15000", ",40,2000,4000", "Region F,30,500,1000", "Region F,30,500,1200",
  ].join("\n") + "\n") });
  await expect(page.getByText("regions.csv loaded.")).toBeVisible();
  await page.getByRole("link", { name: "Linked analysis" }).click();
  const panel = page.getByRole("region", { name: "Denominator sensitivity" });
  await panel.getByLabel("Rate numerator").selectOption("activity");
  await panel.getByLabel("First denominator").selectOption("eligible");
  await panel.getByLabel("Second denominator").selectOption("population");
  await panel.getByLabel("Denominator 2 values").selectOption("constant");
  await panel.getByLabel("Rate scale").selectOption("1000");
  await panel.getByRole("button", { name: "Compare denominators" }).click();

  const findings = panel.getByLabel("Denominator findings");
  await expect(findings).toContainText("Region A leads in absolute activity, while Region F leads in activity per 1,000 eligible. 5 of 5 ranked groups change position.");
  await expect(findings).toContainText("Region C leads in activity per 1,000 population (one value per group).");
  const eligible = panel.getByRole("list", { name: "Ranking by activity per 1,000 eligible" });
  await expect(eligible.getByRole("listitem")).toHaveText([
    /Region F \(up 5\).*60/, /Region C \(up 1\).*45/, /Region B \(down 1\).*20/, /Unknown \(missing\) \(up 3\).*20/, /Region A \(down 4\).*12/]);
  await expect(panel.getByText("Not ranked: Region D (zero denominator), Region E (missing denominator).")).toBeVisible();
  await expect(panel.getByText(/Not ranked: Region F \(conflicting denominator\)\./)).toBeVisible();

  const table = panel.getByRole("region", { name: "Denominator comparison" });
  const row = (name: string) => table.locator('tr[data-level="1"]').filter({ has: page.getByRole("rowheader", { name, exact: true }) });
  await expect(row("Region D")).toContainText("Not ranked");
  await expect(row("Region D")).toContainText("Zero denominator");
  await expect(row("Region E")).toContainText("Denominator missing or invalid in 1 row.");
  await expect(row("Region F")).toContainText("2 different values in one group.");
  await expect(row("Unknown (missing)")).toContainText("Valid");
  await expect(table.locator('tr[data-level="0"]')).toContainText("2 groups without a valid rate, so no overall rate is reported.");
  await expect(table.locator('tr[data-level="0"]')).toContainText("1 group without a valid rate, so no overall rate is reported.");

  await panel.getByLabel("First denominator").selectOption("activity");
  await panel.getByRole("button", { name: "Compare denominators" }).click();
  await expect(panel.getByRole("alert")).toContainText("A denominator cannot be the numerator itself.");
});

test("a repeated group attribute summed per row is called out", async ({ page }) => {
  await page.goto("studio/datasets/");
  await page.locator('input[type="file"]').setInputFiles({ name: "population.csv", mimeType: "text/csv", buffer: Buffer.from(
    "region,visits,population\nNorth,30,200\nNorth,30,200\nNorth,30,200\nSouth,50,400\nSouth,20,400\n") });
  await expect(page.getByText("population.csv loaded.")).toBeVisible();
  await page.getByRole("link", { name: "Linked analysis" }).click();
  const panel = page.getByRole("region", { name: "Denominator sensitivity" });
  await panel.getByRole("button", { name: "Compare denominators" }).click();
  await expect(panel.getByRole("note")).toContainText("population has one repeated value within every group.");
  await expect(panel.getByRole("list", { name: "Ranking by visits per population" }).getByRole("listitem")).toHaveText([/North.*0\.15/, /South.*0\.0875/]);
  await panel.getByLabel("Denominator 1 values").selectOption("constant");
  await panel.getByRole("button", { name: "Compare denominators" }).click();
  await expect(panel.getByRole("note")).toHaveCount(0);
  await expect(panel.getByRole("list", { name: "Ranking by visits per population (one value per group)" }).getByRole("listitem"))
    .toHaveText([/North.*0\.45/, /South.*0\.175/]);
});

test("a missing group stays distinct from a literal Unknown group, and tiny rates keep their digits", async ({ page }) => {
  await page.goto("studio/datasets/");
  await page.locator('input[type="file"]').setInputFiles({ name: "tiny.csv", mimeType: "text/csv", buffer: Buffer.from(
    "region,cases,population\nUnknown,3,1000000\n,5,1000000\nWest,2,4000000\n") });
  await expect(page.getByText("tiny.csv loaded.")).toBeVisible();
  await page.getByRole("link", { name: "Linked analysis" }).click();
  const panel = page.getByRole("region", { name: "Denominator sensitivity" });
  await panel.getByRole("button", { name: "Compare denominators" }).click();
  await expect(panel.getByRole("list", { name: "Ranking by cases per population" }).getByRole("listitem"))
    .toHaveText([/^Unknown \(missing\) \(same\), small sample\s*0\.000005$/, /^Unknown \(same\), small sample\s*0\.000003$/, /^West \(same\), small sample\s*0\.0000005$/]);
  const table = panel.getByRole("region", { name: "Denominator comparison" });
  await expect(table.getByRole("button", { name: "Inspect source rows for Unknown", exact: true })).toHaveCount(1);
  await table.getByRole("button", { name: "Inspect source rows for Unknown (missing)", exact: true }).click();
  await expect(panel.getByRole("region", { name: "Source rows for Unknown (missing)", exact: true }).locator("tbody tr")).toHaveCount(1);
});

for (const width of [320, 1440]) {
  test(`denominator keyboard and axe checks at ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const panel = await openRetail(page);
    await panel.getByLabel("Second denominator").selectOption("return_rate");
    await panel.getByRole("button", { name: "Compare denominators" }).focus();
    await page.keyboard.press("Enter");
    const table = panel.getByRole("region", { name: "Denominator comparison" });
    await expect(table).toBeVisible();
    await expect(panel.getByRole("note")).toContainText("return_rate looks like a rate or an average.");
    await table.getByRole("button", { name: "Inspect source rows for East" }).focus();
    await page.keyboard.press("Enter");
    await expect(panel.getByRole("region", { name: "Source rows for East" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const { violations } = await new AxeBuilder({ page }).include(".normalization").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(violations).toEqual([]);
  });
}
