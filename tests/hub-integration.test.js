import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("dashboard links to the dedicated Players area rather than embedding CSR rankings", () => {
  const app = src("src/app.js");
  assert.match(app, /myTournamentRows\(\)\s*\+\s*playersDashboardPortal\(\)/);
  assert.match(app, /page\s*===\s*"players"\s*\?\s*playersDashboard\(\)/);
  assert.match(app, /state\.playerFollows\[accountId\]/);
});
test("parent event scores are reachable from any tournament bracket", () => {
  const app = src("src/app.js");
  assert.match(app, /parentForTournament\(state,\s*e\.id\)/);
  assert.match(app, /All Event Scores/);
  assert.match(
    app,
    /action\s*===\s*"tournamenttab"\)\s*\{\s*if\s*\(value\s*===\s*"scores"\s*&&\s*!isPublicView\(\)\)/
  );
  assert.match(app, /page\s*===\s*"eventgroup"\s*\?\s*eventGroupPage\(\)/);
});
test("bracket has dedicated full viewport canvas and preserved scroll controls", () => {
  const css = src("src/styles.css");
  assert.match(css, /body\.bracket-mode \.wrap/);
  assert.match(css, /body\.bracket-mode \.bracketcanvas/);
  assert.match(css, /overflow:\s*auto\s*!important/);
  const app = src("src/app.js");
  assert.match(app, /document\.body\.classList\.toggle\("bracket-mode"/);
  assert.match(app, /id="bracketViewport"/);
  assert.match(app, /id="bracketZoomSlider"/);
});
test("Pages workflow includes every new imported browser module", () => {
  const flow = src(".github/workflows/pages.yml");
  for (const path of [
    "src/event-hierarchy.js",
    "src/hub-views.js",
    "src/metric-labels.js",
    "src/progression-chart.js",
  ])
    assert.ok(flow.includes(path), path + " must deploy");
});
