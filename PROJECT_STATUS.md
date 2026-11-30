# PrismLab project status

## Pinned warming citation

*A hotter planet* now has a **Copy citation** action for the trailing ten-year anomaly through 2025, which was +1.01°C for 2016–2025 against the 1951–1980 baseline. The link names archive revision `gistemp-v4-14c7c1469e225f4a`. That revision holds the normalized NASA GISTEMP v4 snapshot retrieved November 26, 2026, its evidence CSV and the materialized finding, so the link keeps reopening that value after `warming.json` is refreshed. Normal visits and older filtered links still load the live data. An unknown, malformed or altered revision shows an unavailable notice that links to the latest case. [Procedure and design](docs/case-research.md#pinned-warming-citations) · [Storage advisory](docs/CONSULTANCY.md)

The first revision was archived from the committed derivation, whose input digest is `a7b1939d…`. The NASA download and the GitHub Pages settings API were unreachable from the build environment. The archive was therefore not regenerated from a fresh NASA download, and the configured Pages source was not verified. A test-only revised fixture exercises the refresh workflow.

Checks run November 30, 2026, on Node.js 22.23.5 and Python 3.13.18 from a clean `npm ci`: lint, type checking, 35 SQL, serialization and archive tests (9 new), `python scripts/warming_archive.py check`, the Pages build with `NEXT_PUBLIC_BASE_PATH=/PrismLab-DV`, and 35 Chromium tests (9 new). The new browser tests cover a copied citation reopened in a fresh context after the live data changes, with a byte-identical evidence CSV and the 2025 value. They also cover invalid and unknown IDs, a tampered archive file, unpinned legacy links, and keyboard copy with the manual clipboard fallback plus axe at 320 and 1,440 pixels. The dependency audit reported zero vulnerabilities. The root static snapshot was refreshed from that export. The live deployment and the archived URL on the published `/PrismLab-DV/` site have not been verified yet.

## Research experience redesign

The library and all five case pages share the editorial design, with more visible findings, methodology and lateral navigation. The dashboards provide guided views, shareable filters, reset controls and captioned data tables. The keyboard and viewport checks, preset and table workflow, and filtered-link round trip run in Chromium.

See [the industry benchmark and measured phone layouts](docs/ui-ux-research.md).

## Maintenance audit

- Selecting the same chart point repeatedly preserves the records and evidence. The baseline query runs independently and its error stays with the comparison. Comparison deltas use complete filter states with compatible fields and missing-value handling.
- The climate dashboard’s monthly scale covers the full snapshot, including January 1893 at −0.81°C.
- The offline cache now refreshes mutable files online, keeps offline fallback responses, and versions caches by the full export and deployment scope.

The dependency audit reported zero known vulnerabilities. The release was checked with lint, type checking, the Pages build, 26 SQL and serialization tests, and 26 Chromium tests. New regressions cover repeated selection, whole-view comparisons, invalid baselines, online data refresh, and offline cache fallback.

## Research collection

PrismLab now opens on a collection of five interactive cases. Grid Atlas moved to `/cases/grid-atlas/`. The new climate, connectivity, mobility and seismic dashboards each include their own visualizations, linked selections, CSV exports, findings, conclusions and source limitations. The dataset studio remains at `/studio/`.

The production export passed lint, type checking, 26 SQL and serialization tests and 24 Chromium browser tests. Browser coverage includes navigation across all five cases, year and month selection, chart filtering, CSV export, earthquake event selection, and 320-pixel keyboard and axe checks for the collection and all four new cases.

[Published collection](https://sheikhrobinemon-usf.github.io/PrismLab-DV/) · [Source data and reproducibility](docs/case-research.md)

## Grid Atlas

Grid Atlas is an interactive research dashboard based on Ember’s annual electricity generation data, with a linked trend chart, generation mix, map, rankings, annual change chart, timeline playback, data documentation and source CSV export. The dataset studio remains at `/studio/`.

The Grid Atlas production build and all 14 Chromium tests passed locally and in [GitHub CI](https://github.com/SheikhRobinEmon-USF/PrismLab-DV/actions/runs/45910828580). The dashboard tests cover playback, year picking directly on the trend, economy and region filtering, the map, CSV export, a keyboard-accessible methodology dialog, and axe checks at widths of 320, 768 and 1440 pixels.

[Research and provenance](docs/grid-research.md) · [Desktop preview](docs/screenshots/grid-atlas.webp) · [Mobile preview](docs/screenshots/grid-atlas-mobile.webp)

The production export is also committed at the root for the repository’s current branch-based GitHub Pages source. The workflow upload and deployment succeeded, but the public URL continued serving the legacy README build. The root snapshot lets the configured branch deployment serve the dashboard.

## Dataset studio

## Implementation

- M0 · Next.js static export, responsive theme, original chart-based gallery, CI and Pages workflows, fixtures and architecture notes.
- M1 · Worker-owned CSV and Parquet, staged and cancellable imports, strict parser errors, typed profiling and source preview.
- M2 · Validated query contracts, bound parameters, local calendar bucketing, missing-value policies, summary and record drilldown.
- M3 · Line, bar, scatter, histogram, heatmap and map; linked selection; adjustable time windows; baseline comparison; keyboard-accessible chart data.
- M4 · Storyboard editing, presentation, revision-aware evidence, IndexedDB save/restore, and portable project, chart, aggregate and story exports.
- M5 · SQL golden tests, Chromium workflows, keyboard and reduced-motion checks, axe on the gallery at four widths, and browser benchmarks. [Measurements](docs/performance.md)
- M6 · Static route export, walkthrough, screenshots, case study, deployment workflow. GitHub Pages requires the repository's Pages source to be set to GitHub Actions.

## Verification

The clean-checkout run passed `npm ci`, `npm run lint`, `npm run typecheck`, all 26 SQL and serialization tests, and `npm run build` with the GitHub Pages base path. The production dependency audit reported zero vulnerabilities. A tracked-file scan found no recognized GitHub tokens, AWS access-key identifiers, or private-key blocks.

All nine Chromium tests passed on the production export. They cover CSV and Parquet, malformed input, chart variants, keyboard time-window selection, linked records, storyboard revision changes, reload, JSON round trip, offline restore and all download formats. The responsive checks used widths of 320, 375, 768 and 1440 pixels. The gallery and the 320-pixel linked view passed the tested axe WCAG rules.

Safari, Lighthouse and multi-device performance remain unverified. Commands are in the [README](README.md#verification-and-deployment).

The full first-run asset bundle includes two DuckDB-Wasm variants. A browser loads the variant it supports. Large and wide data may hit browser memory limits before the documented import caps.
