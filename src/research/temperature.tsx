"use client";

import { useMemo } from "react";
import { useViewChoice } from "./view-state";
import type { EChartsOption } from "echarts";
import { asset } from "../assets";
import { Chart, category, chartColors, defaultGrid, ink, line, scale, tip, yearMarker } from "./charts";
import { Export, Metrics, Panel, TimeControl, Toggle, mean, signed } from "./parts";
import { Citation, type CitationState } from "./citation";

/** Normalized GISTEMP rows. The live route also names the archived revision it was published as. */
export type TemperatureData = { rows: [number, number, ...(number | null)[]][]; revision?: string };
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const chartFormat = (value: number) => signed(value, 2) + "°C";
const cold = "#326895";
const hot = "#a64636";
const breachColor = "#694c9e";
const nasaCsv = "https://data.giss.nasa.gov/gistemp/tabledata_v4/GLB.Ts+dSST.csv";
const monthlyColor = (value: number) => value < 0 ? cold : hot;

export default function Temperature({ data, citation }: { data: TemperatureData; citation: CitationState }) {
  const rows = data.rows;
  const modernRows = rows.filter(row => row[0] >= 1970);
  const ranges = modernRows.length ? ["All years", "Since 1970"] : ["All years"];
  const [range, setRange] = useViewChoice<string>("range", "All years", ranges);
  const rangeRows = range === "All years" ? rows : modernRows;
  const [threshold, setThreshold] = useViewChoice<string>("threshold", "1", value => value.trim() !== "" && Number.isFinite(Number(value)));
  const [direction, setDirection] = useViewChoice<string>("breach", "above", ["above", "below"]);
  const [decade, setDecade] = useViewChoice<string>("exception-decade", "all", value => rows.some(row => String(Math.floor(row[0] / 10) * 10) === value));
  const target = Number(threshold);
  const crosses = (value: number) => direction === "above" ? value > target : value < target;
  const breaches = rangeRows.filter(row => crosses(row[1]));
  const exceptions = decade === "all" ? breaches : breaches.filter(row => Math.floor(row[0] / 10) * 10 === Number(decade));
  const availableDecades = [...new Set(rangeRows.map(row => String(Math.floor(row[0] / 10) * 10)))];
  if (decade !== "all" && !availableDecades.includes(decade)) availableDecades.unshift(decade);
  const [year, setYear] = useViewChoice<string>("year", String(rows.at(-1)![0]), value => rangeRows.some(row => String(row[0]) === value));
  const [month, setMonth] = useViewChoice<string>("month", "Jan", months);
  const focus = rows.findIndex(row => String(row[0]) === year);
  const selected = rows[focus];
  const monthScale = useMemo(() => {
    const values = rows.flatMap(row => row.slice(2)).filter(value => value != null);
    return { ...scale(value => value + "°", Math.floor(Math.min(0, ...values) * 2) / 2,
      Math.ceil(Math.max(0, ...values) * 2) / 2), interval: .5 };
  }, [rows]);
  const decades = rows.map((_, index) => index < 9 ? null : mean(rows.slice(index - 9, index + 1).map(entry => entry[1])));
  const peak = rows.reduce((a, b) => a[1] >= b[1] ? a : b);
  const calendarStart = Math.min(rows.at(-1)![0] - 15, Math.max(rangeRows[0][0], Math.floor(+year / 10) * 10 - 3));
  const recent = rangeRows.filter(row => row[0] >= calendarStart).slice(0, 16);
  const trend: EChartsOption = {
    grid: defaultGrid, tooltip: { ...tip, trigger: "axis", valueFormatter: value => typeof value === "number" ? chartFormat(value) : "Unavailable" },
    xAxis: category(rangeRows.map(row => String(row[0])), range === "All years" ? 19 : 9),
    yAxis: scale(value => value + "°", -.6, 1.4),
    series: [
      { ...line("Annual anomaly", rangeRows.map(row => row[1]), hot), markLine: {
        ...yearMarker(year), data: [{ xAxis: year }, { yAxis: target, lineStyle: { color: breachColor, width: 2 } }],
      } },
      line("Trailing 10-year mean", decades.slice(rows.length - rangeRows.length), chartColors[0]),
      { type: "scatter", name: "Threshold breach", symbol: "diamond", symbolSize: 9, z: 5,
        itemStyle: { color: breachColor, borderColor: "#fff", borderWidth: 1 },
        data: rangeRows.map(row => crosses(row[1]) ? row[1] : null) },
    ],
  };
  const calendar: EChartsOption = {
    grid: { top: 12, left: 59, right: 18, bottom: 62 },
    xAxis: category(months), yAxis: { ...category(recent.map(row => String(row[0])), 1), inverse: true },
    tooltip: { ...tip, formatter: raw => {
      if (Array.isArray(raw) || !Array.isArray(raw.value)) return "";
      const [x, y, value] = raw.value as number[];
      return months[x] + " " + recent[y][0] + " · " + chartFormat(value);
    } },
    visualMap: { min: -1.6, max: 1.6, orient: "horizontal", bottom: 2, left: "center", itemWidth: 9, itemHeight: 120,
      text: ["+1.6°C", "−1.6°C"], textStyle: { color: ink }, inRange: { color: ["#326895", "#f4f1e9", "#e6a27f", "#a63f37"] } },
    series: [{ type: "heatmap", data: recent.flatMap((row, y) => row.slice(2).flatMap((value, x) => value == null ? [] : [[x, y, value]])),
      emphasis: { itemStyle: { borderColor: "white", borderWidth: 2 } } }],
  };
  const monthly: EChartsOption = {
    grid: defaultGrid, tooltip: { ...tip, trigger: "axis", valueFormatter: value => typeof value === "number" ? chartFormat(value) : "Unavailable" },
    xAxis: category(months), yAxis: monthScale,
    series: [{ type: "bar", name: year, data: selected.slice(2).map(value => ({
      value, itemStyle: { color: value == null ? cold : monthlyColor(value) },
    })) }],
  };
  return <>
    <div className="case-controls">
      <TimeControl label="Year" values={rangeRows.map(row => String(row[0]))} value={year} set={setYear} />
      <Export filename={"nasa-gistemp-anomalies" + (citation.pinned && citation.record ? "-" + citation.record.id : "")} rows={[["Year", "Annual anomaly (°C)", ...months], ...rangeRows]} />
    </div>
    <Metrics items={[
      { label: "Annual anomaly", value: chartFormat(selected[1]), note: year + " vs. 1951–1980" },
      { label: "Trailing 10-year mean", value: decades[focus] == null ? "—" : chartFormat(decades[focus]!), note: "Through " + year },
      { label: "Warmest year in this release", value: chartFormat(peak[1]), note: String(peak[0]) + ", across all years" },
    ]} />
    <Citation citation={citation} rows={rows} />
    <div className="case-panels">
      <Panel wide title="A warming trend through time" detail="Annual anomalies in orange, trailing 10-year mean in blue"
        evidence={{ caption: "NASA GISTEMP annual anomalies", columns: ["Year", "Annual anomaly (°C)", "Trailing 10-year mean (°C)"],
          rows: rangeRows.map((row, index) => [row[0], row[1], decades[rows.length - rangeRows.length + index]?.toFixed(3)]) }}
        controls={ranges.length > 1 && <Toggle options={ranges} label="Temperature date range" value={range} choose={value => {
          setRange(value); if (value !== "All years" && +year < 1970) setYear(String(modernRows[0][0]));
        }} />}>
        <Chart option={trend} label="Annual global temperature anomalies, trailing ten-year mean, and threshold breaches marked with diamonds" chooseX={index => {
          if (rangeRows[index]) setYear(String(rangeRows[index][0]));
        }} />
        <p className="case-chart-values"><strong className="case-breach-key"><span aria-hidden>◆</span> Threshold breach:</strong> annual anomaly {direction} {target}°C</p>
      </Panel>
      <Panel wide title="Decision threshold analysis" detail="Flag annual anomalies relative to 1951–1980. Values equal to the threshold never count as breaches.">
        <form key={threshold} className="case-controls case-threshold-controls" onSubmit={event => {
          event.preventDefault();
          const value = new FormData(event.currentTarget).get("threshold");
          if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) setThreshold(String(Number(value)));
        }}>
          <label className="case-picker">Flag values
            <select value={direction} onChange={event => setDirection(event.target.value)}>
              <option value="above">Above threshold</option><option value="below">Below threshold</option>
            </select>
          </label>
          <label className="case-picker">Threshold (°C)
            <input type="number" name="threshold" step="any" required defaultValue={threshold} />
          </label>
          <button type="submit">Apply threshold</button>
        </form>
        <label className="case-picker case-exception-filter">Exception decade
          <select value={decade} onChange={event => setDecade(event.target.value)}>
            <option value="all">All decades</option>
            {availableDecades.map(value => <option key={value} value={value}>{value}s</option>)}
          </select>
        </label>
        <p role="status">{exceptions.length} of {breaches.length} breaches shown across {rangeRows.length} annual observations in the selected date range.</p>
        <div className="evidence-scroll case-exception-table" role="region" tabIndex={0} aria-label="Threshold exceptions">
          <table>
            <caption>Annual anomalies {direction} {target}°C</caption>
            <thead><tr><th scope="col">Year</th><th scope="col">Anomaly</th><th scope="col">Source record</th></tr></thead>
            <tbody>{exceptions.map(([exceptionYear, value]) => <tr key={exceptionYear}>
              <th scope="row"><button type="button" aria-label={`Inspect ${exceptionYear}`} onClick={() => setYear(String(exceptionYear))}>{exceptionYear}</button></th>
              <td>{chartFormat(value)}</td>
              <td><a href={nasaCsv} aria-label={`NASA GISTEMP CSV, ${exceptionYear} row, J-D column`}>NASA GISTEMP, {exceptionYear}, J-D</a></td>
            </tr>)}</tbody>
          </table>
        </div>
        {!exceptions.length && <p>No threshold breaches match this view.</p>}
        <p><a href={asset("research/warming.json")}>PrismLab data snapshot</a>. Annual values come from the J-D column of the source CSV.</p>
      </Panel>
      <Panel title="Heat across the calendar" detail="Select a cell to inspect that month and year"
        evidence={{ caption: "NASA GISTEMP monthly anomalies (°C)", columns: ["Year", ...months], rows: recent.map(row => [row[0], ...row.slice(2)]) }}>
        <Chart option={calendar} label="Heatmap of monthly temperature anomalies by year" choose={hit => {
          if (Array.isArray(hit.value)) {
            const [x, y] = hit.value as number[];
            setYear(String(recent[y][0]));
            setMonth(months[x]);
          }
        }} />
      </Panel>
      <Panel title={`The months of ${year}`} detail="Difference from the 1951–1980 monthly baseline"
        evidence={{ caption: `NASA GISTEMP monthly anomalies in ${year}`, columns: ["Month", "Anomaly (°C)"],
          rows: months.map((month, index) => [month, selected[index + 2]]) }}
        controls={<label className="case-picker">Month<select value={month} onChange={event => setMonth(event.target.value)}>{months.map(item => <option key={item}>{item}</option>)}</select></label>}>
        <Chart option={monthly} label={`Monthly temperature anomalies in ${year}`} choose={hit => setMonth(hit.name)} />
        <p className="case-chart-note">{month} {year} · {selected[2 + months.indexOf(month)] == null ? "Unavailable" : chartFormat(selected[2 + months.indexOf(month)]!)}</p>
      </Panel>
    </div>
  </>;
}
