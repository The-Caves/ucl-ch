import test from "node:test";
import assert from "node:assert/strict";
import {
  renderPlayersHome,
  renderPublicPlayerSearch,
  renderDeepPlayer,
  renderPlayerHistory,
  filterPlayerHistory,
  renderEventDirectory,
  renderEventOverview,
  renderEventScores,
} from "../src/hub-views.js";
test("player dashboard can search and view profiles without favorite controls", () => {
  const p = {
    id: 1,
    name: "Jordan Matthews",
    city: "Charlotte",
    state: "NC",
    games: 22,
    activeEvents: 2,
    ppr: 7.5,
    singles: { qualified: true, csr: 1750 },
    doubles: { qualified: false },
  };
  const h = renderPlayersHome({ players: [p], query: "Jordan", tab: "discover", following: [] });
  assert.match(h, /Players/);
  assert.match(h, /hubPlayerSearch/);
  assert.match(h, /playerdetail:1/);
  assert.doesNotMatch(h, /savefavorite:|toggleplayerfollow:/);
});
test("expanded profile exposes stats, all three event statuses, and favorite action", () => {
  const s = {
    parent: { id: "e", name: "Sample Event", venue: "Hall", city: "Raleigh" },
    tournaments: [{ id: "b" }],
    status: "Active",
  };
  const h = renderDeepPlayer({
    player: { id: 1, name: "Jordan Matthews", city: "Charlotte", state: "NC" },
    followed: false,
    singles: { qualified: true, csr: 1700 },
    doubles: { qualified: true, csr: 1600 },
    metrics: { ppr: 8, wins: 20, losses: 3, games: 23, fourBagPct: 14 },
    singlesRank: 1,
    stateRank: 1,
    events: [s],
    history: [],
  });
  for (const word of [
    "Active Events",
    "Upcoming Events",
    "Completed Events",
    "Match record",
    "4-Bagger",
    "savefavorite:player:1",
    "eventgroup:e",
  ])
    assert.match(h, new RegExp(word));
});
test("event overview includes multiple independent child tournaments", () => {
  const e = { id: "parent", name: "Venue Event", venue: "Hall", city: "Raleigh" };
  const tournaments = [
    { id: "a", name: "Singles", status: "Active", format: "Singles", ids: [1, 2, 3, 4] },
    {
      id: "b",
      name: "Doubles",
      status: "Active",
      format: "Doubles",
      ids: [
        [1, 2],
        [3, 4],
      ],
    },
  ];
  const h = renderEventOverview({ event: e, brackets: tournaments, view: "overview" });
  assert.match(h, /event:a/);
  assert.match(h, /event:b/);
  assert.match(h, /eventgrouptab:scores/);
  assert.match(renderEventDirectory([{ ...e, count: 2, status: "Active" }]), /eventgroup:parent/);
});
test("event-wide scores have independently expandable sections and actionable match links", () => {
  const e = { id: "p", name: "Raleigh Night" },
    one = { id: "a", name: "Singles" },
    two = { id: "b", name: "Doubles" };
  const sections = [
    {
      tournament: one,
      matches: [
        {
          id: "m1",
          status: "In Progress",
          a: 1,
          b: 2,
          matchNumber: 1,
          court: 3,
          scoreA: 5,
          scoreB: 2,
        },
      ],
    },
    {
      tournament: two,
      matches: [
        { id: "m2", status: "Final", a: [1, 3], b: [2, 4], matchNumber: 2, scoreA: 21, scoreB: 10 },
      ],
    },
  ];
  const h = renderEventScores({
    event: e,
    sections,
    person: (n) => (Array.isArray(n) ? n.join("&") : String(n)),
    scoreOf: (m) => ({ a: m.scoreA, b: m.scoreB }),
  });
  assert.equal((h.match(/<details /g) || []).length, 2);
  assert.match(h, /data-action="match:m1"/);
  assert.match(h, /data-action="match:m2"/);
  assert.match(h, /eventScoresSearch/);
  assert.match(h, /LIVE/);
  assert.match(h, /FINAL/);
});

