import test from "node:test";
import assert from "node:assert/strict";
import { renderMatchScorecard, roundThrower } from "../src/match-scorecard-view.js";

const names = { 1: "Jordan Matthews", 2: "Alex Carter", 3: "Taylor Brooks", 4: "Morgan Hayes" };
const person = (id) => (Array.isArray(id) ? id.map(person).join(" & ") : names[id] || "TBD");
const match = { id: "m", a: 1, b: 2, status: "In Progress", court: 2 };
const singles = [
  { matchId: "m", a: 1, b: 2, aIn: 4, aOn: 0, bIn: 0, bOn: 1 },
  { matchId: "m", a: 1, b: 2, aIn: 1, aOn: 2, bIn: 1, bOn: 2 },
];

test("match rounds are collapsed by default and show raw points separately from the cancellation score", () => {
  const html = renderMatchScorecard({ match, rounds: singles, person });
  assert.match(html, /data-round-number="1"><summary/);
  assert.match(html, /data-round-number="2"><summary/);
  assert.match(html, /Round 1: Jordan Matthews 12, Alex Carter 1. Match score 11 to 0/);
  assert.match(html, /Round 2: Jordan Matthews 5, Alex Carter 5. Match score 11 to 0/);
  assert.match(html, /<dt>In<\/dt><dd>4<\/dd>/);
  assert.match(html, /<dt>Off<\/dt><dd>3<\/dd>/);
  assert.match(html, /No Points Awarded/);
  assert.match(html, /<strong class="match-score-value">11<\/strong>/);
  const refreshed = renderMatchScorecard({ match, rounds: singles, person, openRounds: [2] });
  assert.match(refreshed, /data-round-number="2" open/);
  assert.doesNotMatch(refreshed, /data-round-number="1" open/);
});

test("doubles round details name only actual saved throwers, not partners or inferred throwers", () => {
  const doubles = { ...match, a: [1, 3], b: [2, 4] };
  const rows = [
    { ...singles[0], a: doubles.a, b: doubles.b, throwerA: 3, throwerB: 2 },
    { ...singles[1], a: doubles.a, b: doubles.b, throwerA: null, throwerB: 4 },
  ];
  const html = renderMatchScorecard({ match: doubles, rounds: rows, person });
  const round1 = html.split('data-round-number="1"')[1].split('data-round-number="2"')[0];
  assert.match(round1, /round-throw-name">Taylor Brooks/);
  assert.match(round1, /round-throw-name">Alex Carter/);
  assert.doesNotMatch(round1, /round-throw-name">Jordan Matthews/);
  assert.match(html, /round-throw-name">Thrower Not Recorded/);
  assert.equal(roundThrower([1, 3], 9), null);
  assert.equal(roundThrower([1, 3], null), null);
});

test("official final scores survive manual results without invented round data", () => {
  const html = renderMatchScorecard({
    match: { ...match, status: "Final", scoreA: 21, scoreB: 8 },
    rounds: [],
    person,
  });
  assert.match(html, /match-score-value">21/);
  assert.match(html, /match-score-value">8/);
  assert.match(html, /No Round Data Available/);
  assert.doesNotMatch(html, /data-round-number=/);
  assert.doesNotMatch(html, /Match Statistics/);
});
