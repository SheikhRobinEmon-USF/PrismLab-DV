# Project status

## Current release

January 1, 2027. Adds a minimum sample check to the Studio and revises the project's copy and imagery.

- **Minimum sample.** Chart averages and denominator sensitivity rates show their sample size and whether it meets a configurable minimum (default 30). A group rate's sample is either its source rows or its own denominator, and rates below the minimum can be left out of the ranking. See [the Studio guide](docs/studio.md#minimum-sample).
- **Cover images.** The five case covers and the Studio artwork are drawn from each case's own data by `npm run covers` and `src/demo-art.ts`, replacing generated illustrations.
- **Copy.** The README, Studio guide, design notes and case pages were rewritten in plain language. The storage advisory is now [decision record 1](docs/decisions/0001-citation-archive-storage.md).
- **Dependencies.** `npm audit fix` updated the dev-only `js-yaml` (high, resource consumption) from 4.3.2 to 4.3.3.

## Verification

Run on January 1, 2027, in a Linux cloud container with Node.js 22.24.0, Python 3.13.18, Playwright 1.65.1 and Chromium 159.0.8154.112 (Playwright build 1243). The production build and browser tests used the `/PrismLab-DV` base path, as CI does.

| Check | Result |
| --- | --- |
| `npm run lint` | Passed |
| `npm run typecheck` | Passed |
| `npm test` (unit, SQL and archive tests) | 151 of 151 passed |
| `python3 scripts/warming_archive.py check` | 1 revision verified |
| `npm audit` (full tree and `--omit=dev`) | 0 vulnerabilities |
| `npm run build` | Passed |
| `npm run e2e` (Chromium) | 57 of 57 passed |

The minimum sample check has 25 acceptance fixtures in `tests/sample.test.ts`. Chart averages run through the query compiler and group rates through the denominator sensitivity SQL in DuckDB, and each result is compared with hand-checked expected values. The fixtures cover all four checks (sufficient, below minimum, no observations, unknown), both sample bases, empty views, missing and invalid values, fractional denominators and both ranking modes. `tests/sample.spec.ts` covers the retail workflow, exports, reload, invalid input and axe at 320 and 1,440 pixels.

In GitHub Actions, [Verify PrismLab run 53094676150](https://github.com/SheikhRobinEmon-USF/PrismLab-DV/actions/runs/53094676150) passed for `b4e3183`. The [Pages deploy run 53094926336](https://github.com/SheikhRobinEmon-USF/PrismLab-DV/actions/runs/53094926336) and the branch-based Pages build both succeeded and recorded `github-pages` deployments of `b4e3183`.

## Not yet verified

- The public site at https://sheikhrobinemon-usf.github.io/PrismLab-DV/ has not been loaded from the build environment, whose network does not allow `github.io`. Deployment is confirmed through the GitHub Actions and Pages deployment records.
- Safari, Firefox and Lighthouse have not been tested. Performance was measured once, in headless Chromium on Linux ([measurements](docs/performance.md)). The 150 ms small-data query target was missed.
- No reader testing has been done. The open questions are listed in the [design notes](docs/ui-ux-research.md#open-questions-for-reader-testing).
- The share of decision-facing rates with a documented sample size, and the share of rate findings with a reproducible denominator, are targets. Neither has been measured with users.
- The warming archive revision was built from the committed November 26, 2026 derivation, not from a fresh NASA download, which was unreachable from the build environment.

## History

| Date | Change |
| --- | --- |
| 2027-01-01 | Minimum sample check for averages and group rates. Data-drawn cover images, plain-language docs and UI copy, `js-yaml` patch. |
| 2026-12-29 | Merged driver decomposition, denominator sensitivity and pinned warming citations. Patched dev dependencies (`cross-spawn`, `minimatch`). CI [run 52431877311](https://github.com/SheikhRobinEmon-USF/PrismLab-DV/actions/runs/52431877311) passed and the Pages [deploy](https://github.com/SheikhRobinEmon-USF/PrismLab-DV/actions/runs/52432203477) succeeded for `62b0445`. |
| 2026-12-26 | Driver decomposition and denominator sensitivity in the Studio, with fixes for missing-group labels, tiny rates and ratio-name warnings. |
| 2026-12-11 | Data reliability checks (freshness, missing values, duplicate keys, schema) for the five cases and Studio datasets. |
| 2026-12-06 | Decision thresholds in the warming case and the Studio. |
| 2026-11-30 | Pinned, archived citations for the warming case. |
| 2026-11-28 | Shared layout for the case pages, shareable filtered views and captioned data tables. |
| 2026-11-27 | Fixes to Studio comparisons, the climate color scale and offline refresh. |
| 2026-11-26 | First Studio release, Grid Atlas, and the five-case collection. |

## Deployment

GitHub Pages serves the static export under `/PrismLab-DV/`. The Pages source is the repository root on `main`, which holds a committed copy of the `out/` export. `.github/workflows/pages.yml` also deploys the export through GitHub Actions after the CI workflow passes on `main`. To refresh the root copy, build with `NEXT_PUBLIC_BASE_PATH=/PrismLab-DV` and replace the root export files with the contents of `out/`.
