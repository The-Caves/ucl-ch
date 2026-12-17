import { formatLeagueDate } from "./public-discovery-utils.js";

const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c]
  );
const fmt = (value, decimals, suffix = "") =>
  Number.isFinite(value) ? value.toFixed(decimals) + suffix : "—";
const dateMs = (date) => Date.parse(date + "T00:00:00Z");
const monthLabel = (month) =>
  new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(month + "-01T00:00:00Z")
  );
const signed = (value) => (Number.isFinite(value) ? (value > 0 ? "+" : "") + fmt(value, 2) : "—");

/** Join career ratings on their actual competition dates without filling missing ratings. */
export function combineRatings(careerSeries) {
  const dates = new Map();
  for (const format of ["singles", "doubles"]) {
    for (const point of careerSeries[format] || []) {
      const row = dates.get(point.date) || { date: point.date, month: point.month };
      row[format + "Csr"] = point.csr;
      dates.set(point.date, row);
    }
  }
  return [...dates.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Split a crossing into two colored areas at its interpolated intersection. */
export function differentialSegments(points) {
  const segments = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    if (![a.ppr, a.opponentPpr, b.ppr, b.opponentPpr].every(Number.isFinite)) continue;
    const d1 = a.ppr - a.opponentPpr,
      d2 = b.ppr - b.opponentPpr;
    if (d1 === 0 && d2 === 0) continue;
    if (d1 * d2 < 0) {
      const fraction = d1 / (d1 - d2),
        value = a.ppr + (b.ppr - a.ppr) * fraction;
      const crossing = { x: a.x + (b.x - a.x) * fraction, ppr: value, opponentPpr: value };
      segments.push(
        { from: a, to: crossing, positive: d1 > 0 },
        { from: crossing, to: b, positive: d2 > 0 }
      );
    } else segments.push({ from: a, to: b, positive: (d1 || d2) > 0 });
  }
  return segments;
}

function axisBounds(values, maximum, rating) {
  const min = values.reduce((a, b) => Math.min(a, b), Infinity),
    max = values.reduce((a, b) => Math.max(a, b), -Infinity);
  const padding = Math.max((max - min) * 0.12, rating ? 10 : maximum === 12 ? 0.3 : 0.4);
  const span = Math.max(max - min + padding * 2, rating ? 40 : maximum === 12 ? 2 : 2);
  const stepBase = 10 ** Math.floor(Math.log10(span / 4));
  let step =
    [1, 2, 2.5, 5, 10].map((v) => v * stepBase).find((v) => v >= span / 4) || stepBase * 10;
  if (rating) step = Math.max(10, step);
  const lo = Math.max(0, Math.floor((min - padding) / step) * step),
    hi = Math.min(
      maximum ?? Infinity,
      Math.max(lo + step * 2, Math.ceil((max + padding) / step) * step)
    );
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-7; v += step) ticks.push(v);
  if (!ticks.some((v) => Math.abs(v - hi) < 1e-7)) ticks.push(hi);
  if (!ticks.some((v) => Math.abs(v - lo) < 1e-7)) ticks.unshift(lo);
  return { lo, hi, ticks };
}

function contiguousRuns(rows, key) {
  const runs = [];
  let current = [];
  for (const row of rows) {
    if (Number.isFinite(row[key])) current.push(row);
    else if (current.length) {
      runs.push(current);
      current = [];
    }
  }
  if (current.length) runs.push(current);
  return runs;
}

/**
 * All progression cards use one layout and a stable scale, even when a series
 * is hidden. The optional DPR area is derived from the same cumulative PPR
 * and OPPR checkpoints; no contribution is inferred from missing data.
 */
