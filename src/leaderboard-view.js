import { CSR_MIN_GAMES } from "./rating-eligibility.js";
import { CSR_LABEL } from "./metric-labels.js";

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
const action = (label, route, cls = "") =>
  '<button class="' + cls + '" data-action="' + esc(route) + '">' + label + "</button>";
const location = (p) =>
  p.city && p.state ? p.city + ", " + p.state : p.city || p.state || "Location not provided";

export function renderLeaderboardTeaser(players) {
  const top = players.filter((p) => p.qualified).slice(0, 3);
  return (
    '<section class="panel leaderboard-teaser competition-section"><div class="competition-section-heading"><div><span class="section-kicker">COMPETITION RANKINGS</span><h2>Players & Leaderboard</h2></div><span class="leaderboard-teaser-icon" aria-hidden="true">★</span></div><p class="leaderboard-intro">Explore ' +
    CSR_LABEL +
    ' rankings, player records, and competitors by name or location.</p><div class="leaderboard-teaser-list">' +
    top
      .map(
        (p) =>
          '<div class="leaderboard-teaser-item"><span class="leaderboard-mini-rank">' +
          p.globalRank +
          '</span><span class="leaderboard-mini-name">' +
          esc(p.name) +
          '</span><span class="leaderboard-mini-csr">' +
          p.csr +
          " <small>" +
          CSR_LABEL +
          "</small></span></div>"
      )
      .join("") +
    "</div>" +
    action(
      'View Leaderboard & Find Players <span aria-hidden="true">→</span>',
      "page:leaderboard",
      "more-tournaments leaderboard-teaser-button"
    ) +
    "</section>"
  );
}

export function renderLeaderboardDirectory({
  rows,
  states,
  cities,
  format,
  state,
  city,
  query,
  metric = "csr",
  limit = 25,
}) {
  const metricLabel = metric === "ppr" ? "PPR" : metric === "winpct" ? "Win %" : CSR_LABEL;
  const metricValue = (p) =>
    !p.qualified
      ? "—"
      : metric === "csr"
        ? p.csr
        : metric === "ppr"
          ? Number(p.metricValue).toFixed(2)
          : Number(p.metricValue).toFixed(1) + "%";
  const total = rows.length,
    max = Math.min(100, Math.max(25, Number(limit) || 25)),
    visible = rows.slice(0, max),
    top = visible.filter((p) => p.qualified),
    developing = visible.filter((p) => !p.qualified),
    minimum = CSR_MIN_GAMES;
  const playerRow = (p) =>
    '<div class="leaderboard-player-row"><div class="leaderboard-rank ' +
    (p.qualified ? "ranked" : "unranked") +
    '">' +
    (p.qualified ? "#" + p.areaRank : "—") +
    '</div><div class="leaderboard-player-info">' +
    action(esc(p.name), "playerdetail:" + p.id, "leaderboard-player-name") +
    "<span>" +
    esc(location(p)) +
    '</span></div><div class="leaderboard-record"><span>' +
    p.wins +
    "–" +
    p.losses +
    "</span><small>" +
    p.games +
    ' games</small></div><div class="leaderboard-csr"><strong>' +
    metricValue(p) +
    "</strong><small>" +
    (p.qualified ? metricLabel : p.games ? "Provisional" : "Unranked") +
    "</small></div>" +
    action("View", "playerdetail:" + p.id, "leaderboard-view") +
    "</div>";
  return (
    '<div class="leaderboard-page"><div class="eyebrow">Competition</div><h1>Player Leaderboard</h1><p class="leaderboard-description">Compare players by ' +
    CSR_LABEL +
    ', points per round or win percentage using completed tournament matches.</p><div class="leaderboard-format-tabs" role="group" aria-label="Leaderboard format">' +
    [
      ["singles", "Singles"],
      ["doubles", "Doubles"],
    ]
      .map(
        ([v, label]) =>
          '<button data-action="leaderboardformat:' +
          v +
          '" aria-pressed="' +
          (format === v) +
          '" class="' +
          (format === v ? "selected" : "") +
          '">' +
          label +
          "</button>"
      )
      .join("") +
    '</div><div class="leaderboard-format-tabs leaderboard-metrics" role="group" aria-label="Ranking metric">' +
    [
      ["csr", CSR_LABEL],
      ["ppr", "PPR"],
      ["winpct", "Win %"],
    ]
      .map(
        ([v, l]) =>
          '<button data-action="leaderboardmetric:' +
          v +
          '" aria-pressed="' +
          (metric === v) +
          '" class="' +
          (metric === v ? "selected" : "") +
          '">' +
          l +
          "</button>"
      )
      .join("") +
    '</div><section class="panel leaderboard-filters-panel"><div class="leaderboard-filter-grid"><label class="leaderboard-search-field">Find a player<input class="field" id="leaderboardSearch" type="search" autocomplete="off" placeholder="Search Player Name or Location" value="' +
    esc(query) +
    '"></label><label>State<select class="field" id="leaderboardState"><option value="all">All states</option>' +
    states
      .map(
        (s) =>
          '<option value="' +
          esc(s) +
          '" ' +
          (state === s ? "selected" : "") +
          ">" +
          esc(s) +
          "</option>"
      )
      .join("") +
    '</select></label><label>City<select class="field" id="leaderboardCity"><option value="all">All cities</option>' +
    cities
      .map(
        (s) =>
          '<option value="' +
          esc(s) +
          '" ' +
          (city === s ? "selected" : "") +
          ">" +
          esc(s) +
          "</option>"
      )
      .join("") +
    '</select></label></div><div class="leaderboard-filter-summary"><span>' +
    total +
    " " +
    (total === 1 ? "Player" : "Players") +
    " Found · Showing " +
    visible.length +
    " of " +
    Math.min(total, 100) +
    "</span>" +
    (query || state !== "all" || city !== "all"
      ? action("Clear filters", "leaderboardclear", "leaderboard-clear")
      : "") +
    '</div></section><section class="panel leaderboard-list-panel"><div class="leaderboard-sectionhead"><div><span class="section-kicker">' +
    metricLabel +
    " STANDINGS</span><h2>" +
    (city !== "all" ? esc(city) : state !== "all" ? esc(state) : "All Players") +
    '</h2></div><span class="leaderboard-format-chip">' +
    (format === "doubles" ? "Doubles" : "Singles") +
    '</span></div><div class="leaderboard-column-head"><span>Rank</span><span>Player</span><span>Record</span><span>' +
    metricLabel +
    '</span><span></span></div><div class="leaderboard-rows">' +
    (rows.length
      ? top.map(playerRow).join("") +
        (developing.length
          ? '<div class="leaderboard-subheading">Provisional & unranked</div>' +
            developing.map(playerRow).join("")
          : "")
      : '<p class="empty-tournaments">No players match this search or location. Try clearing your filters.</p>') +
    "</div>" +
    (total > max && max < 100
      ? '<div class="leaderboard-more">' +
        action("Show More", "leaderboardmore", "public-link primary") +
        "</div>"
      : total > 100 && max === 100
        ? '<p class="leaderboard-limit">Showing up to 100 players. Refine your filters to find other players.</p>'
        : "") +
    '<p class="small leaderboard-note">Ranked status requires ' +
    minimum +
    " completed " +
    format +
    " games. Provisional players remain searchable but do not receive a rank. Geographic ranks are calculated within the selected area; typing a name does not change rank positions. Fictional demo data, not official standings.</p></section></div>"
  );
}

