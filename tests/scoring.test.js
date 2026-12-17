import test from "node:test";
import assert from "node:assert/strict";
import {
  validateBags,
  addRound,
  summarizeRounds,
  exportRoundsCSV,
  VALID_ROUND_SCORES,
  isValidRoundScore,
} from "../src/scoring.js";
test("invalid bags rejected", () => {
  assert.throws(() => validateBags([1, 2, 0, 3]));
  assert.throws(() => validateBags([1, 3, 0]));
});
test("bag stats calculate PPR and placement", () => {
  const rows = addRound([], { matchId: "m", playerId: 1, bags: [3, 1, 0, 3] });
  const s = summarizeRounds(rows);
  assert.equal(s.ppr, 7);
  assert.deepEqual(s.counts, { off: 1, board: 1, hole: 2 });
  assert.equal(s.accuracy, 75);
});
test("round entry preserves previous array", () => {
  const a = [];
  const b = addRound(a, { matchId: "m", playerId: 1, bags: [0, 0, 0, 0] });
  assert.equal(a.length, 0);
  assert.equal(b.length, 1);
});
test("CSV exports bag details", () => {
  const s = exportRoundsCSV(addRound([], { matchId: "m", playerId: 1, bags: [3, 1, 0, 3] }));
  assert.match(s, /match_id,player_id/);
  assert.match(s, /"7"/);
});

test("raw score options are exactly the attainable four-bag totals", () => {
  const totals = new Set();
  for (const a of [0, 1, 3])
    for (const b of [0, 1, 3])
      for (const c of [0, 1, 3]) for (const d of [0, 1, 3]) totals.add(a + b + c + d);
  assert.deepEqual(
    VALID_ROUND_SCORES,
    [...totals].sort((a, b) => a - b)
  );
  assert.equal(isValidRoundScore(11), false);
  assert.equal(isValidRoundScore(12), true);
  assert.equal(isValidRoundScore(3.5), false);
});
