import test from "node:test";
import assert from "node:assert/strict";
import {
  makeBracket,
  makeDoubleElimination,
  recordResult,
  rating,
  nextMatch,
  winner,
  loser,
  numberedMatches,
  schedulingQueue,
  assignNextBoard,
} from "../src/engine.js";
test("single elimination advances winner", () => {
  let m = makeBracket([1, 2, 3, 4], "e");
  m = recordResult(m, "e-W1-0", 21, 10);
  assert.equal(m.find((x) => x.id === "e-W2-0").a, 1);
});
test("rejects ties and result overwrites", () => {
  const m = makeBracket([1, 2], "x");
  assert.throws(() => recordResult(m, "x-W1-0", 21, 21));
  const done = recordResult(m, "x-W1-0", 21, 10);
  assert.throws(() => recordResult(done, "x-W1-0", 21, 10));
});
test("ratings respond to wins", () => {
  const m = recordResult(makeBracket([1, 2], "x"), "x-W1-0", 21, 12);
  assert.ok(rating([{ id: 1 }, { id: 2 }], m)[0].rating > 1500);
});
for (const n of [4, 8, 16, 32])
  test(n + " player double elimination routes all winners and losers", () => {
    let m = makeDoubleElimination(
      Array.from({ length: n }, (_, i) => i + 1),
      "x"
    );
    assert.equal(m.length, 2 * n - 1);
    for (let i = 0; i < 2 * n; i++) {
      const ready = m.find((x) => x.status === "Scheduled" && x.a && x.b);
      if (!ready) break;
      const before = ready.id;
      m = recordResult(m, before, 21, 10);
      const played = m.find((x) => x.id === before);
      const winNext = nextMatch(m, before, "winner"),
        loseNext = nextMatch(m, before, "loser");
      if (winNext) assert.ok(winNext.a === winner(played) || winNext.b === winner(played));
      if (loseNext) assert.ok(loseNext.a === loser(played) || loseNext.b === loser(played));
    }
    assert.equal(m.filter((x) => x.status === "Scheduled" && x.a && x.b).length, 0);
    assert.equal(m.filter((x) => x.status === "Final" && x.side === "F").length, 1);
  });
test("reset final is playable only after winners finalist loses first final", () => {
  let m = makeDoubleElimination([1, 2, 3, 4], "x");
  for (let i = 0; i < 5; i++) {
    const next = m.find((x) => x.status === "Scheduled" && x.a && x.b);
    m = recordResult(m, next.id, 21, 10);
  }
  const final = m.find((x) => x.id === "x-F1-0");
  assert.ok(final.a && final.b);
  m = recordResult(m, final.id, 10, 21);
  assert.ok(m.find((x) => x.id === "x-F2-0").a);
  m = recordResult(m, "x-F2-0", 21, 10);
  assert.equal(m.find((x) => x.id === "x-F2-0").status, "Final");
});

test("tournament match numbers are unique across brackets", () => {
  const m = numberedMatches(makeDoubleElimination([1, 2, 3, 4, 5, 6, 7, 8], "x"));
  assert.equal(new Set(m.map((x) => x.matchNumber)).size, m.length);
  assert.deepEqual(
    m.filter((x) => x.side === "W" && x.round === 1).map((x) => x.matchNumber),
    [1, 2, 3, 4]
  );
});
test("queue skips blocked matches and assigns next open board", () => {
  let m = makeDoubleElimination([1, 2, 3, 4, 5, 6, 7, 8], "x");
  assert.equal(schedulingQueue(m).ready.length, 4);
  const first = assignNextBoard(m, 1);
  assert.equal(first.next.id, "x-W1-0");
  m = first.matches;
  const second = assignNextBoard(m, 2);
  assert.equal(second.next.id, "x-W1-1");
  assert.throws(() => assignNextBoard(m, 1));
  m = recordResult(m, "x-W1-0", 21, 12);
  const ready = schedulingQueue(m).ready;
  assert.ok(ready.every((x) => x.a != null && x.b != null));
  assert.ok(ready.every((x) => x.id !== "x-W2-0"));
});