export function renderPublicPlayer({ player, stats, singles, doubles, history }) {
  if (!player)
    return (
      '<section class="panel"><h2>Player not found</h2>' +
      action("Back to Leaderboard", "page:leaderboard", "action primary") +
      "</section>"
    );
  const metric = (x) =>
    '<article class="panel"><span>' +
    x.label +
    "</span><strong>" +
    x.value +
    "</strong><small>" +
    x.status +
    "</small></article>";
  const csrMetric = (value, label) => ({
    label,
    value: value?.qualified ? value.csr : "—",
    status: value?.qualified ? "Established" : value?.games ? "Provisional" : "Unranked",
  });
  const recent = history
    .map(
      (m) =>
        '<div class="public-player-match"><div><strong>' +
        esc(m.eventName || "Tournament") +
        "</strong><p>" +
        esc(m.sideA) +
        " vs " +
        esc(m.sideB) +
        " · " +
        m.scoreA +
        "–" +
        m.scoreB +
        "</p></div>" +
        action("Match", "match:" + m.id, "leaderboard-view") +
        "</div>"
    )
    .join("");
  return (
    '<div class="public-player-profile">' +
    action("← Back to Leaderboard", "page:leaderboard", "action navigation-back") +
    '<div class="public-player-hero panel"><span class="section-kicker">PLAYER PROFILE</span><h1>' +
    esc(player.name) +
    "</h1><p>" +
    esc(location(player)) +
    '</p></div><div class="public-player-metrics">' +
    [
      csrMetric(singles, "Singles " + CSR_LABEL),
      csrMetric(doubles, "Doubles " + CSR_LABEL),
      {
        label: "Match record",
        value: stats.wins + "–" + stats.losses,
        status: stats.games + " completed games",
      },
    ]
      .map(metric)
      .join("") +
    '</div><section class="panel public-player-recent"><div class="competition-section-heading"><h2>Recent Matches</h2><span class="competition-count">' +
    stats.games +
    " played</span></div>" +
    (history.length
      ? recent
      : '<p class="empty-tournaments">This player has no completed tournament results yet.</p>') +
    '<p class="small">Fictional demo profile. Practice-only results are not included.</p></section></div>'
  );
}
