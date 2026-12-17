import { renderProgressionChart, combineRatings } from "./progression-chart.js";
import { VALID_ROUND_SCORES } from "./scoring.js";
import { CSR_LABEL, OPPR_LABEL } from "./metric-labels.js";
// Shared competition-only dashboard. No practice, contact, registration or account data.
import { renderPlayerAvatar } from "./favorites.js";
import { includesPlayer, participated, roundSide } from "./player-statistics.js";
import { buildLeaderboard } from "./leaderboard.js";
import { formatLeagueDate, paginateResults, discoveryPager } from "./public-discovery-utils.js";
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
const team = (t) => (Array.isArray(t) ? t : [t]);
const doubles = (m) => Array.isArray(m.a) && Array.isArray(m.b);
const pct = (a, b) => (b ? (100 * a) / b : null);
const fmt = (n, d = 1, suffix = "") => (Number.isFinite(n) ? Number(n).toFixed(d) + suffix : "—");
const unknown = "unknown";
const tiers = ["local", "regional", "state", "national", "open", "unknown"];
const tierLabel = (t) =>
  t === "unknown" ? "Unclassified" : t.charAt(0).toUpperCase() + t.slice(1);
const monthLabel = (m) =>
  m === unknown
    ? "Date Unavailable"
    : new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(
        new Date(m + "-01T00:00:00Z")
      );
const names = new Set(["year", "month", "venue", "tournament", "tier", "opponent"]);
export const DEFAULT_STATS_FILTERS = Object.freeze(
  Object.fromEntries([...names].map((k) => [k, "all"]))
);
const dateKey = (v) =>
  /^\d{4}-(0[1-9]|1[0-2])-\d{2}/.test(String(v ?? "")) ? String(v).slice(0, 10) : "";
const validSide = (r, s) =>
  Number.isInteger(r[s + "In"]) &&
  Number.isInteger(r[s + "On"]) &&
  r[s + "In"] >= 0 &&
  r[s + "On"] >= 0 &&
  r[s + "In"] + r[s + "On"] <= 4;
