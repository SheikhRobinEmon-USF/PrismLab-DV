# Studio walkthrough: retail and earthquake examples

This note follows the two Studio examples. A chart shows a pattern quickly, but a reader also needs to know which rows produced a value, how missing data was handled and whether the source changed after a note was written. The Studio keeps that information with every chart.

The analysis view uses one typed query for the plotted values, the table and the headline measure. Selecting a mark narrows the evidence inspector and the contributing-rows chart, and the chart data table offers the same selection by keyboard. A chart saved to the storyboard keeps the data digest, the query, the aggregate value, the numerator and denominator where they apply, and its stated limitations.

The retail example has 96 synthetic transactions in twelve monthly groups, with total sales of $1,568,472. Filtering to South leaves 24 rows totaling $363,972. The saved query definition reproduces both values from the source file. The data is synthetic, and the comparison describes a difference in filtered totals without assigning a cause.

The earthquake example shows Parquet import and map marks using real USGS records. Each point groups the records at one coordinate pair. Coverage is limited to the catalog query's date window and magnitude threshold, so the sample cannot show differences in overall earthquake frequency by place or over time.

See also the [architecture](architecture.md) and [performance measurements](performance.md).
