import { scorecard } from "./scorecard.js";
import { OPPR_LABEL } from "./metric-labels.js";
import { roundSide } from "./player-statistics.js";

const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
const team = (competitor) => (Array.isArray(competitor) ? competitor : [competitor]);

/** Never infer a doubles thrower from round order: only saved attribution is reliable. */
export function roundThrower(competitor, explicit) {
  if (!Array.isArray(competitor)) return competitor;
  if (explicit == null) return null;
  return competitor.find((id) => Number(id) > 0 && String(id) === String(explicit)) ?? null;
}

const scorePair = (a, b, className = "") =>
  '<span class="match-score-pair ' +
  className +
  '"><b class="team-a">' +
  esc(a) +
  '</b><span aria-hidden="true">–</span><b class="team-b">' +
  esc(b) +
  "</b></span>";

function roundThrowCard(row, competitor, side, person) {
  const thrower = roundThrower(competitor, row[side === "a" ? "throwerA" : "throwerB"]);
  const holes = Number(row[side + "In"]),
    on = Number(row[side + "On"]);
  const points = side === "a" ? row.pointsA : row.pointsB;
  return (
    '<div class="match-round-throw team-' +
    side +
    '"><div class="round-throw-name">' +
    esc(thrower == null ? "Thrower Not Recorded" : person(thrower)) +
    '</div><div class="round-throw-points"><strong>' +
    points +
    '</strong><span>Points</span></div><dl class="round-bag-breakdown">' +
    [
      ["In", holes],
      ["On", on],
      ["Off", 4 - holes - on],
    ]
      .map(([label, count]) => "<div><dt>" + label + "</dt><dd>" + count + "</dd></div>")
      .join("") +
    "</dl></div>"
  );
}

/** The collapsed row separates uncanceled bag points from the running match score. */
export function renderMatchRoundHistory(match, history, person, openRounds = []) {
  const heading =
    '<section class="panel match-round-section" data-round-match="' +
    esc(match.id) +
    '"><header class="match-section-heading"><h2>Round-by-Round</h2><span>' +
    history.length +
    (history.length === 1 ? " Round" : " Rounds") +
    "</span></header>";
  if (!history.length)
    return (
      heading +
      '<p class="match-empty">' +
      (match.status === "Final" ? "No Round Data Available" : "No Rounds Recorded Yet") +
      "</p></section>"
    );
  const sides = [match.a, match.b]
    .map(
      (competitor, i) =>
        '<span class="round-side-label team-' +
        (i ? "b" : "a") +
        '"><i aria-hidden="true"></i>' +
        esc(person(competitor)) +
        "</span>"
    )
    .join("");
  return (
    heading +
    '<div class="round-side-legend">' +
    sides +
    '</div><div class="round-column-head" aria-hidden="true"><span>Round</span><span>Round Points</span><span>Match Score</span><span></span></div>' +
    '<div class="match-rounds">' +
    history
      .map((row, i) => {
        const number = i + 1;
        const a = row.pointsA,
          b = row.pointsB;
        const descriptor =
          "Round " +
          number +
          ": " +
          person(match.a) +
          " " +
          a +
          ", " +
          person(match.b) +
          " " +
          b +
          ". Match score " +
          row.scoreA +
          " to " +
          row.scoreB;
        const awarded = Math.abs(row.delta);
        return (
          '<details class="match-round" data-round-number="' +
          number +
          '"' +
          (openRounds.includes(number) ? " open" : "") +
          '><summary aria-label="' +
          esc(descriptor) +
          '"><strong class="round-number">' +
          number +
          "</strong>" +
          scorePair(a, b, "round-raw-points") +
          scorePair(row.scoreA, row.scoreB, "round-match-score") +
          '<span class="round-chevron" aria-hidden="true"></span></summary>' +
          '<div class="round-expanded"><div class="round-throws">' +
          roundThrowCard(row, match.a, "a", person) +
          roundThrowCard(row, match.b, "b", person) +
          '</div><div class="round-award"><span>' +
          (awarded ? "Cancellation" : "Tied Round") +
          "</span><strong>" +
          (awarded
            ? esc(person(row.delta > 0 ? match.a : match.b)) + " +" + awarded
            : "No Points Awarded") +
          "</strong></div></div></details>"
        );
      })
      .join("") +
    "</div></section>"
  );
}

const pct = (n, d) => (d ? ((n / d) * 100).toFixed(1) + "%" : "—");

