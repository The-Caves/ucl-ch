import test from "node:test";
import assert from "node:assert/strict";
import { runCampaign } from "../scripts/qa-simulate.mjs";

test("multi-persona tournament simulation deterministically completes 2 events across 5 formats", () => {
  const result = runCampaign({ eventCount: 2, seed: 50711 });
  assert.equal(result.events, 2);
  assert.equal(result.tournaments, 10);
  assert.ok(result.matches >= 35, "Must complete many realistic matches");
  assert.equal(result.rounds, result.matches * 7);
  for (const count of Object.values(result.formats)) assert.equal(count, 2);
});
test("seeded QA campaigns are repeatable and isolated", () => {
  const a = runCampaign({ eventCount: 1, seed: 9430 });
  const b = runCampaign({ eventCount: 1, seed: 9430 });
  assert.deepEqual(a, b);
});
