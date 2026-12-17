import test from "node:test";
import assert from "node:assert/strict";
import {
  renderBoardFloor,
  renderRounders,
  renderRoundForm,
  renderSpectator,
} from "../src/live-competition.js";
import { parseCompetitionRoute } from "../src/competition-management.js";
import { pairTeams } from "../src/tournament-formats.js";
const e = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  t = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const match = {
  id: "m",
  match_number: 1,
  tournament_name: "<Tournament>",
  a: "<Team A>",
  b: "Team B",
  score_a: 12,
  score_b: 0,
  status: "live",
  version: 2,
  next_round: 2,
  a_members: [
    { id: "one", name: "A1" },
    { id: "two", name: "A2" },
  ],
  b_members: [
    { id: "three", name: "B1" },
    { id: "four", name: "B2" },
  ],
  rounds: [
    {
      round_number: 1,
      a_thrower_id: "one",
      b_thrower_id: "three",
      a_in: 4,
      a_on: 0,
      b_in: 0,
      b_on: 0,
    },
  ],
};
test("director routes distinguish rounders and event board control", () => {
  assert.equal(parseCompetitionRoute("#director/competition/" + e + "/boards").view, "boards");
  assert.equal(
    parseCompetitionRoute("#director/competition/" + e + "/tournaments/" + t + "/rounders").view,
    "rounders"
  );
  assert.equal(parseCompetitionRoute("#director/competition/" + e + "/boards/extra"), null);
});
test("rounder configuration includes record, PPR, five pairing methods and elimination team sizes", () => {
  const rendered = renderRounders(e, t, {
    started: false,
    event_name: "QA",
    tournament: { name: "QA", format: "doubles_swap", pairing_method: "top_top" },
  });
  for (const method of ["top_top", "top_bottom", "top_middle", "top_bottom_random", "random"])
    assert.match(rendered, new RegExp('value="' + method + '"'));
  assert.match(rendered, /Record \(Win Percentage\)/);
  assert.match(rendered, /Elimination Teams/);
  assert.doesNotMatch(rendered, /playoff/i);
  assert.deepEqual(pairTeams([1, 2, 3, 4, 5], "top-top"), [
    [1, 2],
    [3, 4],
    [5, -1],
  ]);
});
test("board score form uses actual throwers, next version and last round correction, no raw HTML names", () => {
  const rendered = renderBoardFloor(e, {
    event_name: "QA",
    ready: [],
    ready_count: 0,
    boards: [
      {
        id: "b",
        label: "Board 1",
        paired: true,
        last_seen_at: new Date().toISOString(),
        battery_supported: true,
        battery_percent: 19,
        charging: false,
        match,
      },
    ],
    recent: [],
  });
  assert.match(rendered, /19%/);
  assert.match(rendered, /data-version="2"/);
  assert.match(rendered, /value="two" selected/);
  assert.match(rendered, /Correct Last Round/);
  assert.match(rendered, /&lt;Team A&gt;/);
  assert.doesNotMatch(rendered, /<Team A>/);
  assert.doesNotMatch(renderRoundForm({ ...match, frozen: true }), /Save Round/);
});
test("spectator projection shows confirmed score, not token or scoring controls", () => {
  const rendered = renderSpectator({
    event_name: "QA",
    tournaments: [{ id: t, name: "QA" }],
    selected: t,
    matches: [match],
  });
  assert.match(rendered, /12/);
  assert.doesNotMatch(rendered, /Save Round|a_thrower|session_key/);
});
