import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("threshold decisions follow the filtered aggregates and survive reload and CSV export", async ({ page }) => {
  await page.goto("studio/datasets/");
  await page.locator('input[type="file"]').setInputFiles("fixtures/golden.csv");
  await expect(page.getByText("golden.csv loaded.")).toBeVisible();
  await page.getByRole("link", { name: "Linked analysis" }).click();
  const panel = page.getByRole("region", { name: "Decision threshold" });
  await panel.getByRole("spinbutton", { name: "Threshold" }).fill("15");
  await panel.getByRole("button", { name: "Apply threshold" }).click();
  await expect(panel).toContainText("Meet the rule: 1. Outside the rule: 1. Without a value: 1.");
  const table = page.getByRole("region", { name: "Chart data table" });
  await expect(table.getByRole("row").filter({ hasText: "2024-02-01" })).toContainText("Meets rule");
  await expect(table.getByRole("row").filter({ hasText: "2024-03-01" })).toContainText("No value");

  await page.getByLabel("Filter field").selectOption("region");
  await page.getByLabel("Value", { exact: true }).fill("South");
  await page.getByRole("button", { name: "Add filter" }).click();
  await expect(panel).toContainText("Meet the rule: 1. Outside the rule: 0. Without a value: 0.");

  await page.getByRole("button", { name: "Save workspace", exact: true }).click();
  await expect(page.getByText("Workspace saved on this device.")).toBeVisible();
  await page.reload();
  await expect(panel).toContainText("At least 15");

  await page.getByRole("link", { name: "Export & provenance" }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download aggregates CSV" }).click();
  const csv = await readFile(await (await downloading).path(), "utf8");
  expect(csv).toContain('"Rule","Threshold","Decision","Margin"');
  expect(csv).toContain('"At least","15","Meets rule","0"');

  await page.getByRole("link", { name: "Chart composer" }).click();
  await page.getByRole("combobox", { name: "Aggregation", exact: true }).selectOption("average");
  await page.getByRole("link", { name: "Linked analysis" }).click();
  await expect(panel).toContainText("This rule is paused");
  await panel.getByRole("combobox", { name: "Rule" }).selectOption("at_most");
  await panel.getByRole("spinbutton", { name: "Threshold" }).fill("14");
  await panel.getByRole("button", { name: "Apply threshold" }).click();
  await expect(panel).toContainText("Meet the rule: 0. Outside the rule: 1. Without a value: 0.");
});
