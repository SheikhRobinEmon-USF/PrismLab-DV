// Draws the case cover images from the committed data snapshots.
// Run with `npm run covers`; output goes to public/research/covers/.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = path => JSON.parse(readFileSync(join(root, path), "utf8"));
const out = join(root, "public/research/covers");
const width = 1200;
const height = 800;
const paper = "#f4f2ea";
const round = value => Math.round(value * 10) / 10;

function svg(title, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${title}">
<rect width="${width}" height="${height}" fill="${paper}"/>
${body}
</svg>
`;
}

function scale(domain, range) {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  return value => r0 + ((value - d0) / (d1 - d0)) * (r1 - r0);
}

function hex(color) {
  return [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
}

function mix(a, b, t) {
  const [x, y] = [hex(a), hex(b)];
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("");
}

// Diverging blue to red scale used by climate stripe graphics.
const stops = [[-0.6, "#2166ac"], [-0.25, "#92c5de"], [0, "#f7f7f7"], [0.5, "#f4a582"], [1.3, "#b2182b"]];
function stripeColor(value) {
  if (value <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [v1, c1] = stops[i];
    const [v0, c0] = stops[i - 1];
    if (value <= v1) return mix(c0, c1, (value - v0) / (v1 - v0));
  }
  return stops.at(-1)[1];
}

function warming() {
  const rows = read("public/research/warming.json").rows.filter(row => row[13] != null);
  const step = width / rows.length;
  const bars = rows.map((row, i) =>
    `<rect x="${round(i * step)}" width="${round(step + 0.6)}" height="${height}" fill="${stripeColor(row[13])}"/>`);
  return svg("Annual global temperature anomaly, 1880 to 2025", bars.join("\n"));
}

function grid() {
  const colors = ["#a75239", "#b66a5b", "#77574e", "#287691", "#a17b22", "#237b66", "#7162a1", "#50753e", "#61858d"];
  const rows = read("src/grid/world.json").rows;
  const x = scale([rows[0][0], rows.at(-1)[0]], [0, width]);
  const max = Math.max(...rows.map(row => colors.reduce((sum, _, i) => sum + (row[5 + i] ?? 0), 0)));
  const y = scale([0, max * 1.08], [height, 0]);
  const base = rows.map(() => 0);
  const layers = colors.map((color, i) => {
    const lower = rows.map((row, j) => [x(row[0]), y(base[j])]);
    rows.forEach((row, j) => { base[j] += row[5 + i] ?? 0; });
    const upper = rows.map((row, j) => [x(row[0]), y(base[j])]);
    const points = [...upper, ...lower.reverse()].map(([px, py]) => `${round(px)},${round(py)}`).join(" ");
    return `<polygon points="${points}" fill="${color}"/>`;
  });
  return svg("World electricity generation by source, 2000 to 2025", layers.join("\n"));
}

function digitalDivide() {
  const rows = read("public/research/digital-divide.json").rows;
  const years = Array.from({ length: 25 }, (_, i) => String(2000 + i));
  const x = scale([2000, 2024], [-20, width + 20]);
  const y = scale([0, 100], [height - 40, 40]);
  const line = values => {
    const points = years.filter(year => values[year] != null).map(year => `${round(x(Number(year)))},${round(y(values[year]))}`);
    return points.length > 1 ? points.join(" ") : null;
  };
  const lines = rows.filter(row => row.id !== "WLD").map(row => line(row.values)).filter(Boolean)
    .map(points => `<polyline points="${points}" fill="none" stroke="#51706a" stroke-opacity=".28" stroke-width="2.2"/>`);
  const world = line(rows.find(row => row.id === "WLD").values);
  lines.push(`<polyline points="${world}" fill="none" stroke="#1f5fa8" stroke-width="9" stroke-linejoin="round" stroke-linecap="round"/>`);
  return svg("Share of people using the internet by economy, 2000 to 2024", lines.join("\n"));
}

function transit() {
  const data = read("public/research/transit-recovery.json");
  const months = new Map();
  for (const [date, , values] of data.rows) {
    const key = date.slice(0, 7);
    const entry = months.get(key) ?? data.modes.map(() => []);
    values.forEach((value, i) => { if (value?.[1] != null) entry[i].push(value[1]); });
    months.set(key, entry);
  }
  const keys = [...months.keys()].sort();
  const x = scale([0, keys.length - 1], [0, width]);
  const y = scale([0, 1.15], [height, 0]);
  const colors = ["#1f5fa8", "#b1452c", "#237b66", "#7162a1", "#a17b22"];
  const paths = data.modes.map((_, m) => {
    const points = keys.flatMap((key, i) => {
      const values = months.get(key)[m];
      return values.length ? [`${round(x(i))},${round(y(values.reduce((a, b) => a + b, 0) / values.length))}`] : [];
    }).join(" ");
    return `<polyline points="${points}" fill="none" stroke="${colors[m]}" stroke-width="${m === 0 ? 10 : 4}" stroke-linejoin="round" stroke-opacity="${m === 0 ? 1 : 0.7}"/>`;
  });
  const baseline = `<line x1="0" x2="${width}" y1="${round(y(1))}" y2="${round(y(1))}" stroke="#44403c" stroke-width="2" stroke-dasharray="10 10"/>`;
  return svg("Ridership as a share of the pre-pandemic level by mode", [baseline, ...paths].join("\n"));
}

function seismic() {
  const rows = read("public/research/seismic-atlas.json").rows;
  const dots = [...rows].sort((a, b) => b[2] - a[2]).map(row => {
    const [lon, lat, mag] = [row[4], row[5], row[2]];
    const cx = (((lon + 360 - 20) % 360) / 360) * width;
    const cy = ((75 - lat) / 140) * height;
    return `<circle cx="${round(cx)}" cy="${round(cy)}" r="${round(2 + (mag - 6) * 4.5)}"/>`;
  });
  return svg("Earthquakes of magnitude 6 and above, 2000 to 2025", `<g fill="#b1452c" fill-opacity=".32">\n${dots.join("\n")}\n</g>`);
}

mkdirSync(out, { recursive: true });
const covers = { warming, "grid-atlas": grid, "digital-divide": digitalDivide, "transit-recovery": transit, "seismic-atlas": seismic };
for (const [name, draw] of Object.entries(covers)) {
  writeFileSync(join(out, name + ".svg"), draw());
  console.log("wrote public/research/covers/" + name + ".svg");
}
