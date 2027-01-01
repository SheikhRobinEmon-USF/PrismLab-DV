# PrismLab Studio

The Studio is a browser workspace for exploring a CSV or Parquet file. Select a chart value to see the records behind it, or save the chart and its exact query to a storyboard. Files are read with DuckDB-Wasm in the browser and are not uploaded.

![Linked analysis with monthly retail sales and the source rows for one month](screenshots/linked-analysis.png)

## Walkthrough

1. Load the retail example or import a CSV or Parquet file. **Datasets** shows the inferred column types, missing and invalid values, and a preview of the source rows. The earthquake example has latitude and longitude columns for the map.
2. In **Chart composer**, choose a measure, an aggregation and one of six chart types, then set a time grain or add filters. A histogram needs a numeric X field, and a map needs latitude and longitude columns.
3. In **Linked analysis**, select a chart value or a row in the chart data table. The evidence inspector, the contributing-rows chart and the source records update to match. You can apply a time window, or capture a baseline and compare it with a second set of filters.
4. Also in **Linked analysis**, use [driver decomposition](#driver-decomposition) to split a change between two periods, [denominator sensitivity](#denominator-sensitivity) to check whether a ranking holds as a rate, and [minimum sample](#minimum-sample) to flag rates built from few observations.
5. Add a chart to the **Storyboard**, write a claim, a caveat and an alternative explanation, then present the cards.
6. In **Export & provenance**, save the workspace to browser storage or download the project JSON, the chart as PNG or SVG, the aggregates as CSV, or the story as one HTML file. Importing the project JSON restores the workspace.

More: [the walkthrough with both examples](case-study.md), [architecture](architecture.md), the [gallery](screenshots/gallery.png) and the [mobile composer](screenshots/mobile-composer.png).

## Driver decomposition

Driver decomposition shows which segments make up a change in an additive measure. Choose a sum of a numeric field or a count of rows, a date field, a baseline period and a current period, and one or two text dimensions. The result is a ranked tree of contributions.

![Driver decomposition of synthetic retail sales by region and channel](screenshots/driver-decomposition.png)

- **Arithmetic.** Each segment's change is its current total minus its baseline total. DuckDB computes one total per combination of dimension values, and the tree adds them up, so every parent equals the sum of its children. A separate query computes the overall total, and the panel reports whether the tree matches it within 1e-9 of the largest total.
- **Periods.** Both periods are inclusive calendar days in the analysis timezone and must not overlap. The suggested periods split the observed date range in half.
- **Filters.** The current view's filters apply to both periods. A filter on the period field is ignored, because the periods replace it.
- **Missing values.** A missing or invalid measure adds nothing to a sum. Rows without a valid dimension value form an **Unknown (missing)** segment, kept separate from a real value spelled "Unknown".
- **Ranking and shares.** Segments are ranked by the size of their change. Share of net change can be negative or exceed 100% when segments move in opposite directions, and it is blank when the net change is zero.
- **Evidence.** **Inspect rows** opens up to 100 source rows for any segment. The CSV export lists every segment, and the query context export records the dataset digest, settings, filters, totals and SQL.

Averages, minimums, maximums and rates are not offered because they do not add up across segments. A field such as `return_rate` is stored as a number but should not be summed. The tree shows where a change appears, not why it happened. Two dimensions are limited to 2,000 segments.

**Example.** In the retail example, total `sales_usd` rose from 681,924 (January 1 to June 16, 2024) to 886,548 (June 17 to December 1, 2024), a change of +204,624. East contributed +62,712 (30.6%), West +55,008, South +47,304 and North +39,600. Within East, Online and Store each added +31,356.

## Denominator sensitivity

![Denominator sensitivity for synthetic retail sales by region, in total and per order](screenshots/denominator-sensitivity.png)

A rate can rank groups differently from the total it is built from. **Denominator sensitivity** shows both rankings side by side, so the choice of denominator is visible.

- **Settings.** Choose a text field to group by, a numeric numerator and one or two numeric denominators. A denominator is read either as **Sum of rows**, such as orders recorded on each row, or as **One value per group**, such as a population repeated on every row of a region. Rates can be shown per unit, per 100, per 1,000 or per 100,000.
- **Arithmetic.** The rate is the group's summed numerator divided by its denominator, times the scale. The all-groups rate divides the overall numerator by the overall denominator.
- **Validity.** A rate is shown only when every row in the group has a valid numerator and denominator and the denominator is positive. A one-value-per-group denominator must have exactly one distinct value. Otherwise the group keeps its total, shows why it has no rate and how many rows are affected, and gets no rate rank. Rates below 1 keep four significant digits, so a small rate is never shown as 0.
- **Ranking.** Groups are ranked highest first, and each rate rank shows how far it moved from the total rank. When the highest and lowest valid rates are less than 1% apart, the panel says the gap is too narrow to rank on.
- **Warnings.** A field whose name suggests a rate or an average (such as `return_rate`, `avg_price` or `income_per_capita`) is flagged if it would be summed. A summed denominator that never changes within a group is flagged as a likely group attribute.
- **Evidence.** The totals are checked against an independent query. Each group can open its source rows. The CSV export lists each group's values, rates, ranks and statuses, and the calculation definition export records the settings, filters, formulas, results and SQL.

**Example.** In the retail example, East has the highest total `sales_usd` (476,556) and North the lowest (307,680). Per order the order reverses: North 84.30, South 84.23, West 84.20 and East 84.18. The highest rate is only 0.13% above the lowest, so the panel warns that the gap is too small to support a ranking.

## Minimum sample

A rate of 80% from 5 visitors looks as decisive as 45% from 2,000. **Minimum sample** in Linked analysis shows the sample size behind every average and group rate and flags those below a minimum you set. The default minimum is 30.

![Minimum sample settings with the retail example counted in orders](screenshots/minimum-sample-settings.png)

- **What is checked.** Chart averages, and every rate in denominator sensitivity. Sums, counts, minimums and maximums are not rates, so they are not checked.
- **Sample size.** For a chart average, the sample is the number of valid values behind it. With the zero policy for missing values, missing values count as observations. For a group rate, choose either the group's source rows or the rate's own denominator. Use the denominator when each row already counts many observations, such as orders or visitors. A denominator used this way must be a whole number.
- **Checks.** Each value gets one of four checks: **Sufficient sample** (at least the minimum), **Below minimum sample**, **No observations** (a sample of zero) or **Sample unknown** (the rate itself is invalid, or the denominator is not a whole count).
- **Ranking.** By default, small samples stay in the rate ranking and are marked "small sample". If the top rate rests on a small sample, the finding says so. With **Rank only rates that meet the minimum**, those groups are listed as not ranked and the remaining ranks are recalculated.
- **Evidence.** The chart data table, the evidence inspector and the aggregates CSV show the check for each average. The rates CSV adds the sample size and check for each denominator, and the calculation definition export records the settings. The settings are saved with the workspace and project JSON.

Meeting the minimum means there are enough observations to read a value. It is not a significance test, and two rates that both pass can still differ only by chance.

**Example.** In the retail example, each region has 24 monthly rows, so by source rows all four per-order rates are below the default minimum of 30, and the panel notes that North's leading rate rests on 24 rows. Counted in orders, every region passes: North has 3,650 orders, South 4,321, West 4,991 and East 5,661. With a minimum of 4,500 orders and ranking limited to sufficient samples, only West (84.2044) and East (84.1823) are ranked.

## Data and limits

The examples are a synthetic retail CSV and a January 2024 extract of the USGS earthquake catalog. [The data manifest](../fixtures/manifest.json) records their sources, licenses and checksums. To rebuild the Parquet file from the included CSV, install the Python DuckDB package (version 2.0.1) and run `python scripts/prepare-fixtures.py`. The basemap is Natural Earth.

Files are limited to 30 MiB, 80 columns and 1,000,000 rows. Dense or heavily compressed Parquet can exhaust browser memory before those limits. Blank strings count as missing, distinct counts are approximate, and duplicate column names are renamed the way DuckDB renames them. The browser keeps one saved workspace per profile. Offline use needs an earlier online visit and available browser storage.

## Testing and deployment

See [Development](../README.md#development) and [Deployment](../README.md#deployment) in the README.
