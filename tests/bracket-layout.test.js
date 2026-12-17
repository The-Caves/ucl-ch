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