const blank = () => ({
  games: 0,
  wins: 0,
  losses: 0,
  rounds: 0,
  points: 0,
  opponent: 0,
  fours: 0,
  bagsIn: 0,
  bagsOn: 0,
  bagsOff: 0,
  margin: 0,
  closeGames: 0,
  closeWins: 0,
  roundWin: 0,
  roundTie: 0,
  roundLoss: 0,
  squared: 0,
  distribution: Array(13).fill(0),
});
function add(a, r) {
  for (const key of Object.keys(a)) if (key !== "distribution") a[key] += r[key];
  for (let i = 0; i < 13; i++) a.distribution[i] += r.distribution[i];
  return a;
}
function finish(a) {
  const ppr = a.rounds ? a.points / a.rounds : null;
  return {
    ...a,
    bagInPct: pct(a.bagsIn, a.rounds * 4),
    bagOnPct: pct(a.bagsOn, a.rounds * 4),
    bagOffPct: pct(a.bagsOff, a.rounds * 4),
    ppr,
    opponentPpr: a.rounds ? a.opponent / a.rounds : null,
    dpr: a.rounds ? (a.points - a.opponent) / a.rounds : null,
    winPct: pct(a.wins, a.games),
    fourBagPct: pct(a.fours, a.rounds),
    roundWinPct: pct(a.roundWin, a.rounds),
    roundLossPct: pct(a.roundLoss, a.rounds),
    roundTiePct: pct(a.roundTie, a.rounds),
    averageMargin: a.games ? a.margin / a.games : null,
    consistency: a.rounds ? Math.sqrt(Math.max(0, a.squared / a.rounds - ppr * ppr)) : null,
  };
}
const aggregate = (rows) => finish(rows.reduce((a, r) => add(a, r.stats), blank()));
function group(rows, key, label) {
  const map = new Map();
  for (const r of rows)
    for (const value of Array.isArray(r[key]) ? r[key] : [r[key]]) {
      if (value == null) continue;
      if (!map.has(value)) map.set(value, blank());
      add(map.get(value), r.stats);
    }
  return [...map].map(([id, a]) => ({ id, name: label(id), ...finish(a) }));
}
function factsFor({ playerId, players, matches, scorecards, eventById }) {
  const playerNames = new Map(players.map((p) => [String(p.id), p.name]));
  const completed = matches.filter(
    (m) =>
      m.status === "Final" &&
      m.a != null &&
      m.b != null &&
      Number.isFinite(m.scoreA) &&
      Number.isFinite(m.scoreB) &&
      m.scoreA !== m.scoreB
  );
  const events = new Map();
  for (const m of completed)
    if (!events.has(m.eventId)) events.set(m.eventId, eventById(m.eventId) || {});
  const ordered = completed
    .map((m, i) => ({ m, i, date: dateKey(events.get(m.eventId)?.date) }))
    .sort((a, b) => (a.date || "0000").localeCompare(b.date || "0000") || a.i - b.i);
  const byMatch = new Map(),
    venueNames = new Map(),
    tournamentNames = new Map(),
    facts = [];
  for (const { m, date } of ordered) {
    if (!participated(m, playerId)) continue;
    const e = events.get(m.eventId) || {},
      sideA = includesPlayer(m.a, playerId);
    const opponents = team(sideA ? m.b : m.a)
      .map(String)
      .filter((id) => id !== String(playerId) && playerNames.has(id));
    const partners = team(sideA ? m.a : m.b)
      .map(String)
      .filter((id) => id !== String(playerId) && playerNames.has(id));
    const venue = e.venue ? String(e.venueId || [e.venue, e.city || ""].join(" · ")) : unknown;
    const tournament = String(m.eventId || unknown),
      rawTier = String(e.eventTier || e.event_tier || e.tier || "").toLowerCase(),
      tier = tiers.includes(rawTier) ? rawTier : unknown;
    venueNames.set(
      venue,
      e.venue ? [e.venue, e.city].filter(Boolean).join(" · ") : "Venue Unavailable"
    );
    tournamentNames.set(tournament, e.name || "Tournament Unavailable");
    const stats = blank(),
      margin = sideA ? m.scoreA - m.scoreB : m.scoreB - m.scoreA;
    stats.games = 1;
    stats.wins = Number(margin > 0);
    stats.losses = 1 - stats.wins;
    stats.margin = margin;
    if (Math.abs(margin) <= 3) {
      stats.closeGames = 1;
      stats.closeWins = stats.wins;
    }
    const f = {
      id: m.id,
      partnerStats: blank(),
      format: doubles(m) ? "doubles" : "singles",
      date,
      year: date.slice(0, 4) || unknown,
      month: date.slice(0, 7) || unknown,
      venue,
      tournament,
      tier,
      opponent: opponents,
      partner: partners,
      stats,
    };
    byMatch.set(m.id, f);
    facts.push(f);
  }
  // Use only individually attributed, complete four-bag outcomes; never count a teammate's throws.
  for (const r of scorecards) {
    const f = byMatch.get(r.matchId),
      own = f && roundSide(r, playerId),
      partner = !own && f?.partner.find((id) => roundSide(r, id)),
      side = own || (partner && roundSide(r, partner));
    if (!side || !validSide(r, side) || !validSide(r, side === "a" ? "b" : "a")) continue;
    const a = own ? f.stats : f.partnerStats,
      b = r[side + "In"],
      o = r[side + "On"],
      op = side === "a" ? "b" : "a",
      p = 3 * b + o,
      q = 3 * r[op + "In"] + r[op + "On"];
    a.rounds++;
    a.points += p;
    a.opponent += q;
    a.fours += Number(b === 4);
    a.bagsIn += b;
    a.bagsOn += o;
    a.bagsOff += 4 - b - o;
    a.squared += p * p;
    a.distribution[p]++;
    a.roundWin += Number(p > q);
    a.roundTie += Number(p === q);
    a.roundLoss += Number(p < q);
  }
  return { ordered, facts, venueNames, tournamentNames, playerNames };
}
export function playerAnalytics({
  playerId,
  players,
  matches,
  scorecards,
  eventById = () => null,
  format = "all",
  filters = {},
}) {
  const { ordered, facts, venueNames, tournamentNames, playerNames } = factsFor({
    playerId,
    players,
    matches,
    scorecards,
    eventById,
  });
  const labels = {
    year: (id) => (id === unknown ? "Date Unavailable" : id),
    month: monthLabel,
    venue: (id) => venueNames.get(id) || "Venue Unavailable",
    tournament: (id) => tournamentNames.get(id) || "Tournament Unavailable",
    tier: tierLabel,
    opponent: (id) => playerNames.get(id) || "Unknown Player",
    partner: (id) => playerNames.get(id) || "Unknown Player",
    format: tierLabel,
  };
  // Options remain stable while filtering, so the user can change a selection or reset an empty result.
  const options = Object.fromEntries(
    [...names].map((k) => [
      k,
      group(facts, k, labels[k])
        .map(({ id, name }) => ({ id, name }))
        .sort((a, b) =>
          k === "year" || k === "month"
            ? b.id.localeCompare(a.id)
            : k === "tier"
              ? tiers.indexOf(a.id) - tiers.indexOf(b.id)
              : a.name.localeCompare(b.name)
        ),
    ])
  );
  const formats = ["singles", "doubles"],
    careerSeries = { singles: [], doubles: [] };
  const careerBoards = Object.fromEntries(
    formats.map((f) => [
      f,
      new Map(
        buildLeaderboard(
          players,
          ordered.map((x) => x.m),
          f
        ).map((row) => [String(row.id), row])
      ),
    ])
  );
  const ratingFor = (id, f) => {
    const row = careerBoards[f].get(String(id));
    return row?.qualified ? row.csr : null;
  };
  const careerRatings = Object.fromEntries(formats.map((f) => [f, ratingFor(playerId, f)]));
  // Each competition-day closing rating is computed from all prior public competition, never the filtered subset.
  const careerDates = new Map();
  ordered.forEach(({ m, date }, i) => {
    if (date && participated(m, playerId)) careerDates.set(date, { i, date });
  });
  // Include the last final of each competition day so both formats have complete day-end ordering.
  const dayEnds = new Map();
  ordered.forEach(({ date }, i) => {
    if (date) dayEnds.set(date, i);
  });
  for (const [date] of careerDates) {
    const month = date.slice(0, 7);
    const prefix = ordered.slice(0, dayEnds.get(date) + 1).map((x) => x.m);
    for (const f of formats) {
      const row = buildLeaderboard(players, prefix, f).find(
        (p) => String(p.id) === String(playerId)
      );
      careerSeries[f].push({ month, date, csr: row?.qualified ? row.csr : null });
    }
  }
  function scoped(format = "all", filters = {}) {
    const allFilters = { ...DEFAULT_STATS_FILTERS, ...filters };
    if (allFilters.year === "all" || !allFilters.month.startsWith(allFilters.year))
      allFilters.month = "all";
    const formatFacts = facts.filter((r) => format === "all" || r.format === format);
    const selected = formatFacts.filter((r) =>
      [...names].every(
        (k) =>
          allFilters[k] === "all" ||
          (Array.isArray(r[k]) ? r[k].includes(allFilters[k]) : r[k] === allFilters[k])
      )
    );
    const totals = aggregate(selected),
      groups = Object.fromEntries(
        ["month", "venue", "tournament", "tier", "opponent", "partner", "format"].map((k) => [
          k,
          group(selected, k, labels[k]),
        ])
      );
    groups.month.sort((a, b) => a.id.localeCompare(b.id));
    for (const kind of ["opponent", "partner"])
      for (const row of groups[kind]) {
        const p = players.find((v) => String(v.id) === row.id);
        row.avatar_url = p?.avatar_url || p?.avatarUrl || "";
        row.ratings = Object.fromEntries(formats.map((f) => [f, ratingFor(row.id, f)]));
      }
    // Both players' attributed turns in shared matches; combine totals before dividing.
    const partnerAggregates = new Map();
    for (const fact of selected)
      for (const id of fact.partner) {
        if (!partnerAggregates.has(id))
          partnerAggregates.set(id, { own: blank(), partner: blank() });
        const totals = partnerAggregates.get(id);
        add(totals.own, fact.stats);
        add(totals.partner, fact.partnerStats);
      }
    for (const row of groups.partner) {
      const pair = partnerAggregates.get(row.id);
      row.partnerPpr = finish(pair.partner).ppr;
      const combined = finish(add(add(blank(), pair.own), pair.partner));
      row.teamPpr = combined.ppr;
      row.teamOpponentPpr = combined.opponentPpr;
      row.teamDpr = combined.dpr;
      row.teamRounds = combined.rounds;
    }
    let streak = 0,
      bestWinStreak = 0;
    for (const r of selected) {
      streak = r.stats.wins ? streak + 1 : 0;
      bestWinStreak = Math.max(bestWinStreak, streak);
    }
    const recent = aggregate(selected.slice(-10));
    // Cumulative scope-specific averages, but CSR uses the complete format's results (not a re-rating of a filtered subset).
    const running = blank(),
      byDate = new Map();
    for (const r of selected) {
      if (!r.date) continue;
      add(running, r.stats);
      const t = finish(running);
      byDate.set(r.date, {
        date: r.date,
        month: r.month,
        winPct: t.winPct,
        ppr: t.ppr,
        opponentPpr: t.opponentPpr,
        dpr: t.dpr,
        bagInPct: t.bagInPct,
        bagOnPct: t.bagOnPct,
        bagOffPct: t.bagOffPct,
        fourBagPct: t.fourBagPct,
        roundWinPct: t.roundWinPct,
        roundLossPct: t.roundLossPct,
        roundTiePct: t.roundTiePct,
        roundWin: t.roundWin,
        roundLoss: t.roundLoss,
        roundTie: t.roundTie,
      });
    }
    const checkpoints = [...byDate.values()];
    const careerCheckpoints = format === "all" ? [] : careerSeries[format];
    const opponents = groups.opponent.sort(
      (a, b) => b.games - a.games || a.name.localeCompare(b.name)
    );
    return {
      totals,
      options,
      filters: allFilters,
      groups,
      opponents,
      checkpoints,
      careerRatings,
      careerCheckpoints,
      careerSeries,
      recent,
      bestWinStreak,
      averageMargin: totals.averageMargin,
      bagsIn: totals.bagsIn,
      bagsOn: totals.bagsOn,
      bagsOff: totals.bagsOff,
      validRounds: totals.rounds,
      totalBags: totals.rounds * 4,
      tournaments: groups.tournament.length,
    };
  }
  return { ...scoped(format, filters), scope: scoped };
}
const compactRoundCount = (count) =>
  count < 1000
    ? String(count)
    : new Intl.NumberFormat("en-US", {
        notation: "compact",
        maximumFractionDigits: count < 10000 ? 1 : 0,
      }).format(count);

