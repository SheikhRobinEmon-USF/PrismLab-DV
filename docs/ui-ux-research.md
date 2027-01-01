# Design notes

Last revised November 28, 2026.

## The reader's task

A reader should be able to state a case's finding, see who produced the data, change a filter, check the number behind a chart and return to the same view later. An analyst needs the same path plus a citation and an export. These notes record the layout decisions made for that task. They are based on a review of the previous build and published guidance, not on sessions with readers.

## Changes

| Problem in the previous build | Change | Guidance followed |
| --- | --- | --- |
| Controls came before the explanation, and large photo headers filled the first screen on phones. | Each case opens with its question, a named statistic with its year and source, and a preset that shows a useful comparison. | Segel and Heer, [Narrative Visualization](https://vis.stanford.edu/papers/narrative.html); ONS [chart text](https://service-manual.ons.gov.uk/data-visualisation/guidance/chart-text) |
| Values were readable only inside a canvas or map, or by downloading a file. | Every plot has a captioned, paginated HTML table that follows the same filters, time range and units. | W3C WAI [complex images](https://www.w3.org/WAI/tutorials/images/complex/); Datawrapper [accessibility notes](https://www.datawrapper.de/docs/how-we-make-sure-our-charts-maps-and-tables-are-accessible) |
| A selected year or country was lost on reload or when a link was shared. | Supported choices are validated and stored in the URL. Reset clears only the case's own options. | Our World in Data [Grapher](https://ourworldindata.org/grapher/electricity-mix?tab=table) |
| Cases were linked only in sequence, and the library cards did not say what each case contained. | The library shows each case's lead figure and source, and every case page links to the other four. | Tableau [dashboard guidance](https://help.tableau.com/current/pro/desktop/en-us/dashboards_best_practices.htm) |
| Grid Atlas and the other cases used different layouts, and pale chart marks sat on dark surfaces. | All cases share one light layout, type scale and color set. Chart colors were checked against the light background. | Financial Times [Visual Vocabulary](https://github.com/Financial-Times/chart-doctor/tree/main/visual-vocabulary) |

## Mobile measurement

In headless Chromium at 390 by 844 CSS pixels, after the first chart rendered, the climate chart moved up from 875 to 777 pixels from the top of the page. The Grid Atlas chart moved from 844 to 841 pixels while the page gained the source line and preset. In both cases the preset moved focus to the explorer and brought its top to 66 pixels below the viewport top. These are layout measurements on two pages. They say nothing about loading time or how quickly a person completes a task.

## Open questions for reader testing

- Can a first-time reader find the World and Kenya values for a given year and send that view to someone else?
- Can a reader name a limitation of the transit comparison from the methods section?
- Do keyboard-only and screen-reader users reach the tables and citations without help?
- On real phones, do readers use the tables, or do they need more labels on the charts themselves?

Record task completion, errors in reading a number and time to check a claim before changing chart types or adding annotations.
