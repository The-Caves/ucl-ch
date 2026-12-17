import test from "node:test";
import assert from "node:assert/strict";
import {
  playerAnalytics,
  renderAnalytics,
  renderRoundScoreDistribution,
  monthlyWindow,
  statsPickerResults,
  progressionWindow,
} from "../src/public-player-analytics.js";
import { formatLeagueDate, paginateResults } from "../src/public-discovery-utils.js";
const players = [
  { id: 1, name: "Jordan" },
  { id: 2, name: "Alex" },
  { id: 3, name: "Taylor" },
  { id: 4, name: "Morgan" },
];
const matches = [
  { id: "s1", eventId: "e1", a: 1, b: 2, status: "Final", scoreA: 21, scoreB: 10 },
  { id: "d1", eventId: "e2", a: [1, 3], b: [2, 4], status: "Final", scoreA: 10, scoreB: 21 },
  { id: "live", a: 1, b: 2, status: "In Progress", scoreA: 7, scoreB: 0 },
];
const scorecards = [
  { matchId: "s1", a: 1, b: 2, aIn: 2, aOn: 1, bIn: 1, bOn: 2 },
  { matchId: "d1", a: [1, 3], b: [2, 4], throwerA: 1, throwerB: 2, aIn: 1, aOn: 2, bIn: 3, bOn: 0 },
  { matchId: "d1", a: [1, 3], b: [2, 4], throwerA: 3, throwerB: 4, aIn: 4, aOn: 0, bIn: 0, bOn: 4 },
  { matchId: "live", a: 1, b: 2, aIn: 4, aOn: 0, bIn: 0, bOn: 0 },
];
test("statistics exclude live matches and partner's rounds; format and opponent metrics are accurate", () => {
  const base = {
    playerId: 1,
    players,
    matches,
    scorecards,
    eventById: (id) => ({ date: id === "e1" ? "2026-01-01" : "2026-02-01" }),
  };
  const all = playerAnalytics(base),
    singles = playerAnalytics({ ...base, format: "singles" }),
    doubles = playerAnalytics({ ...base, format: "doubles" });
  assert.equal(all.totals.games, 2);
  assert.equal(all.totalBags, 8);
  assert.equal(all.bagsIn, 3);
  assert.equal(all.bagsOn, 3);
  assert.equal(all.bagsOff, 2);
  assert.equal(singles.totals.wins, 1);
  assert.equal(doubles.totals.losses, 1);
  assert.equal(all.opponents.find((o) => o.name === "Alex").games, 2);
  assert.equal(all.checkpoints.at(-1).winPct, 50);
  const h = renderAnalytics(all, { opponentQuery: "Morgan" });
  assert.match(h, /Bag Distribution/);
  const head = h.split("Head-to-Head")[1].split("Doubles Partners")[0];
  assert.match(head, /Morgan/);
  assert.doesNotMatch(head, /Alex/);
  assert.match(h, /Performance Progression/);
  assert.match(h, /id="statsHeadFormat"/);
});
test("date formatting is timezone-independent and paging clamps input", () => {
  assert.equal(formatLeagueDate("2026-12-16"), "12/16/2026");
  assert.equal(paginateResults([1, 2, 3], 99, 2).current, 2);
  assert.deepEqual(paginateResults([1, 2, 3], 2, 2).rows, [3]);
});

const eventById = (id) =>
  ({
    e1: {
      name: "January Singles",
      date: "2026-01-01",
      venue: "Toss Hall",
      city: "Charlotte, NC",
      eventTier: "local",
    },
    e2: {
      name: "February Doubles",
      date: "2026-02-01",
      venue: "Toss Hall",
      city: "Raleigh, NC",
      eventTier: "national",
    },
  })[id];
