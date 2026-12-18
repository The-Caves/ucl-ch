import test from "node:test";
import assert from "node:assert/strict";
import { ratingDelta, MODELS, simulation } from "../scripts/csr-rating-research.mjs";
const model = MODELS.find((m) => m.id === "pot_hybrid_60");
test("experimental closed-pool doubles preserves team results and allows strong loser gain", () => {
  const [a, b] = ratingDelta(model, [1500, 1500], [1500, 1500], [27, 9], [18, 27], [3, 3], false);
  assert.ok(a[0] > 0 && a[1] < 0);
  assert.ok(b.every((x) => x >= 0));
  assert.ok(a.reduce((s, x) => s + x, 0) < 0);
  assert.ok(Math.abs([...a, ...b].reduce((s, x) => s + x, 0)) < 1e-9);
});
test("closed-pool variant conserves points, caps movement, winner floor across varied strengths", () => {
  for (const m of MODELS.filter((m) => m.id.startsWith("pot_")))
    for (const won of [true, false])
      for (const rating of [1100, 1500, 1900])
        for (const r of [1, 3, 10]) {
          const [a, b] = ratingDelta(
            m,
            [rating, 1500],
            [1400, 1750],
            [9 * r, 3 * r],
            [6 * r, 9 * r],
            [r, r],
            won
          );
          assert.ok((won ? a : b).every((x) => x >= -1e-9));
          assert.ok([...a, ...b].every((x) => Math.abs(x) <= 24 + 1e-9));
          assert.ok(Math.abs([...a, ...b].reduce((s, x) => s + x, 0)) < 1e-9);
        }
  assert.throws(() => ratingDelta(model, [1500, 1500], [1500, 1500], [0, 9], [0, 6], [0, 3], true));
});
test("research scenario reproducible and not official publication", () => {
  const a = simulation({ scenario: "segregated_ends", weeks: 10, seed: 21 });
  assert.deepEqual(a, simulation({ scenario: "segregated_ends", weeks: 10, seed: 21 }));
  assert.ok(
    a
      .filter((x) => x.model.startsWith("pot_"))
      .every((x) => x.winningNegative === 0 && x.maxNetPointsError < 1e-9)
  );
});
