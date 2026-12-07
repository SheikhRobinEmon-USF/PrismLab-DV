import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("the collection links to five complete cases", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "Five questions. Public data." })).toBeVisible();
  const links = [
    [/Grid Atlas/, "grid-atlas", "The global power transition."],
    [/A hotter planet/, "warming", "A hotter planet"],
    [/The digital divide/, "digital-divide", "The digital divide"],
    [/New York rides again/, "transit-recovery", "New York rides again"],
    [/The seismic atlas/, "seismic-atlas", "The seismic atlas"],
  ] as const;
  for (const [name, slug, title] of links) {
    await page.getByRole("main").getByRole("link", { name }).first().click();
    await expect(page).toHaveURL(new RegExp("/cases/" + slug + "/$"));
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Conclusion/ })).toBeVisible();
    await page.getByRole("navigation").getByRole("link", { name: "All cases" }).click();
  }
  await page.getByRole("link", { name: /A hotter planet/ }).click();
  await expect(page.getByLabel("Case metrics")).toContainText("+1.19°C");
  await page.getByRole("link", { name: /Next case · The digital divide/ }).click();
  await expect(page.getByLabel("Case metrics")).toContainText("71.2%");
});

test("temperature controls link the annual trend, heatmap and monthly view", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("cases/warming/");
  const metrics = page.getByLabel("Case metrics");
  await expect(metrics).toContainText("+1.19°C");
  await expect(metrics).toContainText("+1.01°C");
  await expect(page.getByRole("img", { name: /Heatmap of monthly/ }).locator("canvas").first()).toBeVisible();
  await page.getByRole("slider", { name: "Year timeline" }).press("ArrowLeft");
  await expect(page.getByRole("combobox", { name: "Year", exact: true })).toHaveValue("2024");
  await expect(page.getByRole("heading", { name: "The months of 2024" })).toBeVisible();
  await page.getByRole("combobox", { name: "Month" }).selectOption("Feb");
  await expect(page.getByText("Feb 2024 · +1.43°C")).toBeVisible();
  await page.getByRole("button", { name: "Since 1970" }).click();
  await expect(page.getByRole("combobox", { name: "Year", exact: true }).locator("option")).toHaveCount(56);
  expect(errors).toEqual([]);
});

test("warming classifies every annual threshold breach with its NASA reference", async ({ page }) => {
  const { rows } = JSON.parse(readFileSync("public/research/warming.json", "utf8")) as { rows: [number, number][] };
  expect(rows).toHaveLength(146);
  await page.goto("cases/warming/");
  const analysis = page.getByRole("region", { name: "Decision threshold analysis" });
  const table = analysis.getByRole("table");
  const years = table.locator("tbody th");
  const direction = analysis.getByLabel("Flag values");
  const decade = analysis.getByLabel("Exception decade");
  const threshold = analysis.getByRole("spinbutton", { name: "Threshold (°C)" });
  const apply = async (value: number) => {
    await threshold.fill(String(value));
    await analysis.getByRole("button", { name: "Apply threshold" }).click();
  };
  await expect(years).toHaveText(rows.filter(([, value]) => value > 1).map(([year]) => String(year)));
  await apply(1.19);
  await expect(years).toHaveText(rows.filter(([, value]) => value > 1.19).map(([year]) => String(year)));
  await expect(table.getByRole("link", { name: "NASA GISTEMP CSV, 2024 row, J-D column" }))
    .toHaveAttribute("href", /GLB\.Ts\+dSST\.csv$/);
  await table.getByRole("button", { name: "Inspect 2024" }).click();
  await expect(page.getByRole("heading", { name: "The months of 2024" })).toBeVisible();

  await direction.selectOption("below");
  await expect(years).toHaveText(rows.filter(([, value]) => value < 1.19).map(([year]) => String(year)));
  await apply(2);
  await expect(years).toHaveText(rows.map(([year]) => String(year)));
  await expect(analysis.getByRole("status")).toContainText("146 of 146 breaches");
  await page.getByRole("button", { name: "Since 1970" }).click();
  await decade.selectOption("1990");
  await expect(years).toHaveText(rows.filter(([year]) => year >= 1990 && year < 2000).map(([year]) => String(year)));
  await expect(analysis.getByRole("status")).toContainText("10 of 56 breaches");
  await page.reload();
  await expect(threshold).toHaveValue("2");
  await expect(direction).toHaveValue("below");
  await expect(decade).toHaveValue("1990");
  await apply(-2);
  await expect(years).toHaveCount(0);
  await expect(analysis.getByText("No threshold breaches match this view.")).toBeVisible();
});

