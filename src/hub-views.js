import { CSR_LABEL, OPPR_LABEL } from "./metric-labels.js";
import { favoriteButton, renderPlayerAvatar } from "./favorites.js";
import { formatLeagueDate, paginateResults, discoveryPager } from "./public-discovery-utils.js";
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
const btn = (label, route, cls = "") =>
  '<button type="button" class="' +
  cls +
  '" data-action="' +
  esc(route) +
  '">' +
  label +
  "</button>";
const nameLocation = (p) => [p.city, p.state].filter(Boolean).join(", ") || "Location not provided";
const statusTag = (status) =>
  '<span class="hub-status hub-status-' +
  (status === "Active" || status === "Live"
    ? "live"
    : status === "Completed"
      ? "done"
      : "upcoming") +
  '">' +
  esc(status === "Live" ? "Active" : status) +
  "</span>";

export function renderPublicPlayerSearch({
  players,
  query = "",
  state = "all",
  city = "all",
  page = 1,
  metricsFor = () => ({}),
}) {
  const states = [...new Set(players.map((p) => p.state).filter(Boolean))].sort(),
    cities = [
      ...new Set(
        players
          .filter((p) => p.state === state)
          .map((p) => p.city)
          .filter(Boolean)
      ),
    ].sort();
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const filtered = players.filter(
    (p) =>
      (state === "all" || p.state === state) &&
      (city === "all" || p.city === city) &&
      terms.every((t) => p.name.toLowerCase().includes(t))
  );
  const result = paginateResults(filtered, page, 5),
    shown = result.rows;
  const options = (values, selected) =>
    values
      .map(
        (x) =>
          '<option value="' +
          esc(x) +
          '" ' +
          (selected === x ? "selected" : "") +
          ">" +
          esc(x) +
          "</option>"
      )
      .join("");
  return (
    '<section class="discovery-players"><div class="discovery-filter-panel"><label class="public-search" for="hubPlayerSearch">Search Players<input id="hubPlayerSearch" type="search" autocomplete="off" placeholder="Player Name" value="' +
    esc(query) +
    '"></label><div class="discovery-filter-grid"><label>State<select id="publicPlayerState"><option value="all">All States</option>' +
    options(states, state) +
    '</select></label><label>City<select id="publicPlayerCity" ' +
    (state === "all" ? "disabled" : "") +
    '><option value="all">All Cities</option>' +
    options(cities, city) +
    '</select></label></div></div><p class="public-result-count">' +
    result.total +
    " " +
    (result.total === 1 ? "Player" : "Players") +
    (result.total ? " · Showing " + result.start + "–" + result.end : "") +
    '</p><div class="public-player-list">' +
    (shown.length
      ? shown
          .map((p) => {
            const m = metricsFor(p);
            return (
              '<article class="discovery-player-row"><div class="hub-player-avatar">' +
              esc(
                p.name
                  .split(/\s+/)
                  .map((w) => w[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase()
              ) +
              "</div><div><strong>" +
              esc(p.name) +
              "</strong><small>" +
              esc(nameLocation(p)) +
              '</small></div><div class="discovery-player-stats"><div><small>Singles ' +
              CSR_LABEL +
              "</small><strong>" +
              (m.csr ?? "—") +
              "</strong></div><div><small>PPR</small><strong>" +
              (m.ppr == null ? "—" : Number(m.ppr).toFixed(2)) +
              "</strong></div><div><small>Win %</small><strong>" +
              (m.winPct == null ? "—" : Number(m.winPct).toFixed(1) + "%") +
              "</strong></div></div>" +
              btn("View Profile", "playerdetail:" + p.id, "public-link primary") +
              "</article>"
            );
          })
          .join("")
      : '<div class="public-empty">No players match your search.</div>') +
    "</div>" +
    discoveryPager(result, "spectatorplayerpage") +
    "</section>"
  );
}

export function renderPlayersHome({ players, query, tab, following, publicView = false }) {
  const followingSet = new Set(following.map(String)),
    tabs = [
      ["discover", "Find Players"],
      ["rankings", "Leaderboard"],
    ].filter(([id]) => !publicView || id !== "following");
  const shown = players
    .filter((p) => tab !== "following" || followingSet.has(String(p.id)))
    .filter((p) =>
      [p.name, p.city, p.state].join(" ").toLowerCase().includes(query.trim().toLowerCase())
    );
  const card = (p) =>
    '<article class="hub-player-card"><div class="hub-player-main"><div class="hub-player-avatar">' +
    esc(
      p.name
        .split(/\s+/)
        .map((w) => w[0])
        .slice(0, 2)
        .join("")
        .toUpperCase()
    ) +
    "</div><div><h3>" +
    esc(p.name) +
    "</h3><p>" +
    esc(nameLocation(p)) +
    '</p><div class="hub-player-micro"><span>' +
    p.games +
    " games</span><span>" +
    p.activeEvents +
    ' active events</span></div></div></div><div class="hub-player-measures"><div><small>Singles ' +
    CSR_LABEL +
    "</small><strong>" +
    (p.singles?.qualified ? p.singles.csr : "—") +
    "</strong></div><div><small>Doubles " +
    CSR_LABEL +
    "</small><strong>" +
    (p.doubles?.qualified ? p.doubles.csr : "—") +
    "</strong></div><div><small>PPR</small><strong>" +
    (p.ppr == null ? "—" : Number(p.ppr).toFixed(2)) +
    '</strong></div></div><div class="hub-player-actions">' +
    btn("View Profile", "playerdetail:" + p.id, "hub-primary-button") +
    "</div></article>";
  return (
    '<div class="players-hub"><div class="eyebrow">PLAYER COMMUNITY</div><h1>Players</h1><p class="hub-lead">' +
    (publicView
      ? "Find competitors and view their tournament results and rankings."
      : "Find competitors, explore their tournaments and performance, and follow the players you want to keep up with.") +
    '</p><div class="hub-tabs" role="group" aria-label="Players sections">' +
    tabs
      .map(([id, label]) =>
        btn(label, "playerstab:" + id, "hub-tab " + (tab === id ? "active" : ""))
      )
      .join("") +
    "</div>" +
    (tab === "rankings"
      ? '<div id="playersRankingsSlot"></div>'
      : '<section class="panel hub-discovery"><div class="hub-filter-head"><div><h2>' +
        (tab === "following" ? "Followed Players" : "Player Directory") +
        "</h2><p>" +
        shown.length +
        " of " +
        players.length +
        ' players shown</p></div><label>Search players<input type="search" id="hubPlayerSearch" class="field" placeholder="Search Name, City or State" value="' +
        esc(query) +
        '"></label></div><div class="hub-player-grid">' +
        (shown.length
          ? shown.map(card).join("")
          : '<div class="hub-empty">No players match. ' +
            (tab === "following"
              ? "Follow players from Find Players to see them here."
              : "Try another name or location.") +
            "</div>") +
        "</div></section>") +
    (publicView
      ? ""
      : '<p class="small hub-footnote">Following and demo player records are saved only in this browser. This is not a live multiuser service.</p>') +
    "</div>"
  );
}

export function renderDeepPlayer({
  player,
  followed,
  singles,
  doubles,
  metrics,
  singlesRank,
  stateRank,
  events,
  history,
  publicView = false,
  backToStats = false,
  favorited = followed || false,
}) {
  if (!player)
    return (
      '<section class="panel"><h2>Player unavailable</h2>' +
      btn("Back to Players", "page:players", "hub-primary-button") +
      "</section>"
    );
  const stat = (k, v, sub) =>
    '<div class="hub-detail-metric"><span>' +
    k +
    "</span><strong>" +
    v +
    "</strong>" +
    (sub ? "<small>" + sub + "</small>" : "") +
    "</div>";
  const sections = [
    ["Active Events", "Active"],
    ["Upcoming Events", "Upcoming"],
    ["Completed Events", "Completed"],
  ];
  const row = (s) =>
    '<article class="hub-event-row"><div><strong>' +
    esc(s.parent.name) +
    "</strong><p>" +
    esc(s.parent.venue || "Venue TBA") +
    " · " +
    esc(s.parent.city || "Location TBA") +
    "</p><small>" +
    s.tournaments.length +
    " " +
    (s.tournaments.length === 1 ? "bracket" : "brackets") +
    "</small></div>" +
    statusTag(s.status) +
    btn("View Event", "eventgroup:" + s.parent.id, "hub-outline-button") +
    "</article>";
  const dates = sections
    .map(([label, status]) => {
      const subset = events.filter((x) => x.status === status),
        visible = status === "Completed" ? subset.slice(0, 3) : subset;
      return (
        '<section class="panel hub-profile-events"><div class="competition-section-heading"><h2>' +
        label +
        '</h2><span class="competition-count">' +
        subset.length +
        "</span></div>" +
        (subset.length
          ? visible.map(row).join("") +
            (status === "Completed" && subset.length > 3
              ? btn(
                  "See All Completed Events",
                  "playerhistory:events",
                  "public-link text history-more"
                )
              : "")
          : '<p class="hub-empty">No ' + status.toLowerCase() + " events.</p>") +
        "</section>"
      );
    })
    .join("");
  const matchTeam = (names, score, highlight) =>
    '<div class="recent-match-team' +
    (highlight ? " team-winner" : "") +
    '"><div>' +
    names.map((n) => "<span>" + esc(n) + "</span>").join("") +
    '</div><strong class="recent-match-score">' +
    esc(score ?? "—") +
    "</strong></div>";
  const historyHtml = history
    .slice(0, 3)
    .map((m) => {
      const me = m.myTeamNames || [m.myTeam || player.name],
        them = m.opponentNames || [m.opponents || "Opponent"];
      return (
        '<article class="hub-history-row recent-match-card"><header><strong>' +
        esc(m.name) +
        '</strong><span class="history-type">' +
        (m.format === "doubles" ? "Doubles" : "Singles") +
        '</span></header><div class="recent-match-scoreboard">' +
        matchTeam(me, m.myScore, m.result === "win") +
        matchTeam(them, m.opponentScore, m.result === "loss") +
        '</div><footer><span class="history-outcome ' +
        esc(m.result || "") +
        '">' +
        (m.result === "win" ? "Win" : m.result === "loss" ? "Loss" : "Final") +
        "</span>" +
        btn("Match", "match:" + m.id, "hub-outline-button") +
        "</footer></article>"
      );
    })
    .join("");
  return (
    '<div class="hub-player-detail">' +
    btn(
      backToStats ? "← Back to Advanced Stats" : "← Back to Players",
      backToStats ? "statsback" : "page:players",
      "action navigation-back"
    ) +
    '<section class="panel hub-profile-heading favorite-profile-heading"><div class="profile-person">' +
    renderPlayerAvatar(player) +
    "<div><h1>" +
    esc(player.name) +
    "</h1><p>" +
    esc(nameLocation(player)) +
    "</p></div></div>" +
    favoriteButton("player", player.id, player.name, favorited) +
    "</section>" +
    '<section class="panel profile-snapshot"><div class="competition-section-heading"><h2>Performance Snapshot</h2></div>' +
    '<section class="hub-detail-stats">' +
    stat(
      "Singles " + CSR_LABEL,
      singles?.qualified ? singles.csr : "—",
      singles?.qualified ? "Established" : "Provisional"
    ) +
    stat("Singles Rank", singlesRank ? "#" + singlesRank : "—", "Overall") +
    stat("State Rank", stateRank ? "#" + stateRank : "—", player.state || "Unknown") +
    stat(
      "Doubles " + CSR_LABEL,
      doubles?.qualified ? doubles.csr : "—",
      doubles?.qualified ? "Established" : "Provisional"
    ) +
    stat("PPR", metrics.ppr == null ? "—" : metrics.ppr.toFixed(2), "Recorded rounds") +
    stat("Match record", metrics.wins + "–" + metrics.losses, metrics.games + " completed") +
    stat(
      "Win rate",
      metrics.games ? ((100 * metrics.wins) / metrics.games).toFixed(1) + "%" : "—"
    ) +
    stat("4-Bagger %", metrics.fourBagPct == null ? "—" : metrics.fourBagPct.toFixed(1) + "%") +
    "</section>" +
    '<div class="profile-snapshot-footer">' +
    btn("View Advanced Stats", "playerhistory:stats", "public-link primary") +
    "</div></section>" +
    '<div class="hub-profile-section-grid">' +
    dates +
    '</div><section class="panel hub-profile-events"><div class="competition-section-heading"><h2>Recent Matches</h2><span class="competition-count">' +
    metrics.games +
    "</span></div>" +
    (history.length
      ? historyHtml
      : '<p class="hub-empty">No completed tournament matches recorded.</p>') +
    (history.length
      ? btn("See All Matches", "playerhistory:matches", "public-link text history-more")
      : "") +
    '</section><p class="small hub-footnote">All player and event records in this prototype are fictional or browser-local.</p></div>'
  );
}

export function renderEventDirectory(groups) {
  const groupRow = (g) =>
    '<article class="hub-event-directory-card"><div><span class="section-kicker">' +
    esc(g.director || "Tournament director") +
    "</span><h3>" +
    esc(g.name) +
    "</h3><p>" +
    esc(g.venue || "Venue TBA") +
    " · " +
    esc(g.city || "Location TBA") +
    '</p><span class="small">' +
    g.count +
    " " +
    (g.count === 1 ? "bracket" : "brackets") +
    '</span></div><div class="hub-event-actions">' +
    statusTag(g.status) +
    btn("View Event", "eventgroup:" + g.id, "hub-primary-button") +
    "</div></article>";
  const ordered = [...groups].sort((a, b) => {
    const i = (s) => (s.status === "Active" ? 0 : s.status === "Upcoming" ? 1 : 2);
    return i(a) - i(b) || String(b.date || "").localeCompare(String(a.date || ""));
  });
  return (
    '<section class="panel hub-events-directory"><div class="competition-section-heading"><div><span class="section-kicker">HOSTED COMPETITIONS</span><h2>Events & Their Brackets</h2></div><span class="competition-count">' +
    ordered.length +
    ' events</span></div><p class="small">An event can run one or many tournaments. Open an event to view every bracket and scores across the venue.</p><div class="hub-event-list">' +
    ordered.map(groupRow).join("") +
    "</div></section>"
  );
}
export function renderEventOverview({ event, brackets, view, isSaved = () => false }) {
  const cards = brackets
    .map(
      (t) =>
        '<article class="hub-child-bracket"><div><span class="section-kicker">' +
        esc(t.format || "Tournament") +
        "</span><h3>" +
        esc(t.name) +
        "</h3><p>" +
        esc(t.ids.length) +
        " competitors / teams</p></div>" +
        statusTag(t.status) +
        btn("Open Bracket", "event:" + t.id, "hub-primary-button") +
        favoriteButton("tournament", t.id, t.name, isSaved("tournament", t.id)) +
        "</article>"
    )
    .join("");
  return (
    '<div class="hub-event-page"><div class="event-favorite-heading"><h1>' +
    esc(event.name) +
    "</h1>" +
    favoriteButton("event", event.id, event.name, isSaved("event", event.id)) +
    '</div><p class="hub-lead">' +
    esc(event.venue || "Venue TBA") +
    " · " +
    esc(event.city || "Location TBA") +
    (event.date ? " · " + esc(formatLeagueDate(event.date)) : "") +
    '</p><div class="hub-event-nav">' +
    btn(
      "Tournaments",
      "eventgrouptab:overview",
      "hub-tab " + (view === "overview" ? "active" : "")
    ) +
    btn("All Scores", "eventgrouptab:scores", "hub-tab " + (view === "scores" ? "active" : "")) +
    "</div>" +
    (view === "scores"
      ? ""
      : '<section class="panel hub-event-brackets"><div class="competition-section-heading"><h2>Brackets at this Event</h2><span class="competition-count">' +
        brackets.length +
        "</span></div>" +
        (cards ||
          '<p class="hub-empty">No brackets yet. The director can add a tournament to this event.</p>') +
        "</section>") +
    "</div>"
  );
}
export function renderEventScores({ event, sections, person, scoreOf, search = "" }) {
  const q = search.trim().toLowerCase();
  const group = ({ tournament, matches }) => {
    const visible = matches.filter((m) =>
      (person(m.a) + " " + person(m.b) + " " + m.court).toLowerCase().includes(q)
    );
    const live = visible.filter((m) => m.status === "In Progress");
    const next = visible.filter((m) => m.status === "Scheduled" && m.a != null && m.b != null);
    const final = visible.filter((m) => m.status === "Final");
    const card = (m) => {
      const score = scoreOf(m);
      const state =
        m.status === "In Progress" ? "LIVE" : m.status === "Final" ? "FINAL" : "UP NEXT";
      return (
        '<button class="hub-score-card" data-action="match:' +
        esc(m.id) +
        '"><div class="hub-score-card-head"><span>Match ' +
        (m.matchNumber ?? m.slot + 1) +
        " · " +
        (m.court ? "Board " + m.court : "Board TBA") +
        '</span><b class="' +
        (m.status === "In Progress" ? "hub-score-live" : "") +
        '">' +
        state +
        '</b></div><div class="hub-score-team"><strong>' +
        esc(person(m.a)) +
        "</strong><span>" +
        score.a +
        '</span></div><div class="hub-score-team"><strong>' +
        esc(person(m.b)) +
        "</strong><span>" +
        score.b +
        "</span></div></button>"
      );
    };
    const block = (title, arr) =>
      arr.length
        ? '<div class="hub-score-subhead">' +
          title +
          " <span>" +
          arr.length +
          '</span></div><div class="hub-score-grid">' +
          arr.map(card).join("") +
          "</div>"
        : "";
    return (
      '<details class="hub-score-group" ' +
      (live.length ? "open" : "") +
      "><summary><span>" +
      esc(tournament.name) +
      '</span><span class="hub-score-group-meta">' +
      live.length +
      " live · " +
      next.length +
      " upcoming · " +
      final.length +
      ' finals</span></summary><div class="hub-score-inner">' +
      (block("Live", live) + block("Up Next", next) + block("Final Scores", final) ||
        '<p class="hub-empty">No matching scores in this bracket.</p>') +
      "</div></details>"
    );
  };
  return (
    '<section class="hub-event-scores panel"><div class="competition-section-heading"><div><span class="section-kicker">EVENT-WIDE SCOREBOARD</span><h2>Scores · ' +
    esc(event.name) +
    '</h2></div><span class="competition-count">' +
    sections.length +
    ' brackets</span></div><p class="small">Scores from every tournament at this event. Expand or collapse each bracket, then tap a match for details.</p><label class="hub-score-search">Search players or boards<input id="eventScoresSearch" class="field" type="search" value="' +
    esc(search) +
    '" placeholder="Player Name or Board Number"></label><div class="hub-score-groups">' +
    (sections.length
      ? sections.map(group).join("")
      : '<p class="hub-empty">This event has no tournaments yet.</p>') +
    "</div></section>"
  );
}

const searchTerms = (q) =>
  String(q || "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
export function filterPlayerHistory(rows, query, kind, filters = {}) {
  const terms = searchTerms(query),
    location = searchTerms(filters.location),
    isEvents = kind === "events";
  return rows.filter((row) => {
    const d = isEvents ? row.parent : row,
      hay = isEvents
        ? [d.name, d.city, d.venue, ...row.tournaments.map((t) => t.name)].join(" ")
        : [d.name, d.eventName, d.players, d.opponents, d.date, d.city, d.venue].join(" ");
    const date = String(d.date || "").slice(0, 10),
      place = [d.city, d.venue].join(" ").toLowerCase();
    return (
      terms.every((t) => hay.toLowerCase().includes(t)) &&
      location.every((t) => place.includes(t)) &&
      (!filters.from || (date && date >= filters.from)) &&
      (!filters.to || (date && date <= filters.to)) &&
      (isEvents || !filters.format || filters.format === "all" || d.format === filters.format) &&
      (isEvents || !filters.result || filters.result === "all" || d.result === filters.result) &&
      (isEvents ||
        !filters.opponentId ||
        (d.opponentIds || []).map(String).includes(String(filters.opponentId))) &&
      (isEvents ||
        !filters.partnerId ||
        (d.partnerIds || []).map(String).includes(String(filters.partnerId))) &&
      (isEvents || !filters.tier || filters.tier === "all" || d.tier === filters.tier)
    );
  });
}
export function renderPlayerHistory({
  player,
  kind,
  events = [],
  history = [],
  metrics,
  query = "",
  page = 1,
  filters = {},
  analyticsHtml = "",
  backToStats = false,
  person = (id) => id,
}) {
  const title =
    kind === "events"
      ? "Completed Events"
      : kind === "matches"
        ? "Match History"
        : "Advanced Stats";
  const header =
    '<div class="history-heading player-history-heading"><div class="history-title-row">' +
    btn(
      backToStats ? "Back to Advanced Stats" : "Back to Profile",
      backToStats ? "statsback" : "page:publicplayer",
      "history-back"
    ) +
    '<div class="history-identity">' +
    renderPlayerAvatar(player) +
    '<div class="history-person-label"><strong>' +
    esc(player.name) +
    "</strong><h1>" +
    title +
    '</h1></div></div></div><nav class="profile-history-actions" aria-label="Player Profile Sections">' +
    [
      ["stats", "Advanced Stats"],
      ["matches", "Matches"],
      ["events", "Events"],
    ]
      .map(
        ([k, l]) =>
          '<button type="button" data-action="playerhistory:' +
          k +
          '" class="profile-history-tab"' +
          (kind === k ? ' aria-current="page"' : "") +
          ">" +
          l +
          "</button>"
      )
      .join("") +
    "</nav></div>";
  if (kind === "stats") {
    if (analyticsHtml)
      return '<div class="spectator-shell player-history">' + header + analyticsHtml + "</div>";
    const fmt = (v, suffix = "") => (v == null ? "—" : Number(v).toFixed(2) + suffix);
    const data = [
      ["Completed Matches", metrics.games],
      ["Wins", metrics.wins],
      ["Losses", metrics.losses],
      ["Win Percentage", metrics.games ? fmt((100 * metrics.wins) / metrics.games, "%") : "—"],
      ["Recorded Rounds", metrics.rounds],
      ["Points Per Round", fmt(metrics.ppr)],
      [OPPR_LABEL, fmt(metrics.opponentPpr)],
      ["Differential Per Round", fmt(metrics.dpr)],
      ["Four-Baggers", metrics.fours],
      ["4-Bagger %", fmt(metrics.fourBagPct, "%")],
    ];
    return (
      '<div class="spectator-shell player-history">' +
      header +
      '<section class="hub-detail-stats">' +
      data
        .map(
          ([l, v]) =>
            '<article class="hub-detail-metric"><span>' +
            l +
            "</span><strong>" +
            v +
            "</strong></article>"
        )
        .join("") +
      "</section></div>"
    );
  }
  const rows = filterPlayerHistory(
      kind === "events" ? events.filter((x) => x.status === "Completed") : history,
      query,
      kind,
      filters
    ),
    result = paginateResults(rows, page, 10);
  const stat = (label, value) =>
    "<div><span>" + label + "</span><strong>" + esc(value) + "</strong></div>";
  const display = result.rows
    .map((m) => {
      if (kind === "events") {
        const e = m.parent,
          tournaments = m.tournaments || [],
          formatCounts = [...new Set(tournaments.map((t) => t.format).filter(Boolean))].join(" · ");
        return (
          '<article class="history-card event-history-card"><div class="history-card-main"><span class="history-type">' +
          esc(formatCounts || "Competition Event") +
          "</span><h3>" +
          esc(e.name) +
          "</h3><p>" +
          esc([e.venue, e.city].filter(Boolean).join(" · ")) +
          "</p><p>" +
          esc(formatLeagueDate(e.date) || "Date Unavailable") +
          '</p></div><div class="history-card-metrics">' +
          stat("Tournaments", tournaments.length) +
          stat("Status", "Completed") +
          "</div>" +
          btn("View Event", "eventgroup:" + e.id, "public-link primary") +
          "</article>"
        );
      }
      const outcome = m.result === "win" ? "Win" : m.result === "loss" ? "Loss" : "Final",
        format = m.format === "doubles" ? "Doubles" : "Singles",
        ratings =
          (m.opponentRatings || []).map((r) => (r == null ? "—" : String(r))).join(" / ") || "—";
      return (
        '<article class="hub-history-row history-card match-history-card ' +
        esc(m.result || "") +
        '"><div class="history-card-main"><div class="history-card-status"><span class="history-outcome ' +
        esc(m.result || "") +
        '">' +
        outcome +
        '</span><span class="history-type">' +
        format +
        "</span><span>" +
        esc(formatLeagueDate(m.date) || "Date Unavailable") +
        "</span></div><h3>" +
        esc(m.myTeam || player.name) +
        " <span>vs.</span> " +
        esc(m.opponents || m.players) +
        "</h3><p>" +
        esc([m.name, m.venue, m.city].filter(Boolean).join(" · ")) +
        '</p></div><div class="history-card-metrics">' +
        stat("Final Score", m.score) +
        stat("Opponent Career " + CSR_LABEL, ratings) +
        stat("Match PPR", m.ppr == null ? "—" : Number(m.ppr).toFixed(2)) +
        stat("Rounds", m.rounds ?? "—") +
        "</div>" +
        btn("View Match", "match:" + m.id, "public-link primary") +
        "</article>"
      );
    })
    .join("");
  const select = (id, label, options, value) =>
    "<label>" +
    label +
    '<select id="' +
    id +
    '">' +
    options
      .map(
        ([v, l]) =>
          '<option value="' + v + '" ' + (value === v ? "selected" : "") + ">" + l + "</option>"
      )
      .join("") +
    "</select></label>";
  const drillText = filters.opponentId
    ? "Opponent: " + person(filters.opponentId)
    : filters.partnerId
      ? "Partner: " + person(filters.partnerId)
      : "";
  const filterHtml =
    '<div class="discovery-filter-panel history-filter-panel">' +
    '<div class="history-filter-heading"><h2>Find ' +
    (kind === "events" ? "Events" : "Matches") +
    "</h2>" +
    btn("Reset Filters", "historyreset", "public-link text") +
    "</div>" +
    (drillText
      ? '<div class="history-drill-chip"><span>' +
        esc(drillText) +
        (filters.tier && filters.tier !== "all"
          ? " · " + esc(filters.tier.charAt(0).toUpperCase() + filters.tier.slice(1))
          : "") +
        "</span>" +
        btn("Clear", "historyclearscope", "public-link text") +
        "</div>"
      : "") +
    '<label class="public-search">Search ' +
    (kind === "events" ? "Events" : "Matches") +
    '<input id="playerHistorySearch" type="search" placeholder="' +
    (kind === "events" || drillText ? "Event or Tournament" : "Opponent, Event or Tournament") +
    '" value="' +
    esc(query) +
    '"></label><div class="history-filter-grid"><label>From<input id="historyFrom" type="date" value="' +
    esc(filters.from || "") +
    '"></label><label>To<input id="historyTo" type="date" value="' +
    esc(filters.to || "") +
    '"></label><label>Location or Venue<input id="historyLocation" type="search" placeholder="City, State or Venue" value="' +
    esc(filters.location || "") +
    '"></label>' +
    (kind === "matches"
      ? select(
          "historyFormat",
          "Format",
          [
            ["all", "All Formats"],
            ["singles", "Singles"],
            ["doubles", "Doubles"],
          ],
          filters.format || "all"
        ) +
        select(
          "historyResult",
          "Result",
          [
            ["all", "All Results"],
            ["win", "Wins"],
            ["loss", "Losses"],
          ],
          filters.result || "all"
        )
      : "") +
    "</div></div>";
  return (
    '<div class="spectator-shell player-history">' +
    header +
    filterHtml +
    '<p class="public-result-count">' +
    result.total +
    " Results" +
    (result.total ? " · Showing " + result.start + "–" + result.end : "") +
    '</p><div class="history-card-list">' +
    (display || '<p class="public-empty">No results match your search.</p>') +
    "</div>" +
    discoveryPager(result, "playerhistorypage") +
    "</div>"
  );
}