const args = { playerId: 1, players, matches, scorecards, eventById };
test("scope filters and comparison groups reconcile to individual recorded rounds", () => {
  const a = playerAnalytics(args);
  assert.equal(
    a.groups.venue.length,
    2,
    "same venue name in different cities must remain separate"
  );
  assert.deepEqual(
    a.groups.month.map((x) => [x.id, x.ppr]),
    [
      ["2026-01", 7],
      ["2026-02", 5],
    ]
  );
  assert.deepEqual(
    a.groups.tier.map((x) => x.id),
    ["local", "national"]
  );
  assert.equal(a.groups.partner[0].name, "Taylor");
  const b = playerAnalytics({
    ...args,
    filters: { tier: "national", opponent: "4", year: "2026" },
  });
  assert.equal(b.totals.games, 1);
  assert.equal(b.totals.ppr, 5);
  assert.equal(b.totals.dpr, -4);
  assert.equal(b.totalBags, 4);
  assert.equal(b.groups.tournament[0].name, "February Doubles");
  assert.deepEqual(b.careerRatings, a.careerRatings);
  assert.equal(
    playerAnalytics({ ...args, filters: { year: "2026", month: "2026-02", tier: "local" } }).totals
      .games,
    0
  );
  assert.equal(
    playerAnalytics({ ...args, filters: { venue: "Toss Hall · Charlotte, NC" } }).totals.games,
    1
  );
});
test("round quality, distributions, and missing data are not fabricated", () => {
  const a = playerAnalytics({
    ...args,
    scorecards: [
      ...scorecards,
      { matchId: "s1", a: 1, b: 2, aIn: null, aOn: 0, bIn: 0, bOn: 0 },
      { matchId: "s1", a: 1, b: 2, aIn: 5, aOn: 0, bIn: 0, bOn: 0 },
    ],
  });
  assert.equal(a.totals.rounds, 2);
  assert.equal(a.totals.distribution[7], 1);
  assert.equal(a.totals.distribution[5], 1);
  assert.equal(a.totals.consistency, 1);
  assert.equal(a.totals.roundWin, 1);
  assert.equal(a.totals.roundLoss, 1);
  const empty = playerAnalytics({ ...args, filters: { year: "2025" } });
  assert.equal(empty.totals.ppr, null);
  assert.equal(empty.totalBags, 0);
  assert.match(
    renderAnalytics(empty, { cards: { compare: { year: "2025" } } }),
    /No recorded matches for this selection/
  );
  const missing = playerAnalytics({ ...args, eventById: () => null });
  assert.equal(missing.groups.tier[0].id, "unknown");
});
test("career CSR is invariant to context filters and uses qualified career results", () => {
  const ms = Array.from({ length: 12 }, (_, i) => ({
    ...matches[0],
    id: "s" + i,
    eventId: i < 6 ? "e1" : "e2",
  }));
  const all = playerAnalytics({ ...args, matches: ms, format: "singles" });
  const filtered = playerAnalytics({
    ...args,
    matches: ms,
    format: "singles",
    filters: { tier: "local" },
  });
  assert.equal(filtered.totals.games, 6);
  assert.equal(all.totals.games, 12);
  assert.ok(Number.isFinite(all.careerRatings.singles));
  assert.deepEqual(filtered.careerRatings, all.careerRatings);
  assert.deepEqual(filtered.careerCheckpoints, all.careerCheckpoints);
});
test("dashboard controls are escaped, with bounded comparison chart and selectable metrics", () => {
  const a = playerAnalytics(args),
    html = renderAnalytics(a, { groupBy: "tier", groupMetric: "winPct", groupSort: "name" });
  assert.match(html, /id="statsCompareTier"/);
  assert.match(html, /id="statsGroupBy"/);
  assert.match(html, /id="statsTrendMetric"/);
  assert.match(html, /data-action="statsdrill:opponent:2:all:all"/);
  assert.match(html, /Local/);
  assert.match(html, /National/);
});

