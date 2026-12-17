import test from "node:test";
import assert from "node:assert/strict";
import { combineRatings, renderProgressionChart } from "../src/progression-chart.js";
test("rating series share actual dates without invented missing ratings", () => {
  const points = combineRatings({
    singles: [{ date: "2026-01-01", month: "2026-01", csr: 1600 }],
    doubles: [{ date: "2026-02-01", month: "2026-02", csr: 1500 }],
  });
  assert.deepEqual(points, [
    { date: "2026-01-01", month: "2026-01", singlesCsr: 1600 },
    { date: "2026-02-01", month: "2026-02", doublesCsr: 1500 },
  ]);
});
test("shared chart readout shows signed differential without shading, including when one line is off", () => {
  const config = {
    label: "PPR & OPPR",
    points: [
      { date: "2026-01-01", month: "2026-01", ppr: 8, opponentPpr: 6, dpr: 2 },
      { date: "2026-02-01", month: "2026-02", ppr: 4, opponentPpr: 6, dpr: -2 },
    ],
    series: [
      { key: "ppr", label: "PPR", color: "secondary" },
      { key: "opponentPpr", label: "OPPR", color: "primary" },
    ],
    range: { from: "2026-01", to: "2026-12" },
    showDpr: true,
    maximum: 12,
    decimals: 2,
  };
  const html = renderProgressionChart(config);
  assert.doesNotMatch(html, /<polygon|data-chart-differential/);
  assert.match(html, /data-chart-value="dpr" data-dpr-sign="negative"/);
  assert.match(html, /data-value-dpr="\+2.00"/);
  assert.match(html, /data-value-dpr="-2.00"/);
  const off = renderProgressionChart({ ...config, hiddenSeries: ["opponentPpr"] });
  assert.doesNotMatch(off, /<polygon|data-chart-differential/);
  assert.match(off, /data-series-off="true" data-chart-value="dpr"/);
  assert.match(off, /data-chart-series="opponentPpr" hidden/);
});
