# PrismLab

PrismLab is a static web app with two parts. The case collection is five interactive studies of public datasets. The Studio is a workspace for analysing your own CSV or Parquet files. Studio files are processed in the browser with DuckDB-Wasm and are never uploaded.

Live site: https://sheikhrobinemon-usf.github.io/PrismLab-DV/

![The PrismLab case collection](docs/screenshots/prismlab-collection.jpg)

## Cases

| Case | Question | Source |
| --- | --- | --- |
| [Grid Atlas](https://sheikhrobinemon-usf.github.io/PrismLab-DV/cases/grid-atlas/) | Where is clean electricity replacing fossil power? | Ember |
| [A hotter planet](https://sheikhrobinemon-usf.github.io/PrismLab-DV/cases/warming/) | Is global warming visible beyond the hottest individual years? | NASA GISTEMP |
| [The digital divide](https://sheikhrobinemon-usf.github.io/PrismLab-DV/cases/digital-divide/) | How much of the world is online, and where are the gaps? | World Bank and ITU |
| [New York rides again](https://sheikhrobinemon-usf.github.io/PrismLab-DV/cases/transit-recovery/) | Did the subway, buses and commuter rail recover at the same pace? | MTA Open Data |
| [The seismic atlas](https://sheikhrobinemon-usf.github.io/PrismLab-DV/cases/seismic-atlas/) | Where are large earthquakes recorded, and how common are the largest events? | USGS Earthquake Catalog |

Each case reads a committed data snapshot with recorded checksums, and every chart can show and export the rows behind it. A data reliability report checks each snapshot for freshness, missing values, duplicate keys and schema changes. The warming case can cite a pinned archive revision, so a quoted figure still resolves after NASA revises its series.

## Studio

- Import a CSV or Parquet file (up to 30 MiB, 80 columns and 1,000,000 rows), or load the retail or earthquake example.
- Build line, bar, scatter, histogram, heatmap or map charts. Selecting a value shows the source rows that produced it.
- Compare a filtered view against a baseline, and flag aggregates above or below a threshold.
- Break a change in a sum or count between two periods down by one or two dimensions (driver decomposition).
- Check whether a ranking by total still holds per order, per person or per another denominator (denominator sensitivity).
- Flag averages and rates that rest on too few observations, with a minimum sample size you set (minimum sample).
- Save charts to a storyboard with a claim and caveat, then export the project as JSON, the chart as PNG or SVG, or the story as a single HTML file.

## Documentation

- [Studio guide](docs/studio.md)
- [Studio walkthrough with the example datasets](docs/case-study.md)
- [Architecture](docs/architecture.md) and [performance measurements](docs/performance.md)
- [Case data sources and reproduction](docs/case-research.md), and [Grid Atlas sources](docs/grid-research.md)
- [Design notes](docs/ui-ux-research.md)
- [Decision record: citation archive storage](docs/decisions/0001-citation-archive-storage.md)
- [Project status](PROJECT_STATUS.md)

## Development

Requires Node.js 22 or later. CI uses Node.js 24.

```bash
npm ci
```

```bash
npm run dev
```

The dev server runs at http://localhost:3000, and the Studio is at `/studio/`. Checks:

```bash
npm run lint
```

```bash
npm run typecheck
```

```bash
npm test
```

```bash
NEXT_PUBLIC_BASE_PATH=/PrismLab-DV npm run build
```

```bash
NEXT_PUBLIC_BASE_PATH=/PrismLab-DV npm run e2e
```

The end-to-end tests need a Chromium build (`npx playwright install chromium`). `npm test` runs the unit and SQL tests with Node's test runner and DuckDB. `npm run covers` redraws the case cover images from the data snapshots.

## Deployment

The site is exported as static files and served from GitHub Pages under `/PrismLab-DV/`. Pages serves a snapshot of the export committed at the repository root, and `.github/workflows/pages.yml` also deploys the export after the CI workflow passes on `main`. To refresh the root snapshot, build with the base path above and copy the contents of `out/` to the repository root.

## Data

The case snapshots are under `public/research/` and `src/grid/`, with sources, retrieval dates and checksums in [case-research.md](docs/case-research.md). The Studio examples are a synthetic retail CSV and a January 2024 extract of the USGS catalog, recorded in [fixtures/manifest.json](fixtures/manifest.json). The basemap is Natural Earth. The retail data is synthetic and does not describe a real company.
