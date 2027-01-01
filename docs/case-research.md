# Case data sources

Each case asks a separate question, uses a reproducible public snapshot and includes its own visual analysis, takeaway and source limitations. The climate, connectivity, transit and seismic snapshots were retrieved November 26, 2026 (America/New_York). Each cover image is drawn from its case data by `npm run covers`. The warming cover uses the climate stripes format by Ed Hawkins.

| Case | Question | Source and coverage | Evidence |
| --- | --- | --- | --- |
| [Grid Atlas](grid-research.md) | Where is clean electricity replacing fossil generation? | Ember, 2000–2025 | Clean supplied 42.5% of global generation in 2025. Solar accounted for the largest source gain. |
| A hotter planet | Does the warming signal persist across decades? | NASA GISTEMP v4, 1880–2025 | The trailing 10-year mean rose from −0.21°C in 1880–1889 to +1.01°C in 2016–2025. |
| The digital divide | How much of the world is online, and where are gaps? | World Bank World Development Indicators / ITU, 2000–2024 | Worldwide use reached 71.2% in 2024. India gained about 35.4 percentage points compared with 2019 and remained below that world level. |
| New York rides again | Did MTA modes recover equally? | MTA daily comparable-day series, March 2020–December 2024 | The December 2024 subway average was 77% of the pre-pandemic comparison. Long Island Rail Road was near 94% and MTA road crossings reached 105%. |
| The seismic atlas | How are large earthquakes distributed? | USGS Earthquake Catalog, 2000–2025 inclusive | The catalog recorded 3,874 earthquakes of magnitude 6.0 or above. Of those, 387 reached magnitude 7.0 or above and 3,063 were shallower than 70 km. |

## Reproduce the data snapshots

Download the five files below into one directory. Run `python scripts/prepare-cases.py <directory> --retrieved <YYYY-MM-DD>` with the date the files were downloaded, for example `python scripts/prepare-cases.py ~/prismlab-downloads --retrieved 2026-11-26`. Each output embeds the SHA-256 digests of its input files under `provenance`. Revise the research numbers and rerun the browser checks if the source agencies revise past observations.