/** Compact bar labels fit phone widths; selected bars show the exact round count. */
export function renderRoundScoreDistribution(distribution) {
  const rows = VALID_ROUND_SCORES.map((score) => ({ score, count: distribution[score] || 0 }));
  const max = Math.max(1, ...rows.map((row) => row.count));
  const selected = rows.reduce((best, row) => (row.count > best.count ? row : best));
  const label = ({ score, count }) =>
    score +
    (score === 1 ? " Point" : " Points") +
    " · " +
    count.toLocaleString("en-US") +
    (count === 1 ? " Round" : " Rounds");
  return (
    '<div class="round-distribution-chart"><div class="dashboard-round-hist" role="group" aria-label="Round Score Distribution">' +
    rows
      .map(
        (row) =>
          '<button type="button" aria-pressed="' +
          (row === selected) +
          '" aria-label="' +
          esc(label(row)) +
          '" data-round-frequency="' +
          esc(label(row)) +
          '" data-round-score="' +
          row.score +
          '">' +
          "<strong>" +
          compactRoundCount(row.count) +
          '</strong><span style="height:' +
          (row.count / max) * 105 +
          'px"></span><small>' +
          row.score +
          "</small></button>"
      )
      .join("") +
    '</div><output class="round-distribution-readout" aria-live="polite">' +
    esc(label(selected)) +
    "</output></div>"
  );
}

