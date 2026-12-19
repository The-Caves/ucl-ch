import test from "node:test";
import assert from "node:assert/strict";
import { makeDoubleElimination } from "../src/engine.js";
import { bracketLayout } from "../src/bracket-layout.js";
for (const n of [4, 8, 16, 32])
  test(n + "-player spatial bracket has positioned matches and valid routes", () => {
    const m = makeDoubleElimination(
        Array.from({ length: n }, (_, i) => i + 1),
        "e"
      ),
      layout = bracketLayout(m);
    assert.equal(layout.positions.size, m.length);
    assert.ok(layout.width > 0 && layout.height > 0);
    assert.ok(layout.lines.length > 0);
    for (const l of layout.lines) {
      assert.ok(layout.positions.has(l.from));
      assert.ok(layout.positions.has(l.to));
      assert.match(l.points, /\d+,\d+/);
    }
  });

// A two-entry double elimination field has no loser bracket match: both
// outcomes of W1 enter the championship, and both outcomes of F1 enter F2.
test("actual two-entry championship and reset use distinct persisted slot routes", () => {
  const matches = makeDoubleElimination([1, 2], "two"),
    layout = bracketLayout(matches);
  assert.equal(matches.length, 3);
  assert.equal(layout.lines.length, 4);
  for (const [source, target, aOutcome, bOutcome] of [
    ["two-W1-0", "two-F1-0", "winner", "loser"],
    ["two-F1-0", "two-F2-0", "loser", "winner"],
  ]) {
    const edges = layout.lines.filter((l) => l.from === source && l.to === target);
    assert.deepEqual(
      edges.map((l) => [l.targetSlot, l.outcome]),
      [
        ["a", aOutcome],
        ["b", bOutcome],
      ]
    );
    const [a, b] = edges.map((l) => l.points.split(" ").map((p) => p.split(",").map(Number)));
    const origin = layout.positions.get(source),
      dest = layout.positions.get(target);
    assert.deepEqual(a[0], [origin.x + layout.cardW, origin.y + 36]);
    assert.deepEqual(b[0], [origin.x + layout.cardW, origin.y + 60]);
    assert.deepEqual(a.at(-1), [dest.x, dest.y + 36]);
    assert.deepEqual(b.at(-1), [dest.x, dest.y + 60]);
    // The long reset drop must not share a vertical segment or cross the
    // other route's horizontal legs. The A elbow is right of the B elbow.
    assert.ok(a[1][0] > b[1][0]);
    assert.equal(a[1][0], a[2][0]);
    assert.equal(b[1][0], b[2][0]);
  }
});

test("128-entry double elimination lays out every node and actual source slot", () => {
  const matches = makeDoubleElimination(
      Array.from({ length: 128 }, (_, i) => i + 1),
      "max"
    ),
    layout = bracketLayout(matches);
  assert.equal(matches.length, 255);
  assert.equal(layout.positions.size, 255);
  assert.equal(layout.lines.length, 382);
  const actual = new Map(layout.lines.map((l) => [l.to + ":" + l.targetSlot, l]));
  assert.equal(actual.size, 382);
  for (const m of matches) {
    const p = layout.positions.get(m.id);
    assert.ok(
      p.x >= 0 &&
        p.y >= 0 &&
        p.x + layout.cardW <= layout.width &&
        p.y + layout.cardH <= layout.height
    );
    for (const [slot, source] of [
      ["a", m.sourceA],
      ["b", m.sourceB],
    ]) {
      const line = actual.get(m.id + ":" + slot);
      if (!source) assert.equal(line, undefined);
      else {
        assert.equal(line.from, source.id);
        assert.equal(line.outcome, source.outcome);
        assert.equal(line.points.split(" ").at(-1), p.x + "," + (p.y + (slot === "a" ? 36 : 60)));
      }
    }
  }
});