| File | Public download | Attribution or terms |
| --- | --- | --- |
| `temperature.csv` | [NASA global Land–Ocean Temperature Index](https://data.giss.nasa.gov/gistemp/tabledata_v4/GLB.Ts+dSST.csv) | [NASA GISS GISTEMP v4](https://data.giss.nasa.gov/gistemp/). Cite the project and respect its guidance. |
| `internet.json` | [World Bank indicator API](https://api.worldbank.org/v2/country/all/indicator/IT.NET.USER.ZS?format=json&date=2000:2024&per_page=12000) | [World Bank data terms](https://www.worldbank.org/en/about/legal/terms-of-use-for-datasets), with ITU attribution. The indicator snapshot identifies November 11, 2026 as the last update. |
| `countries.json` | [World Bank economy metadata API](https://api.worldbank.org/v2/country?format=json&per_page=400) | World Bank region and country descriptors. |
| `mta.json` | [New York State open data API](https://data.ny.gov/resource/vxuj-8kew.json?$limit=5000&$order=date) | [Metropolitan Transportation Authority dataset](https://data.ny.gov/d/vxuj-8kew). The agency replaced this series in January 2025 with one without the baseline ratios. |
| `quakes.csv` | [USGS ComCat query](https://earthquake.usgs.gov/fdsnws/event/1/query?format=csv&starttime=2000-01-01&endtime=2026-01-01&minmagnitude=6&orderby=time-asc) | [USGS public domain](https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits). [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) public-domain geometry comes from the Grid Atlas basemap. |

## Pinned warming citations

The **Copy citation** action in *A hotter planet* cites one finding: the trailing ten-year global temperature anomaly through 2025. Its link names an archived revision, so it keeps reopening the published value and evidence after `public/research/warming.json` is refreshed.

| Path | Contents |
| --- | --- |
| `public/research/warming.json` | Live data for normal visits. Its `revision` field names the archive record it was published as. |
| `public/research/archive/warming/manifest.json` | Append-only list of published revisions. |
| `public/research/archive/warming/<id>.json` | The normalized payload (`rows` and `provenance`), byte for byte. |
| `public/research/archive/warming/<id>.csv` | The evidence CSV behind the cited finding: annual anomaly and trailing mean through the end year. |

A revision ID such as `gistemp-v4-14c7c1469e225f4a` is the first 16 hex characters of a SHA-256 over the data digest, source URL, retrieval date, baseline, input file digests and calculation version (`revisionText` in `src/research/archive.ts` and `revision_id` in `scripts/warming_archive.py`). Each manifest record also stores the calculation description and the materialized finding: window, value, displayed value and text. A pinned view shows that stored value even if a later release changes the method, and the page notes any difference from the current calculation.

The dashboard reads `?snapshot=<id>` and resolves it only through the manifest. It never builds a file path from the query string. It also checks the SHA-256 of the archived payload before rendering. A malformed, unknown or altered revision shows an unavailable notice with a link to the latest case. Visits without `snapshot` load the live file, and older links that carry only `year`, `range` or `month` work as before. A citation link states `snapshot`, `year` and `range` explicitly and ends with `#warming-citation`.

The first revision was archived from the committed November 26, 2026 derivation, whose input digest is `a7b1939d…5e81253`. The NASA download itself was not available during the archive build. The archive therefore holds the public-snapshot derivation and no synthetic data.

### Refreshing the warming data

1. Download a new `temperature.csv` and run `python scripts/prepare-cases.py <directory> --retrieved <YYYY-MM-DD>`. The script writes the live file, a new archive payload and evidence CSV, and appends one manifest record. To archive the live file that is already committed, run `python scripts/warming_archive.py archive --retrieved <YYYY-MM-DD>`.
2. Run `python scripts/warming_archive.py check`. It fails if any ID is duplicated, does not match its recorded metadata, or points to a missing or altered file, or if a record no longer reproduces its published finding.
3. Commit the new archive files and manifest with the refreshed data. Never edit, rename or delete a published archive file. The script refuses to overwrite one, and a rerun with identical inputs changes nothing.
4. If the source date, baseline or end year in the case copy changes, update `src/research/notes.ts` and `src/research/cases.ts` and rerun the browser checks.

`npm test` runs this workflow in a temporary copy of the repository. It uses the test-only fixture `fixtures/warming-revised.json`, which raises annual values from 2020 onward by 0.03°C and has a placeholder input digest. That fixture must never be archived under `public/`. The Chromium tests serve the same fixture as the live dataset to confirm that a copied citation still restores the 2025 value and a byte-identical evidence CSV.

If the citation feature is removed after publishing, keep `public/research/archive/warming/` and a reader for `?snapshot=` so cited links keep resolving.

## Analysis choices

- **Climate** uses NASA’s annual anomaly column directly and averages the ten annual values for the trailing mean. Monthly heatmap cells use separate month-specific baseline anomalies. December 2025 closes the final full year. Incomplete years are excluded.
- **Connectivity** uses published population shares and preserves the World aggregate. Discrete observations are kept without filling gaps. The five-year ranking requires both the selected and endpoint observations for each economy.
- **Mobility** averages MTA daily estimates over full calendar months. Recovery averages the published comparable-day ratios. Bridge and tunnel counts are vehicles. Early bus counts used modeled estimates, as described in the MTA methodology. The analysis compares series but cannot infer mode switching.
- **Seismic** preserves the preferred USGS magnitude and depth and filters to records identified as earthquakes. Points mark epicenters. Annual counts and magnitude bands are descriptive. The map does not account for how depth, soils, infrastructure or exposure affect risk at a specific site.