test("public player discovery filters name, state and dependent city", () => {
  const players = [
    { id: 1, name: "Martin Lee", city: "Raleigh", state: "NC" },
    { id: 2, name: "Martin Lee", city: "Columbia", state: "SC" },
  ];
  const h = renderPublicPlayerSearch({ players, query: "Martin", state: "NC", city: "Raleigh" });
  assert.match(h, /playerdetail:1/);
  assert.doesNotMatch(h, /playerdetail:2/);
  assert.match(renderPublicPlayerSearch({ players }), /id="publicPlayerCity" disabled/);
});
test("public profile limits completed event previews and history supports searches and pagination", () => {
  const player = { id: 1, name: "Martin Lee", city: "Raleigh", state: "NC" },
    metrics = { ppr: 6, wins: 10, losses: 2, games: 12, rounds: 100, fours: 4 };
  const events = Array.from({ length: 12 }, (_, i) => ({
    parent: { id: "event-" + i, name: "Event " + i, city: "Raleigh" },
    tournaments: [{ name: "Singles" }],
    status: "Completed",
  }));
  const history = Array.from({ length: 12 }, (_, i) => ({
    id: "match-" + i,
    name: "Singles",
    eventName: "Event " + i,
    players: "Martin vs Player " + i,
    score: "21–10",
  }));
  const profile = renderDeepPlayer({
    player,
    metrics,
    events,
    history: history.slice(0, 5),
    publicView: true,
  });
  assert.equal((profile.match(/data-action="eventgroup:/g) || []).length, 3);
  assert.match(profile, /playerhistory:events/);
  assert.match(profile, /playerhistory:matches/);
  assert.match(profile, /playerhistory:stats/);
  assert.match(
    renderPlayerHistory({ player, kind: "events", events, metrics, page: 2 }),
    /Page 2 of 2/
  );
  assert.equal(filterPlayerHistory(history, "Player 11", "matches").length, 1);
  assert.match(renderPlayerHistory({ player, kind: "stats", metrics }), /OPPR/);
});

test("player discovery only renders five results and computes visible metrics", () => {
  const players = Array.from({ length: 50 }, (_, i) => ({
    id: i + 1,
    name: "Test " + i,
    city: "Raleigh",
    state: "NC",
  }));
  let called = 0;
  const h = renderPublicPlayerSearch({
    players,
    page: 2,
    metricsFor: () => {
      called++;
      return { csr: 1600, ppr: 7.5, winPct: 80 };
    },
  });
  assert.equal((h.match(/class="discovery-player-row"/g) || []).length, 5);
  assert.equal(called, 5);
  assert.match(h, /50 Players · Showing 6–10/);
  assert.match(h, /1600/);
  assert.match(h, /7.50/);
});

test("history dates, location and result filter together, with detailed competition cards", () => {
  const rows = [
    {
      id: "a",
      name: "First",
      format: "singles",
      result: "win",
      date: "2025-01-01",
      city: "Raleigh, NC",
      venue: "The Hall",
      opponents: "Alex",
      score: "21–10",
      ppr: 7,
      rounds: 13,
      opponentRatings: [1600],
    },
    {
      id: "b",
      name: "Second",
      format: "doubles",
      result: "loss",
      date: "2026-02-01",
      city: "Charlotte, NC",
      venue: "Other",
    },
  ];
  assert.deepEqual(
    filterPlayerHistory(rows, "Alex", "matches", {
      from: "2025-01-01",
      to: "2025-12-31",
      location: "Raleigh Hall",
      result: "win",
      format: "singles",
    }).map((r) => r.id),
    ["a"]
  );
  assert.equal(
    filterPlayerHistory(rows, "", "matches", {
      from: "2025-01-01",
      result: "loss",
      location: "Raleigh",
    }).length,
    0
  );
  const html = renderPlayerHistory({
    player: { name: "Player" },
    kind: "matches",
    history: rows,
    filters: { result: "win" },
  });
  assert.match(html, /Opponent Career CSR/);
  assert.match(html, /Match PPR/);
  assert.match(html, /historyFrom/);
  assert.match(html, /1600/);
  assert.doesNotMatch(html, /Second/);
});

test("history drill filters exact participant role, format and event level", () => {
  const rows = [
    { id: "a", opponentIds: ["5"], partnerIds: ["2"], format: "doubles", tier: "local" },
    { id: "b", opponentIds: ["2"], partnerIds: ["5"], format: "doubles", tier: "national" },
    { id: "c", opponentIds: ["5"], format: "singles", tier: "local" },
  ];
  assert.deepEqual(
    filterPlayerHistory(rows, "", "matches", { opponentId: "5", format: "doubles" }).map(
      (r) => r.id
    ),
    ["a"]
  );
  assert.deepEqual(
    filterPlayerHistory(rows, "", "matches", {
      partnerId: "5",
      format: "doubles",
      tier: "national",
    }).map((r) => r.id),
    ["b"]
  );
  assert.deepEqual(filterPlayerHistory(rows, "", "matches", { partnerId: "5", tier: "local" }), []);
});

test("profile recent matches have a two-team scoreboard, separate scores and a bounded preview", () => {
  const player = { id: 1, name: "Martin Lee", city: "Raleigh", state: "NC" },
    metrics = { ppr: 6, wins: 10, losses: 2, games: 12, rounds: 100, fours: 4 };
  const history = Array.from({ length: 8 }, (_, i) => ({
    id: "match-" + i,
    name: "Pairs Finals",
    format: "doubles",
    myTeamNames: ["Martin Lee", "Partner One"],
    opponentNames: ["Opponent One", "Opponent Two"],
    myScore: 21,
    opponentScore: 9,
    result: "win",
  }));
  const html = renderDeepPlayer({ player, metrics, events: [], history, publicView: true });
  assert.equal((html.match(/class="hub-history-row recent-match-card"/g) || []).length, 3);
  assert.equal((html.match(/class="recent-match-score"/g) || []).length, 6);
  assert.match(html, /<span>Martin Lee<\/span><span>Partner One<\/span>/);
  assert.match(html, /<span>Opponent One<\/span><span>Opponent Two<\/span>/);
  assert.match(html, /class="recent-match-score">21<\/strong>/);
  assert.match(html, /data-action="playerhistory:matches"/);
});
