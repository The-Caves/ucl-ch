import test from "node:test";
import assert from "node:assert/strict";
import { makeBracket, makeDoubleElimination, recordResult } from "../src/engine.js";
import {
  renderMatchScorecard,
  renderNextMatch,
  roundThrower,
} from "../src/match-scorecard-view.js";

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
  assert.doesNotMatch(html, /round-award|Cancellation|No Points Awarded/);
  assert.match(html, /<span>Round<\/span><span>No.<\/span><span>Match Score<\/span>/);
  assert.match(html, /<strong class="match-score-value">11<\/strong>/);
  assert.doesNotMatch(html, /<span>Points<\/span>|match-score-divider/);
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

test("match score and statistics use symmetric order and separate counts and rates", () => {
  const html = renderMatchScorecard({ match, rounds: singles, person });
  assert.doesNotMatch(html, /<dt>Format<\/dt>/);
  assert.match(html, /<dt>Board<\/dt><dd>2<\/dd>/);
  assert.match(html, /<dt>Rounds<\/dt><dd>2<\/dd>/);
  assert.match(
    html,
    /<th scope="col" class="team-a">Jordan Matthews<\/th><th scope="col">Stat<\/th><th scope="col" class="team-b">Alex Carter<\/th>/
  );
  assert.match(html, /<td>5<\/td><th scope="row">Bags In<\/th><td>1<\/td>/);
  assert.match(html, /<td>62.5%<\/td><th scope="row">Bags In %<\/th><td>12.5%<\/td>/);
  assert.match(html, /<td>1<\/td><th scope="row">4 Baggers<\/th><td>0<\/td>/);
  assert.match(html, /<td>50.0%<\/td><th scope="row">4 Bagger %<\/th><td>0.0%<\/td>/);
  assert.deepEqual(
    [...html.matchAll(/<th scope="row">([^<]+)<\/th>/g)].map((match) => match[1]).slice(5),
    [
      "Bags In",
      "Bags On",
      "Bags Off",
      "4 Baggers",
      "Bags In %",
      "Bags On %",
      "Bags Off %",
      "4 Bagger %",
    ]
  );
});

test("next match links follow both bracket routes, elimination and final championships", () => {
  let matches = makeDoubleElimination([1, 2, 3, 4], "d");
  matches = recordResult(matches, "d-W1-0", 21, 7);
  const html = renderNextMatch({ match: matches.find((m) => m.id === "d-W1-0"), matches, person });
  assert.match(
    html,
    /match-next-winner"><strong>Jordan Matthews<\/strong><button[^>]+data-action="match:d-W2-0"[^>]+>Next Match/
  );
  assert.match(
    html,
    /match-next-loser"><strong>Alex Carter<\/strong><button[^>]+data-action="match:d-L1-0"[^>]+>Next Match/
  );
  assert.doesNotMatch(html, /advances|Losers Bracket/);
  let single = makeBracket([1, 2], "s");
  single = recordResult(single, "s-W1-0", 21, 8);
  const final = renderNextMatch({ match: single[0], matches: single, person });
  assert.match(
    final,
    /match-next-winner"><strong>Jordan Matthews<\/strong><span class="match-next-result">Champion/
  );
  assert.match(
    final,
    /match-next-loser"><strong>Alex Carter<\/strong><span class="match-next-result">Eliminated/
  );
  assert.doesNotMatch(final, /data-action=|<button|match-next-status/);
  assert.equal(renderNextMatch({ match, matches: [], person }), "");
  assert.equal(
    renderNextMatch({ match: { ...single[0], side: "R", rounder: true }, matches: single, person }),
    ""
  );
});

test("double elimination championship only links to reset when it is actually necessary", () => {
  let matches = makeDoubleElimination([1, 2, 3, 4], "f");
  for (const id of ["f-W1-0", "f-W1-1", "f-W2-0", "f-L1-0", "f-L2-0"]) {
    matches = recordResult(matches, id, 21, 10);
  }
  const finalId = "f-F1-0";
  const noReset = recordResult(matches, finalId, 21, 8);
  const finished = renderNextMatch({
    match: noReset.find((m) => m.id === finalId),
    matches: noReset,
    person,
  });
  assert.match(finished, /<span class="match-next-result">Champion/);
  assert.match(finished, /<span class="match-next-result">Eliminated/);
  assert.doesNotMatch(finished, /data-action=|<button|match-next-status/);
  const reset = recordResult(matches, finalId, 8, 21);
  const continuing = renderNextMatch({
    match: reset.find((m) => m.id === finalId),
    matches: reset,
    person,
  });
  assert.equal(continuing.match(/data-action="match:f-F2-0"/g).length, 2);
  assert.doesNotMatch(continuing, /Champion|Eliminated/);
});

test("doubles championship and elimination are non-interactive results", () => {
  let matches = makeBracket(
    [
      [1, 3],
      [2, 4],
    ],
    "teams"
  );
  matches = recordResult(matches, "teams-W1-0", 21, 18);
  const html = renderNextMatch({ match: matches[0], matches, person });
  assert.match(
    html,
    /Jordan Matthews &amp; Taylor Brooks<\/strong><span class="match-next-result">Champion/
  );
  assert.match(
    html,
    /Alex Carter &amp; Morgan Hayes<\/strong><span class="match-next-result">Eliminated/
  );
  assert.doesNotMatch(html, /data-action=|<button|match-next-status/);
});