const metric = (label, value, sub = "") =>
  '<article class="dashboard-kpi"><span>' +
  label +
  "</span><strong>" +
  value +
  "</strong>" +
  (sub ? "<small>" + sub + "</small>" : "") +
  "</article>";
const select = (id, label, items, value, disabled = false) =>
  '<label class="dashboard-select" for="' +
  id +
  '">' +
  label +
  '<select id="' +
  id +
  '"' +
  (disabled ? " disabled" : "") +
  ">" +
  items
    .map(
      ({ id, name }) =>
        '<option value="' +
        esc(id) +
        '" ' +
        (id === value ? "selected" : "") +
        ">" +
        esc(name) +
        "</option>"
    )
    .join("") +
  "</select></label>";
export function statsPickerResults(key, options, query = "") {
  const needle = String(query).trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = options.filter((o) => needle.every((t) => o.name.toLowerCase().includes(t)));
  return (
    '<button type="button" data-action="statschoose:' +
    esc(key) +
    ':all" class="stats-picker-option">All ' +
    { venue: "Venues", tournament: "Tournaments", opponent: "Opponents" }[key] +
    "</button>" +
    matches
      .slice(0, 5)
      .map(
        (o) =>
          '<button type="button" class="stats-picker-option" data-action="statschoose:' +
          esc(key) +
          ":" +
          esc(o.id) +
          '">' +
          esc(o.name) +
          "</button>"
      )
      .join("") +
    (matches.length > 5
      ? "<p>Showing 5 of " + matches.length + " · Refine Your Search</p>"
      : matches.length === 0
        ? "<p>No matching results.</p>"
        : "")
  );
}
function picker(key, label, options, value) {
  const id = "statsFilter" + key.charAt(0).toUpperCase() + key.slice(1),
    selected = options.find((o) => o.id === value),
    plural = { venue: "Venues", tournament: "Tournaments", opponent: "Opponents" }[key];
  return (
    '<div class="dashboard-select"><span>' +
    label +
    '</span><input type="hidden" id="' +
    id +
    '" value="' +
    esc(value) +
    '"><details class="stats-picker" data-stats-picker="' +
    key +
    '"><summary aria-label="Choose ' +
    label +
    '"><span>' +
    esc(selected?.name || "All " + plural) +
    '</span><span aria-hidden="true">⌄</span></summary><div class="stats-picker-popup"><input type="search" autocomplete="off" placeholder="Search ' +
    plural +
    '" aria-label="Search ' +
    plural +
    '" class="stats-picker-search"><div class="stats-picker-results">' +
    statsPickerResults(key, options) +
    "</div></div></details></div>"
  );
}
const section = (label, sub, body, cls = "") =>
  '<section class="dashboard-panel ' +
  cls +
  '"><header><h2>' +
  label +
  "</h2>" +
  (sub ? "<span>" + sub + "</span>" : "") +
  "</header>" +
  body +
  "</section>";