function playerMetrics(history, id) {
  const rows = history.map((row) => ({ row, side: roundSide(row, id) })).filter((r) => r.side);
  let holes = 0,
    on = 0,
    points = 0,
    opposing = 0,
    fours = 0;
  for (const { row, side } of rows) {
    holes += Number(row[side + "In"]);
    on += Number(row[side + "On"]);
    points += side === "a" ? row.pointsA : row.pointsB;
    opposing += side === "a" ? row.pointsB : row.pointsA;
    fours += Number(Number(row[side + "In"]) === 4);
  }
  const n = rows.length,
    off = n * 4 - holes - on;
  const avg = (total) => (n ? (total / n).toFixed(2) : "—");
  const bags = (count) => (n ? count + " · " + pct(count, n * 4) : "—");
  return [
    ["Rounds", n],
    ["PPR", avg(points)],
    [OPPR_LABEL, avg(opposing)],
    ["DPR", avg(points - opposing)],
    ["Total Points", n ? points : "—"],
    ["Bags In", bags(holes)],
    ["Bags On", bags(on)],
    ["Bags Off", bags(off)],
    ["4-Baggers", n ? fours + " · " + pct(fours, n) : "—"],
  ];
}

function statsTable(history, competitors, person, colors, label) {
  const metrics = competitors.map((id) => playerMetrics(history, id));
  return (
    '<div class="match-stats-table" style="--player-count:' +
    competitors.length +
    '"><table aria-label="' +
    esc(label) +
    '"><thead><tr><th scope="col">Stat</th>' +
    competitors
      .map((id, i) => '<th scope="col" class="team-' + colors[i] + '">' + esc(person(id)) + "</th>")
      .join("") +
    "</tr></thead><tbody>" +
    metrics[0]
      .map(
        ([name], i) =>
          '<tr><th scope="row">' +
          esc(name) +
          "</th>" +
          metrics.map((values) => "<td>" + esc(values[i][1]) + "</td>").join("") +
          "</tr>"
      )
      .join("") +
    "</tbody></table></div>"
  );
}

/** Read-only match view. Final scores are authoritative even for manually entered results. */
export function renderMatchScorecard({ match, rounds, person, maxRounds = 0, openRounds = [] }) {
  const hasCompetitors = match.a != null && match.b != null;
  const sc = hasCompetitors ? scorecard(rounds, match.a, match.b, { maxRounds }) : null;
  const history = sc?.history || [];
  const doubles = Array.isArray(match.a) && Array.isArray(match.b);
  const recorded = (side) =>
    match.status === "Final" || !history.length ? (match["score" + side] ?? 0) : sc["score" + side];
  const a = recorded("A"),
    b = recorded("B");
  const status =
    match.status === "Final" ? "Final" : match.status === "In Progress" ? "Live" : "Scheduled";
  const scoreSide = (side, competitor, score) =>
    '<div class="scoreplayer match-score-side team-' +
    side +
    '"><span class="scorename">' +
    esc(person(competitor)) +
    '</span><strong class="match-score-value">' +
    esc(score) +
    "</strong></div>";
  const meta = [
    ["Format", doubles ? "Doubles" : "Singles"],
    ["Board", match.court || "Unassigned"],
    ["Rounds", history.length],
  ];
  const summary =
    '<section class="panel scorecard match-scorecard"><header class="match-section-heading"><h2>Match Score</h2>' +
    '<span class="match-status ' +
    (status === "Live" ? "live" : "") +
    '">' +
    status +
    "</span></header>" +
    '<div class="scoreline match-scoreline">' +
    scoreSide("a", match.a, a) +
    '<span class="match-score-divider" aria-hidden="true">–</span>' +
    scoreSide("b", match.b, b) +
    "</div>" +
    '<dl class="match-score-meta">' +
    meta
      .map(([label, value]) => "<div><dt>" + label + "</dt><dd>" + esc(value) + "</dd></div>")
      .join("") +
    "</dl>" +
    (match.status === "Final" && history.length && (a !== sc.scoreA || b !== sc.scoreB)
      ? '<p class="match-empty">Round history does not account for the official final score.</p>'
      : "") +
    "</section>";
  const stats = history.length
    ? '<section class="panel match-stat-section"><header class="match-section-heading"><h2>Match Statistics</h2></header>' +
      (doubles
        ? '<div class="match-team-stats">' +
          statsTable(history, team(match.a), person, ["a", "a"], "Team 1 Statistics") +
          statsTable(history, team(match.b), person, ["b", "b"], "Team 2 Statistics") +
          "</div>"
        : statsTable(history, [match.a, match.b], person, ["a", "b"], "Singles Match Statistics")) +
      "</section>"
    : "";
  return summary + renderMatchRoundHistory(match, history, person, openRounds) + stats;
}
