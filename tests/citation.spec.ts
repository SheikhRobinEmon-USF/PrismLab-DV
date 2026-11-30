import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const archive = join(root, "public/research/archive/warming");
const manifest = JSON.parse(readFileSync(join(archive, "manifest.json"), "utf8"));
const record = manifest.revisions.find((entry: { finding: { endYear: number } }) => entry.finding.endYear === 2025);
const revised = readFileSync(join(root, "fixtures/warming-revised.json"));

// Substituted responses must not be bypassed by PrismLab's offline service worker.
test.use({ serviceWorkers: "block" });

/** Simulate a refreshed release: the live route now serves the test-only revised fixture. */
async function serveRevisedLatest(page: Page) {
  await page.route(/\/research\/warming\.json$/, route => route.fulfill({ body: revised, contentType: "application/json" }));
}

test("a copied citation reopens the pinned value and byte-identical evidence after the live data changes", async ({ page, browser, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("cases/warming/");
  const card = page.getByRole("region", { name: "Cite this finding" });
  await expect(card).toContainText("+1.01°C");
  await expect(card).toContainText("Latest data, archived");
  await expect(card).toContainText(record.id);
  await card.getByRole("button", { name: "Copy citation" }).click();
  await expect(card.getByText("Citation copied.")).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain("NASA GISS GISTEMP v4, retrieved 2026-11-26");
  expect(text).toContain("2016–2025: +1.01°C relative to 1951–1980");
  const link = new URL(text.match(/https?:\/\/\S+$/)![0]);
  expect(Object.fromEntries(link.searchParams)).toEqual({ snapshot: record.id, year: "2025", range: "All years" });
  expect(link.hash).toBe("#warming-citation");

  // A fresh browser context, with the latest dataset replaced by a revised release.
  const fresh = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block" });
  const reader = await fresh.newPage();
  await serveRevisedLatest(reader);
  await reader.goto("cases/warming/");
  await expect(reader.getByLabel("Case metrics")).toContainText("+1.22°C");
  await expect(reader.getByRole("region", { name: "Cite this finding" })).toContainText("no archived revision yet");

  await reader.goto(link.href);
  const pinned = reader.getByRole("region", { name: "Cite this finding" });
  await expect(reader.getByRole("note")).toContainText("archived revision " + record.id);
  await expect(pinned).toContainText("Pinned revision");
  await expect(pinned).toContainText("Retrieved November 26, 2026");
  await expect(pinned).toContainText("NASA GISS GISTEMP v4");
  await expect(pinned).toContainText("1951–1980 mean");
  await expect(pinned).toBeFocused();
  await expect(reader.getByRole("combobox", { name: "Year", exact: true })).toHaveValue("2025");
  const metrics = reader.getByLabel("Case metrics");
  await expect(metrics).toContainText("+1.19°C");
  await expect(metrics).toContainText("+1.01°C");
  await expect(pinned.locator(".case-citation-finding strong")).toHaveText("+1.01°C");

  const download = reader.waitForEvent("download");
  await pinned.getByRole("link", { name: "Evidence CSV" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`nasa-gistemp-${record.id}-through-2025.csv`);
  expect(readFileSync(await file.path())).toEqual(readFileSync(join(archive, record.evidence.path)));

  const exported = reader.waitForEvent("download");
  await reader.getByRole("button", { name: "Export CSV" }).click();
  expect((await exported).suggestedFilename()).toBe(`nasa-gistemp-anomalies-${record.id}.csv`);

  // The existing view link keeps the pin, and Reset clears filters without dropping it.
  await fresh.grantPermissions(["clipboard-read", "clipboard-write"]);
  await reader.getByRole("button", { name: "Reset view" }).click();
  expect(new URL(reader.url()).searchParams.get("snapshot")).toBe(record.id);
  await reader.getByRole("combobox", { name: "Year", exact: true }).selectOption("2020");
  await reader.getByRole("button", { name: "Copy view link" }).click();
  const view = new URL(await reader.evaluate(() => navigator.clipboard.readText()));
  expect(view.searchParams.get("snapshot")).toBe(record.id);
  expect(view.searchParams.get("year")).toBe("2020");
  await fresh.close();
});

for (const snapshot of ["gistemp-v4-0000000000000000", "../warming"]) {
  test("an unavailable snapshot " + snapshot + " reports the problem and links to the latest case", async ({ page }) => {
    await page.goto("cases/warming/?snapshot=" + encodeURIComponent(snapshot));
    const alert = page.getByRole("alert").filter({ hasText: "Archived revision unavailable" });
    await expect(alert).toContainText("Archived revision unavailable");
    await expect(alert).toContainText(snapshot.startsWith("gistemp") ? "No archived revision has this ID." : "not contain a valid archive revision ID");
    await expect(page.getByLabel("Case metrics")).toHaveCount(0);
    await alert.getByRole("link", { name: "Open the latest A hotter planet data" }).click();
    await expect(page.getByLabel("Case metrics")).toContainText("+1.19°C");
    expect(new URL(page.url()).searchParams.has("snapshot")).toBe(false);
  });
}

test("a tampered archive file is refused", async ({ page }) => {
  await page.route(new RegExp(record.data.path.replaceAll(".", "\\.") + "$"), route => route.fulfill({ body: revised, contentType: "application/json" }));
  await page.goto("cases/warming/?snapshot=" + record.id);
  await expect(page.getByRole("alert").filter({ hasText: "Archived revision unavailable" })).toContainText("failed its integrity check");
});

for (const width of [320, 1440]) {
  test(`keyboard citation copy with the manual fallback at ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("Blocked")) } });
    });
    await page.goto(`cases/warming/?snapshot=${record.id}&year=2025&range=All+years#warming-citation`);
    const card = page.getByRole("region", { name: "Cite this finding" });
    await expect(card).toBeFocused();
    const button = card.getByRole("button", { name: "Copy citation" });
    for (let step = 0; step < 8 && !(await button.evaluate(element => element === document.activeElement)); step++) await page.keyboard.press("Tab");
    await expect(button).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(card.getByText("Select and copy this citation.")).toBeVisible();
    const field = card.getByRole("textbox", { name: "Citation text" });
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(new RegExp("snapshot=" + record.id + "&year=2025&range=All\\+years#warming-citation$"));
    expect(await field.evaluate((element: HTMLTextAreaElement) => element.selectionEnd - element.selectionStart)).toBeGreaterThan(100);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(violations).toEqual([]);
  });
}

test("existing unpinned warming links still restore their filters from the latest data", async ({ page }) => {
  await page.goto("cases/warming/?year=2024&range=Since+1970&month=Feb#case-charts");
  await expect(page.getByRole("combobox", { name: "Year", exact: true })).toHaveValue("2024");
  await expect(page.getByText("Feb 2024 · +1.43°C")).toBeVisible();
  await expect(page.getByRole("note")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Cite this finding" })).toContainText("Latest data, archived");
});