const comparisonMetrics = {
  ppr: { label: "PPR", max: 12, d: 2 },
  winPct: { label: "Win %", max: 100, d: 1, suffix: "%" },
  dpr: { label: "DPR", max: 12, d: 2 },
  games: { label: "Matches", max: null, d: 0 },
  fourBagPct: { label: "4-Bagger %", max: 100, d: 1, suffix: "%" },
  opponentPpr: { label: OPPR_LABEL, max: 12, d: 2 },
  bagInPct: { label: "Bags In %", max: 100, d: 1, suffix: "%" },
  bagOnPct: { label: "Bags On %", max: 100, d: 1, suffix: "%" },
  bagOffPct: { label: "Bags Off %", max: 100, d: 1, suffix: "%" },
  bagsIn: { label: "Bags In", max: null, d: 0 },
  bagsOn: { label: "Bags On", max: null, d: 0 },
  bagsOff: { label: "Bags Off", max: null, d: 0 },
};
function barChart(rows, key) {
  const def = comparisonMetrics[key] || comparisonMetrics.ppr,
    values = rows.map((r) => r[key]).filter(Number.isFinite),
    max = def.max || Math.max(1, ...values),
    signed = key === "dpr";
  return rows.length
    ? '<div class="dashboard-bars">' +
        rows
          .map((r) => {
            const v = r[key],
              w = Number.isFinite(v) ? Math.min(100, (Math.abs(v) / max) * 100) : 0,
              style = signed
                ? "left:" + (v < 0 ? 50 - w / 2 : 50) + "%;width:" + w / 2 + "%"
                : "left:0;width:" + w + "%";
            return (
              '<div class="dashboard-bar-row"><span class="dashboard-bar-name">' +
              esc(r.name) +
              '</span><div class="dashboard-bar-track ' +
              (signed ? "signed" : "") +
              '"><span class="' +
              (v < 0 ? "negative" : "") +
              '" style="' +
              style +
              '"></span></div><strong>' +
              fmt(v, def.d, def.suffix || "") +
              "</strong><small>" +
              r.games +
              " matches · " +
              r.rounds +
              " rounds</small></div>"
            );
          })
          .join("") +
        "</div>"
    : '<p class="dashboard-empty">No recorded matches for this selection.</p>';
}
export function monthShift(month, delta) {
  const [year, m] = month.split("-").map(Number),
    d = new Date(Date.UTC(year, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}
export function monthlyWindow(groups, filters, now = new Date().toISOString().slice(0, 7)) {
  const year = filters.year,
    month = filters.month;
  const start = year === "all" ? monthShift(now, -11) : month !== "all" ? month : year + "-01";
  const count = year === "all" ? 12 : month !== "all" ? 1 : 12;
  if (!/^\d{4}-\d{2}$/.test(start)) return [];
  const map = new Map(groups.map((r) => [r.id, r]));
  return Array.from({ length: count }, (_, i) => {
    const id = monthShift(start, i);
    return map.get(id) || { id, name: monthLabel(id), ...finish(blank()) };
  });
}
export function monthlyScale(rows, key) {
  const def = comparisonMetrics[key] || comparisonMetrics.ppr,
    signed = key === "dpr",
    peak = Math.max(1, ...rows.map((r) => Math.abs(r[key] || 0)));
  const max = def.max || Math.ceil(peak / 4) * 4,
    min = signed ? -max : 0;
  return { min, max, ticks: Array.from({ length: 5 }, (_, i) => max - ((max - min) * i) / 4) };
}
function monthlyChart(rows, key) {
  const def = comparisonMetrics[key] || comparisonMetrics.ppr,
    { min, max, ticks } = monthlyScale(rows, key),
    signed = min < 0;
  if (!rows.length)
    return '<p class="dashboard-empty">No dated competition matches in this selection.</p>';
  return (
    '<div class="dashboard-month-scroll"><div class="dashboard-month-chart" style="--months:' +
    rows.length +
    '"><div class="dashboard-month-legend"><div class="month-axis-title">' +
    esc(def.label) +
    '</div><div class="month-axis-scale">' +
    ticks
      .map(
        (tick, i) =>
          '<span style="top:' +
          i * 25 +
          '%">' +
          fmt(tick, Number.isInteger(tick) ? 0 : 1) +
          "</span>"
      )
      .join("") +
    '</div><span class="month-axis-caption">Month</span><span class="month-count-label">Matches</span></div>' +
    rows
      .map((r) => {
        const value = r[key],
          fraction = Number.isFinite(value) ? Math.min(1, Math.abs(value) / max) : 0,
          negative = value < 0;
        return (
          '<div class="dashboard-month-col" title="' +
          esc(
            r.name +
              ": " +
              fmt(value, def.d, def.suffix || "") +
              ", " +
              r.games +
              " matches, " +
              r.rounds +
              " rounds"
          ) +
          '"><strong>' +
          fmt(value, def.d, def.suffix || "") +
          '</strong><div class="dashboard-month-track ' +
          (signed ? "signed" : "") +
          '"><span class="' +
          (negative ? "negative" : "") +
          '" style="height:' +
          fraction * (signed ? 50 : 100) +
          "%;" +
          (signed ? (negative ? "top:50%" : "bottom:50%") : "bottom:0") +
          '"></span></div><span>' +
          esc(r.name) +
          "</span><small>" +
          r.games +
          "</small></div>"
        );
      })
      .join("") +
    "</div></div>"
  );
}
export function progressionWindow(a, range = {}, now = new Date().toISOString().slice(0, 7)) {
  const year = a.filters.year,
    month = a.filters.month,
    yearValid = /^\d{4}$/.test(year),
    defaultEnd = yearValid ? (month !== "all" ? month : year + "-12") : now,
    defaultStart = yearValid ? (month !== "all" ? month : year + "-01") : monthShift(now, -11);
  return { from: range.from || defaultStart, to: range.to || defaultEnd };
}
function matchupCard(r, kind, format, tier) {
  const partner = kind === "partner",
    ratings = format === "all" ? ["singles", "doubles"] : [format];
  const ratingLine = ratings
    .map(
      (f) =>
        "<span>" +
        (f === "singles" ? "Singles" : "Doubles") +
        " " +
        CSR_LABEL +
        " <b>" +
        fmt(r.ratings?.[f], 0) +
        "</b></span>"
    )
    .join("");
  const metrics = partner
    ? [
        ["Player PPR", fmt(r.ppr, 2)],
        ["Partner PPR", fmt(r.partnerPpr, 2)],
        ["Team PPR", fmt(r.teamPpr, 2)],
        ["Team " + OPPR_LABEL, fmt(r.teamOpponentPpr, 2)],
        ["Team DPR", fmt(r.teamDpr, 2)],
      ]
    : [
        ["PPR", fmt(r.ppr, 2)],
        [OPPR_LABEL, fmt(r.opponentPpr, 2)],
        ["DPR", fmt(r.dpr, 2)],
      ];
  const drill = "statsdrill:" + kind + ":" + esc(r.id) + ":" + format + ":" + tier;
  return (
    '<article class="matchup-card ' +
    (partner ? "partner-card" : "opponent-card") +
    '"><div class="matchup-head"><button class="dashboard-drill matchup-identity" data-action="' +
    drill +
    '">' +
    renderPlayerAvatar(r) +
    '<span class="matchup-name"><strong>' +
    esc(r.name) +
    '</strong><span class="matchup-ratings">' +
    ratingLine +
    '</span></span></button><div class="matchup-record"><strong>' +
    fmt(r.winPct, 1, "%") +
    "</strong><span>" +
    r.wins +
    "–" +
    r.losses +
    ' W–L</span></div></div><div class="matchup-metrics">' +
    metrics
      .map(
        ([label, value]) => "<div><span>" + label + "</span><strong>" + value + "</strong></div>"
      )
      .join("") +
    '</div><div class="matchup-totals"><span><b>' +
    r.games +
    "</b> <span>Matches</span></span><span><b>" +
    (partner ? r.teamRounds : r.rounds) +
    "</b> " +
    (partner ? "Team Rounds" : "Rounds") +
    '</span></div><div class="matchup-actions"><button class="public-link matchup-analyze" data-action="' +
    drill +
    '">View Matches</button><button class="public-link matchup-profile" data-action="statsprofile:' +
    esc(r.id) +
    '">View Profile</button></div></article>'
  );
}
function table(rows, kind, format = "all", tier = "all") {
  const opponent = kind === "opponent",
    partner = kind === "partner",
    player = opponent || partner;
  if (!rows.length)
    return (
      '<p class="dashboard-empty">' +
      (opponent ? "No opponents match this search." : "No matching records.") +
      "</p>"
    );
  if (player)
    return (
      '<div class="matchup-list">' +
      rows.map((r) => matchupCard(r, kind, format, tier)).join("") +
      "</div>"
    );
  return (
    '<div class="dashboard-table-scroll"><table class="dashboard-table"><thead><tr><th scope="col">Group</th><th scope="col">Matches</th><th scope="col">W–L</th><th scope="col">Win %</th>' +
    ["PPR", OPPR_LABEL, "DPR", "4-Bagger %", "Bags In", "Bags On", "Bags Off", "Rounds"]
      .map((x) => '<th scope="col">' + x + "</th>")
      .join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (r) =>
          '<tr><th scope="row">' +
          esc(r.name) +
          "</th><td>" +
          r.games +
          "</td><td>" +
          r.wins +
          "–" +
          r.losses +
          "</td><td>" +
          fmt(r.winPct, 1, "%") +
          "</td>" +
          [
            fmt(r.ppr, 2),
            fmt(r.opponentPpr, 2),
            fmt(r.dpr, 2),
            fmt(r.fourBagPct, 1, "%"),
            r.bagsIn,
            r.bagsOn,
            r.bagsOff,
            r.rounds,
          ]
            .map((x) => "<td>" + x + "</td>")
            .join("") +
          "</tr>"
      )
      .join("") +
    "</tbody></table></div>"
  );
}
const labelFor = {
  year: "Year",
  month: "Month",
  venue: "Venue",
  tournament: "Tournament",
  tier: "Event Level",
  opponent: "Opponent",
};
const groupsFor = [
  ["month", "Month"],
  ["venue", "Venue"],
  ["tournament", "Tournament"],
  ["tier", "Event Level"],
  ["format", "Format"],
];
const formatOptions = [
  { id: "all", name: "All Formats" },
  { id: "singles", name: "Singles" },
  { id: "doubles", name: "Doubles" },
];
const cardSelect = (card, key, label, options, value) =>
  select(
    "stats" +
      card.charAt(0).toUpperCase() +
      card.slice(1) +
      key.charAt(0).toUpperCase() +
      key.slice(1),
    label,
    options,
    value
  ).replace("<select ", '<select data-card-filter="' + card + ":" + key + '" ');
export function renderAnalytics(
  a,
  {
    cards = {},
    opponentQuery = "",
    partnerQuery = "",
    groupBy = "venue",
    groupMetric = "ppr",
    groupSort = "metric",
    groupPage = 1,
    trendMetric = "ppr",
    progressionRange = {},
    hiddenBagSeries = [],
    hiddenProgressionSeries = hiddenBagSeries,
    now = new Date().toISOString().slice(0, 7),
  } = {}
) {
  const card = (key) => ({
    format: key === "partners" ? "doubles" : "all",
    year: "all",
    tier: "all",
    ...cards[key],
  });
  const scoped = (key) => {
    const c = card(key);
    return a.scope ? a.scope(c.format, { year: c.year, tier: c.tier }) : a;
  };
  const yearOptions = [
      { id: "all", name: "All Years" },
      ...a.options.year.filter((x) => /^\d{4}$/.test(x.id)),
    ],
    tierOptions = [
      { id: "all", name: "All Levels" },
      ...tiers.filter((x) => x !== "unknown").map((id) => ({ id, name: tierLabel(id) })),
    ];
  const controls = (key, keys) =>
    '<div class="card-filters">' +
    keys
      .map((k) =>
        cardSelect(
          key,
          k,
          k === "tier" ? "Event Level" : k === "format" ? "Format" : "Year",
          k === "format"
            ? formatOptions
            : k === "tier"
              ? tierOptions
              : key === "monthly"
                ? [{ id: "all", name: "Last 12 Months" }, ...yearOptions.slice(1)]
                : yearOptions,
          card(key)[k]
        )
      )
      .join("") +
    "</div>";
  const mt = scoped("monthly"),
    b = scoped("bags"),
    c = scoped("compare"),
    p = scoped("progression"),
    f = scoped("form"),
    h = scoped("head"),
    dp = scoped("partners");
  const t = a.totals,
    bagTotal = b.totalBags,
    bagMetrics = [
      ["Bags In", b.bagsIn, "in"],
      ["Bags On", b.bagsOn, "on"],
      ["Bags Off", b.bagsOff, "off"],
    ];
  const range = progressionWindow(p, progressionRange, now),
    dateControls =
      '<div class="progression-controls"><div class="progression-presets">' +
      [
        ["3", "3 Months"],
        ["6", "6 Months"],
        ["12", "12 Months"],
        ["all", "All Time"],
      ]
        .map(
          ([v, l]) => '<button type="button" data-action="statszoom:' + v + '">' + l + "</button>"
        )
        .join("") +
      '</div><label>From<input type="month" id="statsProgressFrom" value="' +
      esc(range.from) +
      '" max="' +
      esc(range.to) +
      '"></label><label>To<input type="month" id="statsProgressTo" value="' +
      esc(range.to) +
      '" min="' +
      esc(range.from) +
      '" max="' +
      esc(now) +
      '"></label></div>';
  const compare = [...(c.groups[groupBy] || [])].sort((x, y) =>
    groupSort === "name"
      ? groupBy === "month"
        ? x.id.localeCompare(y.id)
        : x.name.localeCompare(y.name)
      : groupSort === "matches"
        ? y.games - x.games
        : (y[groupMetric] ?? -Infinity) - (x[groupMetric] ?? -Infinity) || y.games - x.games
  );
  const page = paginateResults(compare, groupPage, 5),
    metricItems = Object.entries(comparisonMetrics).map(([id, d]) => ({ id, name: d.label }));
  const opp = h.opponents
      .filter((o) => o.name.toLowerCase().includes(opponentQuery.trim().toLowerCase()))
      .slice(0, 5),
    partners = [...dp.groups.partner]
      .filter((o) => o.name.toLowerCase().includes(partnerQuery.trim().toLowerCase()))
      .sort((x, y) => y.games - x.games || x.name.localeCompare(y.name))
      .slice(0, 5);
  const monthly = monthlyWindow(mt.groups.month, mt.filters, now);
  const bagCards = bagMetrics
    .map(
      ([l, n, c]) =>
        '<div class="dashboard-bag"><i class="bag-' +
        c +
        '"></i><span>' +
        l +
        "</span><strong>" +
        n.toLocaleString() +
        "</strong><small>" +
        fmt(pct(n, bagTotal), 1, "%") +
        "</small></div>"
    )
    .join("");
  const bagBar =
    '<div class="analytics-distribution" role="img" aria-label="Bag distribution">' +
    bagMetrics
      .map(
        ([l, n, c]) =>
          '<span class="bag-' +
          c +
          '" style="width:' +
          (pct(n, bagTotal) || 0) +
          '%" title="' +
          l +
          '"></span>'
      )
      .join("") +
    "</div>";

  const fields =
    metric("PPR", fmt(t.ppr, 2), t.rounds + " Rounds") +
    metric("Win Percentage", fmt(t.winPct, 1, "%"), t.wins + " Wins · " + t.losses + " Losses") +
    metric("DPR", fmt(t.dpr, 2)) +
    metric("Completed Matches", t.games, a.tournaments + " Tournaments");
  const ft = f.totals,
    recent =
      metric(
        "Last " + f.recent.games + " Matches",
        f.recent.wins + "–" + f.recent.losses,
        fmt(f.recent.ppr, 2) + " PPR"
      ) +
      metric("Best Win Streak", f.bestWinStreak + "") +
      metric(
        "Close Matches",
        fmt(pct(ft.closeWins, ft.closeGames), 1, "%"),
        ft.closeWins + " of " + ft.closeGames + " Won (≤3 Points)"
      );
  const scoreDistribution = renderRoundScoreDistribution(ft.distribution);
  const scope = (x) => x.totals.games + " Matches · " + x.totals.rounds + " Rounds";
  const breakdown = section(
    "Compare Performance",
    scope(c),
    controls("compare", ["format", "year", "tier"]) +
      '<div class="dashboard-compare-controls">' +
      select(
        "statsGroupBy",
        "Group By",
        groupsFor.map(([id, name]) => ({ id, name })),
        groupBy
      ) +
      select("statsGroupMetric", "Compare By", metricItems, groupMetric) +
      select(
        "statsGroupSort",
        "Sort By",
        [
          { id: "metric", name: "Highest Metric" },
          { id: "matches", name: "Most Matches" },
          { id: "name", name: "Name / A–Z" },
        ],
        groupSort
      ) +
      "</div>" +
      barChart(page.rows, groupMetric) +
      table(page.rows, groupBy) +
      discoveryPager(page, "statsgrouppage")
  );
  const bagSeries = [
    { key: "bagInPct", label: "In", color: "primary" },
    { key: "bagOnPct", label: "On", color: "secondary" },
    { key: "bagOffPct", label: "Off", color: "tertiary" },
    { key: "fourBagPct", label: "4-Bagger", color: "quaternary" },
  ];
  return (
    '<div class="analytics-dashboard"><div class="dashboard-kpis">' +
    fields +
    '</div><div class="dashboard-grid"><div class="dashboard-main">' +
    section(
      "Monthly Performance",
      monthly.reduce((n, r) => n + r.games, 0) +
        " Matches · " +
        monthly.reduce((n, r) => n + r.rounds, 0) +
        " Rounds",
      '<div class="card-filters monthly-filters">' +
        select("statsTrendMetric", "Metric", metricItems, trendMetric) +
        cardSelect(
          "monthly",
          "year",
          "Year",
          [{ id: "all", name: "Last 12 Months" }, ...yearOptions.slice(1)],
          card("monthly").year
        ) +
        cardSelect("monthly", "format", "Format", formatOptions, card("monthly").format) +
        "</div>" +
        monthlyChart(monthly, trendMetric)
    ) +
    '</div><div class="dashboard-side">' +
    section(
      "Bag Distribution",
      bagTotal + " Recorded Bags",
      controls("bags", ["format", "year"]) +
        '<div class="dashboard-bags">' +
        bagCards +
        "</div>" +
        bagBar +
        '<div class="dashboard-small-grid">' +
        metric(OPPR_LABEL, fmt(b.totals.opponentPpr, 2)) +
        metric("Four-Baggers", b.totals.fours) +
        metric("4-Bagger %", fmt(b.totals.fourBagPct, 1, "%")) +
        metric("Recorded Points", b.totals.points) +
        "</div>"
    ) +
    "</div></div>" +
    section(
      "Performance Progression",
      "",
      controls("progression", ["format"]) +
        dateControls +
        '<div class="dashboard-dual-chart">' +
        renderProgressionChart({
          label: "PPR & " + OPPR_LABEL,
          points: p.checkpoints,
          series: [
            { key: "ppr", label: "PPR", color: "secondary" },
            { key: "opponentPpr", label: OPPR_LABEL, color: "primary" },
          ],
          range,
          hiddenSeries: hiddenProgressionSeries,
          decimals: 2,
          showDpr: true,
          maximum: 12,
        }) +
        renderProgressionChart({
          label: "Win Percentage",
          points: p.checkpoints,
          series: [{ key: "winPct", label: "Win %", color: "primary" }],
          range,
          decimals: 1,
          suffix: "%",
          maximum: 100,
        }) +
        renderProgressionChart({
          label: CSR_LABEL + " Progression",
          points: combineRatings(a.careerSeries),
          series: [
            { key: "singlesCsr", label: "Singles", color: "primary" },
            { key: "doublesCsr", label: "Doubles", color: "secondary" },
          ],
          range,
          hiddenSeries: hiddenProgressionSeries,
          decimals: 0,
          rating: true,
        }) +
        renderProgressionChart({
          label: "Bag Accuracy",
          points: p.checkpoints,
          series: bagSeries,
          range,
          hiddenSeries: hiddenProgressionSeries,
          decimals: 1,
          suffix: "%",
          maximum: 100,
          bag: true,
        }) +
        renderProgressionChart({
          label: "Round Results",
          points: p.checkpoints,
          series: [
            { key: "roundWinPct", label: "Won", color: "secondary", countKey: "roundWin" },
            { key: "roundLossPct", label: "Lost", color: "primary", countKey: "roundLoss" },
            { key: "roundTiePct", label: "Tied", color: "tertiary", countKey: "roundTie" },
          ],
          chartClass: "round-results-chart",
          hiddenSeries: hiddenProgressionSeries,
          range,
          decimals: 1,
          suffix: "%",
          maximum: 100,
        }) +
        '</div><p class="dashboard-note">Career averages through each competition day. ' +
        CSR_LABEL +
        " uses complete singles and doubles career results.</p>"
    ) +
    section(
      "Match Form & Consistency",
      scope(f),
      controls("form", ["format", "year", "tier"]) +
        '<div class="dashboard-kpis dashboard-form-kpis">' +
        recent +
        '</div><div class="dashboard-form-layout"><div><h3>Round Score Distribution</h3>' +
        scoreDistribution +
        '</div><div class="dashboard-small-grid round-results-summary">' +
        metric("Round Win %", fmt(ft.roundWinPct, 1, "%"), ft.roundWin + " Won") +
        metric("Round Loss %", fmt(ft.roundLossPct, 1, "%"), ft.roundLoss + " Lost") +
        metric("Round Tie %", fmt(ft.roundTiePct, 1, "%"), ft.roundTie + " Tied") +
        "</div></div>"
    ) +
    section(
      "Head to Head",
      "",
      controls("head", ["format"]) +
        '<label class="public-search">Search Opponent<input id="statsOpponentSearch" type="search" placeholder="Opponent Name" value="' +
        esc(opponentQuery) +
        '"></label>' +
        '<p class="matchup-scope">Profile player’s results in shared matches. ' +
        OPPR_LABEL +
        " reflects the opposing thrower, including doubles.</p>" +
        table(opp, "opponent", card("head").format)
    ) +
    section(
      "Doubles Partners",
      "",
      controls("partners", ["tier"]) +
        '<label class="public-search">Search Partner<input id="statsPartnerSearch" type="search" placeholder="Partner Name" value="' +
        esc(partnerQuery) +
        '"></label>' +
        '<p class="matchup-scope">Player and partner PPR use their own turns; team metrics combine both players’ recorded turns in matches together.</p>' +
        table(partners, "partner", "doubles", card("partners").tier)
    ) +
    breakdown +
    "</div>"
  );
}