export function renderProgressionChart({
  label,
  points,
  series,
  range,
  hiddenSeries = [],
  decimals = 1,
  suffix = "",
  maximum,
  rating = false,
  differential = false,
  bag = false,
}) {
  const rows = points.filter(
    (p) =>
      p.month >= range.from && p.month <= range.to && series.some((v) => Number.isFinite(p[v.key]))
  );
  if (!rows.length)
    return (
      '<article class="dashboard-chart progression-chart"><h3>' +
      esc(label) +
      '</h3><p class="dashboard-empty">No recorded data in this period.</p></article>'
    );
  const last = rows.at(-1),
    value = (p) => p.date || p.month + "-01",
    date = (p) => formatLeagueDate(value(p));
  const bounds = axisBounds(
    rows.flatMap((p) => series.map((v) => p[v.key]).filter(Number.isFinite)),
    maximum,
    rating
  );
  const { lo, hi, ticks } = bounds,
    left = rating ? 42 : 34,
    right = 310,
    top = 16,
    bottom = 120;
  const begin = dateMs(range.from + "-01"),
    [year, month] = range.to.split("-").map(Number),
    end = Date.UTC(year, month, 1) - 86400000;
  const x = (p) =>
    begin === end
      ? (left + right) / 2
      : left + ((dateMs(value(p)) - begin) / (end - begin)) * (right - left);
  const y = (v) => bottom - ((v - lo) / (hi - lo || 1)) * (bottom - top);
  const pos = (px, py) => px.toFixed(2) + "," + py.toFixed(2);
  const grid = ticks
    .map(
      (n) =>
        '<path class="chart-grid" d="M' +
        left +
        " " +
        y(n) +
        "H" +
        right +
        '" fill="none"/><text x="1" y="' +
        (y(n) + 3) +
        '" font-size="9" fill="#536b83">' +
        fmt(n, Number.isInteger(n) ? 0 : 1, suffix) +
        "</text>"
    )
    .join("");
  const attrs = (key) =>
    ' data-chart-series="' + esc(key) + '"' + (hiddenSeries.includes(key) ? " hidden" : "");
  const lines = series
    .map(({ key, color }) =>
      contiguousRuns(rows, key)
        .map(
          (run) =>
            '<polyline class="chart-series ' +
            color +
            '"' +
            attrs(key) +
            ' points="' +
            run.map((p) => pos(x(p), y(p[key]))).join(" ") +
            '" fill="none" stroke-width="2.5" stroke-linejoin="round"/>' +
            run
              .map(
                (p) =>
                  '<circle class="chart-dot ' +
                  color +
                  '"' +
                  attrs(key) +
                  ' cx="' +
                  x(p).toFixed(2) +
                  '" cy="' +
                  y(p[key]).toFixed(2) +
                  '" r="3"/>'
              )
              .join("")
        )
        .join("")
    )
    .join("");
  const dprHidden = hiddenSeries.includes("ppr") || hiddenSeries.includes("opponentPpr");
  const area = differential
    ? "<g data-chart-differential" +
      (dprHidden ? " hidden" : "") +
      ">" +
      differentialSegments(rows.map((p) => ({ ...p, x: x(p) })))
        .map(
          ({ from, to, positive }) =>
            '<polygon class="chart-dpr-area ' +
            (positive ? "positive" : "negative") +
            '" points="' +
            [
              pos(from.x, y(from.ppr)),
              pos(to.x, y(to.ppr)),
              pos(to.x, y(to.opponentPpr)),
              pos(from.x, y(from.opponentPpr)),
            ].join(" ") +
            '"/>'
        )
        .join("") +
      "</g>"
    : "";
  const definitions = differential
    ? [...series, { key: "dpr", label: "DPR", color: "differential" }]
    : series;
  const display = (p, v) => (v.key === "dpr" ? signed(p.dpr) : fmt(p[v.key], decimals, suffix));
  const pointLabel = (p) => definitions.map((v) => v.label + ": " + display(p, v)).join(" · ");
  const targets = rows
    .map(
      (p) =>
        '<g class="chart-point" tabindex="0" role="button" data-chart-x="' +
        x(p).toFixed(2) +
        '" data-chart-date="' +
        esc(date(p)) +
        '" data-chart-label="' +
        esc(date(p) + " · " + pointLabel(p)) +
        '" ' +
        definitions
          .map((v) => "data-value-" + v.key.toLowerCase() + '="' + esc(display(p, v)) + '"')
          .join(" ") +
        ' aria-label="' +
        esc(date(p) + " · " + pointLabel(p)) +
        '"><rect x="' +
        (x(p) - 5).toFixed(2) +
        '" y="11" width="10" height="114" fill="transparent"/></g>'
    )
    .join("");
  const legend =
    series.length > 1
      ? '<div class="chart-legend" style="--series-count:' +
        series.length +
        '" role="group" aria-label="' +
        esc(label) +
        ' Series">' +
        series
          .map(
            (v) =>
              '<button type="button" class="' +
              v.color +
              '"' +
              (bag ? ' data-bag-series="' + v.key + '"' : "") +
              ' aria-pressed="' +
              !hiddenSeries.includes(v.key) +
              '" data-chart-toggle="' +
              v.key +
              '"><i aria-hidden="true"></i>' +
              esc(v.label) +
              "</button>"
          )
          .join("") +
        "</div>"
      : "";
  const readout =
    '<div class="chart-readout progression-readout' +
    (bag ? " bag-chart-readout" : "") +
    '" aria-live="polite"><time class="progression-date' +
    (bag ? " bag-chart-date" : "") +
    '">' +
    esc(date(last)) +
    '</time><div class="progression-values' +
    (bag ? " bag-chart-values" : "") +
    '" style="--series-count:' +
    definitions.length +
    '">' +
    definitions
      .map(
        (v) =>
          '<div class="' +
          v.color +
          '"' +
          (bag ? ' data-bag-readout="' + v.key + '"' : "") +
          (hiddenSeries.includes(v.key) || (v.key === "dpr" && dprHidden)
            ? ' data-series-off="true"'
            : "") +
          ' data-chart-value="' +
          v.key +
          '"' +
          (v.key === "dpr"
            ? ' data-dpr-sign="' +
              (last.dpr > 0 ? "positive" : last.dpr < 0 ? "negative" : "neutral") +
              '"'
            : "") +
          "><span>" +
          esc(v.label) +
          "</span><strong>" +
          display(last, v) +
          "</strong></div>"
      )
      .join("") +
    "</div></div>";
  return (
    '<article class="dashboard-chart progression-chart' +
    (bag ? " bag-accuracy-chart" : "") +
    (differential ? " ppr-progression-chart" : "") +
    (rating ? " csr-progression-chart" : "") +
    '"><div class="dashboard-chart-top"><h3>' +
    esc(label) +
    "</h3></div>" +
    legend +
    '<svg class="interactive-progression" role="group" aria-label="' +
    esc(label) +
    ' progression over time" viewBox="0 0 320 132">' +
    grid +
    area +
    lines +
    '<line class="chart-crosshair" x1="' +
    left +
    '" x2="' +
    left +
    '" y1="11" y2="125" visibility="hidden"/>' +
    targets +
    '</svg><div class="dashboard-chart-axis"><span>' +
    esc(monthLabel(range.from)) +
    "</span><span>" +
    esc(monthLabel(range.to)) +
    "</span></div>" +
    readout +
    "</article>"
  );
}