test("calendar windows stay at 12 months even across years and preserve months without matches", () => {
  const a = playerAnalytics(args);
  const recent = monthlyWindow(a.groups.month, a.filters, "2026-12");
  assert.equal(recent.length, 12);
  assert.equal(recent[0].id, "2026-01");
  assert.equal(recent.at(-1).id, "2026-12");
  assert.equal(recent[2].games, 0);
  assert.equal(recent[2].ppr, null);
  const later = monthlyWindow(a.groups.month, a.filters, "2028-02");
  assert.equal(later[0].id, "2027-03");
  assert.equal(later.at(-1).id, "2028-02");
  assert.equal(later.length, 12);
  const selected = playerAnalytics({ ...args, filters: { year: "2026", month: "2026-02" } });
  assert.equal(monthlyWindow(selected.groups.month, selected.filters, "2028-02").length, 1);
  assert.equal(playerAnalytics({ ...args, filters: { month: "2026-02" } }).filters.month, "all");
  const html = renderAnalytics(a, { now: "2026-12" });
  assert.match(html, /Last 12 Months/);
  assert.doesNotMatch(html, /Competition Filters|statsFilterMonth/);
  assert.equal((html.match(/dashboard-month-col/g) || []).length, 12);
  assert.doesNotMatch(html, /M = completed matches/);
  assert.deepEqual(progressionWindow(a, {}, "2027-02"), { from: "2026-03", to: "2027-02" });
});
test("picker output mounts only five matches and searches all names", () => {
  const opts = Array.from({ length: 50 }, (_, i) => ({ id: String(i), name: "Venue " + i }));
  const html = statsPickerResults("venue", opts);
  assert.equal((html.match(/stats-picker-option/g) || []).length, 6);
  assert.match(html, /Showing 5 of 50/);
  assert.match(statsPickerResults("venue", opts, "49"), /Venue 49/);
  assert.doesNotMatch(statsPickerResults("venue", opts, "49"), /Venue 1</);
});

test("independent card scopes preserve career ratings and reconcile bag percentages", () => {
  const a = playerAnalytics(args),
    s = a.scope("singles"),
    d = a.scope("doubles", { tier: "national" });
  assert.equal(s.totals.games, 1);
  assert.equal(d.totals.games, 1);
  assert.equal(a.totals.games, 2);
  assert.equal(s.totals.bagInPct, 50);
  assert.equal(d.totals.bagOffPct, 25);
  assert.deepEqual(d.careerRatings, a.careerRatings);
  assert.equal(a.checkpoints.at(-1).bagInPct, 37.5);
  assert.equal(a.checkpoints.at(-1).bagOnPct, 37.5);
  const html = renderAnalytics(a, {
    cards: {
      monthly: { format: "singles" },
      head: { format: "doubles" },
      partners: { tier: "national" },
    },
    now: "2026-12",
    progressionRange: { from: "2026-01", to: "2026-12" },
  });
  assert.match(html, /statsdrill:opponent:4:doubles:all/);
  assert.match(html, /statsdrill:partner:3:doubles:national/);
  assert.match(html, /chart-crosshair/);
  assert.match(html, /Bag Accuracy/);
  assert.match(html, /Dec 2026/);
  assert.doesNotMatch(html, /Competition Filters/);
  assert.equal((html.match(/dashboard-month-legend/g) || []).length, 1);
});

