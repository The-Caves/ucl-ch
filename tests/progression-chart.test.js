import test from "node:test";
import assert from "node:assert/strict";
import {
  combineRatings,
  differentialSegments,
  renderProgressionChart,
} from "../src/progression-chart.js";
test("DPR fill splits at zero and leaves equal or missing segments unshaded", () => {
  const segments = differentialSegments([
    { x: 0, ppr: 8, opponentPpr: 6 },
    { x: 10, ppr: 4, opponentPpr: 6 },
  ]);
  assert.equal(segments.length, 2);
  assert.equal(segments[0].positive, true);
  assert.equal(segments[1].positive, false);
  assert.equal(segments[0].to.x, 5);
  assert.equal(segments[0].to.ppr, 6);
  assert.deepEqual(
    differentialSegments([
      { x: 0, ppr: 8, opponentPpr: 6 },
      { x: 10, ppr: null, opponentPpr: 6 },
    ]),
    []
  );
});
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
test("shared chart readout shows signed differential and hides area when either line is off", () => {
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
    differential: true,
    maximum: 12,
    decimals: 2,
  };
  const html = renderProgressionChart(config);
  assert.match(html, /chart-dpr-area positive/);
  assert.match(html, /chart-dpr-area negative/);
  assert.match(html, /data-value-dpr="\+2.00"/);
  assert.match(html, /data-value-dpr="-2.00"/);
  const off = renderProgressionChart({ ...config, hiddenSeries: ["opponentPpr"] });
  assert.match(off, /data-chart-differential hidden/);
  assert.match(off, /data-chart-series="opponentPpr" hidden/);
});
