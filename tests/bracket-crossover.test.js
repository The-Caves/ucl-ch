import test from "node:test";
import assert from "node:assert/strict";
import { makeBracket, makeDoubleElimination, recordResult, winner, loser } from "../src/engine.js";
import { placeBracketSeeds } from "../src/tournament-formats.js";

test("every field size 2–128 reaches exactly one champion with the right loss count", () => {
  for (let n = 2; n <= 128; n++) {
    const ids = Array.from({ length: n }, (_, i) => "player" + (i + 1));
    for (const double of [false, true]) {
      const reset = double && n % 2 === 0;
      let rows = (double ? makeDoubleElimination : makeBracket)(placeBracketSeeds(ids), "qa");
      const losses = new Map(ids.map((x) => [x, 0]));
      let finals = 0;
      while (true) {
        const ready = rows.filter((m) => m.status === "Scheduled" && m.a && m.b);
        if (!ready.length) break;
        const active = ready.flatMap((m) => [m.a, m.b]);
        assert.equal(new Set(active).size, active.length, "duplicate ready competitor n=" + n);
        const m = ready[0],
          flip = reset && m.side === "F" && m.round === 1;
        rows = recordResult(rows, m.id, flip ? 10 : 21, flip ? 21 : 10);
        const finished = rows.find((x) => x.id === m.id);
        losses.set(loser(finished), losses.get(loser(finished)) + 1);
        finals++;
        assert.ok(finals <= 2 * n);
      }
      assert.equal(rows.filter((m) => m.status === "Scheduled").length, 0, "unresolved n=" + n);
      assert.equal(finals, double ? 2 * n - 2 + Number(reset) : n - 1);
      const champion = winner(rows.filter((m) => m.status === "Final").at(-1));
      for (const [id, count] of losses)
        assert.equal(count, id === champion ? Number(reset) : double ? 2 : 1, "losses n=" + n);
    }
  }
});
test("lower drop-in sources occupy disjoint upper seed ancestry when multiple destinations exist", () => {
  for (const n of [4, 8, 16, 32, 64, 128]) {
    const rows = makeDoubleElimination(
      placeBracketSeeds(Array.from({ length: n }, (_, i) => i + 1)),
      "qa"
    );
    const byId = new Map(rows.map((m) => [m.id, m])),
      memo = new Map();
    const seeds = (id) => {
      if (memo.has(id)) return memo.get(id);
      const m = byId.get(id),
        result = new Set([
          ...(m.sourceA ? seeds(m.sourceA.id) : [m.a]),
          ...(m.sourceB ? seeds(m.sourceB.id) : [m.b]),
        ]);
      memo.set(id, result);
      return result;
    };
    for (const m of rows.filter(
      (m) =>
        m.side === "L" &&
        m.round % 2 === 0 &&
        rows.filter((x) => x.side === "L" && x.round === m.round).length > 1
    )) {
      assert.equal(m.sourceB.id, "qa-W" + (m.round / 2 + 1) + "-" + (m.slot ^ 1));
      assert.ok([...seeds(m.sourceA.id)].every((x) => !seeds(m.sourceB.id).has(x)));
    }
  }
});