test("progression is cumulative and round-weighted across competition days, unlike monthly averages", () => {
  const extra = { ...matches[0], id: "s2", eventId: "e3" };
  const a = playerAnalytics({
    ...args,
    matches: [...matches, extra],
    scorecards: [
      ...scorecards,
      { ...scorecards[0], matchId: "s2", aIn: 3, aOn: 0 },
      { ...scorecards[0], matchId: "s2", aIn: 3, aOn: 0 },
    ],
    eventById: (id) => (id === "e3" ? { name: "Third", date: "2026-02-15" } : eventById(id)),
  });
  assert.deepEqual(
    a.checkpoints.map((x) => x.date),
    ["2026-01-01", "2026-02-01", "2026-02-15"]
  );
  assert.deepEqual(
    a.checkpoints.map((x) => x.ppr),
    [7, 6, 7.5]
  );
  assert.equal(a.groups.month.find((x) => x.id === "2026-02").ppr, 23 / 3);
  const html = renderAnalytics(a, { now: "2026-12" });
  assert.match(html, /month-axis-scale/);
  assert.match(html, /top:0%">12</);
  assert.match(html, /top:100%">0</);
  assert.match(html, /02\/15\/2026 · PPR: 7.50/);
  const head = html.split("Head-to-Head")[1].split("Doubles Partners")[0];
  assert.match(head, /league-player-avatar/);
  assert.match(head, />Matches</);
  assert.doesNotMatch(head, /Avg. Margin|4-Bagger|Bags In/);
});

test("bag accuracy exposes independent accessible series and structured dated percentages", () => {
  const a = playerAnalytics(args);
  const html = renderAnalytics(a, {
    now: "2026-12",
    progressionRange: { from: "2026-01", to: "2026-12" },
    hiddenBagSeries: ["bagOnPct"],
  });
  const bag = html
    .split('class="dashboard-chart progression-chart bag-accuracy-chart"')[1]
    .split("</article>")[0];
  assert.match(bag, /data-bag-series="bagInPct" aria-pressed="true"/);
  assert.match(bag, /data-bag-series="bagOnPct" aria-pressed="false"/);
  assert.match(bag, /data-chart-series="bagOnPct" hidden/);
  assert.match(bag, /data-bag-readout="bagOnPct" data-series-off="true"/);
  assert.match(bag, /data-chart-date="02\/01\/2026"/);
  assert.match(bag, /data-value-baginpct="37.5%"/);
  assert.match(html, /2 Rounds/);
  assert.doesNotMatch(html, /vs\. Opposing Throws|Recorded Rounds/);
});

test("partner stats distinguish attributed individual turns and round-weighted team results", () => {
  const a = playerAnalytics(args),
    r = a.groups.partner[0];
  assert.equal(r.ppr, 5);
  assert.equal(r.partnerPpr, 12);
  assert.equal(r.teamPpr, 8.5);
  assert.equal(r.teamOpponentPpr, 6.5);
  assert.equal(r.teamDpr, 2);
  assert.equal(r.teamRounds, 2);
  assert.equal(r.rounds, 1);
  assert.equal(a.checkpoints.at(-1).opponentPpr, 7);
  assert.equal(a.checkpoints.at(-1).dpr, -1);
  const html = renderAnalytics(a, { now: "2026-12" });
  assert.match(html, /Player PPR/);
  assert.match(html, /Partner PPR/);
  assert.match(html, /Team OPPR/);
  assert.match(html, /Team DPR/);
  assert.doesNotMatch(html, /O PPR/);
});

test("round score histogram omits impossible 11 and keeps exact career counts", () => {
  const html = renderRoundScoreDistribution([
    1, 123, 999, 1234, 9876, 10000, 21500, 99999, 123456, 987654, 42, 0, 12345,
  ]);
  assert.equal((html.match(/data-round-score=/g) || []).length, 12);
  assert.doesNotMatch(html, /data-round-score="11"/);
  assert.match(html, /data-round-score="12"/);
  assert.match(html, /99,999 Rounds/);
  assert.match(html, />100K</);
  assert.match(html, />1.2K</);
  assert.match(html, />987,654 Rounds|987,654 Rounds/);
});

test("round outcome progression uses cumulative recorded rounds, with no partner turns included", () => {
  const a = playerAnalytics(args);
  const first = a.checkpoints[0],
    last = a.checkpoints.at(-1);
  assert.equal(first.roundWinPct, 100);
  assert.equal(last.roundWinPct, 50);
  assert.equal(last.roundLossPct, 50);
  assert.equal(last.roundTiePct, 0);
  assert.equal(last.roundWin + last.roundLoss + last.roundTie, a.totals.rounds);
  const html = renderAnalytics(a, {
    now: "2026-12",
    progressionRange: { from: "2026-01", to: "2026-12" },
  });
  assert.match(html, /data-chart-value="fourBagPct"/);
  assert.match(html, /data-bag-series="fourBagPct"/);
  assert.match(html, /round-results-chart/);
  assert.match(html, /data-count-roundwinpct="1"/);
  assert.doesNotMatch(html, /Average Match Margin|Round Score Variation/);
  assert.ok(html.indexOf("Compare Performance") > html.indexOf("Doubles Partners"));
});
