# PrismLab

PrismLab is a browser-based studio for exploring datasets and telling stories with evidence. Select a chart point to see the contributing records, or add the chart and its exact query to a storyboard.

![PrismLab linked analysis with monthly retail sales and source evidence](screenshots/linked-analysis.png)

## Run locally

Requires Node.js 22 or later and curl. Node.js 24 is used in CI.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. A production build also works with a static file server.

```sh
npm run build
npm run preview
```

## Walkthrough

1. Load the retail demo or import CSV or Parquet. **Datasets** shows inferred types, missing and invalid values, and source previews. Use the USGS demo for geographic coordinates.
2. In **Chart composer**, choose a measure, aggregation, and one of six chart types. Set a time grain or add filters. Histogram uses a numeric X field. Map requires latitude and longitude columns.
3. In **Linked analysis**, select a chart point or a row in the Chart data table. The evidence inspector, contributing-rows chart, and underlying records update. Apply a time window or capture a baseline to compare a second filter state.
4. In **Linked analysis**, use **Driver decomposition** to break down a change in a sum or count between two periods. See [Driver decomposition](#driver-decomposition). Use **Denominator sensitivity** to check whether a ranking holds once totals become rates. See [Denominator sensitivity](#denominator-sensitivity).
5. Add a chart to **Storyboard**. Write a claim, caveat, and alternative interpretation, then present the cards or revisit the evidence behind them.
6. In **Export & provenance**, save to IndexedDB or download a project JSON, chart PNG/SVG, aggregate CSV, or self-contained story HTML. Import the JSON to reproduce the workspace.

[Gallery](screenshots/gallery.png) · [Mobile composer](screenshots/mobile-composer.png) · [Case study](case-study.md) · [Architecture](architecture.md) · [Project status](../PROJECT_STATUS.md)

## Driver decomposition

Driver decomposition answers "which segments make up this change?" for an additive KPI. Choose a sum of a numeric measure or a count, a date field, a baseline period and a current period, and one or two text dimensions. PrismLab returns a ranked contribution tree.

![Driver decomposition of fictional retail sales by region and channel](screenshots/driver-decomposition.png)

- **Arithmetic.** For each segment, change = current total − baseline total. DuckDB computes the leaf totals, one per combination of dimension values. The tree rolls them up in TypeScript, so every parent equals the sum of its children. A separate query computes the overall total, and the panel reports whether the tree reconciles with it. The tolerance is 1e-9 of the largest total.
- **Periods.** Both periods are inclusive calendar days in the analysis timezone, and they must not overlap, so no row counts twice. The suggested periods split the observed date range into two halves.
- **Filters.** The current view's filters apply to both periods. A filter on the period field is ignored, because the periods replace it.
- **Missing values.** Missing or invalid measures add nothing to a sum and are not counted. Rows without a valid dimension value form an **Unknown (missing)** segment, which stays separate from a real value spelled "Unknown". Row counts show both matching rows and rows with a valid measure.
- **Ranking and shares.** Siblings are ranked by absolute change, with ties broken alphabetically and missing segments last. Share of net change is the segment change divided by the overall change. It can exceed 100% or be negative when segments move in opposite directions, and it is blank when the net change is zero.
- **Evidence.** **Inspect rows** opens up to 100 source rows for any node, labeled Baseline or Current, using the same filters that produced the node. **Export decomposition CSV** writes every node's totals. **Export query context** writes the dataset digest, settings, shared filters, totals, reconciliation result and generated SQL.
- **Reliability.** The **Data reliability** status for the source dataset appears in the panel heading, so upstream warnings stay visible next to the result.

**Scope.** Averages, minimums, maximums, rates and ratios are not offered because they do not add across segments. Each row belongs to exactly one segment, so the categories do not overlap. A value that is stored as a number but is itself a rate (for example `return_rate`) should not be summed. The tree is descriptive arithmetic: it shows where a change appears, not why it happened. A combination of two dimensions is limited to 2,000 segments.

**Example investigation.** In the fictional retail demo, summed `sales_usd` rose from 681,924 (January 1 to June 16, 2024) to 886,548 (June 17 to December 1, 2024), a change of +204,624. By region, East contributed +62,712 (30.6%), West +55,008, South +47,304 and North +39,600. Inside East, Online and Store each added +31,356. The retail data is synthetic and represents no real company.

**Tests.** `tests/decomposition.test.ts` checks 10 DuckDB fixtures, including missing categories, a literal "Unknown" value, zero and negative changes, refunds, invalid amounts, shared filters, empty results and decimal sums. In each fixture, every parent equals the sum of its children and the root matches the independent total. Every node is also re-queried through its own source filter and returns the same totals and row count. Hand-checked values, timezone period boundaries and validation rules are covered too. `tests/decomposition.spec.ts` covers the retail workflow, exports, reload, shared filters, invalid settings, missing segments, keyboard use and axe at 320 and 1,440 pixels.

**Future option (advisory).** A governed, shared semantic layer would help if several teams need common KPI definitions across datasets. It is not needed for this local, single-analyst workflow.

## Denominator sensitivity

![Denominator sensitivity for fictional retail sales by region, absolute and per order](screenshots/denominator-sensitivity.png)

A rate can rank groups differently from the absolute total it is built from. **Denominator sensitivity** in Linked analysis shows both rankings side by side so that the choice of denominator is visible rather than implied.

**Settings.** Choose a text field to group by, a numeric numerator, and one or two numeric denominators. Each denominator is read as either **Sum of rows** (for example, orders or eligible people recorded per row) or **One value per group** (for example, a population that is repeated on each row of a region). Rates can be shown per unit, per 100, per 1,000 or per 100,000. The view's filters apply to every query.

**Arithmetic.** For each group, the numerator is `SUM(numerator)` over the group's rows. A summed denominator is `SUM(denominator)` over the same rows. A one-value-per-group denominator is the single distinct value shared by every row in the group. The rate is `numerator / denominator × scale`. The all-groups rate divides the total numerator by the total summed denominator, or by the sum of the per-group values.

**Validity.** A rate is reported only when every row in the group has a valid numerator and denominator, the denominator is not negative and not zero, and a one-value-per-group denominator has exactly one distinct value. Otherwise the group is shown with its absolute total and a status (missing numerator, missing denominator, conflicting denominator, negative denominator or zero denominator), the number of affected rows, and no rate or rate rank. The all-groups rate is withheld when any group is invalid. Missing or invalid group values form an **Unknown (missing)** group, which stays separate from a real value spelled "Unknown". Rates below 1 keep four significant digits, so a rate such as 0.000005 never displays as 0.

**Ranking.** Groups are ranked highest first. Ties are ordered by label, with Unknown (missing) last. Each rate rank shows its shift from the absolute rank. The finding also reports how far apart the valid rates are. A gap below 1% is marked as too narrow to support a ranking on its own.

**Warnings.** Fields whose names contain a whole word that suggests a rate, ratio or average (for example `return_rate`, `avg_price` or `income_per_capita`, but not `generated_kwh`) are flagged when they would be summed. A summed denominator whose value never changes within any group is flagged as a likely group attribute that should use One value per group.

**Reconciliation and evidence.** Group numerators, summed denominators and row counts are checked against an independently queried total within 1e-9 times the largest magnitude. Every group can open its source rows. **Export rates CSV** writes each group's values, rates, ranks, shifts and statuses. **Export calculation definition** writes a JSON file with the dataset digest and revision, settings, filters, timezone, formulas, validity rules, results, reconciliation and SQL. Settings are saved with the workspace and project JSON.

**Example.** In the fictional retail demo, East leads absolute `sales_usd` with 476,556, and North is last with 307,680. Per order, the order fully reverses. North is first at 84.2959, then South at 84.2333, West at 84.2044 and East at 84.1823. All four groups change position, but the highest rate is only 0.13% above the lowest, so the panel warns that the gap may not support a ranking. The retail data is synthetic and represents no real company.

**Tests.** `tests/normalization.test.ts` runs 25 DuckDB fixtures and compares every group's totals, status, rate and rank with an independent TypeScript calculation over the raw strings. The fixtures cover zero, missing, invalid, negative, infinite and conflicting denominators, missing numerators, missing and literal Unknown groups, blank groups, ties, filters, every scale, decimals, large magnitudes, negative and zero numerators, two denominators and 30 groups. Every group is also re-queried through its own source filter. `tests/normalization.spec.ts` covers the retail workflow, exports, reload, invalid denominators, the repeated-attribute warning, a missing group beside a literal Unknown group, tiny rates, keyboard use and axe at 320 and 1,440 pixels.

## Data and limits

The examples are a fictional retail CSV and a curated January 2024 USGS earthquake snapshot. [The data manifest](../fixtures/manifest.json) records sources, licenses, and checksums. To rebuild the Parquet snapshot from the included source CSV, install Python DuckDB 2.0.1 and run `python scripts/prepare-fixtures.py`. The basemap is Natural Earth.

Local files stay in the browser. The app limits files to 30 MiB, 80 columns, and 1,000,000 rows. Browser memory may limit dense or heavily compressed Parquet before those caps. Chart and evidence table limits are described in the [architecture notes](architecture.md). Blank strings are treated as missing, column distinct counts are approximate, and duplicate source labels use DuckDB's normalized labels. IndexedDB holds one saved workspace per browser profile. Offline access depends on a prior online visit and available browser storage.

## Verification and deployment

```sh
npm run lint
npm run typecheck
npm test
NEXT_PUBLIC_BASE_PATH=/PrismLab-DV npm run build
npx playwright install chromium
NEXT_PUBLIC_BASE_PATH=/PrismLab-DV npm run e2e
```

To deploy this repository, set **Settings → Pages → Source** to **GitHub Actions**. The Pages workflow builds the static export for `/PrismLab-DV` and deploys after successful verification on `main`. It can also be dispatched manually.