test("digital divide compares a selected economy against the World aggregate", async ({ page }) => {
  await page.goto("cases/digital-divide/");
  const metrics = page.getByLabel("Case metrics");
  await expect(metrics).toContainText("71.2%");
  await expect(metrics).toContainText("+35.4 pp");
  await page.getByRole("combobox", { name: "Economy" }).selectOption("KEN");
  await expect(metrics).toContainText("Kenya online");
  await expect(metrics).toContainText("35%");
  await page.getByRole("combobox", { name: "Region" }).selectOption({ label: "Sub-Saharan Africa" });
  await page.getByRole("button", { name: "5-year gain" }).click();
  const ranked = page.getByRole("list", { name: "Ranked economies" });
  await expect(ranked).toContainText("pp");
  await ranked.getByRole("button").first().click();
  await expect(page.getByRole("combobox", { name: "Economy" })).not.toHaveValue("KEN");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  expect((await download).suggestedFilename()).toMatch(/^internet-use-.+\.csv$/);
});

test("transit links the recovery, mode rankings and daily comparisons", async ({ page }) => {
  await page.goto("cases/transit-recovery/");
  const metrics = page.getByLabel("Case metrics");
  await expect(metrics).toContainText("77%");
  await page.getByRole("list", { name: "Transit modes by recovery" }).getByRole("button", { name: /Long Island Rail Road/ }).click();
  await expect(metrics).toContainText("94%");
  await expect(page.getByRole("region", { name: "Weekday vs. weekend" })).toContainText("Long Island Rail Road");
  await page.getByRole("button", { name: "Daily volume", exact: true }).click();
  await expect(page.getByRole("img", { name: /Long Island Rail Road monthly daily volume/ }).locator("canvas").first()).toBeVisible();
  await page.getByRole("slider", { name: "Month timeline" }).press("ArrowLeft");
  await expect(page.getByRole("combobox", { name: "Month", exact: true })).toHaveValue("2024-11");
  await expect(page.getByRole("region", { name: "Recovery by mode" })).toContainText("November 2024");
});

test("the seismic atlas filters the catalog and selects event records", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("cases/seismic-atlas/");
  const metrics = page.getByLabel("Case metrics");
  await expect(metrics).toContainText("3,874");
  await expect(page.getByRole("img", { name: /World map of filtered earthquake/ }).locator("canvas").first()).toBeVisible();
  await page.getByRole("button", { name: "7.0", exact: true }).click();
  await expect(metrics).toContainText("387");
  await page.getByRole("combobox", { name: "Year" }).selectOption("2025");
  await expect(page.getByRole("region", { name: "How much counts vary by year" })).toContainText("qualifying events in 2025");
  await page.getByRole("combobox", { name: "Event", exact: true }).selectOption({ index: 1 });
  await expect(page.getByRole("link", { name: "USGS event record" })).toHaveAttribute("href", /earthquake\.usgs\.gov\/earthquakes\/eventpage\//);
  expect(errors).toEqual([]);
});

for (const path of ["./", "cases/warming/", "cases/digital-divide/", "cases/transit-recovery/", "cases/seismic-atlas/"]) {
  test("mobile keyboard and axe checks for " + path, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 830 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(path);
    if (path !== "./") await expect(page.getByLabel("Case metrics")).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: /^Skip to/ })).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(violations).toEqual([]);
  });
}

test("a guided view can be shared, reopened, reset, and read as a table", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("cases/digital-divide/");
  await page.getByRole("button", { name: "Compare Kenya with the world" }).click();
  const picker = page.getByRole("combobox", { name: "Economy" });
  await expect(picker).toHaveValue("KEN");
  await expect(page.getByLabel("Case metrics")).toContainText("35%");
  const region = page.getByRole("region", { name: "The expansion of internet use" });
  await region.getByText("View data table", { exact: true }).click();
  const table = region.getByRole("table", { name: "World Bank / ITU internet adoption" });
  await expect(table.getByRole("columnheader", { name: "Kenya (%)" })).toBeVisible();
  await region.getByRole("button", { name: "Next rows" }).click();
  await expect(table.getByRole("rowheader", { name: "2012" })).toBeVisible();

  await page.getByRole("button", { name: "Copy view link" }).click();
  await expect(page.getByText("View link copied.")).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(link).searchParams.get("economy")).toBe("KEN");
  await page.goto(link);
  await expect(picker).toHaveValue("KEN");
  await page.getByRole("button", { name: "Reset view" }).click();
  await expect(picker).toHaveValue("IND");
  expect(new URL(page.url()).searchParams.has("economy")).toBe(false);
});

test("grid links restore a year, geography, units, and map mode", async ({ page }) => {
  await page.goto("cases/grid-atlas/?year=2024&area=BRA&unit=twh&view=map");
  await expect(page.getByRole("combobox", { name: "Year", exact: true })).toHaveValue("2024");
  await expect(page.getByRole("combobox", { name: "Geography" })).toHaveValue("BRA");
  await expect(page.getByRole("button", { name: "TWh", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Map view" })).toHaveAttribute("aria-pressed", "true");
  const trend = page.getByRole("region", { name: "Clean vs. fossil power" });
  await trend.getByText("View data table", { exact: true }).click();
  await expect(trend.getByRole("table", { name: "Ember generation in Brazil" })).toBeVisible();
});
