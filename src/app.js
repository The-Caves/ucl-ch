import { csrEligible } from "./rating-eligibility.js";
import { boardBatteryLabel, buildRoundRequest, deviceConnection } from "./live-competition.js";
import { createLiveRefresh, definitiveScoreError, subscribeLiveSignals } from "./live-refresh.js";
import { CSR_LABEL, OPPR_LABEL } from "./metric-labels.js";
import { BRAND } from "./brand.js";
import {
  readFavorites,
  isFavorite,
  toggleFavorite,
  favoriteButton,
  renderFavorites,
  createAccountFavorites,
} from "./favorites.js";
import {
  playerAnalytics,
  renderAnalytics,
  progressionWindow,
  monthShift,
} from "./public-player-analytics.js";
import { formatLeagueDate } from "./public-discovery-utils.js";
import { bracketLayout } from "./bracket-layout.js";
import {
  entryView,
  accountView,
  stagingDirectoryView,
  directorApplicationView,
  directorPendingView,
  publicNotice,
  bindPasswordToggles,
  PUBLIC_PAGES,
  PUBLIC_ACTIONS,
  ADMIN_PAGES,
  DIRECTOR_PAGES,
  directorReviewView,
  PLAYER_PAGES,
  playerHeaderNav,
} from "./entry-views.js";
import { getUclAuth } from "./ucl-auth-client.js";
import {
  createFollowingWorkspace,
  followingRoute,
  hydrateFollowButtons,
  renderFollowing,
} from "./spectator-following.js";
import { createRegistrationWorkspace } from "./player-registration-workspace.js";
import { createAuthIdentityBoundary, changedIdentityError } from "./auth-identity.js";
import { loadMyPlayerRegistrations, setPlayerRegistration } from "./player-registration-service.js";
import { setSpectatorPublication } from "./public-spectator-service.js";
import {
  createPublicEventWorkspace,
  renderPublicEventWorkspace,
  bindPublicEventWorkspace,
  updatePublicDirectory,
  updatePublicScoreboard,
  updatePublicBracket,
  parsePublicEventRoute,
  publicEventRoute,
  directoryRoute,
  playerDirectoryRoute,
} from "./public-event-workspace.js";
import {
  spectatorHome,
  spectatorEvents,
  publicHeaderNav,
  equipmentMenu,
} from "./spectator-views.js";
import {
  renderBags,
  renderCompany,
  renderBoards,
  equipmentCompanies,
} from "./equipment-catalog.js";
import {
  competitionFields,
  syncCompetitionForm,
  manualSeedOrder,
  parseCompetitionRoute,
} from "./competition-management.js";
import { loadLeagueEventDrafts } from "./league-event-service.js";
import { seedDemoSeason, DEMO_VERSION } from "./demo.js";
import { scorecard, addScorecardRound } from "./scorecard.js";
import { renderMatchScorecard, renderNextMatch } from "./match-scorecard-view.js";
import {
  addRound,
  summarizeRounds,
  exportRoundsCSV,
  VALID_ROUND_SCORES,
  isValidRoundScore,
} from "./scoring.js";
import {
  makeBracket,
  makeDoubleElimination,
  recordResult,
  rating,
  numberedMatches,
  schedulingQueue,
  assignNextBoard,
} from "./engine.js";
import { seedTournamentHistory, DEMO_HISTORY_TIERS } from "./season-history.js";
import { matchesTournamentSearch } from "./tournament-search.js";
import {
  BASE_PLAYERS,
  searchableRoster,
  buildLeaderboard,
  leaderboardLocations,
  leaderboardCities,
  filterLeaderboard,
  rankLeaderboardMetric,
} from "./leaderboard.js";
import {
  renderLeaderboardTeaser,
  renderLeaderboardDirectory,
  renderPublicPlayer,
} from "./leaderboard-view.js";
import {
  initializeEventHierarchy,
  childTournaments,
  parentForTournament,
  matchesForParent,
  eventStatus,
  playerEventSummaries,
  createDirectorEvent,
  addDirectorTournament,
} from "./event-hierarchy.js";
import {
  renderPlayersHome,
  renderPublicPlayerSearch,
  renderDeepPlayer,
  renderPlayerHistory,
  renderEventDirectory,
  renderEventOverview,
  renderEventScores,
} from "./hub-views.js";
import {
  initializeBoardFloor,
  boardStations,
  boardMatch,
  assignNextMatch,
  addStation,
  releaseBoard,
  submitStationRound,
} from "./board-control.js";
import { renderBoardCommand, renderBoardTablet } from "./board-views.js";
import { BOARD_BATTERY_KEY, readBoardBattery, startBoardBatteryReporter } from "./board-battery.js";
import { directorCorrectMatch } from "./director-corrections.js";
import { renderDirectorCorrectionPage } from "./director-correction-views.js";
import { toggleTournamentHold, toggleMatchHold, flexBoard } from "./director-operations.js";
import {
  createConfiguredTournament,
  setEventDoorFee,
  markDoorPaid,
  addSignup,
  setEntryPaid,
  addFixedTeam,
  setPlayerSeedMetrics,
  launchTournament,
  advanceSwapToBracket,
  rounderStandings,
  SOLO_PARTNER_ID,
} from "./tournament-formats.js";
import { renderTournamentStudio, renderBoardFlex } from "./director-epic-views.js";
import {
  includesPlayer,
  sameTeam,
  teamKey,
  participated,
  playerStats,
  doublesRatings,
} from "./player-statistics.js";
let tournamentDirectoryPage = 0,
  tournamentDirectoryQuery = "",
  tournamentDirectoryStatus = "all",
  tournamentDirectorySort = "featured",
  tournamentDirectoryAdvanced = false,
  tournamentDirectoryDate = "",
  tournamentDirectoryCity = "",
  tournamentDirectoryLimit = 10,
  practiceDialog = null;
let myTournamentFilter = "active",
  myTournamentSearch = "",
  matchHistorySearch = "",
  tournamentSort = "ppr",
  tournamentSortDir = "desc",
  statsFormat = "singles",
  practice = null,
  practiceEntry = null,
  practiceFilter = "active",
  practiceStatsFormat = "all",
  practicePage = 0,
  practiceDetailId = null,
  practiceHistory = JSON.parse(localStorage.getItem("ucl-practice-v1") || "[]");
const players = BASE_PLAYERS.map((p) => ({ ...p }));
const defaults = [
  {
    id: "queen",
    name: "Queen City Open",
    venue: "The Toss House",
    city: "Charlotte, NC",
    status: "Live",
    format: "Double elimination",
    ids: [1, 8, 4, 5, 2, 3, 6, 7],
  },
  {
    id: "classic",
    name: "Carolina Fall Classic",
    venue: "Triangle Bag Co.",
    city: "Raleigh, NC",
    status: "Upcoming",
    format: "Double elimination",
    ids: [1, 2, 3, 4, 5, 6, 7, 8],
  },
];
const key = "ch-v4";
let cached;
try {
  cached = JSON.parse(localStorage.getItem(key));
} catch {}
let state =
  cached?.events && cached?.matches
    ? cached
    : {
        events: defaults,
        matches: defaults.flatMap((e) => makeDoubleElimination(e.ids, e.id)),
        favorites: ["queen"],
        director: false,
        logs: [],
      };
state.scorecards ??= [];
state.rounds ??= [];
if (state.demoVersion !== DEMO_VERSION) {
  const demo = seedDemoSeason();
  state.events = state.events.filter((e) => !e.id.startsWith("demo-")).concat(demo.events);
  state.matches = state.matches.filter((m) => !m.eventId.startsWith("demo-")).concat(demo.matches);
  state.scorecards = state.scorecards
    .filter((r) => !r.matchId.startsWith("demo-"))
    .concat(demo.scorecards);
  state.favorites = [...new Set([...state.favorites, ...demo.events.map((e) => e.id)])];
  state.demoVersion = DEMO_VERSION;
  localStorage.setItem(key, JSON.stringify(state));
}
state.logs ??= [];
state.events.forEach((e) => {
  if (e.status === "Upcoming" && !e.registeredIds)
    e.registeredIds = e.fictional ? e.ids.filter((id) => id !== 1) : [...e.ids];
});
/* Stable fictional scheduled match for dashboard and spectator testing. */ if (
  !state.events.some((e) => e.id === "demo-live-preview")
) {
  state.events.push({
    id: "demo-live-preview",
    name: "UCL Test Tournament",
    venue: "Practice Tournament Board",
    city: "Raleigh, NC",
    status: "Live",
    format: "Singles",
    ids: [1, 2],
    fictional: true,
  });
}
if (!state.matches.some((m) => m.id === "demo-live-preview-W1-0")) {
  state.matches.push({
    id: "demo-live-preview-W1-0",
    eventId: "demo-live-preview",
    side: "W",
    round: 1,
    slot: 0,
    matchNumber: 1,
    a: 1,
    b: 2,
    status: "Scheduled",
    scoreA: 0,
    scoreB: 0,
    court: 3,
  });
}
if (!state.favorites.includes("demo-live-preview")) state.favorites.push("demo-live-preview");
localStorage.setItem(key, JSON.stringify(state));
const scenarioVersion = 6;
if (state.scenarioVersion !== scenarioVersion) {
  const old = new Set(
    state.events
      .filter((e) => e.fictional || e.id.startsWith("demo-") || ["queen", "classic"].includes(e.id))
      .map((e) => e.id)
  );
  state.events = state.events.filter((e) => !old.has(e.id));
  state.matches = state.matches.filter((m) => !old.has(m.eventId));
  state.scorecards = state.scorecards.filter((x) => !old.has(x.matchId));
  const singles = {
    id: "ucl-singles-live",
    name: "UCL Singles Showcase",
    venue: "Triangle Bag Co.",
    city: "Raleigh, NC",
    status: "Active",
    format: "Singles",
    ids: [1, 2, 3, 4],
    fictional: true,
  };
  const doubles = {
    id: "ucl-doubles-live",
    name: "UCL Doubles Showcase",
    venue: "The Toss House",
    city: "Charlotte, NC",
    status: "Active",
    format: "Doubles",
    ids: [
      [1, 3],
      [2, 4],
      [5, 6],
      [7, 8],
    ],
    fictional: true,
  };
  const upcoming = {
    id: "ucl-winter-upcoming",
    name: "UCL Winter Open",
    venue: "Carolina Cornhole Hall",
    city: "Raleigh, NC",
    date: "2026-12-12",
    status: "Upcoming",
    format: "Singles",
    ids: [1, 2, 3, 4, 5, 6, 7, 8],
    registeredIds: [2, 3, 4],
    fictional: true,
  };
  const sm = makeDoubleElimination(singles.ids, singles.id),
    dm = makeDoubleElimination(doubles.ids, doubles.id);
  const a = sm[0],
    b = dm[0];
  a.status = "In Progress";
  a.court = 2;
  b.status = "In Progress";
  b.court = 5;
  const rounds = [
    [2, 1, 1, 2],
    [1, 2, 2, 0],
    [2, 0, 1, 1],
  ];
  for (const [m, values] of [
    [a, rounds],
    [
      b,
      [
        [1, 2, 2, 0],
        [2, 1, 1, 2],
        [1, 1, 1, 0],
      ],
    ],
  ])
    values.forEach(([aIn, aOn, bIn, bOn], i) =>
      state.scorecards.push({
        id: m.id + "-r" + i,
        matchId: m.id,
        a: m.a,
        b: m.b,
        aIn,
        aOn,
        bIn,
        bOn,
      })
    );
  state.events.push(singles, doubles, upcoming);
  state.matches.push(...sm, ...dm);
  state.favorites = [
    ...new Set([
      ...(state.favorites || []).filter((id) => !old.has(id)),
      singles.id,
      doubles.id,
      upcoming.id,
    ]),
  ];
  const history = seedTournamentHistory();
  state.events.push(...history.events);
  state.matches.push(...history.matches);
  state.scorecards.push(...history.scorecards);
  state.scenarioVersion = scenarioVersion;
  localStorage.setItem(key, JSON.stringify(state));
}
state.playerFollows ??= {};
const eventMigrated = initializeEventHierarchy(state);
const boardMigrated = initializeBoardFloor(state);
if (eventMigrated || boardMigrated) localStorage.setItem(key, JSON.stringify(state));
let leaderboardQuery = "",
  leaderboardState = "all",
  leaderboardCity = "all",
  leaderboardFormat = "singles",
  playerDetailId = null,
  playersHubTab = "discover",
  playersHubQuery = "",
  eventGroupId = null,
  eventGroupTab = "overview",
  eventScoresSearch = "",
  floorEventId = null,
  stationId = null,
  correctionTournamentId = null,
  correctionMatchId = null,
  correctionKind = "result",
  correctionRound = 1,
  correctionNotice = "",
  studioParentId = null,
  studioTournamentId = null,
  studioDoorDate = null,
  flexStationId = null;
let batteryReporterStop = null,
  batteryReporterStation = null,
  batteryViewTimer = null;
let favoriteTab = "all",
  pendingFavorite = null,
  favoriteToastTimer = null,
  pendingRemoval = null;
let favoriteStore = { owner: null, rows: [], ready: false, error: null, service: null },
  favoriteBusy = false;
let publicMenuOpen = false,
  spectatorStatus = "all",
  spectatorQuery = "",
  equipmentQuery = "",
  equipmentCompanyId = null;
let spectatorPlayerPage = 1,
  spectatorEventPage = 1,
  leaderboardLimit = 25,
  statsOpponentQuery = "",
  matchFromPlayerHistory = false,
  spectatorTab = "players",
  spectatorOrigin = "",
  spectatorRadius = "all",
  publicPlayerState = "all",
  publicPlayerCity = "all",
  leaderboardMetric = "csr",
  playerHistoryKind = "stats",
  playerHistoryQuery = "",
  playerHistoryPage = 1,
  equipmentSlow = "all",
  equipmentFast = "all",
  equipmentMaterial = "all";
let hiddenProgressionSeries = [],
  dashboardCards = {},
  statsPartnerQuery = "",
  statsReturnStack = [],
  settingsOrigin = null,
  dashboardGroup = "venue",
  dashboardGroupMetric = "ppr",
  dashboardGroupSort = "metric",
  dashboardGroupPage = 1,
  dashboardTrendMetric = "ppr",
  dashboardProgressionRange = {},
  dashboardData = null,
  playerHistoryFilters = { from: "", to: "", location: "", format: "all", result: "all" };
const resetDashboard = () => {
  hiddenProgressionSeries = [];
  dashboardCards = {};
  statsPartnerQuery = "";
  statsOpponentQuery = "";
  dashboardGroup = "venue";
  dashboardGroupMetric = "ppr";
  dashboardGroupSort = "metric";
  dashboardGroupPage = 1;
  dashboardTrendMetric = "ppr";
  dashboardProgressionRange = {};
  dashboardData = null;
};
const themeMedia = window.matchMedia("(prefers-color-scheme: dark)");
let themePreference = "light";
try {
  const stored = localStorage.getItem("ucl-theme");
  if (["light", "dark", "system"].includes(stored)) themePreference = stored;
} catch {}
function applyTheme() {
  const dark = themePreference === "dark" || (themePreference === "system" && themeMedia.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document
    .querySelectorAll('input[name="uclTheme"]')
    .forEach((input) => (input.checked = input.value === themePreference));
}
document.addEventListener("change", (e) => {
  const input = e.target;
  if (!input.matches('input[name="uclTheme"]') || !input.checked) return;
  themePreference = input.value;
  try {
    localStorage.setItem("ucl-theme", themePreference);
  } catch {}
  applyTheme();
});
themeMedia.addEventListener?.("change", applyTheme);
applyTheme();
const equipmentFilters = () => ({
  query: equipmentQuery,
  slow: equipmentSlow,
  fast: equipmentFast,
  material: equipmentMaterial,
});
let page = "home",
  eventId = "demo-1",
  matchId = null,
  filter = "",
  playerId = 1,
  bracketTab = "overview",
  highlight = null,
  bracketSearch = "",
  tournamentTab = "bracket",
  scoreFilter = "active",
  scoreSearch = "",
  statsSearch = "",
  followedPlayer = null,
  bracketZoom = 1;
const $ = (s) => document.querySelector(s);
const safe = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
const person = (id) =>
  Array.isArray(id)
    ? id.map(person).join(" & ")
    : Number(id) === SOLO_PARTNER_ID
      ? "Solo Slot"
      : players.find((p) => p.id === Number(id))?.name ||
        state.localPlayerNames?.[String(id)] ||
        "TBD";
const event = (id) => state.events.find((e) => e.id === id);
const registered = (e) => e.registeredIds || e.ids || [];
const isRegistered = (e) => registered(e).some((id) => includesPlayer(id, 1));
const save = () => localStorage.setItem(key, JSON.stringify(state));
const btn = (t, a, c = "") =>
  '<button class="action ' + c + '" data-action="' + a + '">' + t + "</button>";
const ratings = () => rating(players, state.matches);
const current = () =>
  ratings().find((r) => r.id === playerId) || {
    rating: 1500,
    games: 0,
    wins: 0,
    provisional: true,
  };
const qualified = () => csrEligible(current().games);
const ppr = () => {
  const s = playerStats(state.matches, state.scorecards, playerId);
  return s.rounds ? s.ppr.toFixed(2) : null;
};
const headerBrandWord = $(".brandword");
if (headerBrandWord) {
  headerBrandWord.textContent = BRAND.shortName;
  if (BRAND.showLogoInHeader) {
    const img = document.createElement("img");
    img.className = "ucl-header-logo";
    img.src = BRAND.logoPath;
    img.alt = BRAND.shortName;
    headerBrandWord.replaceWith(img);
  }
}
function match(m) {
  const win = m.status === "Final" ? (m.scoreA > m.scoreB ? m.a : m.b) : null;
  const rows = state.scorecards.filter((r) => r.matchId === m.id),
    sc =
      rows.length && m.a && m.b
        ? scorecard(rows, m.a, m.b, { maxRounds: Number(event(m.eventId)?.roundLimit || 0) })
        : null;
  return (
    '<article class="game ' +
    (followedPlayer && (m.a === followedPlayer || m.b === followedPlayer) ? "tracked " : "") +
    (highlight === m.id ? "selected" : "") +
    '" id="game-' +
    safe(m.id) +
    '" data-action="match:' +
    safe(m.id) +
    '"><div class="meta"><span>Match ' +
    (m.matchNumber ?? m.slot + 1) +
    " · Round " +
    m.round +
    "</span><span>" +
    (m.court ? "Board " + m.court + " · " : "") +
    (m.status === "In Progress" ? "● LIVE" : m.status) +
    "</span></div>" +
    [
      ["a", "scoreA"],
      ["b", "scoreB"],
    ]
      .map(
        ([p, score]) =>
          '<div class="person ' +
          (win === m[p] ? "winner" : win && m[p] ? "loser" : "") +
          '"><span>' +
          safe(person(m[p])) +
          "</span><strong>" +
          (sc ? (p === "a" ? sc.scoreA : sc.scoreB) : m.status === "Final" ? m[score] : "—") +
          "</strong></div>"
      )
      .join("") +
    "</article>"
  );
}

function eventCard(e) {
  return (
    '<div class="panel flat"><div class="sectionhead"><span class="pill ' +
    (e.status === "Live" ? "red" : "") +
    '">' +
    safe(e.status) +
    '</span><span class="muted small">' +
    e.ids.length +
    " players</span></div><h2>" +
    safe(e.name) +
    "</h2><p>" +
    safe(e.venue) +
    " · " +
    safe(e.city) +
    '</p><div class="actions">' +
    btn("View event", "event:" + e.id, "primary") +
    "</div></div>"
  );
}

function tournamentStatus(e) {
  const category = ["Active", "Live"].includes(e.status)
    ? "active"
    : e.status === "Upcoming"
      ? "upcoming"
      : "completed";
  return (
    '<span class="tournament-status status-' +
    category +
    '">' +
    (category === "active"
      ? '<span class="status-dot" aria-hidden="true"></span> Active'
      : category === "upcoming"
        ? "Upcoming"
        : "Completed") +
    "</span>"
  );
}
function tournamentRow(e) {
  return (
    '<div class="listitem tournament-dashboard-row tournament-row"><div class="tournament-dashboard-info"><div class="tournament-row-heading"><strong>' +
    safe(e.name) +
    "</strong>" +
    tournamentStatus(e) +
    '</div><p class="small">' +
    safe(e.format) +
    ' <span aria-hidden="true">·</span> ' +
    safe(e.venue) +
    ' <span aria-hidden="true">·</span> ' +
    safe(e.city) +
    (e.date ? ' <span aria-hidden="true">·</span> ' + safe(e.date) : "") +
    "</p></div>" +
    btn("View tournament", "event:" + e.id, "tournament-view") +
    "</div>"
  );
}
function myTournamentRows() {
  const mine = state.events.filter((e) => isRegistered(e) || state.favorites.includes(e.id));
  const filtered = mine.filter((e) =>
    myTournamentFilter === "active"
      ? ["Active", "Live", "Upcoming"].includes(e.status)
      : e.status === "Completed"
  );
  const ordered = filtered.sort((a, b) =>
    myTournamentFilter === "active"
      ? (["Active", "Live"].includes(a.status) ? 0 : 1) -
        (["Active", "Live"].includes(b.status) ? 0 : 1)
      : String(b.date || "").localeCompare(String(a.date || ""))
  );
  return (
    '<section class="panel mytournaments competition-section"><div class="competition-section-heading"><div><span class="section-kicker">YOUR COMPETITIONS</span><h2>My Tournaments</h2></div><span class="competition-count">' +
    filtered.length +
    ' events</span></div><div class="mytoggle" role="group" aria-label="My tournament status"><button data-action="myfilter:active" class="' +
    (myTournamentFilter === "active" ? "selected" : "") +
    '" aria-pressed="' +
    (myTournamentFilter === "active") +
    '">Active & Upcoming</button><button data-action="myfilter:completed" class="' +
    (myTournamentFilter === "completed" ? "selected" : "") +
    '" aria-pressed="' +
    (myTournamentFilter === "completed") +
    '">Completed</button></div><div class="tournament-list">' +
    (ordered.length
      ? ordered.slice(0, 3).map(tournamentRow).join("")
      : '<p class="empty-tournaments">No tournaments in this category.</p>') +
    "</div>" +
    (ordered.length > 3
      ? '<button class="more-tournaments" data-action="page:mytournaments">View all tournaments <span aria-hidden="true">→</span></button>'
      : "") +
    "</section>"
  );
}
function myTournamentPage() {
  const mine = state.events.filter((e) => isRegistered(e) || state.favorites.includes(e.id));
  const statusRows = mine.filter((e) =>
    myTournamentFilter === "active"
      ? ["Active", "Live", "Upcoming"].includes(e.status)
      : e.status === "Completed"
  );
  const rows = statusRows
    .filter((e) => matchesTournamentSearch(e, myTournamentSearch))
    .sort((a, b) =>
      myTournamentFilter === "active"
        ? (["Active", "Live"].includes(a.status) ? 0 : 1) -
            (["Active", "Live"].includes(b.status) ? 0 : 1) ||
          String(a.date || "").localeCompare(String(b.date || ""))
        : String(b.date || "").localeCompare(String(a.date || ""))
    );
  return (
    '<div class="my-tournament-page"><div class="eyebrow">My competitions</div><h1>My Tournaments</h1><button class="action navigation-back" data-action="page:events">← Back to Tournaments</button><section class="panel mytournaments competition-section"><div class="competition-section-heading"><div><span class="section-kicker">YOUR EVENT HISTORY</span><h2>My Tournaments</h2></div><span class="competition-count">' +
    rows.length +
    " " +
    (rows.length === 1 ? "event" : "events") +
    '</span></div><div class="mytoggle"><button data-action="myfilter:active" class="' +
    (myTournamentFilter === "active" ? "selected" : "") +
    '" aria-pressed="' +
    (myTournamentFilter === "active") +
    '">Active & Upcoming</button><button data-action="myfilter:completed" class="' +
    (myTournamentFilter === "completed" ? "selected" : "") +
    '" aria-pressed="' +
    (myTournamentFilter === "completed") +
    '">Completed</button></div><div class="my-tournament-search"><label for="myTournamentSearch">Search your tournaments</label><div class="my-tournament-search-controls"><input class="field" id="myTournamentSearch" type="search" autocomplete="off" placeholder="Tournament name, city or venue" value="' +
    safe(myTournamentSearch) +
    '">' +
    (myTournamentSearch
      ? '<button class="search-clear-button" data-action="mytournamentclear" aria-label="Clear tournament search">Clear</button>'
      : "") +
    '</div><span class="small search-helper">Search by event name, location or venue · Showing ' +
    rows.length +
    " of " +
    statusRows.length +
    '</span></div><div class="tournament-list">' +
    (rows.length
      ? rows.map(tournamentRow).join("")
      : '<p class="empty-tournaments">No tournaments found. Try another event name, city, or venue.</p>') +
    "</div></section></div>"
  );
}
function tournamentDirectory() {
  const q = tournamentDirectoryQuery.trim().toLowerCase(),
    filtered = state.events
      .filter(
        (e) =>
          (e.name + " " + e.city + " " + e.venue + " " + e.format).toLowerCase().includes(q) &&
          (tournamentDirectoryStatus === "all" ||
            (tournamentDirectoryStatus === "Active"
              ? ["Active", "Live"].includes(e.status)
              : e.status === tournamentDirectoryStatus)) &&
          (!tournamentDirectoryCity ||
            e.city.toLowerCase().includes(tournamentDirectoryCity.trim().toLowerCase())) &&
          (!tournamentDirectoryDate || String(e.date || "").slice(0, 10) >= tournamentDirectoryDate)
      )
      .sort((a, b) =>
        tournamentDirectorySort === "featured"
          ? (["Active", "Live"].includes(a.status) ? 0 : a.status === "Upcoming" ? 1 : 2) -
              (["Active", "Live"].includes(b.status) ? 0 : b.status === "Upcoming" ? 1 : 2) ||
            String(a.date || "9999").localeCompare(String(b.date || "9999"))
          : tournamentDirectorySort === "date"
            ? String(a.date || "9999").localeCompare(String(b.date || "9999"))
            : tournamentDirectorySort === "city"
              ? a.city.localeCompare(b.city)
              : a.name.localeCompare(b.name)
      );
  const pages = Math.max(1, Math.ceil(filtered.length / tournamentDirectoryLimit)),
    pg = Math.min(tournamentDirectoryPage, pages - 1),
    advancedCount =
      Number(Boolean(tournamentDirectoryCity)) + Number(Boolean(tournamentDirectoryDate)),
    filterApplied = q || tournamentDirectoryStatus !== "all" || advancedCount;
  return (
    '<section class="panel tournament-discovery competition-section"><div class="competition-section-heading"><div><span class="section-kicker">EXPLORE THE CIRCUIT</span><h2>Find Tournaments</h2></div><span class="competition-count">' +
    filtered.length +
    ' found</span></div><div class="directory-workspace"><div class="directory-main-controls"><label class="directory-search-label"><span>Search tournaments</span><input class="field" id="directorySearch" type="search" placeholder="Search event, city or venue" value="' +
    safe(tournamentDirectoryQuery) +
    '"></label><label class="directory-sort-label"><span>Sort by</span><select class="field" id="directorySort">' +
    [
      ["featured", "Featured"],
      ["date", "Date"],
      ["name", "Name"],
      ["city", "City"],
    ]
      .map(
        ([v, l]) =>
          '<option value="' +
          v +
          '" ' +
          (tournamentDirectorySort === v ? "selected" : "") +
          ">" +
          l +
          "</option>"
      )
      .join("") +
    '</select></label><button class="directory-advanced-toggle ' +
    (tournamentDirectoryAdvanced ? "selected" : "") +
    '" data-action="directoryadvanced" aria-expanded="' +
    tournamentDirectoryAdvanced +
    '" aria-controls="directoryAdvanced">' +
    (tournamentDirectoryAdvanced ? "Hide filters" : "More filters") +
    (advancedCount ? " (" + advancedCount + ")" : "") +
    '</button></div><div class="directory-status-filters" role="group" aria-label="Tournament status">' +
    [
      ["all", "All tournaments"],
      ["Active", "Active"],
      ["Upcoming", "Upcoming"],
      ["Completed", "Completed"],
    ]
      .map(
        ([value, label]) =>
          '<button class="' +
          (tournamentDirectoryStatus === value ? "selected" : "") +
          '" data-action="directorystatus:' +
          value +
          '" aria-pressed="' +
          (tournamentDirectoryStatus === value) +
          '">' +
          label +
          "</button>"
      )
      .join("") +
    "</div>" +
    (tournamentDirectoryAdvanced
      ? '<div class="directory-advanced" id="directoryAdvanced"><div class="directory-advanced-grid"><label>From date<input class="field" type="date" id="directoryDate" value="' +
        safe(tournamentDirectoryDate) +
        '"></label><label>City or area<input class="field" id="directoryCity" placeholder="e.g. Raleigh" value="' +
        safe(tournamentDirectoryCity) +
        '"></label><label>Per page<select class="field" id="directoryLimit"><option value="10" ' +
        (tournamentDirectoryLimit === 10 ? "selected" : "") +
        '>10</option><option value="25" ' +
        (tournamentDirectoryLimit === 25 ? "selected" : "") +
        '>25</option></select></label></div><p class="small">Distance filtering will be added when verified event addresses are available.</p></div>'
      : "") +
    '</div><div class="directory-results-heading"><strong>' +
    (filtered.length
      ? "Showing " +
        (pg * tournamentDirectoryLimit + 1) +
        "–" +
        Math.min((pg + 1) * tournamentDirectoryLimit, filtered.length) +
        " of " +
        filtered.length +
        " tournaments"
      : "No tournaments found") +
    "</strong>" +
    (filterApplied
      ? '<button class="directory-clear" data-action="directoryclear">Clear filters</button>'
      : "") +
    '</div><div class="tournament-directory-list tournament-list">' +
    (filtered.length
      ? filtered
          .slice(pg * tournamentDirectoryLimit, (pg + 1) * tournamentDirectoryLimit)
          .map(tournamentRow)
          .join("")
      : '<p class="empty-tournaments">No events match these filters. Try another city or status.</p>') +
    "</div>" +
    (pages > 1
      ? '<div class="pagination">' +
        (pg > 0
          ? '<button class="action" data-action="directorypage:' + (pg - 1) + '">Previous</button>'
          : "") +
        "<span>Page " +
        (pg + 1) +
        " of " +
        pages +
        "</span>" +
        (pg < pages - 1
          ? '<button class="action" data-action="directorypage:' + (pg + 1) + '">Next</button>'
          : "") +
        "</div>"
      : '<div class="pagination pagination-single"><span>Page 1 of 1</span></div>') +
    "</section>"
  );
}

function leaderboardDashboardCard() {
  return renderLeaderboardTeaser(buildLeaderboard(players, state.matches, "singles"));
}
function leaderboardPage() {
  const roster = searchableRoster(players, isPublicView() ? [] : accounts),
    states = leaderboardLocations(roster),
    cities = leaderboardCities(roster, leaderboardState);
  const rows = filterLeaderboard(
    rankLeaderboardMetric(buildLeaderboard(roster, state.matches, leaderboardFormat), {
      metric: leaderboardMetric,
      format: leaderboardFormat,
      matches: state.matches,
      scorecards: state.scorecards,
      statsFor: playerStats,
    }),
    { query: leaderboardQuery, state: leaderboardState, city: leaderboardCity }
  );
  return renderLeaderboardDirectory({
    rows,
    states,
    cities,
    format: leaderboardFormat,
    state: leaderboardState,
    city: leaderboardCity,
    query: leaderboardQuery,
    metric: leaderboardMetric,
    limit: leaderboardLimit,
  });
}
function playerFollows() {
  return isPublicView() ? [] : state.playerFollows[accountId] || [];
}
function playersDashboardPortal() {
  return (
    '<section class="panel players-home-portal competition-section"><div><span class="section-kicker">PLAYER COMMUNITY</span><h2>Players</h2><p>Find competitors, follow their results, and explore ' +
    CSR_LABEL +
    " rankings.</p></div>" +
    btn("Browse Players", "page:players", "primary") +
    "</section>"
  );
}
function playersDashboard() {
  const roster = searchableRoster(players, isPublicView() ? [] : accounts),
    sBoard = buildLeaderboard(roster, state.matches, "singles"),
    dBoard = buildLeaderboard(roster, state.matches, "doubles");
  const singles = new Map(sBoard.map((p) => [String(p.id), p])),
    doubles = new Map(dBoard.map((p) => [String(p.id), p]));
  const rows = roster.map((p) => {
    const stats = playerStats(state.matches, state.scorecards, p.id),
      activeEvents = playerEventSummaries(state, p.id).filter((e) => e.status === "Active").length;
    return {
      ...p,
      stats,
      games: stats.games,
      ppr: stats.ppr,
      activeEvents,
      singles: singles.get(String(p.id)),
      doubles: doubles.get(String(p.id)),
    };
  });
  const html = renderPlayersHome({
    players: rows,
    query: playersHubQuery,
    tab: playersHubTab,
    following: playerFollows(),
    publicView: isPublicView(),
  });
  return playersHubTab === "rankings"
    ? html.replace('<div id="playersRankingsSlot"></div>', leaderboardPage())
    : html;
}
function publicDiscovery() {
  if (spectatorTab === "events")
    return spectatorHome(publicGroups(), {
      tab: "events",
      status: spectatorStatus,
      query: spectatorQuery,
      origin: spectatorOrigin,
      radius: spectatorRadius,
      page: spectatorEventPage,
    });
  const roster = searchableRoster(players, []),
    ratings = new Map(
      buildLeaderboard(roster, state.matches, "singles").map((p) => [String(p.id), p])
    );
  const metricsFor = (p) => {
    const m = playerStats(state.matches, state.scorecards, p.id),
      r = ratings.get(String(p.id));
    return {
      csr: r?.qualified ? r.csr : null,
      ppr: m.ppr,
      winPct: m.games ? (100 * m.wins) / m.games : null,
    };
  };
  return spectatorHome(publicGroups(), {
    tab: spectatorTab,
    playersHtml: renderPublicPlayerSearch({
      players: roster,
      query: playersHubQuery,
      state: publicPlayerState,
      city: publicPlayerCity,
      page: spectatorPlayerPage,
      metricsFor,
    }),
    status: spectatorStatus,
    query: spectatorQuery,
    origin: spectatorOrigin,
    radius: spectatorRadius,
    page: spectatorEventPage,
  });
}
function analyticsEvent(id) {
  const t = event(id);
  if (!t) return null;
  const parent = parentForTournament(state, id);
  return {
    ...t,
    date: t.date || parent?.date,
    city: t.city || parent?.city,
    venue: t.venue || parent?.venue,
    eventTier:
      t.eventTier || parent?.eventTier || (t.fictional === true ? DEMO_HISTORY_TIERS[id] : null),
  };
}
function dashboardFor(id, roster) {
  const allowed = new Set(
    state.events.filter((e) => e.fictional === true && /^(ucl-|demo-)/.test(e.id)).map((e) => e.id)
  );
  dashboardData = playerAnalytics({
    playerId: id,
    players: roster,
    matches: state.matches.filter((m) => allowed.has(m.eventId)),
    scorecards: state.scorecards,
    eventById: analyticsEvent,
    format: "all",
    filters: {},
  });
  return renderAnalytics(dashboardData, {
    cards: dashboardCards,
    opponentQuery: statsOpponentQuery,
    partnerQuery: statsPartnerQuery,
    groupBy: dashboardGroup,
    groupMetric: dashboardGroupMetric,
    groupSort: dashboardGroupSort,
    groupPage: dashboardGroupPage,
    trendMetric: dashboardTrendMetric,
    progressionRange: dashboardProgressionRange,
    hiddenProgressionSeries,
  });
}
function publicPlayerProfile(historyView = false) {
  const roster = searchableRoster(players, isPublicView() ? [] : accounts),
    p = roster.find((x) => String(x.id) === String(playerDetailId));
  if (!p) return renderDeepPlayer({ player: null });
  const publicIds = new Set(
    state.events.filter((e) => e.fictional === true && /^(ucl-|demo-)/.test(e.id)).map((e) => e.id)
  );
  const publishedMatches = state.matches.filter((m) => publicIds.has(m.eventId));
  const singlesBoard = buildLeaderboard(roster, publishedMatches, "singles");
  const doublesBoard = buildLeaderboard(roster, publishedMatches, "doubles");
  const singles = singlesBoard.find((x) => String(x.id) === String(p.id));
  const doubles = doublesBoard.find((x) => String(x.id) === String(p.id));
  const singlesRank = singles?.globalRank || null;
  const stateRank = singles?.qualified
    ? filterLeaderboard(singlesBoard, { state: p.state || "all" }).find(
        (x) => String(x.id) === String(p.id)
      )?.areaRank
    : null;
  const relevant = numberedMatches(
    publishedMatches.filter((m) => m.status === "Final" && participated(m, p.id))
  );
  const metrics = playerStats(relevant, state.scorecards, p.id);
  const historyScorecards = new Map();
  if (historyView && playerHistoryKind === "matches")
    for (const r of state.scorecards) {
      if (!historyScorecards.has(r.matchId)) historyScorecards.set(r.matchId, []);
      historyScorecards.get(r.matchId).push(r);
    }
  const history = relevant
    .sort(
      (a, b) =>
        String(analyticsEvent(b.eventId)?.date || "").localeCompare(
          String(analyticsEvent(a.eventId)?.date || "")
        ) || (b.matchNumber || 0) - (a.matchNumber || 0)
    )
    .map((m) => {
      const e = analyticsEvent(m.eventId) || {},
        isA = includesPlayer(m.a, p.id),
        opponents = isA ? m.b : m.a,
        doubles = Array.isArray(m.a) && Array.isArray(m.b),
        board = doubles ? doublesBoard : singlesBoard,
        opponentIds = Array.isArray(opponents) ? opponents : [opponents],
        oppRatings = opponentIds.map((id) => board.find((r) => String(r.id) === String(id))),
        rounds =
          historyView && playerHistoryKind === "matches"
            ? playerStats([m], historyScorecards.get(m.id) || [], p.id)
            : null;
      return {
        id: m.id,
        name: e.name || "Tournament",
        eventName: parentForTournament(state, m.eventId)?.name || "",
        date: e.date || "",
        city: e.city || "",
        venue: e.venue || "",
        format: doubles ? "doubles" : "singles",
        result: (isA ? m.scoreA > m.scoreB : m.scoreB > m.scoreA) ? "win" : "loss",
        opponents: person(opponents),
        players: person(m.a) + " vs " + person(m.b),
        myTeam: person(isA ? m.a : m.b),
        myTeamNames: (Array.isArray(isA ? m.a : m.b) ? (isA ? m.a : m.b) : [isA ? m.a : m.b]).map(
          person
        ),
        opponentNames: opponentIds.map(person),
        myScore: isA ? m.scoreA : m.scoreB,
        opponentScore: isA ? m.scoreB : m.scoreA,
        score: (isA ? m.scoreA : m.scoreB) + "–" + (isA ? m.scoreB : m.scoreA),
        opponentIds: opponentIds.map(String),
        partnerIds: (Array.isArray(isA ? m.a : m.b) ? (isA ? m.a : m.b) : [])
          .map(String)
          .filter((id) => id !== String(p.id)),
        tier: String(e.eventTier || e.event_tier || e.tier || "unknown").toLowerCase(),
        opponentRatings: oppRatings.map((r) => (r?.qualified ? r.csr : null)),
        ppr: rounds?.ppr ?? null,
        rounds: rounds?.rounds ?? 0,
      };
    });
  const summaries = playerEventSummaries(state, p.id)
    .filter((g) => g.tournaments.some((t) => publicIds.has(t.id)))
    .sort((a, b) => String(b.parent.date || "").localeCompare(String(a.parent.date || "")));
  if (historyView) {
    const analyticsHtml = playerHistoryKind === "stats" ? dashboardFor(p.id, roster) : "";
    return renderPlayerHistory({
      player: p,
      kind: playerHistoryKind,
      events: summaries,
      history,
      metrics,
      query: playerHistoryQuery,
      page: playerHistoryPage,
      filters: playerHistoryFilters,
      analyticsHtml,
      backToStats:
        statsReturnStack.at(-1)?.kind === "matches" &&
        String(statsReturnStack.at(-1)?.playerDetailId) === String(p.id),
      person,
    });
  }
  return renderDeepPlayer({
    player: p,
    followed: playerFollows().some((x) => String(x) === String(p.id)),
    singles,
    doubles,
    metrics,
    singlesRank,
    stateRank,
    events: summaries,
    history: history.slice(0, 3),
    publicView: isPublicView(),
    favorited: hasFavorite("player", p.id),
    backToStats: statsReturnStack.at(-1)?.kind === "profile",
  });
}
function publicGroups() {
  return (state.eventGroups || [])
    .map((g) => {
      const children = childTournaments(state, g.id);
      return {
        ...g,
        count: children.length,
        status: eventStatus(children),
        tournamentNames: children.map((t) => t.name),
      };
    })
    .filter((g) => g.count && g.fictional === true && !String(g.id).startsWith("local-"));
}
function publicTournamentPage() {
  const e = event(eventId);
  const title =
    e && tournamentTab !== "bracket"
      ? '<div class="tournament-favorite-heading"><h1 class="public-tournament-title">' +
        safe(e.name) +
        "</h1>" +
        favoriteButton("tournament", e.id, e.name, hasFavorite("tournament", e.id)) +
        "</div>"
      : "";
  const tabs =
    e?.status === "Upcoming"
      ? [["bracket", "Roster"]]
      : [
          ["bracket", "Bracket"],
          ["scores", "Scores"],
          ["stats", "Stats"],
          ["standings", "Standings"],
        ];
  return (
    title +
    '<div class="public-tournament-tabs" role="group" aria-label="Tournament Sections">' +
    tabs
      .map(
        ([id, label]) =>
          '<button type="button" data-action="tournamenttab:' +
          id +
          '" aria-pressed="' +
          (tournamentTab === id) +
          '">' +
          label +
          "</button>"
      )
      .join("") +
    "</div>" +
    eventPage()
  );
}
function eventDirectory() {
  const groups = (state.eventGroups || [])
    .map((g) => {
      const children = childTournaments(state, g.id);
      return { ...g, count: children.length, status: eventStatus(children) };
    })
    .filter((g) => g.count);
  return renderEventDirectory(groups);
}
function eventGroupPage() {
  const group = state.eventGroups.find((g) => g.id === eventGroupId);
  if (!group)
    return (
      '<section class="panel"><h2>Event unavailable</h2>' +
      btn("All Events", "page:events", "primary") +
      "</section>"
    );
  const children = childTournaments(state, group.id);
  const top =
    (isPublicView()
      ? '<button type="button" class="public-link text public-back" data-action="page:events">← Back to Tournaments</button>'
      : "") +
    renderEventOverview({
      event: group,
      brackets: children,
      view: eventGroupTab,
      isSaved: hasFavorite,
    });
  if (eventGroupTab !== "scores") return top;
  const sections = children.map((t) => ({
    tournament: t,
    matches: numberedMatches(state.matches.filter((m) => m.eventId === t.id)),
  }));
  const scoreOf = (m) => {
    const rounds = state.scorecards.filter((r) => r.matchId === m.id);
    const value =
      rounds.length && m.a != null && m.b != null
        ? scorecard(rounds, m.a, m.b, { maxRounds: Number(event(m.eventId)?.roundLimit || 0) })
        : null;
    return {
      a: value ? value.scoreA : m.status === "Scheduled" ? "—" : m.scoreA,
      b: value ? value.scoreB : m.status === "Scheduled" ? "—" : m.scoreB,
    };
  };
  return (
    top + renderEventScores({ event: group, sections, person, scoreOf, search: eventScoresSearch })
  );
}

function tournamentsPage() {
  return (
    '<div class="eyebrow">Competition</div><h1>Tournaments</h1>' +
    eventDirectory() +
    myTournamentRows() +
    tournamentDirectory()
  );
}
function home() {
  const r = current(),
    season = playerStats(state.matches, state.scorecards, playerId),
    live = numberedMatches(
      state.matches.filter(
        (m) =>
          ["In Progress", "Scheduled"].includes(m.status) &&
          m.a != null &&
          m.b != null &&
          participated(m, playerId) &&
          ["Active", "Live"].includes(event(m.eventId)?.status)
      )
    )
      .sort((a, b) => (a.status === "In Progress" ? 0 : 1) - (b.status === "In Progress" ? 0 : 1))
      .slice(0, 3),
    liveNow = live.filter((m) => m.status === "In Progress").length;
  const liveCard = (m) => {
    const e = event(m.eventId),
      rows = state.scorecards.filter((x) => x.matchId === m.id),
      sc = rows.length
        ? scorecard(rows, m.a, m.b, { maxRounds: Number(event(m.eventId)?.roundLimit || 0) })
        : null,
      isLive = m.status === "In Progress",
      a = isLive ? (sc ? sc.scoreA : (m.scoreA ?? 0)) : "—",
      b = isLive ? (sc ? sc.scoreB : (m.scoreB ?? 0)) : "—";
    return (
      '<button class="dashboard-live-match ' +
      (isLive ? "is-live" : "is-next") +
      '" data-action="match:' +
      safe(m.id) +
      '"><div class="dashboard-live-meta"><strong>' +
      safe(e?.name || "Tournament") +
      "</strong><span>Match " +
      m.matchNumber +
      " · Round " +
      m.round +
      " · " +
      (m.court ? "Board " + m.court : "Board pending") +
      '</span></div><div class="dashboard-live-score"><div class="dashboard-live-team"><strong>' +
      safe(person(m.a)) +
      "</strong><b>" +
      a +
      '</b></div><span class="dashboard-live-versus">VS</span><div class="dashboard-live-team"><strong>' +
      safe(person(m.b)) +
      "</strong><b>" +
      b +
      '</b></div></div><span class="dashboard-live-status ' +
      (isLive ? "live" : "next") +
      '">' +
      (isLive ? '<span class="status-dot" aria-hidden="true"></span> LIVE NOW' : "Up Next") +
      "</span></button>"
    );
  };
  return (
    '<div class="welcome"><div><div class="eyebrow">MY PLAYER DASHBOARD</div><h1>Welcome Back, Jordan</h1></div></div><div class="stats3"><button class="statfeature" data-action="page:stats"><span class="statlabel">PPR</span><strong>' +
    (ppr() ?? "—") +
    '</strong></button><button class="statfeature" data-action="page:stats"><span class="statlabel">' +
    CSR_LABEL +
    "</span><strong>" +
    (qualified() ? r.rating : "—") +
    '</strong></button><button class="statfeature" data-action="page:stats"><span class="statlabel">WIN %</span><strong>' +
    (season.games ? Math.round((season.wins / season.games) * 100) + "%" : "—") +
    "</strong></button></div>" +
    (live.length
      ? '<section class="panel dashboard-active-games"><div class="dashboard-active-header"><div><span class="section-kicker">MATCH CENTER</span><h2>Active Games</h2></div><span class="dashboard-active-indicator"><span class="status-dot" aria-hidden="true"></span> ' +
        liveNow +
        " live" +
        (live.length - liveNow ? " · " + (live.length - liveNow) + " next" : "") +
        '</span></div><div class="dashboard-live-list">' +
        live.map(liveCard).join("") +
        "</div></section>"
      : "") +
    myTournamentRows() +
    playersDashboardPortal() +
    '<section class="panel dashboard-practice"><h2>Practice</h2>' +
    btn("Practice Dashboard", "page:practice", "primary") +
    "</section>"
  );
}
function tournamentStats(e) {
  const games = state.matches.filter(
      (m) => m.eventId === e.id && ["Final", "In Progress"].includes(m.status)
    ),
    ids = new Set(games.map((m) => m.id));
  const rows = state.scorecards.filter((r) => ids.has(r.matchId));
  const summary = e.ids.map((id) => {
    const played = games.filter((m) => sameTeam(m.a, id) || sameTeam(m.b, id));
    let rounds = 0,
      points = 0,
      opponentPoints = 0,
      fours = 0;
    for (const r of rows) {
      if (!sameTeam(r.a, id) && !sameTeam(r.b, id)) continue;
      const a = sameTeam(r.a, id),
        holes = a ? r.aIn : r.bIn,
        on = a ? r.aOn : r.bOn,
        oppH = a ? r.bIn : r.aIn,
        oppOn = a ? r.bOn : r.aOn;
      rounds++;
      points += holes * 3 + on;
      opponentPoints += oppH * 3 + oppOn;
      fours += Number(holes === 4);
    }
    return { id, rounds, points, opponentPoints, fours };
  });
  const metric = (x, k) =>
    k === "player"
      ? person(x.id).toLowerCase()
      : k === "ppr"
        ? x.rounds
          ? x.points / x.rounds
          : -1
        : k === "rounds"
          ? x.rounds
          : k === "opp"
            ? x.rounds
              ? x.opponentPoints / x.rounds
              : -1
            : k === "dpr"
              ? x.rounds
                ? (x.points - x.opponentPoints) / x.rounds
                : -999
              : k === "fours"
                ? x.rounds
                  ? (100 * x.fours) / x.rounds
                  : -1
                : k === "total"
                  ? x.fours
                  : x.points;
  summary.sort((a, b) => {
    const aa = metric(a, tournamentSort),
      bb = metric(b, tournamentSort),
      v = typeof aa === "string" ? aa.localeCompare(bb) : aa - bb;
    return (tournamentSortDir === "asc" ? 1 : -1) * v;
  });
  const n = (x) => Number(x).toFixed(2);
  return (
    '<section class="tournamentstatspage"><div class="statstools"><input id="statsSearch" class="field" type="search" placeholder="Search players" value="' +
    safe(statsSearch) +
    '"></div><div class="roundtable"><table class="leaderboardtable"><thead><tr>' +
    [
      ["player", "Player"],
      ["ppr", "PPR"],
      ["rounds", "Rounds"],
      ["opp", OPPR_LABEL],
      ["dpr", "DPR"],
      ["fours", "4-Bagger %"],
      ["total", "Total 4-Baggers"],
      ["points", "Points"],
    ]
      .map(
        ([k, label]) =>
          '<th><button class="sorthead" data-action="sort:' +
          k +
          '" aria-sort="' +
          (tournamentSort === k
            ? tournamentSortDir === "asc"
              ? "ascending"
              : "descending"
            : "none") +
          '">' +
          label +
          ' <span aria-hidden="true">' +
          (tournamentSort === k ? (tournamentSortDir === "asc" ? "↑" : "↓") : "") +
          "</span></button></th>"
      )
      .join("") +
    "</tr></thead><tbody>" +
    summary
      .filter((x) => person(x.id).toLowerCase().includes(statsSearch.toLowerCase()))
      .map(
        (x) =>
          '<tr><td class="playercell">' +
          safe(person(x.id)) +
          "</td><td>" +
          (x.rounds ? n(x.points / x.rounds) : "—") +
          "</td><td>" +
          x.rounds +
          "</td><td>" +
          (x.rounds ? n(x.opponentPoints / x.rounds) : "—") +
          "</td><td>" +
          (x.rounds ? n((x.points - x.opponentPoints) / x.rounds) : "—") +
          "</td><td>" +
          (x.rounds ? n((100 * x.fours) / x.rounds) + "%" : "—") +
          "</td><td>" +
          x.fours +
          "</td><td>" +
          x.points +
          "</td></tr>"
      )
      .join("") +
    "</tbody></table></div></section>"
  );
}
function tournamentScoreZone(e) {
  const all = numberedMatches(state.matches.filter((m) => m.eventId === e.id)),
    priority = (m) => {
      const rounds = state.scorecards.filter((r) => r.matchId === m.id).length;
      return (m.status === "Scheduled" || m.status === "In Progress") && rounds > 0
        ? 0
        : m.status === "Scheduled" && m.a && m.b
          ? 1
          : m.status === "Final"
            ? 2
            : 3;
    };
  const ordered = [...all].sort(
    (a, b) => priority(a) - priority(b) || a.matchNumber - b.matchNumber
  );
  const live = ordered.filter((m) => priority(m) === 0 || m.status === "In Progress"),
    ready = ordered.filter((m) => priority(m) === 1),
    done = ordered.filter((m) => priority(m) === 2);
  const cards = (items) =>
    items.length
      ? '<div class="scorezonegrid">' +
        items
          .filter((m) =>
            (person(m.a) + " " + person(m.b) + " " + (m.court || ""))
              .toLowerCase()
              .includes(scoreSearch.toLowerCase())
          )
          .map((m) => {
            const rows = state.scorecards.filter((r) => r.matchId === m.id),
              sc =
                rows.length && m.a && m.b
                  ? scorecard(rows, m.a, m.b, {
                      maxRounds: Number(event(m.eventId)?.roundLimit || 0),
                    })
                  : null;
            return (
              '<button class="scorezonecard" data-action="match:' +
              safe(m.id) +
              '"><span class="scorezonehead">Match ' +
              m.matchNumber +
              " · " +
              (m.court ? "Board " + m.court : "Board pending") +
              "</span><div><span><b>" +
              safe(person(m.a)) +
              "</b></span><strong>" +
              (sc ? sc.scoreA : m.status === "Final" ? m.scoreA : "—") +
              "</strong></div><div><span><b>" +
              safe(person(m.b)) +
              "</b></span><strong>" +
              (sc ? sc.scoreB : m.status === "Final" ? m.scoreB : "—") +
              '</strong></div><span class="scorezonefoot">' +
              (sc && !sc.finished ? "In Progress" : m.status === "Final" ? "Final" : "Upcoming") +
              "</span></button>"
            );
          })
          .join("") +
        "</div>"
      : '<p class="muted">No matches in this section.</p>';
  return (
    '<div class="scorezone"><div class="scorezonetools"><div class="scorefilters">' +
    [
      ["active", "Active"],
      ["next", "Up Next"],
      ["completed", "Final Scores"],
    ]
      .map(([id, label]) =>
        btn(label, "scorefilter:" + id, scoreFilter === id ? "primary" : "ghost")
      )
      .join("") +
    '</div><input id="scoreSearch" class="field" type="search" placeholder="Search players or boards" value="' +
    safe(scoreSearch) +
    '"></div>' +
    (scoreFilter === "active" ? cards(live) : scoreFilter === "next" ? cards(ready) : cards(done)) +
    "</div>"
  );
}

function eventPage() {
  const e = event(eventId);
  if (!e) return "<p>Event not found.</p>";
  const parent = parentForTournament(state, e.id);
  const all = numberedMatches(state.matches.filter((m) => m.eventId === e.id && !m.rounder)),
    layout = all.length
      ? bracketLayout(all)
      : {
          positions: new Map(),
          lines: [],
          width: 0,
          height: 0,
          cardW: 210,
          losersTop: 60,
          finalX: 0,
        };
  const nodes = all
    .map((m) => {
      const p = layout.positions.get(m.id);
      return (
        '<div class="mapnode ' +
        (m.side === "F" ? "finalnode" : m.side === "L" ? "losernode" : "winnernode") +
        '" style="left:' +
        p.x +
        "px;top:" +
        p.y +
        "px;width:" +
        layout.cardW +
        'px">' +
        match(m) +
        "</div>"
      );
    })
    .join("");
  const edges = (layout?.lines || [])
    .map(
      (l) =>
        '<polyline class="bracketedge ' +
        (l.outcome === "loser" ? "loseredge" : "") +
        '" points="' +
        l.points +
        '"/>'
    )
    .join("");
  const map =
    '<div class="bracketcanvas" id="bracketViewport"><div class="spatialmap" style="width:' +
    layout.width +
    "px;height:" +
    layout.height +
    "px;transform:scale(" +
    bracketZoom +
    ');transform-origin:top left"><div class="mapheading" style="top:10px;left:24px">Winners Bracket</div><div class="mapheading" style="top:' +
    (layout.losersTop - 60) +
    'px;left:24px">Losers Bracket</div><div class="mapheading" style="top:10px;left:' +
    layout.finalX +
    'px">Championship</div><svg class="bracketlines" width="' +
    layout.width +
    '" height="' +
    layout.height +
    '" viewBox="0 0 ' +
    layout.width +
    " " +
    layout.height +
    '" aria-hidden="true">' +
    edges +
    "</svg>" +
    nodes +
    "</div></div>";
  const content =
    e.status === "Upcoming"
      ? '<section class="panel"><h2>Event Details</h2><p><strong>' +
        safe(e.name) +
        "</strong></p><p>" +
        safe(e.venue) +
        " · " +
        safe(e.city) +
        "</p><p>" +
        safe(e.date || "Date to be announced") +
        "</p><p>" +
        safe(e.format) +
        " · Registration open</p>" +
        (isPublicView()
          ? ""
          : isRegistered(e)
            ? '<p class="notice">You are registered for this tournament.</p>' +
              btn("Withdraw Registration", "unregister:" + e.id, "ghost")
            : btn("Register for Tournament", "register:" + e.id, "primary")) +
        '</section><section class="panel"><h2>Registered Players</h2><p>Bracket will be created when the tournament becomes active.</p>' +
        registered(e)
          .map((id) => '<div class="listitem">' + safe(person(id)) + "</div>")
          .join("") +
        "</section>"
      : e.stage === "rounders" && tournamentTab === "bracket"
        ? '<section class="panel tournament-rounders"><h2>Swap Rounders</h2><p>Random teammates and matchups are recorded each round. Generate a seeded bracket from PPR standings when all rounders finish.</p>' +
          state.matches
            .filter((m) => m.eventId === e.id && m.rounder)
            .map(match)
            .join("") +
          "</section>"
        : tournamentTab === "bracket"
          ? '<section class="tournamentbracket"><div class="brackettools"><div class="playerlookup"><input class="field" id="bracketPlayerSearch" type="search" placeholder="Find a player" value="' +
            safe(followedPlayer ? person(followedPlayer) : bracketSearch) +
            '"><button class="searchclear" data-action="clear" aria-label="Clear selected player">×</button><div id="playerSuggestions" class="playersuggestions"></div></div><div class="zoomtools"><input id="bracketZoomSlider" type="range" min="30" max="150" step="5" value="' +
            Math.round(bracketZoom * 100) +
            '" aria-label="Bracket zoom"><span>' +
            Math.round(bracketZoom * 100) +
            '%</span><button data-action="zoom:reset">Reset</button></div>' +
            "</div>" +
            map +
            "</section>"
          : tournamentTab === "scores"
            ? tournamentScoreZone(e)
            : tournamentTab === "stats"
              ? tournamentStats(e)
              : tournamentStandings(e);
  const parentBar = parent
    ? '<div class="child-event-nav">' +
      btn("← " + safe(parent.name), "eventgroup:" + parent.id, "ghost") +
      btn("All Event Scores", "eventgroupscores:" + parent.id, "primary") +
      "</div>"
    : "";
  return (
    '<div class="tournamentpage tournament-child-page">' +
    parentBar +
    (tournamentTab === "bracket"
      ? '<header class="tournamentheading"><div class="tournament-favorite-heading"><h1>' +
        safe(e.name) +
        "</h1>" +
        favoriteButton("tournament", e.id, e.name, hasFavorite("tournament", e.id)) +
        '</div><div class="tournamentdetail"><span>' +
        safe(e.venue) +
        "</span><span>" +
        safe(e.city) +
        "</span></div></header>"
      : "") +
    content +
    "</div>"
  );
}
function tournamentStandings(e) {
  const matches = state.matches.filter((m) => m.eventId === e.id && m.status === "Final");
  const losses = new Map(e.ids.map((id) => [teamKey(id), 0]));
  const exits = [];
  for (const m of matches) {
    const id = m.scoreA > m.scoreB ? m.b : m.a;
    const key = teamKey(id);
    if (!losses.has(key)) continue;
    const n = losses.get(key) + 1;
    losses.set(key, n);
    if (n === 2) exits.push(id);
  }
  const remaining = e.ids.length - exits.length;
  return (
    '<section class="tournamentstandings"><h2>Standings</h2><p>Placements update as competitors are eliminated.</p><div class="roundtable"><table><thead><tr><th>Place</th><th>Player</th></tr></thead><tbody>' +
    exits
      .reverse()
      .map(
        (id, i) => "<tr><td>" + (remaining + i + 1) + "</td><td>" + safe(person(id)) + "</td></tr>"
      )
      .join("") +
    "</tbody></table></div></section>"
  );
}

function stats() {
  const p = players.find((p) => p.id === playerId);
  return (
    '<div class="spectator-shell player-history my-analytics"><div class="history-heading"><h1>My Statistics</h1><p>' +
    safe(p?.name || "Player") +
    "</p></div>" +
    dashboardFor(playerId, players) +
    "</div>"
  );
}
function bagOptions(points) {
  return Array.from({ length: 5 }, (_, holes) => ({ holes, on: points - 3 * holes })).filter(
    (x) => x.on >= 0 && x.on + x.holes <= 4
  );
}
function persistPractice() {
  localStorage.setItem("ucl-practice-v1", JSON.stringify(practiceHistory));
}
function syncPractice() {
  if (!practice) return;
  const i = practiceHistory.findIndex((p) => p.id === practice.id);
  if (i >= 0) practiceHistory[i] = structuredClone(practice);
  else practiceHistory.unshift(structuredClone(practice));
  persistPractice();
}
function practiceTotals() {
  const rows = practice?.rounds || [];
  let a = 0,
    b = 0;
  for (const r of rows) {
    const diff = r.a - r.b;
    a += Math.max(0, diff);
    b += Math.max(0, -diff);
  }
  return { a, b };
}
function practiceMetric(rows, k) {
  const sum = (f) => rows.reduce((n, r) => n + Number(f(r) || 0), 0),
    count = rows.length,
    holes = sum((r) => r[k + "In"]),
    on = sum((r) => r[k + "On"]),
    points = sum((r) => r[k]),
    opp = k === "a" ? "b" : "a";
  return {
    count,
    points,
    holes,
    on,
    off: count * 4 - holes - on,
    ppr: count ? (points / count).toFixed(2) : "—",
    oppPpr: count ? (sum((r) => r[opp]) / count).toFixed(2) : "—",
    dpr: count ? ((points - sum((r) => r[opp])) / count).toFixed(2) : "—",
    fours: rows.filter((r) => r[k + "In"] === 4).length,
    four: count
      ? ((100 * rows.filter((r) => r[k + "In"] === 4).length) / count).toFixed(1) + "%"
      : "—",
    inPct: count ? ((100 * holes) / (count * 4)).toFixed(1) + "%" : "—",
    onPct: count ? ((100 * on) / (count * 4)).toFixed(1) + "%" : "—",
    offPct: count ? ((100 * (count * 4 - holes - on)) / (count * 4)).toFixed(1) + "%" : "—",
  };
}
function practicePlayerCard(name, rows, k) {
  const m = practiceMetric(rows, k);
  return (
    '<article class="practice-player-stats"><h3>' +
    safe(name) +
    '</h3><div class="practice-metrics">' +
    [
      ["PPR", m.ppr],
      [OPPR_LABEL, m.oppPpr],
      ["Total Points", m.points],
      ["DPR", m.dpr],
      ["Bags In", m.holes],
      ["Bags In %", m.inPct],
      ["Bags On", m.on],
      ["Bags On %", m.onPct],
      ["Bags Off", m.off],
      ["Bags Off %", m.offPct],
      ["Four Baggers", m.fours],
      ["Four Bagger %", m.four],
    ]
      .map(([label, v]) => "<div><span>" + label + "</span><strong>" + v + "</strong></div>")
      .join("") +
    "</div></article>"
  );
}
function practiceSessionDetail(p) {
  if (!p) return "<p>Session not found</p>";
  return (
    '<div class="practice-dashboard"><button class="action" data-action="page:practice">Back to Practice</button><h1>Session Statistics</h1><div class="practice-session-summary"><strong>' +
    safe(p.a) +
    (p.mode === "solo" ? "" : " vs " + safe(p.b)) +
    "</strong><span>" +
    new Date(p.created).toLocaleDateString() +
    " · " +
    p.rounds.length +
    ' rounds</span></div><div class="practice-player-grid">' +
    practicePlayerCard(p.a, p.rounds, "a") +
    (p.mode === "solo" ? "" : practicePlayerCard(p.b, p.rounds, "b")) +
    '</div><section class="panel"><h2 class="center-title">Round by Round</h2><div class="round-detail-list">' +
    p.rounds
      .map(
        (r, i) =>
          '<div class="round-detail-row ' +
          (r.editedAt ? "was-edited" : "") +
          '"><strong>Round ' +
          (i + 1) +
          '</strong><span class="round-detail-score">' +
          r.a +
          (p.mode === "solo" ? "" : " – " + r.b) +
          (r.editedAt
            ? '<sup class="round-edited" title="Score edited" aria-label="Score edited">*</sup>'
            : "") +
          "</span></div>"
      )
      .join("") +
    "</div></section></div>"
  );
}
function practiceDashboard() {
  const sessions = practiceHistory.filter((p) => (practiceFilter === "active") === !p.completed),
    completed = practiceHistory.filter((p) => p.completed),
    rounds = completed.flatMap((p) => p.rounds),
    m = practiceMetric(rounds, "a");
  return (
    '<div class="practice-dashboard"><h1>Practice</h1><section class="panel"><div class="sectionhead"><h2>Sessions</h2><button class="action primary" data-action="practicenew">New Session</button></div><div class="mytoggle"><button class="' +
    (practiceFilter === "active" ? "selected" : "") +
    '" data-action="practicefilter:active">Active</button><button class="' +
    (practiceFilter === "completed" ? "selected" : "") +
    '" data-action="practicefilter:completed">Completed</button></div>' +
    (sessions.length
      ? sessions
          .slice(0, 3)
          .map(
            (p) =>
              '<button class="practice-session" data-action="practiceopen:' +
              p.id +
              '"><strong>' +
              safe(p.a) +
              (p.mode === "solo" ? "" : " vs " + safe(p.b)) +
              '</strong><span class="session-round-count">' +
              safe(p.mode === "solo" ? "Solo" : p.mode === "doubles" ? "Doubles" : "Singles") +
              " · " +
              p.rounds.length +
              ' rounds</span><span class="session-date">' +
              new Date(p.created).toLocaleDateString() +
              "</span></button>"
          )
          .join("")
      : '<p class="muted">No ' + practiceFilter + " sessions yet.</p>") +
    (sessions.length >= 3
      ? '<button class="action" data-action="page:practicesessions">View More Sessions</button>'
      : "") +
    '</section><section class="panel"><div class="sectionhead"><h2>Practice Statistics</h2><button class="action" data-action="page:practicestats">Detailed Stats</button></div><div class="advancedgrid practice-snapshot"><div class="advancedstat"><span>Completed Sessions</span><strong>' +
    completed.length +
    '</strong></div><div class="advancedstat"><span>Rounds</span><strong>' +
    m.count +
    '</strong></div><div class="advancedstat"><span>PPR</span><strong>' +
    m.ppr +
    "</strong></div></div></section></div>"
  );
}
function practiceSessions() {
  const all = practiceHistory.filter((p) => (practiceFilter === "active") === !p.completed),
    pages = Math.max(1, Math.ceil(all.length / 10)),
    pg = Math.min(practicePage, pages - 1);
  return (
    '<div class="practice-dashboard"><button class="action" data-action="page:practice">Back to Practice</button><h1>' +
    (practiceFilter === "active" ? "Active" : "Completed") +
    " Sessions</h1>" +
    all
      .slice(pg * 10, pg * 10 + 10)
      .map(
        (p) =>
          '<button class="practice-session" data-action="practiceopen:' +
          p.id +
          '"><strong>' +
          safe(p.a) +
          (p.mode === "solo" ? "" : " vs " + safe(p.b)) +
          "</strong><span>" +
          p.rounds.length +
          " rounds</span><span>" +
          new Date(p.created).toLocaleDateString() +
          "</span></button>"
      )
      .join("") +
    '<div class="pagination"><button class="action" data-action="practicepage:' +
    (pg - 1) +
    '" ' +
    (pg === 0 ? "disabled" : "") +
    ">Previous</button><span>Page " +
    (pg + 1) +
    " of " +
    pages +
    '</span><button class="action" data-action="practicepage:' +
    (pg + 1) +
    '" ' +
    (pg === pages - 1 ? "disabled" : "") +
    ">Next</button></div></div>"
  );
}
function practiceStats() {
  const all = practiceHistory.filter(
      (p) => p.completed && (practiceStatsFormat === "all" || p.mode === practiceStatsFormat)
    ),
    rounds = all.flatMap((p) => p.rounds);
  return (
    '<div class="practice-dashboard"><button class="action" data-action="page:practice">Back to Practice</button><h1>Practice Statistics</h1><label class="practice-filter">Format <select id="practiceStatsFormat" class="field">' +
    [
      ["all", "All Formats"],
      ["versus", "Singles"],
      ["doubles", "Doubles"],
      ["solo", "Solo"],
    ]
      .map(
        ([v, t]) =>
          '<option value="' +
          v +
          '" ' +
          (practiceStatsFormat === v ? "selected" : "") +
          ">" +
          t +
          "</option>"
      )
      .join("") +
    '</select></label><div class="practice-session-summary">' +
    all.length +
    " completed sessions · " +
    rounds.length +
    ' rounds</div><div class="practice-player-grid">' +
    practicePlayerCard("Your Practice", rounds, "a") +
    "</div></div>"
  );
}
function gameMode() {
  const rows = practice?.rounds || [],
    total = practiceTotals(),
    entry = practiceEntry || {},
    solo = practice?.mode === "solo";
  if (!practice)
    return (
      '<div class="game-setup"><h1>New Practice Session</h1><form class="panel" id="practiceForm"><h2>Session Setup</h2><fieldset class="firstbag"><legend>Format</legend><label><input type="radio" name="mode" value="versus" checked> Singles</label><label><input type="radio" name="mode" value="doubles"> Doubles</label><label><input type="radio" name="mode" value="solo"> Solo</label></fieldset><div id="practiceNames">' +
      [0, 1, 2, 3]
        .map(
          (n) =>
            '<label class="practice-name" data-player-index="' +
            n +
            '">Player ' +
            (n + 1) +
            '<input class="field player-search" name="playerSearch' +
            n +
            '" list="practice-player-list" placeholder="Search registered players" value="' +
            (n === 0 ? "Jordan Matthews" : "") +
            '"><span class="guest-choice"><input type="checkbox" name="guest' +
            n +
            '"> Guest write-in</span><input class="field guest-name" name="guestname' +
            n +
            '" placeholder="Guest name" hidden></label>'
        )
        .join("") +
      '</div><datalist id="practice-player-list">' +
      players.map((p) => '<option value="' + safe(p.name) + '"></option>').join("") +
      '</datalist><button class="action primary" type="submit">Start Practice</button></form></div>'
    );
  const names = { a: practice.a, b: practice.b },
    view = Number.isInteger(entry.view) ? entry.view : rows.length + 1,
    shown = rows[view - 1],
    gameFinished = !solo && (total.a >= 21 || total.b >= 21);
  return (
    '<div class="scoreboard-shell"><header class="scoreboard-top"><strong>Practice · ' +
    (solo ? "Solo" : practice.mode === "doubles" ? "Doubles" : "Singles") +
    '</strong><button data-action="practicemenu" class="scoreboard-menu-button" aria-label="Scoreboard options">•••</button></header>' +
    (entry.menu
      ? '<div class="scoreboard-menu"><button data-action="practicehome">Practice Dashboard</button><button data-action="practiceend">End Session</button><button data-action="practicemenu">Close Menu</button></div>'
      : "") +
    '<div class="scoreboard-players">' +
    (solo ? ["a"] : ["a", "b"])
      .map(
        (k) =>
          '<button class="scoreboard-player ' +
          (practice.first === k && !solo ? "has-first" : "") +
          '" data-action="practicepick:both"><span class="scoreboard-player-name">' +
          safe(names[k]) +
          '</span><strong class="scoreboard-total">' +
          (solo ? rows.reduce((n, r) => n + r.a, 0) : total[k]) +
          '</strong><span class="scoreboard-foot">' +
          (practice.first === k && !solo ? "FIRST BAG" : "TAP TO ENTER ROUND") +
          "</span></button>"
      )
      .join("") +
    '</div><div class="scoreboard-status">Round ' +
    view +
    (shown ? " · " + shown.a + (solo ? "" : " – " + shown.b) : "") +
    '</div><div class="scoreboard-rounds">' +
    rows
      .map(
        (r, i) =>
          '<button class="round-history ' +
          (view === i + 1 ? "selected" : r.editedAt ? "was-edited" : "") +
          '" data-action="practiceround:' +
          (i + 1) +
          '"><small>R' +
          (i + 1) +
          "</small><strong>" +
          r.a +
          (solo ? "" : " – " + r.b) +
          "</strong>" +
          (r.editedAt
            ? '<sup class="round-edited" title="Score edited" aria-label="Score edited">*</sup>'
            : "") +
          "</button>"
      )
      .join("") +
    '<button class="round-history ' +
    (view === rows.length + 1 ? "selected" : "") +
    '" data-action="practiceround:' +
    (rows.length + 1) +
    '">R' +
    (rows.length + 1) +
    "</button></div>" +
    (gameFinished && !practice.completed
      ? '<button class="scoreboard-save finalize-game" data-action="practicefinish">Submit Game</button>'
      : "") +
    (practiceDialog === "end"
      ? '<div class="scoreboard-overlay"><div class="scoreboard-dialog" role="dialog" aria-modal="true" aria-label="Save session"><h2>Would you like to save this session?</h2><p>You can save it or discard it.</p><div class="session-dialog-actions"><button class="action primary" data-action="practiceendchoice:save">Yes, Save</button><button class="action" data-action="practiceendchoice:discard">No, Discard</button><button class="action ghost" data-action="practiceendchoice:cancel">Keep Playing</button></div></div></div>'
      : "") +
    (entry.chooseFirst
      ? '<div class="scoreboard-overlay"><div class="scoreboard-dialog" role="dialog" aria-modal="true"><h2>Who Has First Bag?</h2><div class="firstbag-choices"><button data-action="practicefirst:a">' +
        safe(practice.a) +
        '</button><button data-action="practicefirst:b">' +
        safe(practice.b) +
        "</button></div></div></div>"
      : "") +
    (entry.side
      ? '<div class="scoreboard-overlay"><div class="scoreboard-dialog" role="dialog" aria-modal="true"><div class="scoreboard-dialog-head"><h2>Round ' +
        view +
        '</h2><button data-action="practicecancel" aria-label="Close">×</button></div>' +
        (practice.mode === "doubles"
          ? '<div class="practice-matchup-selector"><h3>Who is throwing this round?</h3><div class="thrower-select-grid"><label>Team 1<select class="field" id="practiceThrowerA"><option value="">Select player</option>' +
            [0, 1]
              .map(
                (i) =>
                  '<option value="' +
                  i +
                  '" ' +
                  (entry.throwerA === i ? "selected" : "") +
                  ">" +
                  safe(practice.playerNames?.[i] || "Player " + (i + 1)) +
                  "</option>"
              )
              .join("") +
            '</select></label><label>Team 2<select class="field" id="practiceThrowerB"><option value="">Select player</option>' +
            [2, 3]
              .map(
                (i) =>
                  '<option value="' +
                  i +
                  '" ' +
                  (entry.throwerB === i ? "selected" : "") +
                  ">" +
                  safe(practice.playerNames?.[i] || "Player " + (i + 1)) +
                  "</option>"
              )
              .join("") +
            "</select></label></div></div>"
          : "") +
        '<div class="dual-round-entry">' +
        (solo ? ["a"] : ["a", "b"])
          .map(
            (k) =>
              "<div><h3>" +
              safe(names[k]) +
              '</h3><div class="scoreboard-numbers">' +
              VALID_ROUND_SCORES.map(
                (n) =>
                  '<button class="' +
                  (entry[k]?.points === n ? "picked" : "") +
                  '" data-action="practicenumber:' +
                  k +
                  ":" +
                  n +
                  '">' +
                  n +
                  "</button>"
              ).join("") +
              "</div>" +
              (entry.options?.side === k
                ? '<div class="scoreboard-combinations">' +
                  entry.options.values
                    .map(
                      (o, i) =>
                        '<button data-action="practicebags:' +
                        k +
                        ":" +
                        i +
                        '">' +
                        o.holes +
                        " In</button>"
                    )
                    .join("") +
                  "</div>"
                : "") +
              "</div>"
          )
          .join("") +
        '</div><button class="scoreboard-save" data-action="practicecommit" ' +
        (!entry.a ||
        entry.a.holes === null ||
        (!solo && (!entry.b || entry.b.holes === null)) ||
        (practice.mode === "doubles" &&
          (!Number.isInteger(entry.throwerA) || !Number.isInteger(entry.throwerB)))
          ? "disabled"
          : "") +
        ">" +
        (view < rows.length ? "Update Round" : "Submit Round") +
        "</button></div></div>"
      : "") +
    "</div>"
  );
}
function playerMatchHistory(id) {
  return numberedMatches(state.matches)
    .filter((m) => m.status === "Final" && participated(m, id))
    .sort(
      (a, b) =>
        String(event(b.eventId)?.date || "").localeCompare(String(event(a.eventId)?.date || "")) ||
        (b.matchNumber || 0) - (a.matchNumber || 0)
    );
}
function historyRow(m) {
  const win = includesPlayer(m.scoreA > m.scoreB ? m.a : m.b, playerId);
  return (
    '<div class="listitem profile-match-row"><div class="profile-match-info"><strong>' +
    safe(event(m.eventId)?.name || "Event") +
    '</strong><p class="small">' +
    safe(event(m.eventId)?.format || "Singles") +
    " · " +
    safe(person(m.a)) +
    " vs " +
    safe(person(m.b)) +
    " · " +
    m.scoreA +
    "–" +
    m.scoreB +
    '</p></div><span class="history-result ' +
    (win ? "win" : "loss") +
    '" aria-label="' +
    (win ? "Win" : "Loss") +
    '">' +
    (win ? "W" : "L") +
    "</span>" +
    btn("View match", "match:" + m.id, "tiny tournament-view match-view") +
    "</div>"
  );
}
function profile() {
  const history = playerMatchHistory(playerId);
  return (
    '<div class="profile-page"><div class="eyebrow">Player profile</div><h1>' +
    safe(person(playerId)) +
    "</h1><p>" +
    safe(players.find((p) => p.id === playerId)?.city || "") +
    '</p><div class="actions profile-actions">' +
    btn("My Statistics", "page:stats", "primary") +
    btn("Favorites", "page:favorites") +
    btn("Find Tournaments", "page:events") +
    btn("Director Tools", "page:director", "ghost") +
    btn("Log out", "logout", "ghost") +
    '</div><section class="panel profile-history-section competition-section"><div class="competition-section-heading"><div><span class="section-kicker">RECENT RESULTS</span><h2>Match History</h2></div><span class="competition-count">' +
    history.length +
    ' completed</span></div><div class="tournament-list">' +
    (history.length
      ? history.slice(0, 3).map(historyRow).join("")
      : '<p class="empty-tournaments">No completed matches yet.</p>') +
    "</div>" +
    (history.length > 3
      ? '<button class="more-tournaments" data-action="page:matchhistory">View all matches <span aria-hidden="true">→</span></button>'
      : "") +
    '<p class="small history-disclaimer">Fictional sample match results, not official tournament records.</p></section></div>'
  );
}
function matchHistoryPage() {
  const history = playerMatchHistory(playerId),
    query = matchHistorySearch.trim().toLowerCase(),
    rows = history.filter((m) =>
      (
        String(event(m.eventId)?.name || "") +
        " " +
        String(event(m.eventId)?.city || "") +
        " " +
        person(m.a) +
        " " +
        person(m.b)
      )
        .toLowerCase()
        .includes(query)
    );
  return (
    '<div class="match-history-page"><div class="eyebrow">Player profile</div><h1>Match History</h1><button class="action navigation-back" data-action="page:profile">← Back to Profile</button><section class="panel profile-history-section competition-section"><div class="competition-section-heading"><div><span class="section-kicker">ALL RESULTS</span><h2>Completed Matches</h2></div><span class="competition-count">' +
    rows.length +
    ' matches</span></div><div class="my-tournament-search"><label for="matchHistorySearch">Find a match</label><div class="my-tournament-search-controls"><input class="field" type="search" id="matchHistorySearch" placeholder="Tournament, opponent or city" value="' +
    safe(matchHistorySearch) +
    '">' +
    (matchHistorySearch
      ? '<button class="search-clear-button" data-action="matchhistoryclear">Clear</button>'
      : "") +
    '</div></div><div class="tournament-list">' +
    (rows.length
      ? rows.map(historyRow).join("")
      : '<p class="empty-tournaments">No matches found.</p>') +
    '</div><p class="small history-disclaimer">Fictional sample match results, not official tournament records.</p></section></div>'
  );
}

function boardCenter() {
  if (batteryViewTimer == null && typeof window.setInterval === "function")
    batteryViewTimer = window.setInterval(() => {
      if (page === "boardcenter") render();
    }, 60_000);
  const id =
    floorEventId ||
    state.eventGroups?.find((x) => boardStations(state, x.id).length)?.id ||
    state.eventGroups?.[0]?.id;
  floorEventId = id;
  return renderBoardCommand(state, id, person, readBoardBattery(localStorage));
}
function tabletView() {
  if (stationId && batteryReporterStation !== stationId) {
    batteryReporterStop?.();
    batteryReporterStation = stationId;
    batteryReporterStop = startBoardBatteryReporter({
      stationId,
      navigatorLike: window.navigator,
      storage: localStorage,
      setIntervalFn:
        typeof window.setInterval === "function" ? window.setInterval.bind(window) : null,
      clearIntervalFn:
        typeof window.clearInterval === "function" ? window.clearInterval.bind(window) : null,
    });
  }
  return renderBoardTablet(state, stationId, person);
}

function directorCorrectionsPage() {
  if (!state.director)
    return (
      '<section class="panel"><h1>Director Access Required</h1><p>Enable demo director access before editing tournament records.</p>' +
      btn("Director Tools", "page:director", "primary") +
      "</section>"
    );
  const allowed = state.events || [];
  if (!allowed.find((t) => t.id === correctionTournamentId))
    correctionTournamentId =
      allowed.find((t) => ["Active", "Live"].includes(t.status))?.id || allowed[0]?.id;
  const own = state.matches.filter((m) => m.eventId === correctionTournamentId);
  if (!own.some((m) => m.id === correctionMatchId)) {
    correctionMatchId = own[0]?.id || null;
    correctionRound = 1;
  }
  const html = renderDirectorCorrectionPage(state, {
    tournamentId: correctionTournamentId,
    matchId: correctionMatchId,
    kind: correctionKind,
    roundNumber: correctionRound,
    person,
  });
  return (
    (correctionNotice
      ? '<p class="director-correction-notice" role="status">' + safe(correctionNotice) + "</p>"
      : "") + html
  );
}

function directorRoster() {
  const list = searchableRoster(players, isPublicView() ? [] : accounts);
  state.localPlayerIds ??= {};
  state.localPlayerNames ??= {};
  const local = list.filter((p) => p.local);
  for (const p of local) {
    if (!state.localPlayerIds[p.id]) {
      const used = new Set(Object.values(state.localPlayerIds).map(Number));
      let number = 10001;
      while (used.has(number)) number++;
      state.localPlayerIds[p.id] = number;
    }
    state.localPlayerNames[String(state.localPlayerIds[p.id])] = p.name;
  }
  return list.map((p) => (p.local ? { ...p, id: state.localPlayerIds[p.id] } : p));
}
function tournamentStudioPage() {
  if (!state.director)
    return (
      '<section class="panel"><h2>Director Access Required</h2>' +
      btn("Director Tools", "page:director", "primary") +
      "</section>"
    );
  studioParentId = state.eventGroups.some((g) => g.id === studioParentId)
    ? studioParentId
    : state.eventGroups[0]?.id;
  const tournaments = state.events.filter((t) => t.parentEventId === studioParentId);
  if (!tournaments.some((t) => t.id === studioTournamentId))
    studioTournamentId =
      tournaments.find((t) => t.stage === "signup")?.id || tournaments[0]?.id || null;
  return renderTournamentStudio(state, {
    parentId: studioParentId,
    tournamentId: studioTournamentId,
    roster: directorRoster(),
    doorDate: studioDoorDate,
  });
}
function directorBoardFlexPage() {
  if (!state.director)
    return (
      '<section class="panel"><h2>Director Access Required</h2>' +
      btn("Director Tools", "page:director", "primary") +
      "</section>"
    );
  return renderBoardFlex(state, { stationId: flexStationId, person });
}
function director() {
  const options = (state.eventGroups || [])
    .map(
      (g) =>
        '<option value="' + safe(g.id) + '">' + safe(g.name) + " · " + safe(g.city) + "</option>"
    )
    .join("");
  return (
    '<div class="eyebrow">Organizer workspace</div><h1>Tournament Director</h1><div class="notice">Demo director mode is not secure authentication. Events, tournaments and results are saved only in this browser.</div><section class="panel"><h2>Director access</h2>' +
    btn(state.director ? "Disable demo access" : "Enable demo access", "director", "primary") +
    "</section>" +
    (state.director
      ? '<div class="director-event-forms"><section class="panel"><span class="section-kicker">STEP 1 · PARENT EVENT</span><h2>Host an Event</h2><p>One event represents the date and venue. Add multiple tournament brackets inside it.</p><form id="directorEventForm"><label>Event name<input class="field" name="name" required maxlength="80" placeholder="e.g. Saturday Night Cornhole"></label><label>Venue<input class="field" name="venue" required maxlength="80"></label><label>City / State<input class="field" name="city" required maxlength="80" placeholder="Raleigh, NC"></label><label>Date<input class="field" name="date" type="date"></label><button class="action primary" type="submit">Create Event</button></form></section><section class="panel"><span class="section-kicker">STEP 2 · TOURNAMENT STUDIO</span><h2>Formats, Registration & Seeding</h2><p>Create blind draws, singles, set teams and swap tournaments. Add players, track entry and door fees, select seeding and launch brackets.</p>' +
        btn("Open Tournament Studio", "page:tournamentstudio", "primary") +
        '</section></div><section class="panel"><h2>Match Corrections & Auditing</h2><p>Enter manual scores or forfeits, correct round data, adjust matchups, and inspect the correction history.</p>' +
        btn("Open Match Corrections", "page:directorcorrections", "primary") +
        '</section><section class="panel"><h2>Board Scoring Operations</h2><p>Manage physical boards, assign ready matches, and preview the touch-friendly scoring interface.</p>' +
        btn("Open Board Command Center", "page:boardcenter", "primary") +
        '</section><section class="panel"><h2>Manage Events & Scores</h2><p>Each parent event contains its own brackets and event-wide scoreboard.</p>' +
        btn("Export Throw Data (CSV)", "export:rounds", "ghost") +
        (state.eventGroups || [])
          .map(
            (g) =>
              '<div class="listitem director-event-entry"><div><strong>' +
              safe(g.name) +
              '</strong><p class="small">' +
              childTournaments(state, g.id).length +
              " brackets · " +
              safe(g.city) +
              "</p></div>" +
              btn("Manage Event", "eventgroup:" + g.id, "tiny") +
              "</div>"
          )
          .join("") +
        "</section>"
      : "")
  );
}
function liveMatchCard(m) {
  // Preserve an expanded round during a same-match live refresh, but not when
  // navigating to a different match.
  const previous = document.querySelector(".match-round-section");
  const openRounds =
    previous?.dataset.roundMatch === String(m.id)
      ? [...previous.querySelectorAll("details[open]")].map((item) =>
          Number(item.dataset.roundNumber)
        )
      : [];
  return renderMatchScorecard({
    match: m,
    rounds: state.scorecards.filter((r) => r.matchId === m.id),
    person,
    maxRounds: Number(event(m.eventId)?.roundLimit || 0),
    openRounds,
  });
}

function matchPage() {
  const m = state.matches.find((x) => x.id === matchId);
  if (!m) return "<p>Match not found.</p>";
  const e = event(m.eventId);
  return (
    '<div class="matchnav">' +
    (matchFromPlayerHistory
      ? btn("Back to Match History", "page:publicplayerhistory", "ghost")
      : "") +
    btn("Back to Tournament", "event:" + m.eventId, "ghost") +
    '</div><div class="match-page-heading"><h1 class="matchtitle">Match Details</h1>' +
    "<p>" +
    safe(e?.name) +
    (m.round != null ? " · Bracket Round " + safe(m.round) : "") +
    "</p></div>" +
    liveMatchCard(m) +
    (state.director
      ? '<div class="director-match-quick-action">' +
        btn("Director: Correct Match", "directorcorrect:" + m.id, "ghost") +
        btn(m.frozen ? "Unfreeze Assignment" : "Freeze Assignment", "holdmatch:" + m.id, "ghost") +
        "</div>"
      : "") +
    renderNextMatch({ match: m, matches: state.matches, person })
  );
}

const accountKey = "ucl-demo-users",
  sessionKey = "ucl-demo-session";
let accounts;
try {
  accounts = JSON.parse(localStorage.getItem(accountKey) || "[]");
} catch {
  accounts = [];
}
if (!Array.isArray(accounts)) accounts = [];
for (const a of [
  { id: "player-demo", name: "Jordan Matthews", role: "player", playerId: 1 },
  { id: "director-demo", name: "UCL Test Director", role: "director", playerId: 1 },
])
  if (!accounts.some((x) => x.id === a.id)) accounts.push(a);
localStorage.setItem(accountKey, JSON.stringify(accounts));
let accountId = localStorage.getItem(sessionKey) || "player-demo",
  authMode = "login";
let entryMode = "landing",
  browserAudience = "spectator",
  entryDirectorIntent = false,
  entryMessage = "",
  entryBusy = false;
// QA credentials exist only in this tab until the administrator downloads or signs out.
let qaProvision = null;
let realAccount = null,
  realDirectorRoles = [],
  realApplications = [],
  realDraftWorkspace = null,
  realDirectorDirectory = null,
  directorOperations = null,
  directorFilters = { status: "all", search: "", sort: "newest", offset: 0 },
  teamRegistrationDraft = null,
  playerCompetition = null,
  playerStagingStats = null,
  playerRatingCandidate = null,
  directorRequestSeq = 0,
  realAdminOverview = null,
  pendingConfirmationEmail = "",
  stagingTab = "players",
  stagingPlayers = [],
  stagingSearch = "",
  stagingLoading = false,
  stagingError = "",
  stagingRequestSeq = 0,
  accountLoadSeq = 0;
const authIdentity = createAuthIdentityBoundary(reconcileAccountIdentity);
let spectatorReturnRoute = null,
  spectatorAuthRestoring = true;
const followingSignedIn = () =>
  realAccount?.user?.emailConfirmed === true &&
  authIdentity.current(authIdentity.capture(realAccount.user.id));
const followingActive = () => entryMode === "staging" && !settingsOrigin;
const spectatorFollowing = createFollowingWorkspace({
  getClient: async (scope) => (await accountConnection(scope.actor, scope)).client,
  current: (scope) => authIdentity.current(scope),
  onChange: () => updateFollowingUI(),
});
function updateFollowingUI() {
  if (!followingActive()) return;
  const root = $("#view");
  if (!root) return;
  const state = spectatorFollowing.state();
  const signedIn = followingSignedIn();
  hydrateFollowButtons(root, state, signedIn, spectatorAuthRestoring);
  const section = root.querySelector("[data-following-workspace]");
  if (!section) return;
  const focused = document.activeElement;
  const action = section.contains(focused) ? focused.dataset.followAction : null;
  const id = section.contains(focused) ? focused.dataset.followId : null;
  const href = section.contains(focused) ? focused.getAttribute("href") : null;
  const next = renderFollowing(state, signedIn, spectatorAuthRestoring);
  if (section.innerHTML === next) return;
  section.innerHTML = next;
  if (action || href) {
    const replacement = Array.from(section.querySelectorAll("button:not([disabled]),a[href]")).find(
      (el) =>
        href
          ? el.getAttribute("href") === href
          : el.dataset.followAction === action && el.dataset.followId === id
    );
    (replacement || section.querySelector("button:not([disabled])"))?.focus({
      preventScroll: true,
    });
  }
}
function syncFollowing() {
  spectatorFollowing.sync(
    followingActive() &&
      followingSignedIn() &&
      (stagingTab === "following" || $("#view [data-follow-target]"))
      ? authIdentity.capture(realAccount.user.id)
      : null,
    stagingTab === "following"
  );
  updateFollowingUI();
}
function signInForFollowing() {
  if (!followingActive() || !parsePublicEventRoute(location.hash)) return;
  spectatorReturnRoute = location.hash;
  entryDirectorIntent = false;
  showEntry("login");
}
document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-follow-target],[data-follow-action]");
  if (
    !button ||
    button.disabled ||
    !button.isConnected ||
    !followingActive() ||
    spectatorAuthRestoring
  )
    return;
  event.preventDefault();
  if (!followingSignedIn() || button.dataset.followAction === "signin") {
    signInForFollowing();
    return;
  }
  const scope = authIdentity.capture(realAccount.user.id);
  const state = spectatorFollowing.state();
  if (!authIdentity.current(scope) || state.scope !== scope) return;
  if (button.dataset.followTarget) {
    const kind = button.dataset.followKind,
      target = button.dataset.followTarget;
    const follow = state.follows.find((f) => f.kind === kind && f.target_id === target);
    if (follow) void spectatorFollowing.mutate(scope, "remove", { follow: follow.id });
    else void spectatorFollowing.mutate(scope, "add", { kind, target });
  } else {
    const action = button.dataset.followAction;
    if (action === "refresh") void spectatorFollowing.refresh();
    else if (action === "next" || action === "previous") spectatorFollowing.page(action);
    else if (action === "read")
      void spectatorFollowing.mutate(scope, action, {
        object: button.dataset.followObject,
        key: button.dataset.followId,
      });
    else if (["remove", "mute", "unmute"].includes(action))
      void spectatorFollowing.mutate(scope, action, { follow: button.dataset.followId });
  }
});
const publicEvents = createPublicEventWorkspace({
  onChange: (state, { unchanged, background }) => {
    if (entryMode !== "staging" || stagingTab !== "events" || settingsOrigin) return;
    if (
      background &&
      state.route.kind === "directory" &&
      updatePublicDirectory($("#view"), state, publicEvents, { unchanged })
    ) {
      syncFollowing();
      return;
    }
    if (
      background &&
      ["scoreboard", "player"].includes(state.route.kind) &&
      updatePublicScoreboard($("#view"), state, publicEvents, { unchanged })
    ) {
      syncFollowing();
      return;
    }
    if (
      background &&
      state.route.kind === "bracket" &&
      updatePublicBracket($("#view"), state, publicEvents, { unchanged })
    )
      return;
    const confirmed = document.querySelector("[data-spectator-confirmed]");
    if (unchanged && confirmed && state.data)
      confirmed.textContent =
        "Last Confirmed " + new Date(state.data.observed_at).toLocaleTimeString();
    else render();
  },
});
function openPublicEventRoute(route) {
  ++stagingRequestSeq;
  stagingLoading = false;
  stagingTab = "events";
  entryMode = "staging";
  entryMessage = "";
  publicEvents.open(route);
}
function handlePublicHash() {
  const route = parsePublicEventRoute(location.hash);
  if (!route) return false;
  if (route.kind === "following") {
    ++stagingRequestSeq;
    entryMode = "staging";
    stagingTab = "following";
    publicEvents.close();
    render();
  } else if (route.kind === "players") {
    if (entryMode !== "staging" || stagingTab !== "players") {
      entryMode = "staging";
      stagingTab = "players";
      publicEvents.close();
      void loadStagingPlayers("");
    }
  } else openPublicEventRoute(route);
  return true;
}
let scopedAccount = null;
async function accountConnection(actor, scope = authIdentity.capture(actor)) {
  if (!authIdentity.current(scope) || scope.actor !== actor) throw changedIdentityError();
  const auth = await getUclAuth();
  if (!authIdentity.current(scope)) throw changedIdentityError();
  if (scopedAccount?.scope !== scope)
    scopedAccount = { scope, ...auth.bindIdentity(authIdentity, scope) };
  return scopedAccount;
}
const isPublicView = () => entryMode === "browse";
const publicActionAllowed = (action, value) =>
  PUBLIC_ACTIONS.has(action) &&
  (action !== "page" || PUBLIC_PAGES.has(value)) &&
  (action !== "playerstab" || value !== "following");
const isPlatformAdmin = () =>
  realAccount?.user?.emailConfirmed === true && realAccount?.access?.platform_admin === true;
const currentAdminPage = () => {
  const id = location.hash.match(/^#admin\/([a-z]+)$/)?.[1];
  return ADMIN_PAGES.some((item) => item.id === id) ? id : "overview";
};
const currentDirectorPage = () => {
  if (parseCompetitionRoute(location.hash)) return "competition";
  const id = location.hash.match(/^#director\/([a-z]+)(?:\/[^/]+)?$/)?.[1];
  if (id === "approvals" && !realDirectorRoles.some((r) => ["national", "state"].includes(r.role)))
    return "overview";
  return DIRECTOR_PAGES.some((x) => x.id === id) ? id : "overview";
};
const playerRoute = () => {
  const id = location.hash.match(/^#player(?:\/([a-z]+))?$/)?.[1];
  return PLAYER_PAGES.includes(id) ? id : "home";
};
const directorMode = () =>
  !isPlatformAdmin() && realDirectorRoles.length > 0 && !/^#player(?:\/|$)/.test(location.hash);
const memberWorkspace = () =>
  entryMode === "account" &&
  Boolean(realAccount) &&
  !isPlatformAdmin() &&
  !directorMode() &&
  !directorAwaitingAccess();
const registrationWorkspace = createRegistrationWorkspace({
  getClient: async (actor) => (await accountConnection(actor)).client,
  onChange: () => render(),
  onRegistered: async (client, actor) => {
    const scope = authIdentity.capture(actor);
    try {
      const rows = await loadMyPlayerRegistrations(client);
      if (authIdentity.current(scope) && realAccount?.user?.id === actor) {
        playerCompetition = rows;
        if (memberWorkspace() && playerRoute() === "home") render();
      }
    } catch {
      if (authIdentity.current(scope) && realAccount?.user?.id === actor) playerCompetition = null;
    }
  },
});
const memberPreview = () => isPublicView() && browserAudience === "member" && Boolean(realAccount);
const memberNavigation = () => isPublicView() || memberWorkspace();

const accountRoute = () => {
  if (isPlatformAdmin()) return "#admin/" + currentAdminPage();
  if (directorMode() && parseCompetitionRoute(location.hash)) return location.hash;
  if (directorMode())
    return (
      "#director/" +
      currentDirectorPage() +
      (currentDirectorPage() === "profile" && directorProfileId() ? "/" + directorProfileId() : "")
    );
  return playerRoute() === "home" ? "#player" : "#player/" + playerRoute();
};
const directorProfileId = () =>
  location.hash.match(/^#director\/profile\/([0-9a-f-]{36})$/i)?.[1] || null;
const hasAccountRoute = () =>
  Boolean(parseCompetitionRoute(location.hash)) ||
  /^#(?:admin\/[a-z]+|director\/[a-z]+(?:\/[0-9a-f-]{36})?|player(?:\/[a-z]+)?)$/i.test(
    location.hash
  );
const directorAwaitingAccess = () =>
  realAccount?.profile?.account_kind === "director" &&
  !realDirectorRoles.length &&
  !isPlatformAdmin();

// Each view requests a bounded, role-checked page; stale responses cannot overwrite another route.
let liveInvite = null;
let livePolling = false;
let directorSignalKey = null,
  directorSignalStop = null,
  directorSignalState = "polling",
  directorLastLiveRead = 0,
  directorLastLiveConfirmed = 0,
  directorLiveMessage = "";
const directorLiveRefresh = createLiveRefresh({
  read: pollDirectorLive,
  eligible: () => Boolean(directorLiveKey() && !document.hidden && !entryBusy),
});
function directorLiveKey() {
  const parsed = parseCompetitionRoute(location.hash);
  return directorMode() &&
    entryMode === "account" &&
    realAccount?.user?.id &&
    ["boards", "rounders", "bracket"].includes(parsed?.view)
    ? realAccount.user.id + ":" + parsed.eventId
    : null;
}
function showDirectorLiveStatus() {
  const node = document.querySelector("[data-live-status]");
  if (!node) return;
  const boards = new Map((directorOperations?.floor?.boards || []).map((b) => [b.id, b]));
  for (const el of document.querySelectorAll("[data-device-heartbeat]")) {
    const board = boards.get(el.dataset.deviceHeartbeat);
    if (board) el.textContent = deviceConnection(board);
  }
  for (const el of document.querySelectorAll("[data-device-battery]")) {
    const board = boards.get(el.dataset.deviceBattery);
    if (board) el.textContent = boardBatteryLabel(board);
  }
  node.textContent =
    directorLiveMessage ||
    (directorLastLiveConfirmed
      ? (directorSignalState === "realtime" ? "Live updates" : "Polling") +
        " · Last confirmed " +
        new Date(directorLastLiveConfirmed).toLocaleTimeString()
      : "Connecting to staging scores…");
}
function updateDirectorLiveSubscription() {
  const key = directorLiveKey();
  if (key === directorSignalKey) {
    showDirectorLiveStatus();
    return;
  }
  directorSignalStop?.();
  directorSignalStop = null;
  directorSignalKey = key;
  directorSignalState = "polling";
  directorLastLiveConfirmed = 0;
  directorLastLiveRead = 0;
  directorLiveMessage = "";
  if (!key) return;
  const eventId = parseCompetitionRoute(location.hash).eventId;
  void getUclAuth()
    .then(({ client }) => {
      if (directorSignalKey !== key || directorLiveKey() !== key) return;
      directorSignalStop = subscribeLiveSignals(
        client,
        "ucl-event:" + eventId,
        () => directorLiveRefresh.request(),
        (state) => {
          if (directorSignalKey !== key) return;
          directorSignalState = state;
          showDirectorLiveStatus();
        }
      );
    })
    .catch(() => {});
}
async function loadDirectorOperations() {
  if (!directorMode()) return;
  const seq = ++directorRequestSeq,
    actor = realAccount?.user?.id,
    route = location.hash;
  if (
    teamRegistrationDraft &&
    (teamRegistrationDraft.actor !== actor || teamRegistrationDraft.route !== route)
  )
    teamRegistrationDraft = null;
  directorOperations = { loading: true };
  if (entryMode === "account") render();
  try {
    const connection = (await accountConnection(actor)).client;
    if (seq !== directorRequestSeq) return;
    const competition = parseCompetitionRoute(route);
    const eventId = competition?.eventId;
    if (liveInvite && (liveInvite.actor !== actor || liveInvite.route !== route)) liveInvite = null;
    const liveView =
      competition?.view === "history"
        ? "history"
        : competition?.view === "boards"
          ? "floor"
          : competition?.view === "rounders"
            ? "rounders"
            : competition?.view === "bracket"
              ? "bracket"
              : competition?.view === "repairs"
                ? "repairs"
                : null;
    const record =
      competition &&
      (competition.tournamentId || ["roster", "participant"].includes(competition.view));
    const response =
      competition?.view === "new_event"
        ? { data: { counts: {} } }
        : liveView === "history"
          ? await connection.rpc("competition_match_history", {
              p_event: eventId,
              p_tournament: competition.tournamentId,
              p_match: competition.matchId,
              p_offset: directorFilters.offset,
            })
          : liveView === "floor"
            ? await connection.rpc("competition_board_floor", { p_event: eventId })
            : liveView === "rounders"
              ? await connection.rpc("competition_rounders_read", {
                  p_event: eventId,
                  p_tournament: competition.tournamentId,
                })
              : liveView === "bracket"
                ? await connection.rpc("competition_bracket", {
                    p_event: eventId,
                    p_tournament: competition.tournamentId,
                  })
                : liveView === "repairs"
                  ? await connection.rpc("competition_repair_workspace", {
                      p_event: eventId,
                      p_tournament: competition.tournamentId,
                    })
                  : record
                    ? await connection.rpc("competition_record", {
                        p_event: eventId,
                        p_tournament: competition.tournamentId || null,
                        p_roster: ["roster", "participant"].includes(competition.view),
                        p_participant: competition.participantId || null,
                        p_offset: directorFilters.offset,
                        p_search: directorFilters.search,
                      })
                    : eventId
                      ? await connection.rpc("competition_event_detail", {
                          p_event: eventId,
                          p_offset: directorFilters.offset,
                        })
                      : await connection.rpc("director_operations", {
                          p_section: currentDirectorPage(),
                          p_status: directorFilters.status,
                          p_search: directorFilters.search,
                          p_sort: directorFilters.sort,
                          p_offset: directorFilters.offset,
                          p_director: directorProfileId(),
                        });
    if (
      response.error ||
      !(liveView === "floor" ||
      liveView === "rounders" ||
      liveView === "repairs" ||
      liveView === "history"
        ? response.data?.event_name
        : liveView === "bracket"
          ? response.data?.tournament_name
          : eventId
            ? response.data?.event
            : response.data?.counts)
    )
      throw Error("Workspace unavailable");
    let candidates = [],
      candidateError = false;
    if (competition?.view === "add_participant" && directorFilters.search.length >= 2) {
      const lookup = await connection.rpc("competition_registration_candidates", {
        p_event: eventId,
        p_tournament: competition.tournamentId,
        p_search: directorFilters.search,
      });
      candidateError = Boolean(lookup.error || !Array.isArray(lookup.data));
      if (!candidateError) candidates = lookup.data;
    }
    if (
      liveView === "repairs" &&
      response.data?.substitution_supported &&
      directorFilters.search.length >= 2 &&
      response.data.tournament_status === "ready" &&
      response.data.frozen &&
      !response.data.substitution_locked &&
      !response.data.cases?.some((c) => c.status === "pending")
    ) {
      const lookup = await connection.rpc("competition_substitution_candidates", {
        p_event: eventId,
        p_tournament: competition.tournamentId,
        p_search: directorFilters.search,
      });
      candidateError = Boolean(lookup.error || !Array.isArray(lookup.data));
      if (!candidateError) candidates = lookup.data;
    }
    if (seq === directorRequestSeq && actor === realAccount?.user?.id && route === location.hash) {
      if (["floor", "rounders", "bracket"].includes(liveView)) {
        directorLastLiveConfirmed = Date.now();
        directorLastLiveRead = directorLastLiveConfirmed;
        directorLiveMessage = "";
      }
      directorOperations = eventId
        ? {
            [liveView || (record ? "record" : "eventDetail")]: response.data,
            counts: {},
            invite: liveInvite,
            route: competition,
            candidates,
            candidateError,
            teamSelection: teamRegistrationDraft?.players || [],
          }
        : { ...response.data, route: competition };
    }
  } catch {
    if (seq === directorRequestSeq && actor === realAccount?.user?.id && route === location.hash)
      directorOperations = { error: "Unable to load authorized records. Refresh and try again." };
  }
  if (
    seq === directorRequestSeq &&
    actor === realAccount?.user?.id &&
    route === location.hash &&
    entryMode === "account"
  )
    render();
}
function resetDirectorFilters() {
  directorFilters = { status: "all", search: "", sort: "newest", offset: 0 };
}
function navigateDirector(path, initialFilters = {}) {
  resetDirectorFilters();
  Object.assign(directorFilters, initialFilters);
  if (location.hash !== path) history.pushState(null, "", path);
  entryMessage = "";
  void loadDirectorOperations();
  window.scrollTo(0, 0);
}

// Player navigation keeps the authenticated identity and uses bounded staging reads.
function navigatePlayer(id, { replace = false } = {}) {
  if (!realAccount || isPlatformAdmin() || directorAwaitingAccess() || !PLAYER_PAGES.includes(id))
    return;
  const route = id === "home" ? "#player" : "#player/" + id;
  if (location.hash !== route) history[replace ? "replaceState" : "pushState"](null, "", route);
  entryMode = "account";
  entryMessage = "";
  closeDrawer();
  if (id === "players") void loadStagingPlayers("");
  else {
    ++stagingRequestSeq;
    render();
  }
  window.scrollTo(0, 0);
}
async function loadStagingPlayers(search = "") {
  const seq = ++stagingRequestSeq;
  stagingTab = "players";
  stagingSearch = search.trim().slice(0, 80);
  stagingPlayers = [];
  stagingError = "";
  stagingLoading = true;
  render();
  try {
    const { client } = await getUclAuth();
    const result = await client.rpc("public_player_directory", { p_search: stagingSearch });
    if (result.error) throw result.error;
    if (seq === stagingRequestSeq) stagingPlayers = result.data || [];
  } catch {
    if (seq === stagingRequestSeq) stagingError = "Unable to load players. Please try again.";
  } finally {
    if (seq === stagingRequestSeq) {
      stagingLoading = false;
      if (entryMode === "staging" || (memberWorkspace() && playerRoute() === "players")) render();
    }
  }
}
async function openStagingDirectory(tab = "players", search = "") {
  if (memberWorkspace()) {
    if (tab === "players" && playerRoute() === "players") return loadStagingPlayers(search);
    return navigatePlayer(tab === "events" ? "events" : "players");
  }
  const target = tab === "events" ? directoryRoute : playerDirectoryRoute;
  if (location.hash !== target) history.pushState(null, "", target);
  entryMode = "staging";
  entryMessage = "";
  if (tab === "events") return openPublicEventRoute({ kind: "directory" });
  publicEvents.close();
  return loadStagingPlayers(search);
}

async function resendEntryConfirmation() {
  if (entryBusy || !pendingConfirmationEmail) return;
  entryBusy = true;
  try {
    const { accounts } = await getUclAuth();
    await accounts.resendConfirmation(pendingConfirmationEmail);
    showEntry("confirmemail", "If confirmation is still required, a new email has been requested.");
  } catch {
    showEntry("confirmemail", "Unable to resend right now. Wait a moment and try again.");
  } finally {
    entryBusy = false;
  }
}

async function toggleProfileDiscovery() {
  if (!realAccount || entryBusy || directorAwaitingAccess() || isPlatformAdmin()) return;
  const discoverable = !realAccount.profile?.discoverable;
  if (discoverable && !window.confirm("Show your name and state in the public player directory?"))
    return;
  entryBusy = true;
  try {
    const { accounts } = await getUclAuth();
    await accounts.editMyProfile({ discoverable });
    await refreshRealAccount();
    showEntry(
      "account",
      discoverable ? "Your public profile is now visible." : "Your public profile is hidden."
    );
  } catch {
    showEntry("account", "Unable to update profile visibility. Please try again.");
  } finally {
    entryBusy = false;
  }
}
function showEntry(mode, message = "") {
  if (directorAwaitingAccess() && !["updatepassword", "forgot"].includes(mode)) mode = "pending";
  if (isPlatformAdmin() && ["apply", "mystats"].includes(mode)) mode = "account";
  if (mode === "account" && realAccount) history.replaceState(history.state, "", accountRoute());
  else if (mode !== "staging" && parsePublicEventRoute(location.hash))
    history.replaceState(history.state, "", location.pathname + location.search);
  entryMode = mode;
  entryMessage = message;
  render();
}
function reconcileAccountIdentity(next, previous) {
  ++accountLoadSeq;
  ++directorRequestSeq;
  ++stagingRequestSeq;
  scopedAccount = null;
  registrationWorkspace.sync(null);
  realAccount = null;
  spectatorAuthRestoring = Boolean(next.actor);
  spectatorFollowing.clear();
  qaProvision = null;
  clearAccountFavorites();
  realDirectorRoles = [];
  realApplications = [];
  realDraftWorkspace = null;
  realDirectorDirectory = null;
  realAdminOverview = null;
  directorOperations = null;
  teamRegistrationDraft = null;
  liveInvite = null;
  playerCompetition = null;
  playerStagingStats = null;
  playerRatingCandidate = null;
  stagingPlayers = [];
  stagingLoading = false;
  stagingError = "";
  resetDirectorFilters();
  if (previous.actor) {
    spectatorReturnRoute = null;
    pendingFavorite = null;
    pendingConfirmationEmail = "";
    entryDirectorIntent = false;
    entryBusy = false;
    settingsOrigin = null;
    browserAudience = "spectator";
    $("#uclDirectorReview")?.remove();
  }
  if (!next.actor) {
    if (hasAccountRoute()) history.replaceState(null, "", location.pathname + location.search);
    if (["account", "apply", "pending", "restoring"].includes(entryMode)) showEntry("landing");
    else if (entryMode === "staging" && stagingTab === "players")
      void loadStagingPlayers(stagingSearch);
    else render();
    return;
  }
  // Never await an Auth SDK API inside onAuthStateChange: it holds the session lock.
  // Invalidate and remove old UI now; obtain server-derived roles on the next task.
  if (entryMode === "updatepassword" || entryMode === "demo") return;
  if (entryMode !== "staging" && (entryMode !== "browse" || previous.actor)) showEntry("restoring");
  else if (entryMode === "staging" && stagingTab === "players")
    void loadStagingPlayers(stagingSearch);
  else render();
  const seq = accountLoadSeq;
  setTimeout(() => {
    if (seq !== accountLoadSeq || !authIdentity.current(next) || entryMode === "updatepassword")
      return;
    void refreshRealAccount({ autoRestore: true, scope: next }).catch(() => {
      if (authIdentity.current(next)) {
        spectatorAuthRestoring = false;
        updateFollowingUI();
        if (entryMode === "restoring")
          showEntry("login", "Unable to restore your session. Please sign in again.");
      }
    });
  }, 0);
}
async function refreshRealAccount({ autoRestore = false, scope = null } = {}) {
  if (!scope) {
    const before = authIdentity.snapshot();
    const { client } = await getUclAuth();
    const { data, error } = await client.auth.getSession();
    if (before !== authIdentity.snapshot()) return;
    if (error) throw error;
    authIdentity.observe(data?.session);
    scope = authIdentity.snapshot();
  }
  if (!authIdentity.current(scope)) {
    if (!autoRestore || entryMode === "restoring") showEntry("login", "Please sign in.");
    return;
  }
  const seq = ++accountLoadSeq;
  const { client, loadMyAccount } = await accountConnection(scope.actor, scope);
  const result = await loadMyAccount();
  if (seq !== accountLoadSeq || !authIdentity.current(scope)) return;
  if (!result || result.user.id !== scope.actor) throw changedIdentityError();
  if (realAccount?.user?.id !== result.user.id || !result.access?.platform_admin)
    qaProvision = null;
  realAccount = result;
  realAdminOverview = null;
  realDirectorRoles = [];
  realApplications = [];
  realDraftWorkspace = null;
  realDirectorDirectory = null;
  directorOperations = null;
  playerCompetition = null;
  playerStagingStats = null;
  playerRatingCandidate = null;
  ++directorRequestSeq;
  const [roles, requests, admin] = await Promise.all([
    client.rpc("get_my_director_roles"),
    client
      .from("director_applications")
      .select(
        "id,applicant_user_id,requested_role,state_code,statement,business_name,venue_address,venue_city,venue_postal_code,status,created_at,reviewed_at"
      )
      .order("created_at", { ascending: false })
      .limit(100),
    isPlatformAdmin() ? client.rpc("get_platform_admin_overview") : Promise.resolve(null),
  ]);
  if (seq !== accountLoadSeq) return;
  const nextRoles = roles.error ? [] : Array.isArray(roles.data) ? roles.data : [];
  let workspace = null;
  let directory = null;
  if (isPlatformAdmin()) {
    try {
      const response = await client.rpc("get_director_workspace");
      if (!response.error && Array.isArray(response.data?.directors)) directory = response.data;
    } catch {
      /* Approvals remain available through the separately authorized detail request. */
    }
  }
  if (nextRoles.length && !isPlatformAdmin()) {
    try {
      workspace = await loadLeagueEventDrafts(client, result.access, nextRoles, {
        includeDrafts: false,
      });
    } catch {
      workspace = { error: "Unable to load league event drafts. Refresh your account to retry." };
    }
  }
  if (seq !== accountLoadSeq) return;
  realAdminOverview = admin && !admin.error ? admin.data : null;
  realDirectorRoles = nextRoles;
  realApplications = requests.error
    ? []
    : (requests.data || []).map((x) => ({ ...x, mine: x.applicant_user_id === result.user.id }));
  realDraftWorkspace = workspace;
  realDirectorDirectory = directory;
  if (directory?.applications) {
    const details = new Map(directory.applications.map((x) => [x.id, x]));
    realApplications = realApplications.map((x) => ({ ...x, ...details.get(x.id) }));
  }
  if (!isPlatformAdmin() && !directorAwaitingAccess()) {
    try {
      const [response, stats, rating] = await Promise.all([
        loadMyPlayerRegistrations(client)
          .then((data) => ({ data }))
          .catch(() => ({ error: true })),
        client.rpc("my_staging_competition_stats"),
        client.rpc("my_rating_candidate_history"),
      ]);
      if (seq === accountLoadSeq) {
        if (!response.error && Array.isArray(response.data)) playerCompetition = response.data;
        if (!stats.error && Array.isArray(stats.data)) playerStagingStats = stats.data;
        if (!rating.error && rating.data?.status) playerRatingCandidate = rating.data;
      }
    } catch {
      /* The player workspace shows an unavailable state rather than demo data. */
    }
  }
  if (seq !== accountLoadSeq) return;
  if (directorMode()) await loadDirectorOperations(client);
  if (seq !== accountLoadSeq) return;
  if (isPlatformAdmin()) {
    pendingFavorite = null;
    clearAccountFavorites();
  } else if (!directorAwaitingAccess()) await loadAccountFavorites(client, result.user.id);
  if (seq !== accountLoadSeq) return;
  spectatorAuthRestoring = false;
  // Explicit follow sign-in returns to discovery. Never replay a follow mutation.
  if (
    spectatorReturnRoute &&
    parsePublicEventRoute(spectatorReturnRoute) &&
    ["login", "restoring", "register", "confirmemail"].includes(entryMode)
  ) {
    const route = spectatorReturnRoute;
    spectatorReturnRoute = null;
    history.replaceState(null, "", route);
    handlePublicHash();
    render();
    return;
  }
  // Public routes are an independent anonymous workspace, even for a pending
  // director. Only explicit account navigation enters the approval gate.
  if (entryMode === "staging" && parsePublicEventRoute(location.hash)) {
    const accountButton = $("#view [data-action='entryaccount']");
    if (accountButton) accountButton.textContent = "My Account";
    syncFollowing();
    return;
  }
  if (directorAwaitingAccess()) showEntry("pending");
  else if (!autoRestore || ["landing", "restoring"].includes(entryMode)) {
    if (entryDirectorIntent && nextRoles.length && !isPlatformAdmin())
      history.replaceState(null, "", "#director/overview");
    if (pendingFavorite && !entryDirectorIntent) {
      resumeFavorite();
      return;
    }
    showEntry(entryDirectorIntent && !nextRoles.length && !isPlatformAdmin() ? "apply" : "account");
    if (memberWorkspace() && playerRoute() === "players") void loadStagingPlayers();
  }
}
async function submitEntryAuth(e) {
  e.preventDefault();
  if (entryBusy) return;
  const form = e.currentTarget,
    kind = form.dataset.mode;
  const values = new FormData(form),
    email = String(values.get("email") || "");
  if (kind === "register" && values.get("password") !== values.get("confirmPassword")) {
    const confirm = form.querySelector("[name=confirmPassword]");
    confirm.setCustomValidity("Passwords must match.");
    confirm.reportValidity();
    return;
  }
  entryBusy = true;
  const button = form.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  try {
    const { accounts } = await getUclAuth();
    if (kind === "register") {
      const firstName = String(values.get("firstName") || "").trim(),
        lastName = String(values.get("lastName") || "").trim();
      const password = String(values.get("password") || ""),
        confirmPassword = String(values.get("confirmPassword") || "");
      if (password !== confirmPassword) throw Error("Passwords must match.");
      const result = await accounts.signUp({
        email,
        password,
        confirmPassword,
        firstName,
        lastName,
        city: String(values.get("city") || ""),
        state: String(values.get("state") || ""),
        registrationKind: form.dataset.audience === "director" ? "director" : "player",
        requestedRole: String(values.get("requestedRole") || ""),
        directorStatement: String(values.get("directorStatement") || ""),
      });
      if (result.emailConfirmationRequired) {
        pendingConfirmationEmail = email;
        showEntry("confirmemail");
      } else await refreshRealAccount();
    } else {
      const result = await accounts.signIn({
        email,
        password: String(values.get("password") || ""),
      });
      if (!result.authenticated) throw Error("Email confirmation may be required.");
      await refreshRealAccount();
    }
  } catch (error) {
    showEntry(
      kind === "register" ? "register" : "login",
      error?.message || "Unable to complete account request."
    );
  } finally {
    entryBusy = false;
  }
}
async function submitEntryReset(e) {
  e.preventDefault();
  if (entryBusy) return;
  entryBusy = true;
  try {
    const { accounts } = await getUclAuth();
    await accounts.sendPasswordReset(String(new FormData(e.currentTarget).get("email") || ""));
    showEntry("login", "If that account exists, a password-reset email will be sent.");
  } catch (error) {
    showEntry("forgot", error?.message || "Unable to send the reset request.");
  } finally {
    entryBusy = false;
  }
}
async function submitEntryUpdatePassword(e) {
  e.preventDefault();
  if (entryBusy) return;
  const f = new FormData(e.currentTarget);
  const password = String(f.get("password") || ""),
    verify = String(f.get("confirmPassword") || "");
  if (password.length < 12 || password.length > 256 || password !== verify) {
    showEntry("updatepassword", "Use 12–256 characters and ensure both passwords match.");
    return;
  }
  entryBusy = true;
  try {
    const { client, accounts } = await getUclAuth();
    const result = await client.auth.updateUser({ password });
    if (result.error) throw result.error;
    await accounts.signOut();
    authIdentity.observe(null);
    ++accountLoadSeq;
    realAccount = null;
    realDirectorRoles = [];
    realApplications = [];
    realDraftWorkspace = null;
    realAdminOverview = null;
    showEntry("login", "Your password has been updated. Sign in with your new password.");
  } catch (error) {
    showEntry(
      "updatepassword",
      error?.message || "Unable to update password. Try opening your recovery link again."
    );
  } finally {
    entryBusy = false;
  }
}
async function submitDirectorApplication(e) {
  e.preventDefault();
  if (entryBusy || !realAccount || isPlatformAdmin()) return;
  entryBusy = true;
  const f = new FormData(e.currentTarget);
  const input = {
    applicant_user_id: realAccount.user.id,
    requested_role: String(f.get("requestedRole") || ""),
    state_code: String(f.get("stateCode") || ""),
    statement: String(f.get("statement") || "").trim(),
    business_name: String(f.get("businessName") || "").trim() || null,
    venue_address: String(f.get("venueAddress") || "").trim() || null,
    venue_city: String(f.get("venueCity") || "").trim() || null,
    venue_postal_code: String(f.get("venuePostal") || "").trim() || null,
  };
  try {
    const { client } = await getUclAuth();
    const result = await client.from("director_applications").insert(input);
    if (result.error) throw result.error;
    await refreshRealAccount();
    showEntry("account", "Application submitted. Your director role is pending approval.");
  } catch (error) {
    showEntry("apply", error?.message || "Unable to submit application.");
  } finally {
    entryBusy = false;
  }
}
async function openDirectorReview(id) {
  if (entryBusy || entryMode !== "account" || !(directorMode() || isPlatformAdmin())) return;
  const actor = realAccount?.user?.id;
  entryBusy = true;
  try {
    const { client } = await getUclAuth();
    const result = await client.rpc("get_director_application_detail", { p_application_id: id });
    if (
      result.error ||
      !result.data ||
      !["pending", "approved", "rejected"].includes(result.data.status)
    )
      throw Error("Application is no longer available for review.");
    if (realAccount?.user?.id !== actor || entryMode !== "account") return;
    const holder = document.createElement("div");
    holder.innerHTML = directorReviewView(result.data);
    const dialog = holder.firstElementChild;
    document.body.append(dialog);
    const close = () => {
      if (!entryBusy) dialog.close();
    };
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.addEventListener("cancel", (e) => {
      if (entryBusy) e.preventDefault();
    });
    dialog.querySelector("#directorReviewClose").addEventListener("click", close);
    dialog.querySelector("#directorReviewCancel").addEventListener("click", close);
    dialog.querySelector("form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (result.data.status !== "pending" || entryBusy || actor !== realAccount?.user?.id) return;
      const decision = e.submitter?.value;
      const note = String(new FormData(e.currentTarget).get("note") || "").trim();
      const status = dialog.querySelector("#directorReviewStatus");
      if (!note || !["approved", "rejected"].includes(decision)) {
        status.textContent = "Enter a decision reason.";
        return;
      }
      entryBusy = true;
      const buttons = [...dialog.querySelectorAll("button")];
      buttons.forEach((b) => (b.disabled = true));
      status.textContent = "Saving decision…";
      let saved = false;
      try {
        const result = await client.rpc("review_director_application", {
          p_application_id: id,
          p_decision: decision,
          p_note: note,
        });
        if (result.error) throw result.error;
        saved = true;
        dialog.close();
        if (realAccount?.user?.id !== actor) return;
        await refreshRealAccount();
        if (realAccount?.user?.id === actor)
          showEntry("account", "Director application " + decision + ".");
      } catch {
        if (saved && realAccount?.user?.id === actor)
          showEntry("account", "Decision saved. Refresh to update the queue.");
        else
          status.textContent =
            "Unable to save the decision. The application may already have been reviewed or your access may have changed.";
      } finally {
        entryBusy = false;
        buttons.forEach((b) => (b.disabled = false));
      }
    });
    dialog.showModal();
  } catch {
    if (realAccount?.user?.id === actor)
      showEntry("account", "Unable to load application details. Refresh the queue and try again.");
  } finally {
    entryBusy = false;
  }
}
/** Search only the selected operator's saved venues; ignore stale form responses. */
function bindVenuePicker(form) {
  const picker = form.querySelector("[data-venue-picker]");
  if (!picker) return;
  const fields = form.elements,
    selected = fields.namedItem("venue_id");
  const info = picker.querySelector("[data-venue-status]");
  const org = () => fields.namedItem("organization_id")?.value || picker.dataset.organization;
  const lockedState =
    form.dataset.competitionCommand === "edit_event" ? picker.dataset.state : null;
  const locationFields = {
    venue: "name",
    venue_address: "street_address",
    city: "city",
    state: "state",
    postal_code: "postal_code",
    time_zone: "time_zone",
  };
  const inScope = (v) =>
    v && v.organization_id === org() && (lockedState === null || v.state === lockedState);
  // The persisted association is already validated by the server. Keep it available
  // even if a later search omits it, without retaining arbitrary stale options.
  let venues =
    lockedState !== null && picker.dataset.selected
      ? [
          {
            id: picker.dataset.selected,
            organization_id: picker.dataset.organization,
            ...Object.fromEntries(
              Object.entries(locationFields).map(([field, key]) => [
                key,
                fields.namedItem(field).value,
              ])
            ),
            state: lockedState,
          },
        ]
      : [];
  let request = 0;
  const search = async () => {
    const organization = org(),
      seq = ++request;
    if (!organization) {
      info.textContent = "Choose an organization first.";
      return;
    }
    info.textContent = "Finding saved venues…";
    try {
      const { client } = await getUclAuth();
      const { data, error } = await client.rpc("competition_venues", {
        p_organization: organization,
        p_search: fields.namedItem("venue_search").value.trim().slice(0, 80),
      });
      if (!form.isConnected || seq !== request || organization !== org()) return;
      if (error || !Array.isArray(data)) throw Error("Unable to load saved venues.");
      const current = venues.find((v) => v.id === selected.value && inScope(v));
      const results = data.filter(inScope);
      venues = [...results];
      if (current && !venues.some((v) => v.id === current.id)) venues.push(current);
      selected.replaceChildren(new Option("Enter a Venue", ""));
      for (const v of venues)
        selected.add(
          new Option(v.name + " · " + v.city + ", " + v.state + " " + v.postal_code, v.id)
        );
      selected.value = current?.id || "";
      info.textContent = results.length
        ? results.length === 50
          ? "50 results. Search to narrow by name or location."
          : results.length + " saved venue" + (results.length === 1 ? "" : "s")
        : "No saved venues found. Enter a new venue below.";
    } catch {
      if (form.isConnected && seq === request)
        info.textContent = "Unable to load venues. You can enter the address manually.";
    }
  };
  picker.querySelector("[data-venue-search]").addEventListener("click", search);
  fields.namedItem("venue_search").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void search();
    }
  });
  fields.namedItem("organization_id")?.addEventListener("change", () => {
    venues = [];
    selected.replaceChildren(new Option("Enter a Venue", ""));
    void search();
  });
  selected.addEventListener("change", () => {
    if (!selected.value) return;
    const v = venues.find((v) => v.id === selected.value);
    // Guard before copying any fields. A disabled state is display-only, never
    // a writable destination for a saved venue selection.
    if (!inScope(v)) {
      selected.value = "";
      info.textContent = "This saved venue is unavailable for this event's organization or state.";
      syncCompetitionForm(form);
      return;
    }
    for (const [field, key] of Object.entries(locationFields)) {
      const control = fields.namedItem(field);
      if (control && !control.disabled) control.value = v[key];
    }
    syncCompetitionForm(form);
  });
  // Editing the copied address intentionally creates/uses a new location instead of silently changing a shared venue.
  const unlinkVenue = () => {
    if (selected.value) {
      selected.value = "";
      info.textContent = "Location changed. Save as a new venue if needed.";
    }
  };
  for (const name of Object.keys(locationFields)) {
    const control = fields.namedItem(name);
    if (!control || control.disabled) continue;
    control.addEventListener("input", unlinkVenue);
    control.addEventListener("change", unlinkVenue);
  }
  if (org()) void search();
}

async function submitCompetitionForm(e) {
  e.preventDefault();
  if (entryBusy || entryMode !== "account" || !directorMode() || !realAccount) return;
  const form = e.currentTarget,
    command = form.dataset.competitionCommand,
    actor = realAccount.user.id,
    route = location.hash;
  const status = form.querySelector(".competition-form-status"),
    button = form.querySelector('button[type="submit"]');
  const eventId = form.dataset.event || (form.dataset.event = crypto.randomUUID());
  const tournamentId =
    command === "create_tournament"
      ? (form.dataset.tournament ||= crypto.randomUUID())
      : form.dataset.tournament || null;
  entryBusy = true;
  button.disabled = true;
  status.textContent = "Saving…";
  try {
    const fields = competitionFields(command, new FormData(form));
    const { client } = await getUclAuth();
    const result = await client.rpc("competition_write", {
      p_command: command,
      p_event: eventId,
      p_tournament: tournamentId,
      p_expected_revision: form.dataset.revision ? Number(form.dataset.revision) : null,
      p_fields: fields,
    });
    if (result.error)
      throw new Error(
        result.error.code === "40001"
          ? "This record has changed. Refresh before saving."
          : result.error.message || "Unable to save."
      );
    if (realAccount?.user.id !== actor || location.hash !== route || entryMode !== "account")
      return;
    const eventPath = "#director/competition/" + eventId;
    navigateDirector(tournamentId ? eventPath + "/tournaments/" + tournamentId : eventPath);
    entryMessage = "Competition changes saved to staging.";
    render();
  } catch (error) {
    if (realAccount?.user.id === actor && location.hash === route)
      status.textContent = error.message || "Unable to save. Refresh before retrying.";
  } finally {
    entryBusy = false;
    button.disabled = false;
  }
}
// Team selection is ephemeral, scoped to the signed-in director and current route.
function updateTeamRegistrationSelection(id, remove = false) {
  if (
    entryBusy ||
    entryMode !== "account" ||
    !directorMode() ||
    !realAccount ||
    parseCompetitionRoute(location.hash)?.view !== "add_participant" ||
    directorOperations?.record?.tournament?.format !== "fixed_doubles"
  )
    return;
  const actor = realAccount.user.id,
    route = location.hash;
  if (
    !teamRegistrationDraft ||
    teamRegistrationDraft.actor !== actor ||
    teamRegistrationDraft.route !== route
  )
    teamRegistrationDraft = { actor, route, players: [] };
  const players = teamRegistrationDraft.players;
  if (remove) teamRegistrationDraft.players = players.filter((p) => p.id !== id);
  else {
    const candidate = directorOperations.candidates?.find((p) => p.id === id);
    if (!candidate || players.length >= 2 || players.some((p) => p.id === id)) return;
    teamRegistrationDraft.players = [
      ...players,
      { id: candidate.id, display_name: candidate.display_name },
    ];
  }
  directorOperations = { ...directorOperations, teamSelection: teamRegistrationDraft.players };
  render();
}

// Seed preview and confirmation use a server-owned plan, never browser-generated assignments.
async function submitSeedPlan(e) {
  e.preventDefault();
  if (entryBusy || entryMode !== "account" || !directorMode() || !realAccount) return;
  const form = e.currentTarget,
    actor = realAccount.user.id,
    route = location.hash;
  const { seedCommand: command, event: eventId, tournament: tournamentId, plan } = form.dataset;
  const status = form.querySelector(".registration-message"),
    button = form.querySelector("button");
  if (command === "lock") {
    const reorder = document.querySelector('form[data-seed-command="reorder"]');
    if (
      reorder &&
      [...new FormData(reorder)].some(([key, value]) => Number(key.slice(5)) !== Number(value))
    ) {
      status.textContent = "Save your manual seed order before locking.";
      return;
    }
    if (
      !window.confirm(
        "Lock this seed preview and close registration? This will not create matches."
      )
    )
      return;
  }
  if (
    command === "generate" &&
    !window.confirm(
      "Generate the elimination bracket from these locked seeds? This does not start scoring."
    )
  )
    return;
  entryBusy = true;
  button.disabled = true;
  status.textContent = "Saving…";
  try {
    const { client } = await getUclAuth();
    const args = { p_event: eventId, p_tournament: tournamentId };
    const result =
      command === "reorder"
        ? await client.rpc("competition_seed_reorder", {
            ...args,
            p_plan: plan,
            p_order: manualSeedOrder(new FormData(form)),
          })
        : command === "generate"
          ? await client.rpc("competition_generate_bracket", args)
          : await client.rpc("competition_seed_write", {
              ...args,
              p_command: command,
              p_plan: plan || null,
            });
    if (result.error || !(command === "generate" ? result.data?.id : result.data?.status))
      throw Error(result.error?.message || "Unable to save competition setup.");
    if (realAccount?.user.id !== actor || location.hash !== route || entryMode !== "account")
      return;
    entryMessage =
      command === "lock"
        ? "Seeds locked."
        : command === "reorder"
          ? "Manual seed order saved."
          : command === "generate"
            ? "Bracket generated."
            : "Seed preview prepared.";
    if (command === "generate") navigateDirector(route + "/bracket");
    else void loadDirectorOperations(client);
  } catch (error) {
    if (realAccount?.user.id === actor && location.hash === route && form.isConnected)
      status.textContent =
        error.message || "Unable to save competition setup. Refresh and try again.";
  } finally {
    entryBusy = false;
    button.disabled = false;
  }
}
async function submitLiveCommand(event) {
  event.preventDefault();
  if (entryBusy || entryMode !== "account" || !directorMode() || !realAccount) return;
  const form = event.currentTarget,
    { liveCommand: command, event: eventId, board, match, version } = form.dataset,
    fd = new FormData(form);
  const actor = realAccount.user.id,
    route = location.hash,
    status = form.querySelector(".registration-message"),
    button = form.querySelector("button");
  if (
    [
      "rounders_start",
      "rounders_finish",
      "pair",
      "revoke",
      "share",
      "share_revoke",
      "release",
      "move_board",
      "freeze_tournament",
      "resume_tournament",
      "forfeit",
      "repair_apply",
      "substitution_apply",
      "correct_throwing_ends",
      "event_close",
      "event_reopen",
      "rounder_forfeit_correct",
    ].includes(command) &&
    !window.confirm(
      {
        rounders_start: "Start rounders and lock the roster and ranking settings?",
        rounders_finish: "Lock standings and generate the elimination bracket?",
        pair: "Issue a new single-use pairing code? Existing tablet access will be revoked.",
        revoke: "Revoke this tablet?",
        share: "Create a private 24-hour spectator code?",
        share_revoke: "Revoke spectator access?",
        release: "Release this board? Saved rounds remain on the match.",
        move_board:
          "Move this match to the selected physical board? The score, saved rounds, players and pause state stay with the match. Tablets remain paired to their physical boards.",
        freeze_tournament: "Pause all scoring and new match assignments for this tournament?",
        resume_tournament: "Resume all tournament scoring and assignments?",
        substitution_apply:
          "Apply this pre-start registration correction and rebuild the listed unplayed bracket slots? No roster changes are allowed once play starts.",
        event_close: "Close the event and revoke all paired board sessions?",
        event_reopen: "Reopen for audited corrections only? Registration remains closed.",
        rounder_forfeit_correct:
          "Correct the Rounders forfeit and recalculate the affected standings? No bags are fabricated.",
        correct_throwing_ends:
          "Correct the recorded throwing ends for the selected registered partners? Team scores and bag counts will not change.",
        repair_apply:
          "Approve this correction and retire all listed dependent matches? Original rounds remain archived; affected games must be replayed.",
        forfeit:
          "Record this forfeit and advance the chosen winner? The original bag ledger remains unchanged.",
      }[command]
    )
  )
    return;
  entryBusy = true;
  button.disabled = true;
  status.textContent = "Saving…";
  try {
    const { client } = await getUclAuth();
    let response;
    if (command === "rounders_start")
      response = await client.rpc("competition_rounders_start", {
        p_event: eventId,
        p_tournament: fd.get("tournament"),
        p_ranking: fd.get("ranking"),
        p_team_size: Number(fd.get("team_size")),
        p_pairing: fd.get("pairing"),
      });
    else if (command === "rounders_finish")
      response = await client.rpc("competition_rounders_finish", {
        p_event: eventId,
        p_tournament: fd.get("tournament"),
      });
    else if (command === "assign_next")
      response = await client.rpc("competition_assign_next", {
        p_event: eventId,
        p_board: board,
        p_match: match,
        p_version: Number(version),
      });
    else if (command === "move_board")
      response = await client.rpc("competition_move_board", {
        p_event: eventId,
        p_source: board,
        p_destination: fd.get("destination_board"),
        p_match: match,
        p_version: Number(version),
        p_reason: fd.get("reason"),
      });
    else if (command === "share" || command === "share_revoke")
      response = await client.rpc("competition_spectator_share", {
        p_event: eventId,
        p_revoke: command === "share_revoke",
      });
    else if (command === "substitution_request") {
      const [entry, participant] = String(fd.get("original_member") || "").split("|");
      if (!entry || !participant || !fd.get("replacement_profile"))
        throw Error("Select both the incorrect player and the replacement.");
      response = await client.rpc("competition_request_substitution", {
        p_event: eventId,
        p_tournament: fd.get("tournament"),
        p_revision: Number(version),
        p_entry: entry,
        p_old_participant: participant,
        p_replacement_profile: fd.get("replacement_profile"),
        p_reason: fd.get("reason"),
      });
    } else if (command === "event_close" || command === "event_reopen") {
      response = await client.rpc("competition_event_lifecycle", {
        p_event: eventId,
        p_revision: Number(version),
        p_command: command.slice(6),
        p_reason: fd.get("reason"),
      });
    } else if (command === "forfeit_repair_request") {
      response = await client.rpc("competition_request_forfeit_repair", {
        p_event: eventId,
        p_tournament: fd.get("tournament"),
        p_match: match,
        p_version: Number(version),
        p_mode: fd.get("mode"),
        p_reason: fd.get("reason"),
      });
    } else if (command === "rounder_forfeit_correct") {
      response = await client.rpc("competition_correct_rounder_forfeit", {
        p_event: eventId,
        p_match: match,
        p_version: Number(version),
        p_mode: fd.get("mode"),
        p_reason: fd.get("reason"),
      });
    } else if (command === "correct_throwing_ends") {
      response = await client.rpc("competition_correct_throwing_ends", {
        p_event: eventId,
        p_match: match,
        p_version: Number(version),
        p_swap_a: fd.has("swap_a"),
        p_swap_b: fd.has("swap_b"),
        p_reason: fd.get("reason"),
      });
    } else if (command === "substitution_apply") {
      response = await client.rpc("competition_apply_substitution", {
        p_event: eventId,
        p_tournament: fd.get("tournament"),
        p_case: fd.get("repair_case"),
        p_reason: fd.get("reason"),
      });
    } else if (command === "repair_winner_request" || command === "repair_roster_request") {
      let proposal = null;
      if (command === "repair_winner_request") {
        proposal = {};
        for (const side of ["a", "b"]) {
          const a = Number(fd.get(side + "_in")),
            b = Number(fd.get(side + "_on"));
          if (
            !Number.isInteger(a) ||
            !Number.isInteger(b) ||
            a < 0 ||
            b < 0 ||
            a + b > 4 ||
            !fd.get(side + "_thrower")
          )
            throw Error("Select actual throwers and valid four-bag counts.");
          proposal[side + "_in"] = a;
          proposal[side + "_on"] = b;
          proposal[side + "_thrower"] = fd.get(side + "_thrower");
        }
      }
      response = await client.rpc("competition_request_repair", {
        p_event: eventId,
        p_tournament: fd.get("tournament"),
        p_match: match,
        p_version: Number(version),
        p_kind: proposal ? "winner" : "roster",
        p_reason: fd.get("reason"),
        p_proposal: proposal,
      });
    } else if (
      ["repair_apply", "repair_reject", "repair_cancel", "repair_manual_review"].includes(command)
    ) {
      response = await client.rpc("competition_review_repair", {
        p_event: eventId,
        p_tournament: fd.get("tournament"),
        p_case: fd.get("repair_case"),
        p_decision: command.slice(7),
        p_reason: fd.get("reason"),
      });
    } else if (["freeze_tournament", "resume_tournament", "forfeit"].includes(command))
      response = await client.rpc("competition_director_control", {
        p_event: eventId,
        p_tournament: fd.get("tournament"),
        p_command: command,
        p_match: match || null,
        p_version: Number(version),
        p_reason: fd.get("reason"),
        p_winner: fd.get("winner") || null,
      });
    else {
      const assignment = String(fd.get("assignment") || "").split("|");
      response = await client.rpc("competition_board_command", {
        p_event: eventId,
        p_command: command,
        p_board: board || null,
        p_match: command === "assign" ? assignment[0] : match || null,
        p_version: command === "assign" ? Number(assignment[1]) : version ? Number(version) : null,
        p_label: fd.get("label") || null,
      });
    }
    if (response.error || !response.data)
      throw Error(response.error?.message || "Action did not commit.");
    if (realAccount?.user.id !== actor || location.hash !== route || entryMode !== "account")
      return;
    if (response.data.pairing_code || response.data.share_code)
      liveInvite = {
        actor,
        route,
        kind: response.data.pairing_code ? "pair" : "share",
        code: response.data.pairing_code || response.data.share_code,
      };
    else if (command === "revoke" || command === "share_revoke") liveInvite = null;
    entryMessage =
      command === "move_board"
        ? "Match moved. Scores and round history preserved."
        : command === "assign_next"
          ? "Recommended match assigned."
          : "Saved.";
    if (command === "rounders_finish") navigateDirector(route.replace(/\/rounders$/, "/bracket"));
    else void loadDirectorOperations(client);
  } catch (error) {
    if (form.isConnected && actor === realAccount?.user.id && route === location.hash)
      status.textContent = error.message || "Unable to save.";
  } finally {
    entryBusy = false;
    button.disabled = false;
  }
}
async function submitDirectorRound(event) {
  event.preventDefault();
  if (entryBusy || entryMode !== "account" || !directorMode() || !realAccount) return;
  const form = event.currentTarget,
    status = form.querySelector(".registration-message"),
    button = form.querySelector("button");
  const actor = realAccount.user.id,
    route = location.hash;
  entryBusy = true;
  button.disabled = true;
  status.textContent = "Saving round…";
  try {
    const request = buildRoundRequest(form, form.dataset.request || crypto.randomUUID());
    const signature = JSON.stringify(request);
    if (form.dataset.sent && form.dataset.sent !== signature)
      throw Error(
        "Earlier save may have succeeded. Retry unchanged or refresh and review the round history."
      );
    form.dataset.request = request.p_request;
    form.dataset.sent = signature;
    form.dataset.dirty = "true";
    const { client } = await getUclAuth();
    const response = await client.rpc("competition_director_round", {
      ...request,
      p_event: form.dataset.event,
    });
    if (response.error || !response.data?.match) {
      if (definitiveScoreError(response.error?.code)) {
        delete form.dataset.request;
        delete form.dataset.sent;
      }
      throw Error(
        response.error?.message || "Round confirmation unavailable. Refresh before re-entering."
      );
    }
    if (actor === realAccount?.user.id && route === location.hash) {
      entryMessage = "Round saved.";
      void loadDirectorOperations(client);
    }
  } catch (error) {
    if (form.isConnected && actor === realAccount?.user.id && route === location.hash)
      status.textContent = error.message || "Round not confirmed. Refresh before retrying.";
  } finally {
    entryBusy = false;
    button.disabled = false;
  }
}
async function submitDirectorCorrection(event) {
  event.preventDefault();
  if (entryBusy || entryMode !== "account" || !directorMode() || !realAccount) return;
  const form = event.currentTarget,
    actor = realAccount.user.id,
    route = location.hash,
    button = event.submitter || form.querySelector("button"),
    winnerRepair = Boolean(event.submitter?.dataset.winnerRepair),
    status = form.querySelector(".registration-message");
  if (
    !confirm(
      winnerRepair
        ? "Preview a winner reversal and affected dependent matches?"
        : "Record this audited round correction?"
    )
  )
    return;
  entryBusy = true;
  button.disabled = true;
  try {
    const request = buildRoundRequest(form, crypto.randomUUID()),
      fd = new FormData(form);
    const { p_request, ...scores } = request;
    const { client } = await getUclAuth();
    const r = winnerRepair
      ? await client.rpc("competition_request_repair", {
          p_event: form.dataset.event,
          p_tournament: form.dataset.tournament,
          p_match: scores.p_match,
          p_version: scores.p_version,
          p_kind: "winner",
          p_reason: String(fd.get("reason") || ""),
          p_proposal: {
            round_number: scores.p_round,
            a_thrower: scores.p_a_thrower,
            b_thrower: scores.p_b_thrower,
            a_in: scores.p_a_in,
            a_on: scores.p_a_on,
            b_in: scores.p_b_in,
            b_on: scores.p_b_on,
          },
        })
      : await client.rpc("competition_correct_recorded_round", {
          ...scores,
          p_event: form.dataset.event,
          p_reason: String(fd.get("reason") || ""),
        });
    if (r.error || !(winnerRepair ? r.data?.id : r.data?.match))
      throw Error(r.error?.message || "Correction was not confirmed.");
    if (actor === realAccount?.user.id && route === location.hash) {
      entryMessage = winnerRepair
        ? "Preview saved. Review the affected matches before applying."
        : "Correction saved to audit history.";
      if (winnerRepair)
        navigateDirector(
          "#director/competition/" +
            form.dataset.event +
            "/tournaments/" +
            form.dataset.tournament +
            "/repairs"
        );
      else void loadDirectorOperations(client);
    }
  } catch (error) {
    if (form.isConnected && actor === realAccount?.user.id && route === location.hash)
      status.textContent = error.message || "Unable to correct round.";
  } finally {
    entryBusy = false;
    button.disabled = false;
  }
}
// Realtime is an invalidation hint; bounded polling repairs missed notifications. Never replace edited forms.
async function pollDirectorLive() {
  const route = location.hash,
    parsed = parseCompetitionRoute(route),
    actor = realAccount?.user?.id,
    seq = directorRequestSeq;
  const key =
    parsed?.view === "boards"
      ? "floor"
      : parsed?.view === "rounders"
        ? "rounders"
        : parsed?.view === "bracket"
          ? "bracket"
          : null;
  if (
    !key ||
    !directorMode() ||
    entryMode !== "account" ||
    entryBusy ||
    livePolling ||
    directorOperations.loading ||
    !directorOperations[key] ||
    document.hidden ||
    document.querySelector(
      ".live-round-form[data-dirty], .live-action[data-dirty], .live-round-form:focus-within, .live-action:focus-within, .live-invite:focus-within"
    )
  )
    return;
  livePolling = true;
  try {
    directorLastLiveRead = Date.now();
    const { client } = await getUclAuth(),
      name =
        key === "floor"
          ? "competition_board_floor"
          : key === "rounders"
            ? "competition_rounders_read"
            : "competition_bracket";
    const args = { p_event: parsed.eventId };
    if (key !== "floor") args.p_tournament = parsed.tournamentId;
    const r = await client.rpc(name, args);
    if (
      seq === directorRequestSeq &&
      actor === realAccount?.user?.id &&
      route === location.hash &&
      entryMode === "account"
    ) {
      if (r.error?.code === "42501") {
        directorOperations = { error: "Workspace unavailable" };
        render();
        return;
      }
      if (r.error || !r.data)
        directorLiveMessage = "Connection interrupted · Last confirmed scores shown";
      else {
        directorLastLiveConfirmed = Date.now();
        directorLiveMessage = "";
      }
      showDirectorLiveStatus();
    }
    if (
      !r.error &&
      r.data &&
      seq === directorRequestSeq &&
      !directorOperations.loading &&
      actor === realAccount?.user?.id &&
      route === location.hash &&
      entryMode === "account" &&
      !entryBusy &&
      !document.querySelector(
        ".live-round-form[data-dirty], .live-action[data-dirty], .live-round-form:focus-within, .live-action:focus-within,.live-invite:focus-within"
      ) &&
      JSON.stringify(r.data) !== JSON.stringify(directorOperations[key])
    ) {
      const viewport = document.querySelector(".comp-bracket-viewport"),
        zoom = document.querySelector("[data-comp-bracket-zoom]");
      const position =
        viewport && zoom
          ? { left: viewport.scrollLeft, top: viewport.scrollTop, zoom: zoom.value }
          : null;
      const openWaves = Array.from(document.querySelectorAll(".live-rounder-wave")).map(
        (el) => el.open
      );
      const heldOpen = document.querySelector("[data-queue-held]")?.open;
      const openMoves = new Set(
        Array.from(
          document.querySelectorAll("[data-move-board][open]"),
          (el) => el.dataset.moveBoard
        )
      );
      directorOperations = { ...directorOperations, [key]: r.data };
      render();
      if (key === "floor") {
        const holds = document.querySelector("[data-queue-held]");
        if (holds) holds.open = Boolean(heldOpen);
        document.querySelectorAll("[data-move-board]").forEach((el) => {
          el.open = openMoves.has(el.dataset.moveBoard);
        });
      }
      if (position) {
        const slider = document.querySelector("[data-comp-bracket-zoom]");
        const nextViewport = document.querySelector(".comp-bracket-viewport");
        if (slider && nextViewport) {
          slider.value = position.zoom;
          slider.dispatchEvent(new Event("input"));
          nextViewport.scrollLeft = position.left;
          nextViewport.scrollTop = position.top;
        }
      }
      if (key === "rounders")
        document.querySelectorAll(".live-rounder-wave").forEach((el, i) => {
          el.open = Boolean(openWaves[i]);
        });
    }
  } catch {
    if (route === location.hash && actor === realAccount?.user?.id) {
      directorLiveMessage = "Connection interrupted · Last confirmed scores shown";
      showDirectorLiveStatus();
    }
  } finally {
    livePolling = false;
  }
}
setInterval(() => {
  if (directorLiveKey()) showDirectorLiveStatus();
  if (
    directorLiveKey() &&
    Date.now() - directorLastLiveRead >= (directorSignalState === "realtime" ? 12000 : 4000)
  )
    directorLiveRefresh.request();
}, 1000);
window.addEventListener("online", () => directorLiveRefresh.request());
window.addEventListener("offline", () => {
  directorLiveMessage = "Offline · Last confirmed scores shown";
  showDirectorLiveStatus();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) directorLiveRefresh.request();
});
// Roster writes use only the authenticated server transaction; never cache a speculative entry.
// A director opts in per tournament; the server validates the reviewed manager
// revision and scope. Never automatically retry a stale setting change.
async function submitPlayerRegistrationSetting(e, scope) {
  e.preventDefault();
  if (entryBusy || entryMode !== "account" || !directorMode() || !realAccount) return;
  const form = e.currentTarget,
    actor = realAccount.user.id,
    route = location.hash;
  if (!form.isConnected || !authIdentity.current(scope) || scope.actor !== actor) return;
  const { event: eventId, tournament: tournamentId, revision, enabled } = form.dataset;
  const button = form.querySelector('button[type="submit"]'),
    status = form.querySelector('[role="status"]');
  const current = () =>
    authIdentity.current(scope) &&
    realAccount?.user?.id === actor &&
    location.hash === route &&
    entryMode === "account" &&
    directorMode();
  entryBusy = true;
  button.disabled = true;
  status.textContent = "Saving registration access…";
  let requireRefresh = false;
  try {
    const { client } = await accountConnection(actor, scope);
    if (!current()) return;
    await setPlayerRegistration(client, {
      eventId,
      tournamentId,
      revision: Number(revision),
      enabled: enabled === "true",
    });
    if (!current()) return;
    entryMessage =
      enabled === "true"
        ? "Player self-registration enabled. Eligible players can find the tournament during its registration window."
        : "Player self-registration disabled. Existing registrations remain unchanged.";
    await loadDirectorOperations(client);
  } catch (error) {
    requireRefresh = true;
    if (current() && form.isConnected)
      status.textContent =
        error?.code === "40001"
          ? "Tournament settings changed. Refresh and review before trying again."
          : "Unable to confirm the registration setting. Refresh the tournament to verify current access.";
  } finally {
    if (authIdentity.current(scope)) {
      entryBusy = false;
      if (button.isConnected) button.disabled = requireRefresh;
    }
  }
}

// Publish/withdraw through the same identity-scoped transport as registration.
async function submitSpectatorPublication(e, scope) {
  e.preventDefault();
  if (entryBusy || entryMode !== "account" || !directorMode() || !realAccount) return;
  const form = e.currentTarget,
    actor = realAccount.user.id,
    route = location.hash;
  const current = () =>
    authIdentity.current(scope) &&
    realAccount?.user?.id === actor &&
    location.hash === route &&
    entryMode === "account" &&
    directorMode();
  if (!form.isConnected || !current() || scope.actor !== actor) return;
  const {
    event: eventId,
    eventRevision,
    eventPublicationVersion,
    tournament,
    tournamentRevision,
    tournamentPublicationVersion,
    published,
  } = form.dataset;
  const enable = published === "true";
  if (
    !window.confirm(
      enable
        ? tournament
          ? "Publish this tournament's confirmed results and public player names for anyone to view?"
          : "Publish this event's name, venue, location and schedule for anyone to view? Tournaments remain private until separately published."
        : tournament
          ? "Withdraw this tournament from public spectator access?"
          : "Withdraw this event and all of its public tournaments? Private spectator codes are unchanged."
    )
  )
    return;
  if (!current() || !form.isConnected) return;
  const button = form.querySelector('button[type="submit"]'),
    status = form.querySelector('[role="status"]');
  entryBusy = true;
  button.disabled = true;
  status.textContent = "Saving publication settings…";
  let requireRefresh = false;
  try {
    const { client } = await accountConnection(actor, scope);
    if (!current()) return;
    await setSpectatorPublication(client, {
      eventId,
      eventRevision: Number(eventRevision),
      eventPublicationVersion: Number(eventPublicationVersion),
      tournamentId: tournament || null,
      tournamentRevision: tournament ? Number(tournamentRevision) : null,
      tournamentPublicationVersion: tournament ? Number(tournamentPublicationVersion) : null,
      published: enable,
    });
    if (!current()) return;
    entryMessage = enable
      ? "Public spectator access published."
      : "Public spectator access withdrawn.";
    await loadDirectorOperations();
  } catch (error) {
    requireRefresh = true;
    if (current() && form.isConnected)
      status.textContent =
        error?.code === "40001"
          ? "Publication settings changed. Refresh and review before trying again."
          : "Unable to confirm publication. Refresh to verify current access.";
  } finally {
    if (authIdentity.current(scope)) {
      entryBusy = false;
      if (button.isConnected) button.disabled = requireRefresh;
    }
  }
}

async function submitRegistration(e, scope) {
  e.preventDefault();
  if (entryBusy || entryMode !== "account" || !directorMode() || !realAccount) return;
  const form = e.currentTarget,
    actor = realAccount.user.id,
    route = location.hash;
  if (!form.isConnected || !authIdentity.current(scope) || scope.actor !== actor) return;
  const {
    registrationCommand: command,
    event: eventId,
    tournament: tournamentId,
    player,
    playerA,
    playerB,
    entry,
    team,
  } = form.dataset;
  const isTeam = team === "true";
  if (
    command === "withdraw" &&
    !window.confirm(
      isTeam
        ? "Withdraw this team from the tournament? Both players remain registered for the event."
        : "Withdraw this player from the tournament? Their event registration will remain."
    )
  )
    return;
  const status = form.querySelector(".registration-message"),
    button = form.querySelector("button");
  entryBusy = true;
  button.disabled = true;
  status.textContent = "Saving…";
  try {
    const { client } = await accountConnection(actor, scope);
    const result = await client.rpc(
      isTeam ? "competition_team_registration_write" : "competition_registration_write",
      {
        p_event: eventId,
        p_tournament: tournamentId,
        p_command: command,
        ...(isTeam
          ? { p_player_a: playerA || null, p_player_b: playerB || null, p_entry: entry || null }
          : { p_player: player }),
      }
    );
    if (result.error || !result.data?.status)
      throw new Error(result.error?.message || "Unable to save registration.");
    if (
      !authIdentity.current(scope) ||
      realAccount?.user.id !== actor ||
      location.hash !== route ||
      entryMode !== "account"
    )
      return;
    const subject = isTeam ? "Team" : "Player";
    const message =
      subject +
      (command === "register"
        ? " registered."
        : command === "check_in"
          ? " checked in."
          : " withdrawn.");
    if (command === "register")
      navigateDirector(
        "#director/competition/" + eventId + "/tournaments/" + tournamentId + "/participants"
      );
    else void loadDirectorOperations(client);
    entryMessage = message;
  } catch (error) {
    if (
      authIdentity.current(scope) &&
      realAccount?.user.id === actor &&
      location.hash === route &&
      form.isConnected
    )
      status.textContent = error.message || "Unable to save registration.";
  } finally {
    if (authIdentity.current(scope)) {
      entryBusy = false;
      if (button.isConnected) button.disabled = false;
    }
  }
}

// Each bounded server batch returns only newly created synthetic account credentials.
async function provisionStagingQA() {
  if (
    entryMode !== "account" ||
    !isPlatformAdmin() ||
    entryBusy ||
    qaProvision?.busy ||
    qaProvision?.credentials.length
  )
    return;
  if (
    !window.confirm(
      "Create up to 41 dedicated, private staging QA accounts? Existing accounts will not be changed. Save the private credentials CSV when it finishes. No password manager is required."
    )
  )
    return;
  const adminId = realAccount.user.id;
  const run = {
    busy: true,
    processed: 0,
    created: 0,
    failed: 0,
    credentials: [],
    failures: {},
    finished: false,
    error: "",
  };
  qaProvision = run;
  entryBusy = true;
  render();
  try {
    const { client } = await getUclAuth();
    for (let batch = 0; batch < 6; batch++) {
      if (realAccount?.user?.id !== adminId || !isPlatformAdmin() || qaProvision !== run) break;
      const result = await client.functions.invoke("phase1-provision", { body: { batch } });
      if (result.error || !Array.isArray(result.data?.results)) {
        run.error = "A batch did not complete. Review staging records before retrying.";
        break;
      }
      for (const item of result.data.results) {
        run.processed++;
        if (item.status === "created" && item.email && item.password && item.id) {
          run.created++;
          run.credentials.push({
            email: item.email,
            password: item.password,
            slot: item.slot,
            id: item.id,
          });
        } else {
          run.failed++;
          const reason = [
            "existing_account",
            "validation_rejected",
            "rate_limited",
            "auth_rejected",
            "unverified_response",
            "request_failed",
          ].includes(item.reason)
            ? item.reason
            : "unknown";
          run.failures[reason] = (run.failures[reason] || 0) + 1;
        }
      }
      if (
        result.data.results.length &&
        result.data.results.every(
          (item) => item.status !== "created" && item.reason !== "existing_account"
        )
      ) {
        run.error =
          "Account creation was rejected. The remaining batches were stopped; review the details before retrying.";
        break;
      }
      if (entryMode === "account") render();
    }
    run.finished = run.processed === 41;
  } catch {
    run.error =
      "Provisioning could not finish. Save any new credentials and review staging records.";
  } finally {
    run.busy = false;
    entryBusy = false;
    if (qaProvision === run && isPlatformAdmin() && realAccount?.user?.id === adminId) {
      try {
        await refreshRealAccount();
      } catch {
        /* The completed batch results remain available. */
      }
      if (entryMode === "account") render();
    }
  }
}
function downloadStagingQACredentials() {
  if (
    !isPlatformAdmin() ||
    entryMode !== "account" ||
    !qaProvision ||
    qaProvision.busy ||
    !qaProvision.credentials.length
  )
    return;
  const content = [
    "Slot,Email,Password,Account ID",
    ...qaProvision.credentials.map((item) =>
      [item.slot, item.email, item.password, item.id].join(",")
    ),
  ].join("\n");
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "ucl-staging-qa-credentials.csv";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function discardStagingQACredentials() {
  if (!isPlatformAdmin() || !qaProvision || qaProvision.busy) return;
  if (
    !window.confirm(
      "Clear the temporary credentials from this tab? Make sure you have saved them securely first."
    )
  )
    return;
  qaProvision.credentials = [];
  render();
}
async function refreshEventWorkspace() {
  if (entryBusy || !realAccount) return;
  entryBusy = true;
  entryDirectorIntent = false;
  try {
    await refreshRealAccount();
  } catch (error) {
    showEntry("account", error?.message || "Unable to refresh account.");
  } finally {
    entryBusy = false;
  }
}
async function signOutReal() {
  if (qaProvision?.busy) return;
  qaProvision = null;
  pendingFavorite = null;
  try {
    const { accounts } = await getUclAuth();
    await accounts.signOut();
    authIdentity.observe(null);
  } catch (error) {
    showEntry("account", error?.message || "Sign-out failed.");
    return;
  }
  ++accountLoadSeq;
  ++stagingRequestSeq;
  realAccount = null;
  clearAccountFavorites();
  realDirectorRoles = [];
  directorOperations = null;
  playerCompetition = null;
  playerStagingStats = null;
  playerRatingCandidate = null;
  ++directorRequestSeq;
  resetDirectorFilters();
  realApplications = [];
  realDraftWorkspace = null;
  realDirectorDirectory = null;
  realAdminOverview = null;
  pendingConfirmationEmail = "";
  entryDirectorIntent = false;
  if (hasAccountRoute()) history.replaceState(null, "", location.pathname + location.search);
  showEntry("landing");
}

function authView() {
  return (
    '<section class="panel demo-auth"><h1>' +
    (authMode === "register" ? "Create demo account" : "Sign in to UCL") +
    "</h1><p>Local demo profiles only. No password or secure authentication is provided.</p>" +
    (authMode === "register"
      ? '<form id="demoSignup"><input class="field" name="name" placeholder="Display name" required maxlength="80"><button class="action primary" type="submit">Create account</button></form>'
      : accounts
          .map(
            (a) =>
              '<button class="demo-account-option" data-action="login:' +
              safe(a.id) +
              '">' +
              safe(a.name) +
              " · " +
              safe(a.role) +
              "</button>"
          )
          .join("")) +
    '<button class="action ghost" data-action="authmode:' +
    (authMode === "register" ? "login" : "register") +
    '">' +
    (authMode === "register" ? "Back to sign in" : "Create account") +
    "</button></section>"
  );
}
function favoriteOwner() {
  if (entryMode === "demo" && accounts.some((a) => a.id === accountId)) return "demo:" + accountId;
  if (
    realAccount?.user?.id &&
    !isPlatformAdmin() &&
    !directorAwaitingAccess() &&
    (entryMode === "account" || (entryMode === "browse" && browserAudience === "member"))
  )
    return "member:" + realAccount.user.id;
  return null;
}
function favoriteTarget(kind, id) {
  id = String(id);
  if (kind === "player") {
    const p = searchableRoster(players, isPublicView() || memberWorkspace() ? [] : accounts).find(
      (p) => String(p.id) === id
    );
    return p
      ? {
          ...p,
          kind,
          id,
          name: p.name,
          detail: [p.city, p.state].filter(Boolean).join(", "),
          route: "playerdetail:" + id,
        }
      : null;
  }
  const groups = isPublicView() || memberWorkspace() ? publicGroups() : state.eventGroups;
  if (kind === "event") {
    const g = groups?.find((x) => String(x.id) === id);
    return g
      ? {
          kind,
          id,
          name: g.name,
          detail: [g.venue, g.city].filter(Boolean).join(" · "),
          route: "eventgroup:" + id,
        }
      : null;
  }
  if (kind === "tournament") {
    const t = event(id);
    return t && groups?.some((g) => childTournaments(state, g.id).some((x) => String(x.id) === id))
      ? {
          kind,
          id,
          name: t.name,
          detail: [t.format, t.city].filter(Boolean).join(" · "),
          route: "event:" + id,
        }
      : null;
  }
  return null;
}
function clearAccountFavorites() {
  favoriteStore = { owner: null, rows: [], ready: false, error: null, service: null };
  favoriteBusy = false;
  pendingRemoval = null;
  const dialog = $("#favoriteRemoveDialog");
  if (dialog?.open) dialog.close();
}
async function loadAccountFavorites(client, owner) {
  if (favoriteStore.owner === owner && favoriteStore.ready) return;
  const store = {
    owner,
    rows: [],
    ready: false,
    error: null,
    service: createAccountFavorites(client),
  };
  favoriteStore = store;
  try {
    store.rows = await store.service.load(owner);
    store.ready = true;
  } catch (error) {
    store.error = error.message;
  }
}
function favoriteRows() {
  const owner = favoriteOwner();
  if (!owner) return [];
  if (owner.startsWith("demo:")) return readFavorites(localStorage, owner);
  return favoriteStore.owner === realAccount?.user?.id && favoriteStore.ready
    ? favoriteStore.rows
    : [];
}
const hasFavorite = (kind, id) => isFavorite(favoriteRows(), kind, id);
function favoritesPage() {
  const owner = favoriteOwner();
  if (!owner)
    return (
      '<div class="spectator-shell"><h1>Favorites</h1><p>Sign in to save players, events and tournaments.</p>' +
      btn("Sign In", "entryaccount", "primary") +
      "</div>"
    );
  if (owner.startsWith("member:") && !favoriteStore.ready)
    return (
      '<div class="spectator-shell favorites-page"><header class="discovery-heading"><h1>Favorites</h1></header><div class="public-empty"><p>' +
      safe(favoriteStore.error || "Loading your Favorites…") +
      "</p>" +
      btn("Try Again", "favoriteretry", "primary") +
      "</div></div>"
    );
  const rows = favoriteRows()
    .map((r) => favoriteTarget(r.kind, r.id))
    .filter(Boolean);
  return renderFavorites(rows, favoriteTab);
}
async function retryFavorites() {
  const actor = realAccount?.user?.id;
  if (!actor || favoriteBusy) return;
  favoriteBusy = true;
  try {
    const { client } = await getUclAuth();
    await loadAccountFavorites(client, actor);
    if (realAccount?.user?.id === actor) {
      render();
      if (favoriteStore.error) favoriteToast(favoriteStore.error);
    }
  } catch {
    favoriteToast("Unable to load your Favorites. Please try again.");
  } finally {
    favoriteBusy = false;
  }
}
function favoriteToast(message) {
  const status = $("#favoriteStatus");
  status.textContent = message;
  status.classList.add("visible");
  clearTimeout(favoriteToastTimer);
  favoriteToastTimer = setTimeout(() => status.classList.remove("visible"), 2000);
}
function updateFavoriteButtons(kind, id, saved) {
  const action = "savefavorite:" + kind + ":" + id;
  for (const button of document.querySelectorAll(".favorite-heart"))
    if (button.dataset.action === action) {
      button.classList.toggle("is-saved", saved);
      button.setAttribute("aria-pressed", String(saved));
      button.setAttribute(
        "aria-label",
        (saved ? "Remove " : "Save ") +
          button.dataset.favoriteName +
          (saved ? " from Favorites" : " to Favorites")
      );
      if (saved) {
        button.classList.remove("heart-pop");
        void button.offsetWidth;
        button.classList.add("heart-pop");
      }
    }
}
function savePreviewFavorite(kind, id) {
  const target = favoriteTarget(kind, id);
  if (!target) return;
  const owner = favoriteOwner();
  if (!owner) {
    pendingFavorite = { kind, id };
    $("#favoriteAuthDialog").showModal();
    return;
  }
  if (favoriteBusy) return;
  if (owner.startsWith("member:") && !favoriteStore.ready) {
    favoriteToast("Unable to load your Favorites. Open Favorites to retry.");
    return;
  }
  if (hasFavorite(kind, id)) {
    pendingRemoval = { kind, id, owner };
    $("#favoriteRemoveMessage").textContent = "Remove " + target.name + " from your Favorites?";
    $("#favoriteRemoveDialog").showModal();
    return;
  }
  void applyFavorite(kind, id, true, owner);
}
async function applyFavorite(kind, id, saved, owner) {
  if (favoriteOwner() !== owner || favoriteBusy) return;
  const store = favoriteStore;
  favoriteBusy = true;
  try {
    if (owner.startsWith("demo:")) {
      if (hasFavorite(kind, id) !== saved) toggleFavorite(localStorage, owner, kind, id);
    } else {
      if (!store.ready || store.owner !== realAccount?.user?.id)
        throw Error("Unable to load your Favorites. Please try again.");
      await store.service.save(store.owner, kind, id, saved);
      store.rows = saved
        ? [{ kind, id: String(id) }, ...store.rows.filter((r) => !isFavorite([r], kind, id))]
        : store.rows.filter((r) => !isFavorite([r], kind, id));
    }
    if (favoriteOwner() === owner) {
      if (page === "favorites" || (memberWorkspace() && playerRoute() === "favorites")) render();
      else updateFavoriteButtons(kind, id, saved);
      favoriteToast(saved ? "Saved to Favorites" : "Removed from Favorites");
    }
  } catch (error) {
    if (favoriteOwner() === owner) favoriteToast(error?.message || "Unable to update Favorites.");
  } finally {
    if (favoriteStore === store) favoriteBusy = false;
  }
}
function cancelFavoriteRemoval() {
  pendingRemoval = null;
  const dialog = $("#favoriteRemoveDialog");
  if (dialog.open) dialog.close();
}
$("#favoriteRemoveCancel").addEventListener("click", cancelFavoriteRemoval);
$("#favoriteRemoveDialog").addEventListener("cancel", (e) => {
  e.preventDefault();
  cancelFavoriteRemoval();
});
$("#favoriteRemoveDialog").addEventListener("click", (e) => {
  if (e.target === e.currentTarget) cancelFavoriteRemoval();
});
$("#favoriteRemoveConfirm").addEventListener("click", () => {
  const target = pendingRemoval;
  cancelFavoriteRemoval();
  if (target) void applyFavorite(target.kind, target.id, false, target.owner);
});
function resumeFavorite() {
  const target = pendingFavorite;
  pendingFavorite = null;
  entryMode = "browse";
  browserAudience = "member";
  accountId = null;
  if (!target || !favoriteTarget(target.kind, target.id)) {
    navigatePlayer("home");
    return;
  }
  if (target.kind === "player") {
    playerDetailId = target.id;
    resetDashboard();
    page = "publicplayer";
  } else if (target.kind === "event") {
    eventGroupId = target.id;
    eventGroupTab = "overview";
    page = "eventgroup";
  } else {
    eventId = target.id;
    tournamentTab = "bracket";
    page = "event";
  }
  render();
  if (!hasFavorite(target.kind, target.id)) savePreviewFavorite(target.kind, target.id);
  window.scrollTo({ top: 0, behavior: "instant" });
}
function dismissFavoritePrompt() {
  const dialog = $("#favoriteAuthDialog");
  if (dialog.open) dialog.close();
  pendingFavorite = null;
}
$("#favoriteAuthClose").addEventListener("click", dismissFavoritePrompt);
$("#favoriteAuthDialog").addEventListener("cancel", (e) => {
  e.preventDefault();
  dismissFavoritePrompt();
});
$("#favoriteAuthDialog").addEventListener("click", (e) => {
  if (e.target === e.currentTarget) dismissFavoritePrompt();
});
document.addEventListener(
  "error",
  (e) => {
    if (e.target.matches?.(".league-player-avatar img")) e.target.hidden = true;
  },
  true
);
const mobileNavMedia = window.matchMedia("(max-width: 780px)");
function closeDrawer(restoreFocus = false) {
  const drawer = $("#mobileNavDrawer");
  publicMenuOpen = false;
  if (drawer?.open) drawer.close();
  document.body.classList.remove("public-menu-open");
  $("#publicMenuToggle")?.setAttribute("aria-expanded", "false");
  if (restoreFocus) $("#publicMenuToggle")?.focus();
}
function placeNavigation() {
  const nav = $("#nav"),
    drawer = $("#mobileNavDrawer");
  if (memberNavigation() && mobileNavMedia.matches && !settingsOrigin) {
    drawer.querySelector(".drawer-inner").append(nav);
  } else {
    closeDrawer();
    $(".topin").insertBefore(nav, $(".header-actions"));
  }
}
mobileNavMedia.addEventListener?.("change", () => {
  closeDrawer();
  // Director/admin navigation is CSS-responsive. Re-rendering this workspace on a
  // breakpoint change would discard unsaved form values (including during screenshots).
  if (entryMode === "account" && !settingsOrigin && (directorMode() || isPlatformAdmin())) return;
  // Public content is CSS-responsive. Only the nav markup and its parent
  // change at this breakpoint; replacing the profile DOM races layout reads
  // and discards focus, chart selections and scroll state.
  if (!settingsOrigin && isPublicView()) {
    placeNavigation();
    $("#nav").innerHTML = publicHeaderNav(page, {
      mobile: mobileNavMedia.matches,
      member: Boolean(favoriteOwner()),
      memberHome: memberPreview(),
    });
    return;
  }
  // Player registration controls also retain unsaved search text and the
  // current review while the navigation moves between desktop and mobile.
  if (!settingsOrigin && memberWorkspace() && playerRoute() === "events") {
    placeNavigation();
    return;
  }
  render();
});
$("#drawerClose").addEventListener("click", () => closeDrawer(true));
$("#mobileNavDrawer").addEventListener("cancel", (e) => {
  e.preventDefault();
  closeDrawer(true);
});
$("#mobileNavDrawer").addEventListener("click", (e) => {
  if (e.target === e.currentTarget) closeDrawer(true);
});
function openDrawer() {
  const drawer = $("#mobileNavDrawer");
  if (!mobileNavMedia.matches || !memberNavigation() || drawer.open) return;
  publicMenuOpen = true;
  document.body.classList.add("public-menu-open");
  $("#publicMenuToggle").setAttribute("aria-expanded", "true");
  drawer.showModal();
  $("#drawerClose").focus();
}
function settingsPage() {
  return (
    '<section class="settings-page"><button type="button" class="settings-back" data-action="settingsback">← Back</button><h1>Settings</h1><section class="panel settings-card"><h2>Appearance</h2><fieldset><legend class="appearance-visually-hidden">Color Theme</legend>' +
    [
      ["light", "Light", "Always use light appearance"],
      ["dark", "Dark", "Always use dark appearance"],
      ["system", "System", "Follow your device appearance"],
    ]
      .map(
        ([v, l, d]) =>
          '<label class="theme-option"><span><strong>' +
          l +
          "</strong><small>" +
          d +
          '</small></span><input type="radio" name="uclTheme" value="' +
          v +
          '"></label>'
      )
      .join("") +
    "</fieldset></section></section>"
  );
}
function snapshotDashboard(kind) {
  return {
    kind,
    page,
    playerDetailId: page === "stats" ? playerId : playerDetailId,
    playerHistoryKind,
    playerHistoryQuery,
    playerHistoryPage,
    playerHistoryFilters: structuredClone(playerHistoryFilters),
    dashboardCards: structuredClone(dashboardCards),
    hiddenProgressionSeries: [...hiddenProgressionSeries],
    dashboardGroup,
    dashboardGroupMetric,
    dashboardGroupSort,
    dashboardGroupPage,
    dashboardTrendMetric,
    dashboardProgressionRange: structuredClone(dashboardProgressionRange),
    statsOpponentQuery,
    statsPartnerQuery,
    scroll: window.scrollY,
  };
}
function pushStatsReturn(kind) {
  statsReturnStack.push(snapshotDashboard(kind));
  history.pushState({ uclStatsDrill: true }, "", location.href);
}
function restoreStatsReturn() {
  const s = statsReturnStack.pop();
  if (!s) return;
  ({
    page,
    playerDetailId,
    playerHistoryKind,
    playerHistoryQuery,
    playerHistoryPage,
    playerHistoryFilters,
    dashboardCards,
    hiddenProgressionSeries,
    dashboardGroup,
    dashboardGroupMetric,
    dashboardGroupSort,
    dashboardGroupPage,
    dashboardTrendMetric,
    dashboardProgressionRange,
    statsOpponentQuery,
    statsPartnerQuery,
  } = s);
  render();
  requestAnimationFrame(() => window.scrollTo({ top: s.scroll, behavior: "instant" }));
}
function returnFromSettings() {
  const y = settingsOrigin?.scroll || 0;
  settingsOrigin = null;
  // The public workspace may already be active on this same hash. Render
  // explicitly before revalidation rather than relying on open() to notify.
  const route = parsePublicEventRoute(location.hash);
  if (route) {
    const same =
      entryMode === "staging" &&
      (route.kind === "players"
        ? stagingTab === "players"
        : stagingTab === "events" &&
          publicEventRoute(publicEvents.state().route) === location.hash);
    handlePublicHash();
    render();
    if (same) {
      if (route.kind === "players") void loadStagingPlayers(stagingSearch);
      else if (route.kind === "following") void spectatorFollowing.refresh();
      else void publicEvents.refresh();
    }
  } else render();
  requestAnimationFrame(() => window.scrollTo({ top: y, behavior: "instant" }));
}
window.addEventListener("hashchange", () => {
  if (settingsOrigin && history.state?.uclSettings) return;
  if (handlePublicHash()) window.scrollTo(0, 0);
  else if (entryMode === "staging" && !hasAccountRoute()) showEntry("landing");
});
window.addEventListener("popstate", () => {
  // Settings shares the originating hash. History state, not the hash alone,
  // determines whether Back closes it or Forward restores it.
  if (history.state?.uclSettings && parsePublicEventRoute(location.hash)) {
    settingsOrigin = { scroll: history.state.scroll || 0 };
    handlePublicHash();
    render();
    window.scrollTo(0, 0);
    return;
  }
  if (settingsOrigin) {
    returnFromSettings();
    return;
  }
  if (handlePublicHash()) return;
  if (realAccount && hasAccountRoute() && directorAwaitingAccess()) showEntry("pending");
  else if (realAccount && hasAccountRoute() && !directorAwaitingAccess()) {
    entryMode = "account";
    resetDirectorFilters();
    if (directorMode()) void loadDirectorOperations();
    else if (memberWorkspace() && playerRoute() === "players") void loadStagingPlayers();
    else render();
  } else if (statsReturnStack.length) restoreStatsReturn();
});
function selectChartPoint(target) {
  const svg = target.closest("svg"),
    line = svg.querySelector(".chart-crosshair"),
    x = target.dataset.chartX;
  line.setAttribute("x1", x);
  line.setAttribute("x2", x);
  line.setAttribute("visibility", "visible");
  svg.querySelectorAll(".chart-point").forEach((p) => p.classList.toggle("selected", p === target));
  svg
    .querySelectorAll(".chart-dot")
    .forEach((p) =>
      p.classList.toggle("selected", Math.abs(+p.getAttribute("cx") - Number(x)) < 0.1)
    );
  const readout = svg.closest(".dashboard-chart").querySelector(".chart-readout");
  readout.querySelector(".progression-date").textContent = target.dataset.chartDate;
  for (const el of readout.querySelectorAll("[data-chart-value]")) {
    const v = target.getAttribute("data-value-" + el.dataset.chartValue.toLowerCase()) || "—";
    el.querySelector("strong").textContent = v;
    const count = el.querySelector(".progression-count");
    if (count)
      count.textContent =
        target.getAttribute("data-count-" + el.dataset.chartValue.toLowerCase()) || "—";
    if (el.dataset.chartValue === "dpr")
      el.dataset.dprSign = Number(v) > 0 ? "positive" : Number(v) < 0 ? "negative" : "neutral";
  }
}
function bindStatCharts() {
  for (const chart of document.querySelectorAll(".round-distribution-chart")) {
    const buttons = chart.querySelectorAll("[data-round-frequency]");
    for (const button of buttons) {
      button.addEventListener("click", () => {
        for (const bar of buttons) bar.setAttribute("aria-pressed", String(bar === button));
        chart.querySelector(".round-distribution-readout").textContent =
          button.dataset.roundFrequency;
      });
    }
  }
  for (const button of document.querySelectorAll("[data-chart-toggle]"))
    button.addEventListener("click", () => {
      const key = button.dataset.chartToggle,
        on = button.getAttribute("aria-pressed") !== "true";
      hiddenProgressionSeries = on
        ? hiddenProgressionSeries.filter((k) => k !== key)
        : [...new Set([...hiddenProgressionSeries, key])];
      button.setAttribute("aria-pressed", String(on));
      const chart = button.closest(".progression-chart");
      for (const el of chart.querySelectorAll("[data-chart-series]"))
        if (el.dataset.chartSeries === key) el.toggleAttribute("hidden", !on);
      for (const el of chart.querySelectorAll("[data-chart-value]"))
        if (el.dataset.chartValue === key) el.toggleAttribute("data-series-off", !on);
      const dpr = chart.querySelector('[data-chart-value="dpr"]');
      if (dpr) {
        const hide =
          hiddenProgressionSeries.includes("ppr") ||
          hiddenProgressionSeries.includes("opponentPpr");
        dpr.toggleAttribute("data-series-off", hide);
      }
    });
  for (const svg of document.querySelectorAll(".interactive-progression")) {
    const points = [...svg.querySelectorAll(".chart-point")];
    let dragging = null;
    const scrub = (e) => {
      const matrix = svg.getScreenCTM();
      if (!matrix) return;
      const x = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse()).x;
      const nearest = points.reduce(
        (best, p) =>
          !best || Math.abs(+p.dataset.chartX - x) < Math.abs(+best.dataset.chartX - x) ? p : best,
        null
      );
      if (nearest) selectChartPoint(nearest);
    };
    svg.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      dragging = e.pointerId;
      try {
        svg.setPointerCapture(e.pointerId);
      } catch {}
      scrub(e);
    });
    svg.addEventListener("pointermove", (e) => {
      if (dragging === e.pointerId) scrub(e);
    });
    const end = (e) => {
      if (dragging === e.pointerId) dragging = null;
    };
    svg.addEventListener("pointerup", end);
    svg.addEventListener("pointercancel", end);
    svg.addEventListener("lostpointercapture", end);
    svg.addEventListener("click", (e) => {
      if (e.detail !== 0) scrub(e);
    });
    svg.addEventListener("keydown", (e) => {
      if (!e.target.matches(".chart-point")) return;
      const i = points.indexOf(e.target);
      if (["ArrowLeft", "ArrowRight", "Home", "End", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        const j =
          e.key === "ArrowLeft"
            ? Math.max(0, i - 1)
            : e.key === "ArrowRight"
              ? Math.min(points.length - 1, i + 1)
              : e.key === "Home"
                ? 0
                : e.key === "End"
                  ? points.length - 1
                  : i;
        points[j].focus();
        selectChartPoint(points[j]);
      }
    });
  }
}
function render() {
  if (!followingActive()) spectatorFollowing.sync(null, false);
  if (entryMode !== "staging" || stagingTab !== "events") publicEvents.close();
  registrationWorkspace.sync(
    !settingsOrigin && memberWorkspace() && playerRoute() === "events" ? realAccount.user.id : null
  );
  updateDirectorLiveSubscription();
  queueMicrotask(showDirectorLiveStatus);
  if (entryMode !== "account" || !(directorMode() || isPlatformAdmin()))
    $("#uclDirectorReview")?.remove();
  // A native select/date picker must not retain focus on a detached element during a render.
  if (document.activeElement?.matches('select,input[type="date"],input[type="month"]'))
    document.activeElement.blur();
  document.body.classList.toggle(
    "entry-admin",
    !settingsOrigin && entryMode === "account" && (isPlatformAdmin() || directorMode())
  );
  document.body.classList.toggle(
    "entry-player",
    !settingsOrigin && entryMode === "account" && !isPlatformAdmin() && !directorMode()
  );
  document.body.classList.toggle("settings-screen", Boolean(settingsOrigin));
  if (settingsOrigin) {
    closeDrawer();
    $("#nav").innerHTML = "";
    $("#view").innerHTML = settingsPage();
    applyTheme();
    return;
  }
  placeNavigation();
  const gate = entryMode !== "browse" && entryMode !== "demo";
  document.body.classList.toggle("entry-screen", gate && !memberWorkspace());
  document.body.classList.toggle("entry-browser", entryMode === "browse" || memberWorkspace());
  if (memberWorkspace()) {
    document.body.classList.remove(
      "in-tournament",
      "bracket-mode",
      "board-kiosk",
      "scoreboard-active"
    );
  }
  document.body.classList.toggle("entry-demo", entryMode === "demo");
  const member = memberWorkspace() || memberPreview();
  const demo = entryMode === "demo";
  const name = demo
    ? accounts.find((a) => a.id === accountId)?.name
    : member
      ? realAccount.profile?.display_name
      : "";
  const avatar = document.querySelector(".top .avatar");
  if (avatar) {
    avatar.hidden = !name;
    avatar.textContent = name
      ? name
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((n) => n[0]?.toUpperCase())
          .join("")
      : "";
  }
  const accountButton = document.querySelector(".top button.account");
  accountButton?.setAttribute(
    "aria-label",
    demo ? "Demo profile" : member ? "My Profile" : "Sign In to UCL"
  );
  const accountLabel = document.querySelector(".top .accountlabel");
  if (accountLabel) accountLabel.textContent = demo ? "Profile" : member ? "Profile" : "Sign In";
  const menuToggle = $("#publicMenuToggle");
  if (menuToggle) {
    menuToggle.hidden = !memberNavigation();
    menuToggle.setAttribute("aria-expanded", String(publicMenuOpen));
  }
  document.body.classList.toggle("public-menu-open", memberNavigation() && publicMenuOpen);
  const publicHomeLabel = member
    ? "Player Dashboard"
    : isPublicView()
      ? "Spectator Home"
      : "UCL Home";
  document.querySelector(".top .brand")?.setAttribute("aria-label", publicHomeLabel);
  document.querySelector(".top .homeicon")?.setAttribute("aria-label", publicHomeLabel);
  if (gate) {
    if (batteryReporterStop) {
      batteryReporterStop();
      batteryReporterStop = null;
      batteryReporterStation = null;
    }
    if (batteryViewTimer != null) {
      window.clearInterval?.(batteryViewTimer);
      batteryViewTimer = null;
    }
    $("#nav").innerHTML = memberWorkspace() ? playerHeaderNav(playerRoute()) : "";
    $("#view").innerHTML =
      entryMode === "account"
        ? accountView({
            profile: realAccount?.profile,
            roles: realDirectorRoles,
            applications: realApplications,
            message: entryMessage,
            draftWorkspace: realDraftWorkspace,
            adminOverview: realAdminOverview,
            isAdmin: isPlatformAdmin(),
            adminPage: currentAdminPage(),
            directorPage: currentDirectorPage(),
            directorDirectory: realDirectorDirectory,
            playerMode: !directorMode(),
            operations: directorOperations,
            directorFilters,
            playerCompetition,
            registrationWorkspace: registrationWorkspace.state(),
            playerStagingStats,
            playerRatingCandidate,
            playerPage: playerRoute(),
            playerDirectory: {
              players: stagingPlayers,
              search: stagingSearch,
              loading: stagingLoading,
              error: stagingError,
            },
            favoritesHtml:
              memberWorkspace() && playerRoute() === "favorites" ? favoritesPage() : "",
            qaSetup:
              isPlatformAdmin() && qaProvision
                ? {
                    busy: qaProvision.busy,
                    processed: qaProvision.processed,
                    created: qaProvision.created,
                    failed: qaProvision.failed,
                    existing: qaProvision.failures?.existing_account || 0,
                    finished: qaProvision.finished,
                    error: qaProvision.error,
                    failureSummary:
                      Object.entries(qaProvision.failures || {})
                        .map(([reason, count]) => {
                          const labels = {
                            existing_account: "Already Exists",
                            validation_rejected: "Validation Rejected",
                            rate_limited: "Rate Limited",
                            auth_rejected: "Auth Rejected",
                            unverified_response: "Response Unverified",
                            request_failed: "Request Failed",
                            unknown: "Unknown Failure",
                          };
                          return count + " " + labels[reason];
                        })
                        .join(" · ") +
                      (qaProvision.failed && !qaProvision.created && !qaProvision.busy
                        ? ". No credentials to download because no new accounts were created."
                        : ""),
                    hasCredentials: qaProvision.credentials.length > 0,
                  }
                : null,
          })
        : entryMode === "staging"
          ? stagingDirectoryView({
              tab:
                stagingTab === "events" && publicEvents.state().route.kind === "player"
                  ? "players"
                  : stagingTab,
              players: stagingPlayers,
              search: stagingSearch,
              loading: stagingLoading,
              error: stagingError,
              signedIn: Boolean(realAccount),
              followingHtml:
                stagingTab === "following"
                  ? renderFollowing(
                      spectatorFollowing.state(),
                      followingSignedIn(),
                      spectatorAuthRestoring
                    )
                  : null,
              eventsHtml:
                stagingTab === "events" ? renderPublicEventWorkspace(publicEvents.state()) : null,
            })
          : entryMode === "pending"
            ? directorPendingView({ applications: realApplications, message: entryMessage })
            : entryMode === "apply"
              ? directorApplicationView(entryMessage, realDirectorRoles)
              : entryMode === "restoring"
                ? '<section class="entry-workspace" role="status"><h1>Restoring Your Session</h1><p>Please wait…</p></section>'
                : entryView(entryMode, entryMessage, entryDirectorIntent);
    bindPasswordToggles($("#view"));
    if (memberWorkspace() && playerRoute() === "events") registrationWorkspace.bind($("#view"));
    document.querySelectorAll("form[data-spectator-publication]").forEach((form) => {
      const scope = authIdentity.capture(realAccount?.user?.id);
      form.addEventListener("submit", (event) => submitSpectatorPublication(event, scope));
    });
    document
      .querySelectorAll("[data-spectator-publication-refresh]")
      .forEach((button) => button.addEventListener("click", () => void loadDirectorOperations()));
    document.querySelectorAll("form[data-player-reg-setting]").forEach((form) => {
      const scope = authIdentity.capture(realAccount?.user?.id);
      form.addEventListener("submit", (event) => submitPlayerRegistrationSetting(event, scope));
    });
    document
      .querySelectorAll("[data-player-reg-director-refresh]")
      .forEach((button) => button.addEventListener("click", () => void loadDirectorOperations()));
    const confirm = $("#uclAuthForm [name=confirmPassword]");
    if (confirm) {
      const pw = $("#uclAuthForm [name=password]");
      const validate = () =>
        confirm.setCustomValidity(
          confirm.value && confirm.value !== pw.value ? "Passwords must match." : ""
        );
      confirm.addEventListener("input", validate);
      pw.addEventListener("input", validate);
    }
    $("#uclAuthForm")?.addEventListener("submit", submitEntryAuth);
    $("#uclResetForm")?.addEventListener("submit", submitEntryReset);
    $("#uclUpdatePasswordForm")?.addEventListener("submit", submitEntryUpdatePassword);
    $("#uclDirectorApplyForm")?.addEventListener("submit", submitDirectorApplication);
    document.querySelectorAll("form[data-competition-command]").forEach((form) => {
      syncCompetitionForm(form);
      bindVenuePicker(form);
      form.addEventListener("change", () => syncCompetitionForm(form));
      form.addEventListener("input", () => syncCompetitionForm(form));
      form.addEventListener("submit", submitCompetitionForm);
    });
    document.querySelector("[data-comp-bracket-zoom]")?.addEventListener("input", (event) => {
      const extent = document.querySelector(".comp-bracket-extent"),
        map = extent?.firstElementChild;
      if (!extent || !map) return;
      const scale = Number(event.target.value) / 100;
      extent.style.width = Number(extent.dataset.width) * scale + "px";
      extent.style.height = Number(extent.dataset.height) * scale + "px";
      map.style.transform = "scale(" + scale + ")";
    });
    document.querySelectorAll("form[data-live-command]").forEach((form) => {
      form.addEventListener("submit", submitLiveCommand);
      form.addEventListener("input", () => (form.dataset.dirty = "true"));
    });
    document.querySelectorAll("form[data-live-correction]").forEach((form) => {
      form.addEventListener("submit", submitDirectorCorrection);
      form.addEventListener("input", () => (form.dataset.dirty = "true"));
    });
    document.querySelectorAll("form[data-live-score=director]").forEach((form) => {
      form.addEventListener("submit", submitDirectorRound);
      form.addEventListener("input", () => (form.dataset.dirty = "true"));
    });
    document
      .querySelector("[data-live-refresh]")
      ?.addEventListener("click", () => void loadDirectorOperations());
    document.querySelector("[data-live-copy]")?.addEventListener("click", async () => {
      const input = document.querySelector(".live-invite input");
      if (input) {
        input.select();
        try {
          await navigator.clipboard.writeText(input.value);
        } catch {
          /* selected for manual copy */
        }
      }
    });
    document
      .querySelectorAll("form[data-seed-command]")
      .forEach((form) => form.addEventListener("submit", submitSeedPlan));
    document.querySelectorAll("form[data-registration-command]").forEach((form) => {
      const scope = authIdentity.capture(realAccount?.user?.id);
      form.addEventListener("submit", (event) => submitRegistration(event, scope));
    });
    document
      .querySelectorAll("[data-team-select]")
      .forEach((button) =>
        button.addEventListener("click", () =>
          updateTeamRegistrationSelection(button.dataset.teamSelect)
        )
      );
    document
      .querySelectorAll("[data-team-remove]")
      .forEach((button) =>
        button.addEventListener("click", () =>
          updateTeamRegistrationSelection(button.dataset.teamRemove, true)
        )
      );
    $("#directorFilterForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const values = new FormData(e.currentTarget);
      directorFilters = {
        status: String(values.get("status") || "all"),
        search: String(values.get("search") || "")
          .trim()
          .slice(0, 80),
        sort: String(values.get("sort") || "newest"),
        offset: 0,
      };
      void loadDirectorOperations();
    });
    if (entryMode === "staging" && stagingTab === "events")
      bindPublicEventWorkspace($("#view"), publicEvents);
    if (entryMode === "staging") syncFollowing();
    $("#uclStagingSearch")?.addEventListener("submit", (e) => {
      e.preventDefault();
      void openStagingDirectory(
        "players",
        String(new FormData(e.currentTarget).get("search") || "")
      );
    });
    return;
  }
  if (page !== "boardcenter" && batteryViewTimer != null) {
    window.clearInterval?.(batteryViewTimer);
    batteryViewTimer = null;
  }
  if (page !== "boardtablet" && batteryReporterStop) {
    batteryReporterStop();
    batteryReporterStop = null;
    batteryReporterStation = null;
  }
  if (!isPublicView() && !accounts.some((a) => a.id === accountId)) {
    document.body.classList.remove("in-tournament");
    $("#nav").innerHTML = "";
    $("#view").innerHTML = authView();
    $("#demoSignup")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = String(new FormData(e.currentTarget).get("name") || "").trim();
      if (!name) return;
      const id = "demo-" + Date.now();
      accounts.push({ id, name, role: "player", playerId: 1 });
      localStorage.setItem(accountKey, JSON.stringify(accounts));
      accountId = id;
      localStorage.setItem(sessionKey, id);
      page = "home";
      render();
    });
    return;
  }
  document.body.classList.toggle("scoreboard-active", page === "game" && Boolean(practice));
  document.body.classList.toggle("in-tournament", page === "event");
  document.body.classList.toggle("bracket-mode", page === "event" && tournamentTab === "bracket");
  document.body.classList.toggle("board-kiosk", page === "boardtablet");
  const tabs =
    page === "event" && event(eventId)?.status === "Upcoming"
      ? [["bracket", "Roster"]]
      : page === "event"
        ? [
            ["bracket", "Bracket"],
            ["scores", "Scores"],
            ["stats", "Stats"],
            ["standings", "Standings"],
          ]
        : [
            ["home", "Dashboard"],
            ["events", "Tournaments"],
            ["players", "Players"],
            ["stats", "Statistics"],
            ["favorites", "Favorites"],
          ];
  $("#nav").innerHTML = isPublicView()
    ? publicHeaderNav(page, {
        mobile: mobileNavMedia.matches,
        member: Boolean(favoriteOwner()),
        memberHome: memberPreview(),
      })
    : tabs
        .map(
          ([id, t]) =>
            '<button class="' +
            ((
              page === "event"
                ? tournamentTab === id
                : page === id ||
                  (id === "events" && ["eventgroup", "mytournaments"].includes(page)) ||
                  (id === "players" && ["publicplayer", "leaderboard"].includes(page))
            )
              ? "active"
              : "") +
            '" data-action="' +
            (page === "event" ? "tournamenttab:" : "page:") +
            id +
            '">' +
            t +
            "</button>"
        )
        .join("") + (page !== "event" && page !== "boardtablet" ? equipmentMenu(page) : "");
  $("#view").innerHTML =
    page === "favorites"
      ? favoritesPage()
      : page === "equipmentbags"
        ? renderBags(equipmentFilters())
        : page === "equipmentcompany"
          ? renderCompany(equipmentCompanyId, equipmentFilters())
          : page === "equipmentboards"
            ? renderBoards()
            : isPublicView() && ["spectatorhome", "events", "players"].includes(page)
              ? publicDiscovery()
              : page === "home" && !isPublicView()
                ? home()
                : page === "events"
                  ? isPublicView()
                    ? spectatorEvents(publicGroups(), {
                        status: spectatorStatus,
                        query: spectatorQuery,
                      })
                    : tournamentsPage()
                  : page === "mytournaments"
                    ? myTournamentPage()
                    : page === "event"
                      ? isPublicView()
                        ? publicTournamentPage()
                        : eventPage()
                      : page === "stats"
                        ? stats()
                        : page === "profile"
                          ? profile()
                          : page === "matchhistory"
                            ? matchHistoryPage()
                            : page === "leaderboard"
                              ? leaderboardPage()
                              : page === "players"
                                ? playersDashboard()
                                : page === "eventgroup"
                                  ? eventGroupPage()
                                  : page === "boardcenter"
                                    ? boardCenter()
                                    : page === "boardtablet"
                                      ? tabletView()
                                      : page === "directorcorrections"
                                        ? directorCorrectionsPage()
                                        : page === "tournamentstudio"
                                          ? tournamentStudioPage()
                                          : page === "boardflex"
                                            ? directorBoardFlexPage()
                                            : page === "publicplayerhistory"
                                              ? publicPlayerProfile(true)
                                              : page === "publicplayer"
                                                ? publicPlayerProfile()
                                                : page === "director"
                                                  ? director()
                                                  : page === "match"
                                                    ? matchPage()
                                                    : page === "game"
                                                      ? gameMode()
                                                      : page === "practice"
                                                        ? practiceDashboard()
                                                        : page === "practicestats"
                                                          ? practiceStats()
                                                          : page === "practicesessions"
                                                            ? practiceSessions()
                                                            : page === "practicedetail"
                                                              ? practiceSessionDetail(
                                                                  practiceHistory.find(
                                                                    (p) => p.id === practiceDetailId
                                                                  )
                                                                )
                                                              : isPublicView()
                                                                ? tournamentsPage()
                                                                : home();
  if (memberPreview()) {
    $("#view").insertAdjacentHTML(
      "afterbegin",
      '<div class="member-preview-notice member-preview-banner"><strong>QA Preview</strong><button class="public-link" data-action="page:spectatorhome">Return to Player Dashboard</button></div>'
    );
  }
  if (isPublicView() && !page.startsWith("equipment"))
    $("#view").insertAdjacentHTML(
      "beforeend",
      publicNotice(browserAudience === "member" && Boolean(realAccount))
    );
  if (isPublicView()) {
    for (const node of $("#view").querySelectorAll("[data-action]")) {
      const [type, ...rest] = String(node.dataset.action || "").split(":");
      if (!publicActionAllowed(type, rest.join(":"))) node.remove();
    }
    for (const form of $("#view").querySelectorAll("form")) {
      if (!form.id || !["directoryFilterForm", "hubFilterForm"].includes(form.id))
        form.querySelector('button[type="submit"]')?.remove();
    }
  }
  for (const control of document.querySelectorAll("[data-card-filter]"))
    control.addEventListener("change", (e) => {
      const [card, key] = control.dataset.cardFilter.split(":");
      dashboardCards[card] = { ...dashboardCards[card], [key]: e.target.value };
      if (card === "compare") dashboardGroupPage = 1;
      const y = window.scrollY;
      render();
      window.scrollTo({ top: y, behavior: "instant" });
    });
  bindStatCharts();
  for (const [id, k] of [
    ["#statsProgressFrom", "from"],
    ["#statsProgressTo", "to"],
  ])
    $(id)?.addEventListener("change", (e) => {
      const v = e.target.value;
      if (!/^\d{4}-\d{2}$/.test(v)) return;
      dashboardProgressionRange = {
        ...progressionWindow(dashboardData, dashboardProgressionRange),
        [k]: v,
      };
      if (dashboardProgressionRange.from > dashboardProgressionRange.to)
        dashboardProgressionRange[k === "from" ? "to" : "from"] = v;
      const y = window.scrollY;
      render();
      window.scrollTo({ top: y, behavior: "instant" });
    });
  for (const [id, k] of [
    ["#historyFrom", "from"],
    ["#historyTo", "to"],
    ["#historyFormat", "format"],
    ["#historyResult", "result"],
  ])
    $(id)?.addEventListener("change", (e) => {
      playerHistoryFilters = { ...playerHistoryFilters, [k]: e.target.value };
      if (
        playerHistoryFilters.from &&
        playerHistoryFilters.to &&
        playerHistoryFilters.from > playerHistoryFilters.to
      )
        playerHistoryFilters[k === "from" ? "to" : "from"] = e.target.value;
      playerHistoryPage = 1;
      render();
    });
  for (const [id, set] of [
    ["#statsGroupBy", (v) => (dashboardGroup = v)],
    ["#statsGroupMetric", (v) => (dashboardGroupMetric = v)],
    ["#statsGroupSort", (v) => (dashboardGroupSort = v)],
    ["#statsTrendMetric", (v) => (dashboardTrendMetric = v)],
  ])
    $(id)?.addEventListener("change", (e) => {
      set(e.target.value);
      if (id !== "#statsTrendMetric") dashboardGroupPage = 1;
      const y = window.scrollY;
      render();
      window.scrollTo({ top: y, behavior: "instant" });
    });
  for (const [selector, set] of [
    ["#scoreSearch", (v) => (scoreSearch = v)],
    ["#statsSearch", (v) => (statsSearch = v)],
    ["#myTournamentSearch", (v) => (myTournamentSearch = v)],
    ["#matchHistorySearch", (v) => (matchHistorySearch = v)],
    [
      "#leaderboardSearch",
      (v) => {
        leaderboardQuery = v;
        leaderboardLimit = 25;
      },
    ],
    [
      "#hubPlayerSearch",
      (v) => {
        playersHubQuery = v;
        spectatorPlayerPage = 1;
      },
    ],
    ["#eventScoresSearch", (v) => (eventScoresSearch = v)],
    [
      "#spectatorEventSearch",
      (v) => {
        spectatorQuery = v;
        spectatorEventPage = 1;
      },
    ],
    ["#equipmentSearch", (v) => (equipmentQuery = v)],
    [
      "#spectatorOrigin",
      (v) => {
        spectatorOrigin = v;
        spectatorEventPage = 1;
      },
    ],
    [
      "#playerHistorySearch",
      (v) => {
        playerHistoryQuery = v;
        playerHistoryPage = 1;
      },
    ],
    [
      "#historyLocation",
      (v) => {
        playerHistoryFilters.location = v;
        playerHistoryPage = 1;
      },
    ],
    ["#statsOpponentSearch", (v) => (statsOpponentQuery = v)],
    ["#statsPartnerSearch", (v) => (statsPartnerQuery = v)],
  ]) {
    $(selector)?.addEventListener("input", (e) => {
      set(e.target.value);
      const n = e.target.selectionStart;
      render();
      const field = $(selector);
      field?.focus();
      field?.setSelectionRange(n, n);
    });
  }
  for (const [id, key] of [
    ["#practiceThrowerA", "throwerA"],
    ["#practiceThrowerB", "throwerB"],
  ])
    $(id)?.addEventListener("change", (e) => {
      practiceEntry[key] = e.target.value === "" ? null : Number(e.target.value);
    });
  for (const [id, key] of [
    ["#directorySearch", "tournamentDirectoryQuery"],
    ["#directoryCity", "tournamentDirectoryCity"],
    ["#directoryDate", "tournamentDirectoryDate"],
    ["#directoryStatus", "tournamentDirectoryStatus"],
    ["#directorySort", "tournamentDirectorySort"],
    ["#directoryLimit", "tournamentDirectoryLimit"],
  ])
    $(id)?.addEventListener(
      id === "#directorySearch" || id === "#directoryCity" ? "input" : "change",
      (e) => {
        const v = e.target.value;
        if (key === "tournamentDirectoryQuery") tournamentDirectoryQuery = v;
        else if (key === "tournamentDirectoryCity") tournamentDirectoryCity = v;
        else if (key === "tournamentDirectoryDate") tournamentDirectoryDate = v;
        else if (key === "tournamentDirectoryStatus") tournamentDirectoryStatus = v;
        else if (key === "tournamentDirectorySort") tournamentDirectorySort = v;
        else tournamentDirectoryLimit = Number(v);
        tournamentDirectoryPage = 0;
        const pos = e.target.selectionStart;
        render();
        const next = $(id);
        if (next && (id === "#directorySearch" || id === "#directoryCity")) {
          next.focus();
          next.setSelectionRange(pos, pos);
        }
      }
    );
  $("#practiceStatsFormat")?.addEventListener("change", (e) => {
    practiceStatsFormat = e.target.value;
    render();
  });
  $("#statsFormat")?.addEventListener("change", (e) => {
    statsFormat = e.target.value;
    render();
  });
  for (const [id, set] of [
    [
      "#spectatorRadius",
      (v) => {
        spectatorRadius = v;
        spectatorEventPage = 1;
      },
    ],
    [
      "#publicPlayerState",
      (v) => {
        publicPlayerState = v;
        publicPlayerCity = "all";
        spectatorPlayerPage = 1;
      },
    ],
    [
      "#publicPlayerCity",
      (v) => {
        publicPlayerCity = v;
        spectatorPlayerPage = 1;
      },
    ],
    ["#equipmentSlow", (v) => (equipmentSlow = v)],
    ["#equipmentFast", (v) => (equipmentFast = v)],
    ["#equipmentMaterial", (v) => (equipmentMaterial = v)],
  ])
    $(id)?.addEventListener("change", (e) => {
      set(e.target.value);
      render();
    });
  $("#leaderboardState")?.addEventListener("change", (e) => {
    leaderboardState = e.target.value;
    leaderboardCity = "all";
    leaderboardLimit = 25;
    render();
  });
  $("#leaderboardCity")?.addEventListener("change", (e) => {
    leaderboardCity = e.target.value;
    leaderboardLimit = 25;
    render();
  });
  document.querySelectorAll('input[name="mode"]').forEach((el) =>
    el.addEventListener("change", () => {
      const f = $("#opponentField");
      if (f) f.hidden = document.querySelector('input[name="mode"]:checked')?.value === "solo";
    })
  );
  document.querySelectorAll("#practiceNames .guest-choice input").forEach((c) =>
    c.addEventListener("change", () => {
      const parent = c.closest(".practice-name");
      parent.querySelector(".guest-name").hidden = !c.checked;
      parent.querySelector(".player-search").hidden = c.checked;
    })
  );
  function updatePracticeFields() {
    const mode = document.querySelector('input[name="mode"]:checked')?.value || "versus";
    document.querySelectorAll(".practice-name").forEach((el, i) => {
      el.hidden = mode === "solo" ? i > 0 : mode === "versus" ? i > 1 : false;
      el.querySelector(".guest-name").hidden = !el.querySelector(".guest-choice input").checked;
      el.querySelector(".player-search").hidden = el.querySelector(".guest-choice input").checked;
    });
  }
  document
    .querySelectorAll('input[name="mode"]')
    .forEach((el) => el.addEventListener("change", updatePracticeFields));
  updatePracticeFields();
  document.querySelectorAll(".player-search").forEach((input) =>
    input.addEventListener("input", () => {
      let box = input.parentElement.querySelector(".player-suggestions");
      if (!box) {
        box = document.createElement("div");
        box.className = "player-suggestions";
        input.after(box);
      }
      const q = input.value.trim().toLowerCase();
      box.innerHTML = q
        ? players
            .filter((p) => p.name.toLowerCase().includes(q))
            .slice(0, 6)
            .map(
              (p) =>
                '<button type="button" data-player-name="' +
                safe(p.name) +
                '">' +
                safe(p.name) +
                "</button>"
            )
            .join("")
        : "";
      box.querySelectorAll("button").forEach((b) =>
        b.addEventListener("click", () => {
          input.value = b.dataset.playerName;
          box.innerHTML = "";
        })
      );
    })
  );
  $("#practiceForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = new FormData(e.target),
      mode = String(d.get("mode") || "versus"),
      count = mode === "solo" ? 1 : mode === "doubles" ? 4 : 2;
    const names = [];
    const ids = [];
    for (let i = 0; i < count; i++) {
      const guest = d.get("guest" + i) === "on",
        typed = String(d.get("playerSearch" + i) || "").trim(),
        found = players.find((p) => p.name.toLowerCase() === typed.toLowerCase()),
        id = guest ? null : found?.id,
        name = guest ? String(d.get("guestname" + i) || "").trim() : found?.name;
      if (!name) return alert("Choose a registered player from search, or select Guest write-in");
      names.push(name);
      ids.push(id);
    }
    practice = {
      id: "practice-" + Date.now(),
      created: Date.now(),
      completed: false,
      mode,
      a: mode === "doubles" ? names.slice(0, 2).join(" / ") : names[0],
      b: mode === "doubles" ? names.slice(2).join(" / ") : names[1] || "",
      playerIds: ids,
      playerNames: names,
      first: null,
      rounds: [],
    };
    practiceEntry = { a: null, b: null, side: null, chooseFirst: mode !== "solo", view: 1 };
    syncPractice();
    render();
  });
  $("#practiceRound")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = new FormData(e.target),
      a = Number(d.get("a")),
      b = Number(d.get("b"));
    if (!isValidRoundScore(a) || !isValidRoundScore(b))
      return alert("Enter a valid four-bag score (0–10 or 12).");
    practice.rounds.push({ a, b });
    render();
  });
  $("#eventSearch")?.addEventListener("input", (e) => {
    filter = e.target.value;
    const n = e.target.selectionStart;
    render();
    $("#eventSearch")?.focus();
    $("#eventSearch")?.setSelectionRange(n, n);
  });
  $("#bracketZoomSlider")?.addEventListener("input", (e) => {
    bracketZoom = Number(e.target.value) / 100;
    const map = document.querySelector(".spatialmap");
    if (map) map.style.transform = "scale(" + bracketZoom + ")";
    const label = e.target.nextElementSibling;
    if (label) label.textContent = Math.round(bracketZoom * 100) + "%";
  });
  const lookup = $("#bracketPlayerSearch"),
    suggestions = $("#playerSuggestions");
  if (lookup) {
    lookup.addEventListener("input", (e) => {
      bracketSearch = e.target.value;
      followedPlayer = null;
      const q = bracketSearch.toLowerCase().trim();
      suggestions.innerHTML = q
        ? event(eventId)
            .ids.filter((id) => person(id).toLowerCase().includes(q))
            .map(
              (id) => '<button data-action="follow:' + id + '">' + safe(person(id)) + "</button>"
            )
            .join("")
        : "";
    });
  }
  $("#playerFilter")?.addEventListener("change", (e) => {
    const id = Number(e.target.value);
    if (id) follow(id);
  });
  $("#floorEventSelect")?.addEventListener("change", (e) => {
    floorEventId = e.target.value;
    render();
  });
  $("#boardRoundForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = new FormData(e.target);
    try {
      const result = submitStationRound(state, {
        stationId: String(d.get("stationId") || ""),
        matchId: String(d.get("matchId") || ""),
        expectedRound: Number(d.get("expectedRound")),
        aIn: Number(d.get("aIn")),
        aOn: Number(d.get("aOn")),
        bIn: Number(d.get("bIn")),
        bOn: Number(d.get("bOn")),
        throwerA: d.get("throwerA"),
        throwerB: d.get("throwerB"),
      });
      save();
      render();
      if (result.completed) alert("Match complete. Bracket advanced; board is now available.");
    } catch (err) {
      alert(err.message);
    }
  });
  $("#correctionTournamentSelect")?.addEventListener("change", (e) => {
    correctionTournamentId = e.target.value;
    correctionMatchId = null;
    correctionRound = 1;
    correctionNotice = "";
    render();
  });
  $("#correctionMatchSelect")?.addEventListener("change", (e) => {
    correctionMatchId = e.target.value;
    correctionRound = 1;
    correctionNotice = "";
    render();
  });
  $("#correctionKindSelect")?.addEventListener("change", (e) => {
    correctionKind = e.target.value;
    correctionRound = 1;
    correctionNotice = "";
    render();
  });
  $("#correctionRoundSelect")?.addEventListener("change", (e) => {
    correctionRound = Number(e.target.value);
    render();
  });
  $("#directorCorrectionForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = new FormData(e.target);
    const type = correctionKind,
      cmd = {
        type,
        matchId: correctionMatchId,
        actor: accounts.find((a) => a.id === accountId)?.name || "Demo Director",
        reason: String(d.get("reason") || ""),
      };
    if (type === "result") {
      cmd.scoreA = Number(d.get("scoreA"));
      cmd.scoreB = Number(d.get("scoreB"));
    } else if (type === "forfeit") {
      cmd.winnerSide = String(d.get("winnerSide") || "");
    } else if (type === "round") {
      cmd.roundNumber = Number(d.get("roundNumber"));
      for (const f of ["aIn", "aOn", "bIn", "bOn"]) cmd[f] = Number(d.get(f));
      for (const f of ["throwerA", "throwerB"]) if (d.get(f) != null) cmd[f] = Number(d.get(f));
    } else if (type === "matchup") {
      cmd.teamA = String(d.get("teamA") || "");
      cmd.teamB = String(d.get("teamB") || "");
    } else if (type === "swap") {
      cmd.otherMatchId = String(d.get("otherMatchId") || "");
      cmd.sideA = String(d.get("sideA") || "");
      cmd.sideB = String(d.get("sideB") || "");
    } else if (
      type === "reopen" &&
      !confirm(
        "Reopen and clear this match and saved rounds? This action is audited and cannot change dependent matches already in progress."
      )
    )
      return;
    try {
      const outcome = directorCorrectMatch(state, cmd);
      save();
      correctionNotice =
        "Correction saved and audited (" +
        outcome.audit.id +
        ")." +
        (outcome.affected?.length
          ? " " + outcome.affected.length + " dependent matches recalculated."
          : "");
      render();
    } catch (err) {
      correctionNotice = "Correction not applied: " + err.message;
      render();
    }
  });

  $("#studioEventSelect")?.addEventListener("change", (e) => {
    studioParentId = e.target.value;
    studioTournamentId = null;
    studioDoorDate = null;
    render();
  });
  $("#studioDoorDay")?.addEventListener("change", (e) => {
    studioDoorDate = e.target.value;
    render();
  });
  $("#studioTournamentSelect")?.addEventListener("change", (e) => {
    studioTournamentId = e.target.value;
    render();
  });
  $("#studioDoorFeeForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = new FormData(e.target);
    try {
      setEventDoorFee(state, studioParentId, {
        amount: Number(d.get("amount")),
        scope: String(d.get("scope")),
      });
      save();
      render();
    } catch (err) {
      alert(err.message);
    }
  });
  $("#studioTournamentForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = new FormData(e.target);
    try {
      const t = createConfiguredTournament(state, {
        parentId: studioParentId,
        name: String(d.get("name") || ""),
        format: String(d.get("format") || "singles"),
        elimination: String(d.get("elimination") || "double"),
        seeding: String(d.get("seeding") || "random"),
        partnerMode: String(d.get("partnerMode") || "top-bottom"),
        rounders: Number(d.get("rounders")),
        roundLimit: Number(d.get("roundLimit")),
        feeAmount: Number(d.get("feeAmount")),
      });
      studioTournamentId = t.id;
      save();
      render();
    } catch (err) {
      alert(err.message);
    }
  });
  $("#studioSignupForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = new FormData(e.target),
      typed = String(d.get("playerQuery") || "").trim(),
      roster = directorRoster();
    const player = roster.find((p) => typed.toLowerCase() === (p.name + " #" + p.id).toLowerCase());
    try {
      if (!player) throw Error("Choose a player from the matching roster options");
      addSignup(state, studioTournamentId, player.id, roster);
      save();
      render();
    } catch (err) {
      alert(err.message);
    }
  });
  $("#studioTeamForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = new FormData(e.target);
    try {
      addFixedTeam(state, studioTournamentId, d.get("a"), d.get("b"));
      save();
      render();
    } catch (err) {
      alert(err.message);
    }
  });
  $("#studioMetricsForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = new FormData(e.target);
    try {
      setPlayerSeedMetrics(state, d.get("playerId"), {
        points: d.get("points"),
        stateRank: d.get("stateRank"),
        nationalRank: d.get("nationalRank"),
      });
      save();
      render();
    } catch (err) {
      alert(err.message);
    }
  });
  $("#studioFlexForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = new FormData(e.target),
      station = state.boardStations.find((x) => x.id === flexStationId);
    if (
      station?.matchId &&
      !confirm(
        "Reassign this occupied board? An unscored game will be released. Games with saved rounds cannot be displaced."
      )
    )
      return;
    try {
      flexBoard(state, {
        stationId: flexStationId,
        matchId: String(d.get("matchId") || ""),
        actor: accounts.find((a) => a.id === accountId)?.name || "Demo Director",
      });
      save();
      floorEventId = station.parentEventId;
      page = "boardcenter";
      render();
    } catch (err) {
      alert(err.message);
    }
  });
  $("#directorEventForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = new FormData(e.target);
    try {
      createDirectorEvent(state, {
        name: String(d.get("name") || ""),
        venue: String(d.get("venue") || ""),
        city: String(d.get("city") || ""),
        date: String(d.get("date") || ""),
      });
      save();
      render();
    } catch (err) {
      alert(err.message);
    }
  });
  $("#directorTournamentForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = new FormData(e.target);
    try {
      const t = addDirectorTournament(state, {
        parentId: String(d.get("parentId") || ""),
        name: String(d.get("name") || ""),
        format: String(d.get("format") || "Singles"),
        size: Number(d.get("size")),
      });
      save();
      eventId = t.id;
      tournamentTab = "bracket";
      page = "event";
      render();
    } catch (err) {
      alert(err.message);
    }
  });
  $("#scoreForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = new FormData(e.target);
    try {
      state.matches = recordResult(state.matches, matchId, d.get("a"), d.get("b"));
      save();
      render();
    } catch (err) {
      alert(err.message);
    }
  });
  $("#roundForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = new FormData(e.target);
    try {
      state.rounds = addRound(state.rounds, {
        matchId,
        playerId: Number(d.get("player")),
        bags: [1, 2, 3, 4].map((i) => Number(d.get("bag" + i))),
      });
      save();
      render();
    } catch (err) {
      alert(err.message);
    }
  });
  $("#bagForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = new FormData(e.target),
      bags = Number(d.get("bags")),
      points = Number(d.get("points"));
    if (
      !Number.isInteger(bags) ||
      bags < 4 ||
      bags % 4 ||
      !Number.isInteger(points) ||
      points < 0 ||
      points > bags * 3
    )
      return alert("Enter valid bags (multiple of four) and points (0–3 per bag).");
    state.logs.push({ matchId, playerId: Number(d.get("player")), bags, points });
    save();
    render();
  });
}
function follow(id) {
  followedPlayer = id;
  bracketSearch = person(id);
  const all = state.matches.filter((m) => m.eventId === eventId && (m.a === id || m.b === id));
  if (!all.length) return;
  highlight = all.find((m) => m.status !== "Final")?.id || all.at(-1).id;
  bracketTab = "overview";
  tournamentTab = "bracket";
  page = "event";
  render();
  document.querySelectorAll(".game").forEach((el) => {
    const m = state.matches.find((x) => x.id === el.id.slice(5));
    if (m && (m.a === id || m.b === id)) el.classList.add("tracked");
  });
  requestAnimationFrame(() =>
    document
      .getElementById("game-" + highlight)
      ?.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" })
  );
}

window.addEventListener("storage", (e) => {
  if (e.key === BOARD_BATTERY_KEY) {
    if (page === "boardcenter") render();
    return;
  }
  if (e.key !== key || !e.newValue) return;
  try {
    const next = JSON.parse(e.newValue);
    if (next?.events && next?.matches && next?.boardStations) {
      state = next;
      render();
    }
  } catch {}
});
document.addEventListener("pointerdown", (e) => {
  for (const menu of document.querySelectorAll(".equipment-menu[open]"))
    if (!menu.contains(e.target)) menu.open = false;
  for (const picker of document.querySelectorAll(".stats-picker[open]"))
    if (!picker.contains(e.target)) picker.open = false;
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    for (const menu of document.querySelectorAll(
      ".equipment-menu[open],.appearance-settings[open],.stats-picker[open]"
    )) {
      menu.open = false;
      menu.querySelector("summary")?.focus();
    }
  }
});
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-action]");
  if (!t) return;
  e.stopPropagation();
  const raw = t.dataset.action;
  const [action, ...rest] = raw.split(":");
  const value = rest.join(":");
  if (action === "favoriteauth" && pendingFavorite && ["login", "register"].includes(value)) {
    if ($("#favoriteAuthDialog").open) $("#favoriteAuthDialog").close();
    entryDirectorIntent = false;
    if (realAccount && !directorAwaitingAccess()) {
      resumeFavorite();
      return;
    }
    showEntry(value === "register" ? "register" : "login");
    return;
  }
  if (
    action === "savefavorite" &&
    (entryMode === "browse" ||
      entryMode === "demo" ||
      (memberWorkspace() && playerRoute() === "favorites"))
  ) {
    const [kind, ...parts] = rest;
    savePreviewFavorite(kind, parts.join(":"));
    return;
  }
  if (
    action === "favoriteretry" &&
    (page === "favorites" || (memberWorkspace() && playerRoute() === "favorites")) &&
    favoriteOwner()
  ) {
    void retryFavorites();
    return;
  }
  if (
    action === "favoritefilter" &&
    (page === "favorites" || (memberWorkspace() && playerRoute() === "favorites")) &&
    favoriteOwner() &&
    ["all", "player", "event", "tournament"].includes(value)
  ) {
    favoriteTab = value;
    render();
    return;
  }
  if (action === "settings") {
    if (!settingsOrigin) {
      settingsOrigin = { scroll: window.scrollY };
      history.pushState({ uclSettings: true, scroll: settingsOrigin.scroll }, "", location.href);
      render();
      window.scrollTo({ top: 0, behavior: "instant" });
    }
    return;
  }
  if (action === "settingsback" && settingsOrigin) {
    if (history.state?.uclSettings) history.back();
    else returnFromSettings();
    return;
  }
  if (directorAwaitingAccess() && entryMode === "pending") {
    if (action === "entryrefresh") {
      void refreshRealAccount().catch(() =>
        showEntry("pending", "Unable to refresh status. Please try again.")
      );
    } else if (action === "entrysignout") {
      void signOutReal();
    }
    return;
  }
  if (action === "publicmenu" && memberNavigation()) {
    openDrawer();
    return;
  }
  if (publicMenuOpen) closeDrawer();
  if (action === "entrywelcome") {
    spectatorReturnRoute = null;
    pendingFavorite = null;
    if (memberWorkspace() || memberPreview()) {
      navigatePlayer("home");
      return;
    }
    if (isPublicView() && t.matches(".brand,.homeicon")) {
      page = "spectatorhome";
      spectatorTab = "players";
      render();
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    ++accountLoadSeq;
    entryDirectorIntent = false;
    showEntry("landing");
    return;
  }
  if (action === "entrylogin") {
    entryDirectorIntent = false;
    showEntry(realAccount ? "account" : "login");
    return;
  }
  if (action === "entryregister") {
    entryDirectorIntent = false;
    showEntry(realAccount ? "account" : "register");
    return;
  }
  if (action === "entryforgot") {
    showEntry("forgot");
    return;
  }
  if (action === "entrydirector") {
    pendingFavorite = null;
    entryDirectorIntent = true;
    showEntry("director");
    return;
  }
  if (action === "entrydirectorlogin") {
    entryDirectorIntent = true;
    showEntry(
      realAccount ? (realDirectorRoles.length || isPlatformAdmin() ? "account" : "apply") : "login"
    );
    return;
  }
  if (action === "entrydirectorregister") {
    entryDirectorIntent = true;
    showEntry(
      realAccount
        ? realDirectorRoles.length || isPlatformAdmin()
          ? "account"
          : "apply"
        : "register"
    );
    return;
  }
  if (action === "entryresend" && entryMode === "confirmemail") {
    void resendEntryConfirmation();
    return;
  }
  if (action === "entrydiscoverability" && entryMode === "account" && !directorMode()) {
    void toggleProfileDiscovery();
    return;
  }
  if (action === "entryspectate" || action === "entrystaging") {
    pendingFavorite = null;
    void openStagingDirectory(value);
    return;
  }
  if (action === "entryfollowing" && memberWorkspace()) {
    history.pushState(null, "", followingRoute);
    handlePublicHash();
    window.scrollTo(0, 0);
    return;
  }
  if (action === "entryplayer") {
    if (memberWorkspace() || memberPreview()) navigatePlayer(value);
    return;
  }
  if (action === "entrymemberpreview" && memberWorkspace()) {
    entryMode = "browse";
    browserAudience = "member";
    accountId = null;
    page = "spectatorhome";
    spectatorTab = "players";
    render();
    window.scrollTo(0, 0);
    return;
  }
  // Favorite cards in the real workspace reference explicitly labeled QA preview records.
  if (
    memberWorkspace() &&
    playerRoute() === "favorites" &&
    ["playerdetail", "eventgroup", "event"].includes(action)
  ) {
    entryMode = "browse";
    browserAudience = "member";
    accountId = null;
  }
  if (action === "entryswitch") {
    if (entryMode !== "account" || !realDirectorRoles.length || isPlatformAdmin()) return;
    if (!["player", "director"].includes(value)) return;
    history.pushState(null, "", value === "player" ? "#player" : "#director/overview");
    resetDirectorFilters();
    showEntry("account");
    if (directorMode()) void loadDirectorOperations();
    window.scrollTo(0, 0);
    return;
  }
  if (action === "entrydirectorfilter") {
    e.preventDefault();
    if (
      entryMode !== "account" ||
      !directorMode() ||
      !["all", "managed", "live", "scheduled", "draft", "completed", "cancelled"].includes(value)
    )
      return;
    const search =
      location.hash === "#director/competition"
        ? String(
            document.querySelector("#directorFilterForm [name=search]")?.value ??
              directorFilters.search
          )
            .trim()
            .slice(0, 80)
        : "";
    navigateDirector("#director/competition", { status: value, search });
    return;
  }
  if (action === "entrydirectorpage") {
    e.preventDefault();
    if (entryMode !== "account" || !directorMode() || !DIRECTOR_PAGES.some((x) => x.id === value))
      return;
    if (
      value === "profile" ||
      (value === "approvals" &&
        !realDirectorRoles.some((r) => ["national", "state"].includes(r.role)))
    )
      return;
    navigateDirector("#director/" + value);
    return;
  }
  if (action === "entrycompetition" && entryMode === "account" && directorMode()) {
    e.preventDefault();
    const target = "#director/competition" + value;
    if (parseCompetitionRoute(target)) navigateDirector(target);
    return;
  }
  if (action === "entrydirectorevent" && entryMode === "account" && directorMode()) {
    if (/^[0-9a-f-]{36}$/i.test(value)) navigateDirector("#director/competition/" + value);
    return;
  }
  if (action === "entrydirectorprofile" && entryMode === "account" && directorMode()) {
    if (/^[0-9a-f-]{36}$/i.test(value)) navigateDirector("#director/profile/" + value);
    return;
  }
  if (action === "entrydirectoroffset" && entryMode === "account" && directorMode()) {
    directorFilters.offset = Math.max(0, directorFilters.offset + (value === "next" ? 25 : -25));
    void loadDirectorOperations();
    return;
  }
  if (action === "entryadmin") {
    e.preventDefault();
    if (
      entryMode !== "account" ||
      !isPlatformAdmin() ||
      !ADMIN_PAGES.some((item) => item.id === value)
    )
      return;
    if (currentAdminPage() !== value) history.pushState({ uclAdmin: true }, "", "#admin/" + value);
    render();
    $("#admin-page")?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
    return;
  }
  if (action === "entrypreview") {
    pendingFavorite = null;
    entryMode = "browse";
    browserAudience = "spectator";
    accountId = null;
    playersHubTab = "discover";
    spectatorStatus = "all";
    spectatorQuery = "";
    spectatorPlayerPage = 1;
    spectatorEventPage = 1;
    spectatorTab = "players";
    page = "spectatorhome";
    render();
    return;
  }
  if (action === "entrydemo") {
    pendingFavorite = null;
    entryMode = "demo";
    accountId = "player-demo";
    page = "home";
    render();
    return;
  }
  if (action === "entryaccount") {
    if (entryMode === "demo") {
      page = "profile";
      render();
      return;
    }
    entryDirectorIntent = false;
    if (realAccount) {
      if (memberWorkspace() || memberPreview()) navigatePlayer("profile");
      else showEntry("account");
      return;
    }
    showEntry("login");
    return;
  }
  if (
    action === "entrymystats" &&
    realAccount &&
    !directorAwaitingAccess() &&
    !isPlatformAdmin() &&
    !directorMode()
  ) {
    navigatePlayer("stats");
    return;
  }
  if (action === "entryapply") {
    if (realAccount) showEntry("apply");
    else {
      entryDirectorIntent = true;
      showEntry("login");
    }
    return;
  }
  if (action === "entryqaprovision") {
    void provisionStagingQA();
    return;
  }
  if (action === "entryqadownload") {
    downloadStagingQACredentials();
    return;
  }
  if (action === "entryqaclear") {
    discardStagingQACredentials();
    return;
  }
  if (action === "entryreview") {
    void openDirectorReview(rest[0]);
    return;
  }
  if (action === "entryrefresh" && entryMode === "account") {
    void refreshEventWorkspace();
    return;
  }
  if (action === "entrysignout") {
    void signOutReal();
    return;
  }
  if (action === "entrybackbrowse") {
    if (realAccount && !isPlatformAdmin() && !directorAwaitingAccess()) {
      navigatePlayer("home");
      return;
    }
    entryMode = "browse";
    browserAudience = realAccount ? "member" : "spectator";
    accountId = null;
    page = "spectatorhome";
    render();
    return;
  }
  if (
    action === "page" &&
    value === "account" &&
    ["apply", "mystats"].includes(entryMode) &&
    realAccount
  ) {
    showEntry("account");
    return;
  }
  if (action === "page" && memberWorkspace()) {
    const target = value === "spectatorhome" ? "home" : value;
    if (PLAYER_PAGES.includes(target)) {
      navigatePlayer(target);
      return;
    }
  }
  if (action === "page" && value === "spectatorhome" && memberPreview()) {
    navigatePlayer("home");
    return;
  }
  if (
    action === "page" &&
    entryMode === "account" &&
    PUBLIC_PAGES.has(value) &&
    !memberWorkspace()
  ) {
    entryMode = "browse";
    browserAudience = "member";
    accountId = null;
    playersHubTab = "discover";
    spectatorTab = value === "events" ? "events" : "players";
    page = value;
    render();
    return;
  }
  if (entryMode !== "browse" && entryMode !== "demo") return;
  if (entryMode === "browse" && !publicActionAllowed(action, value)) return;
  if (action === "spectatorplayerpage" && isPublicView()) {
    spectatorPlayerPage = Math.max(1, Number(value) || 1);
    render();
    return;
  }
  if (action === "spectatoreventpage" && isPublicView()) {
    spectatorEventPage = Math.max(1, Number(value) || 1);
    render();
    return;
  }
  if (action === "leaderboardmore") {
    leaderboardLimit = Math.min(100, leaderboardLimit + 25);
    render();
    return;
  }
  if (action === "statszoom" && dashboardData) {
    const base = progressionWindow(dashboardData),
      months = dashboardData.options.month
        .map((v) => v.id)
        .filter((x) => /^\d{4}-\d{2}$/.test(x))
        .sort();
    const to = base.to;
    dashboardProgressionRange =
      value === "all"
        ? { from: months[0] || base.from, to }
        : { from: monthShift(to, -(Number(value) || 12) + 1), to };
    render();
    return;
  }
  if (action === "statsback" && statsReturnStack.length) {
    if (history.state?.uclStatsDrill) history.back();
    else restoreStatsReturn();
    return;
  }
  if (action === "statsdrill" && dashboardData) {
    const [kind, id, format, tier] = rest;
    if (!["opponent", "partner"].includes(kind) || !players.some((p) => String(p.id) === id))
      return;
    pushStatsReturn("matches");
    if (page === "stats") playerDetailId = playerId;
    playerHistoryKind = "matches";
    playerHistoryQuery = "";
    playerHistoryPage = 1;
    playerHistoryFilters = {
      from: "",
      to: "",
      location: "",
      result: "all",
      format: ["all", "singles", "doubles"].includes(format) ? format : "all",
      tier: tier || "all",
      [kind + "Id"]: id,
    };
    page = "publicplayerhistory";
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
    return;
  }
  if (action === "statsprofile" && players.some((p) => String(p.id) === value)) {
    pushStatsReturn("profile");
    playerDetailId = value;
    resetDashboard();
    page = "publicplayer";
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
    return;
  }
  if (action === "historyclearscope") {
    delete playerHistoryFilters.opponentId;
    delete playerHistoryFilters.partnerId;
    delete playerHistoryFilters.tier;
    playerHistoryPage = 1;
    render();
    return;
  }
  if (action === "historyreset") {
    playerHistoryQuery = "";
    playerHistoryFilters = { from: "", to: "", location: "", format: "all", result: "all" };
    playerHistoryPage = 1;
    render();
    return;
  }
  if (action === "statsgrouppage") {
    dashboardGroupPage = Math.max(1, Number(value) || 1);
    render();
    return;
  }

  if (action === "spectatortab" && isPublicView() && ["players", "events"].includes(value)) {
    spectatorTab = value;
    page = "spectatorhome";
    render();
    return;
  }
  if (
    action === "playerhistory" &&
    ["stats", "matches", "events"].includes(value) &&
    playerDetailId != null
  ) {
    if (value === "stats" && statsReturnStack.at(-1)?.kind === "matches") {
      if (history.state?.uclStatsDrill) history.back();
      else restoreStatsReturn();
      return;
    }
    playerHistoryKind = value;
    playerHistoryQuery = "";
    playerHistoryFilters = { from: "", to: "", location: "", format: "all", result: "all" };
    playerHistoryPage = 1;
    page = "publicplayerhistory";
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
    return;
  }
  if (action === "playerhistorypage" && page === "publicplayerhistory") {
    playerHistoryPage = Math.max(1, Number(value) || 1);
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
    return;
  }
  if (action === "leaderboardmetric" && ["csr", "ppr", "winpct"].includes(value)) {
    leaderboardMetric = value;
    leaderboardLimit = 25;
    render();
    return;
  }
  if (
    action === "spectatorfilter" &&
    isPublicView() &&
    ["all", "live", "upcoming", "completed"].includes(value)
  ) {
    spectatorStatus = value;
    spectatorEventPage = 1;
    spectatorTab = "events";
    page = "spectatorhome";
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
    return;
  }
  if (action === "equipmentcompany" && equipmentCompanies().some((c) => c.id === value)) {
    equipmentCompanyId = value;
    equipmentQuery = "";
    equipmentSlow = equipmentFast = equipmentMaterial = "all";
    page = "equipmentcompany";
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
    return;
  }
  if (
    isPublicView() &&
    action === "page" &&
    ["events", "players", "spectatorhome"].includes(value)
  ) {
    spectatorTab = value === "events" ? "events" : "players";
    page = "spectatorhome";
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
    return;
  }

  if (action === "page" && value === "equipmentbags") {
    equipmentQuery = "";
    equipmentSlow = equipmentFast = equipmentMaterial = "all";
  }

  if (action === "login") {
    accountId = value;
    localStorage.setItem(sessionKey, value);
    page = "home";
    render();
    return;
  }
  if (action === "logout") {
    if (entryMode === "demo") {
      accountId = "";
      localStorage.removeItem(sessionKey);
      showEntry("landing");
      return;
    }
    showEntry("landing");
    return;
  }
  if (action === "authmode") {
    authMode = value;
    render();
    return;
  }
  if (action === "practicehome") {
    syncPractice();
    practice = null;
    practiceEntry = null;
    page = "practice";
    render();
    return;
  }
  if (action === "practicefinish" && practice) {
    if (!confirm("Submit this completed game?")) return;
    practice.completed = true;
    syncPractice();
    practice = null;
    practiceEntry = null;
    page = "practice";
    render();
    return;
  }
  if (action === "practiceend" && practice) {
    practiceDialog = "end";
    render();
    return;
  }
  if (action === "practiceendchoice" && practice) {
    if (value === "cancel") {
      practiceDialog = null;
      render();
      return;
    }
    if (value === "discard") {
      practiceHistory = practiceHistory.filter((p) => p.id !== practice.id);
      persistPractice();
    } else {
      practice.completed = true;
      syncPractice();
    }
    practiceDialog = null;
    practice = null;
    practiceEntry = null;
    page = "practice";
    render();
    return;
  }
  if (action === "practicenew") {
    practice = null;
    practiceEntry = null;
    page = "game";
    render();
    return;
  }
  if (action === "practicefilter") {
    practiceFilter = value;
    practicePage = 0;
    render();
    return;
  }
  if (action === "practicepage") {
    practicePage = Math.max(0, Number(value));
    render();
    return;
  }
  if (action === "practiceopen") {
    practice = structuredClone(practiceHistory.find((p) => p.id === value));
    if (!practice) return;
    practiceEntry = { a: null, b: null, side: null, view: practice.rounds.length + 1 };
    practiceDetailId = practice.id;
    page = practice.completed ? "practicedetail" : "game";
    render();
    return;
  }
  if (action === "practicemenu") {
    practiceEntry = { ...(practiceEntry || {}), menu: !practiceEntry?.menu };
    render();
    return;
  }
  if (action === "practicecancel") {
    practiceEntry.side = null;
    practiceEntry.options = null;
    render();
    return;
  }
  if (action === "practicefirst" && practice) {
    practice.first = value;
    practiceEntry.chooseFirst = false;
    syncPractice();
    render();
    return;
  }
  if (action === "practiceround" && practice) {
    practiceEntry = { a: null, b: null, side: null, view: Number(value) };
    render();
    requestAnimationFrame(() =>
      document
        .querySelector(".round-history.selected")
        ?.scrollIntoView({ block: "nearest", inline: "center" })
    );
    return;
  }
  if (action === "practicepick" && practice) {
    const idx = (practiceEntry?.view ?? practice.rounds.length + 1) - 1,
      r = practice.rounds[idx];
    practiceEntry = {
      ...(practiceEntry || {}),
      side: "both",
      throwerA: r?.throwerA ?? null,
      throwerB: r?.throwerB ?? null,
      a: r ? { points: r.a, holes: r.aIn, on: r.aOn } : null,
      b: r ? { points: r.b, holes: r.bIn, on: r.bOn } : null,
      options: null,
    };
    render();
    return;
  }
  if (action === "practicenumber" && practiceEntry?.side) {
    const [k, n] = value.split(":"),
      points = Number(n),
      opts = bagOptions(points);
    if (!["a", "b"].includes(k) || !isValidRoundScore(points) || !opts.length) return;
    practiceEntry[k] = { points, holes: null, on: null };
    if (opts.length === 1) {
      practiceEntry[k] = { points, ...opts[0] };
      practiceEntry.options = null;
    } else practiceEntry.options = { side: k, values: opts };
    render();
    return;
  }
  if (action === "practicebags" && practiceEntry?.side) {
    const [k, n] = value.split(":"),
      o = practiceEntry.options?.values?.[Number(n)];
    if (o) {
      practiceEntry[k] = { points: 3 * o.holes + o.on, ...o };
      practiceEntry.options = null;
    }
    render();
    return;
  }
  if (
    action === "practicecommit" &&
    practice &&
    practiceEntry?.a &&
    (practice.mode === "solo" || practiceEntry?.b)
  ) {
    if (
      practice.mode === "doubles" &&
      (!Number.isInteger(practiceEntry.throwerA) || !Number.isInteger(practiceEntry.throwerB))
    ) {
      alert("Choose one thrower from each team before submitting.");
      return;
    }
    const a = practiceEntry.a.points,
      b = practice.mode === "solo" ? 0 : practiceEntry.b.points;
    if (!isValidRoundScore(a) || !isValidRoundScore(b)) {
      alert("Enter a valid four-bag score (0–10 or 12).");
      return;
    }
    const diff = a - b,
      old = practiceTotals(),
      row = {
        a,
        b,
        aIn: practiceEntry.a.holes,
        aOn: practiceEntry.a.on,
        bIn: practiceEntry.b?.holes || 0,
        bOn: practiceEntry.b?.on || 0,
        scoreA: old.a + Math.max(0, diff),
        scoreB: old.b + Math.max(0, -diff),
      };
    const idx = (practiceEntry.view ?? practice.rounds.length + 1) - 1;
    row.throwerA = practice.mode === "doubles" ? practiceEntry.throwerA : null;
    row.throwerB = practice.mode === "doubles" ? practiceEntry.throwerB : null;
    if (idx < practice.rounds.length) {
      row.editedAt = Date.now();
      row.editHistory = [
        ...(practice.rounds[idx].editHistory || []),
        { at: row.editedAt, previous: practice.rounds[idx] },
      ];
      practice.rounds[idx] = row;
    } else practice.rounds.push(row);
    if (diff !== 0 && practice.mode !== "solo") practice.first = diff > 0 ? "a" : "b";
    syncPractice();
    practiceEntry = { a: null, b: null, side: null, view: practice.rounds.length + 1 };
    render();
    requestAnimationFrame(() => {
      const el = document.querySelector(".scoreboard-rounds");
      el?.scrollTo({ left: el.scrollWidth, behavior: "smooth" });
    });
    return;
  }
  if (action === "boardflexscreen") {
    flexStationId = value;
    page = "boardflex";
    render();
    return;
  }
  if (action === "holdtournament") {
    try {
      toggleTournamentHold(state, value, accounts.find((a) => a.id === accountId)?.name);
      save();
      render();
    } catch (err) {
      alert(err.message);
    }
    return;
  }
  if (action === "holdmatch") {
    try {
      toggleMatchHold(state, value, accounts.find((a) => a.id === accountId)?.name);
      save();
      render();
    } catch (err) {
      alert(err.message);
    }
    return;
  }
  if (action === "studiolaunch") {
    try {
      launchTournament(state, value);
      save();
      studioTournamentId = value;
      render();
    } catch (err) {
      alert(err.message);
    }
    return;
  }
  if (action === "studioadvance") {
    try {
      advanceSwapToBracket(state, value);
      save();
      studioTournamentId = value;
      render();
    } catch (err) {
      alert(err.message);
    }
    return;
  }
  if (action === "entrypaid") {
    const [t, id] = value.split(":");
    try {
      const ev = state.events.find((x) => x.id === t),
        row = ev?.registration?.find((x) => String(x.playerId) === id);
      if (!row) throw Error("Signup not found");
      setEntryPaid(state, t, id, !row.paid);
      save();
      render();
    } catch (err) {
      alert(err.message);
    }
    return;
  }
  if (action === "doorpaid") {
    const [parent, id] = value.split(":");
    try {
      const ev = state.eventGroups.find((x) => x.id === parent);
      if (!ev) throw Error("Event not found");
      const key =
        id +
        (ev.doorFee?.scope === "day"
          ? ":" + String(studioDoorDate || ev.date || "date-unspecified")
          : "");
      markDoorPaid(state, parent, id, {
        date: studioDoorDate || ev.date,
        paid: !ev.doorPayments?.[key],
      });
      save();
      render();
    } catch (err) {
      alert(err.message);
    }
    return;
  }
  if (action === "directorcorrect") {
    const match = state.matches.find((m) => m.id === value);
    if (!match) return;
    correctionTournamentId = match.eventId;
    correctionMatchId = match.id;
    correctionKind = "result";
    correctionRound = 1;
    correctionNotice = "";
    page = "directorcorrections";
    render();
    return;
  }
  if (action === "boardtablet") {
    stationId = value;
    page = "boardtablet";
    render();
    return;
  }
  if (action === "boardadd") {
    try {
      addStation(state, floorEventId);
      save();
      render();
    } catch (err) {
      alert(err.message);
    }
    return;
  }
  if (action === "boardassign") {
    try {
      assignNextMatch(state, value);
      save();
      render();
    } catch (err) {
      alert(err.message);
    }
    return;
  }
  if (action === "boardrelease") {
    try {
      releaseBoard(state, value);
      save();
      render();
    } catch (err) {
      alert(err.message);
    }
    return;
  }
  if (action === "playerstab") {
    playersHubTab = ["discover", "following", "rankings"].includes(value) ? value : "discover";
    render();
    return;
  }
  if (action === "toggleplayerfollow") {
    const id = String(value),
      list = playerFollows();
    state.playerFollows[accountId] = list.includes(id)
      ? list.filter((n) => n !== id)
      : [...list, id];
    save();
    render();
    return;
  }
  if (action === "eventgroup" || action === "eventgroupscores") {
    eventGroupId = value;
    eventGroupTab = action === "eventgroupscores" ? "scores" : "overview";
    eventScoresSearch = "";
    page = "eventgroup";
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
    return;
  }
  if (action === "eventgrouptab") {
    eventGroupTab = value === "scores" ? "scores" : "overview";
    render();
    return;
  }
  if (action === "leaderboardformat") {
    leaderboardFormat = value === "doubles" ? "doubles" : "singles";
    leaderboardLimit = 25;
    render();
    return;
  }
  if (action === "leaderboardclear") {
    leaderboardQuery = "";
    leaderboardState = "all";
    leaderboardCity = "all";
    leaderboardLimit = 25;
    render();
    return;
  }
  if (action === "playerdetail") {
    statsReturnStack = [];
    playerDetailId = value;
    resetDashboard();
    page = "publicplayer";
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
    return;
  }
  if (action === "myfilter") {
    myTournamentFilter = value;
    render();
    return;
  }
  if (action === "mytournamentclear") {
    myTournamentSearch = "";
    render();
    $("#myTournamentSearch")?.focus();
    return;
  }
  if (action === "matchhistoryclear") {
    matchHistorySearch = "";
    render();
    $("#matchHistorySearch")?.focus();
    return;
  }
  if (action === "sort") {
    if (tournamentSort === value) tournamentSortDir = tournamentSortDir === "desc" ? "asc" : "desc";
    else {
      tournamentSort = value;
      tournamentSortDir = value === "player" ? "asc" : "desc";
    }
    render();
    return;
  }
  if (action === "directorypage") {
    tournamentDirectoryPage = Math.max(0, Number(value));
    render();
    return;
  }
  if (action === "directorystatus") {
    tournamentDirectoryStatus = value;
    tournamentDirectoryPage = 0;
    render();
    return;
  }
  if (action === "directoryadvanced") {
    tournamentDirectoryAdvanced = !tournamentDirectoryAdvanced;
    render();
    return;
  }
  if (action === "directoryclear") {
    tournamentDirectoryQuery = "";
    tournamentDirectoryCity = "";
    tournamentDirectoryDate = "";
    tournamentDirectoryStatus = "all";
    tournamentDirectoryPage = 0;
    render();
    return;
  }
  if (action === "register") {
    const ev = event(value);
    if (ev && ev.status === "Upcoming") {
      ev.registeredIds ??= [...ev.ids];
      if (!ev.registeredIds.some((id) => Number(id) === 1)) {
        ev.registeredIds.push(1);
        if (ev.stage === "signup") {
          ev.registration ??= [];
          ev.registration.push({ playerId: 1, paid: false, createdAt: new Date().toISOString() });
        }
      }
      save();
    }
    render();
    return;
  }
  if (action === "unregister") {
    const ev = event(value);
    if (ev && ev.status === "Upcoming") {
      ev.registeredIds = (ev.registeredIds || ev.ids).filter((id) => Number(id) !== 1);
      if (ev.stage === "signup")
        ev.registration = (ev.registration || []).filter((r) => Number(r.playerId) !== 1);
      save();
    }
    render();
    return;
  }
  if (action === "page") {
    page = value === "leaderboard" && !isPublicView() ? "players" : value;
    if (value === "leaderboard") playersHubTab = "rankings";
    filter = "";
    highlight = null;
    if (value === "profile" || value === "stats") playerId = 1;
    if (value === "stats") resetDashboard();
  }
  if (action === "event") {
    eventId = value;
    page = "event";
    followedPlayer = null;
    bracketSearch = "";
    scoreSearch = "";
    statsSearch = "";
    tournamentTab = "bracket";
    bracketTab = "overview";
    highlight = null;
  }
  if (action === "follow") {
    follow(Number(value));
    return;
  }
  if (action === "zoom") {
    bracketZoom =
      value === "reset"
        ? 1
        : Math.max(0.3, Math.min(1.6, bracketZoom + (value === "in" ? 0.15 : -0.15)));
    render();
    return;
  }
  if (action === "scorefilter") {
    scoreFilter = value;
    tournamentTab = "scores";
    render();
    return;
  }
  if (action === "tournamenttab") {
    if (value === "scores" && !isPublicView()) {
      const parent = parentForTournament(state, eventId);
      if (parent) {
        eventGroupId = parent.id;
        eventGroupTab = "scores";
        page = "eventgroup";
        eventScoresSearch = "";
        render();
        return;
      }
    }
    tournamentTab = value;
    page = "event";
  }
  if (action === "match") {
    matchFromPlayerHistory =
      page === "publicplayerhistory" || (page === "match" && matchFromPlayerHistory);
    matchId = value;
    page = "match";
  }
  if (action === "player") {
    const id = Number(value);
    if (id) {
      playerId = id;
      follow(id);
    }
    return;
  }
  if (action === "path") {
    const id = Number(value);
    const m = state.matches.find((x) => x.id === matchId);
    if (m) eventId = m.eventId;
    follow(id);
    return;
  }
  if (action === "favorite") {
    state.favorites = state.favorites.includes(value)
      ? state.favorites.filter((x) => x !== value)
      : [...state.favorites, value];
    save();
  }
  if (action === "director") {
    state.director = !state.director;
    save();
  }
  if (action === "export" && value === "rounds") {
    const blob = new Blob([exportRoundsCSV(state.rounds)], { type: "text/csv;charset=utf-8" }),
      url = URL.createObjectURL(blob),
      link = document.createElement("a");
    link.href = url;
    link.download = "ucl-throw-data.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  if (action === "bracket") bracketTab = value;
  if (action === "clear") {
    highlight = null;
    followedPlayer = null;
    bracketSearch = "";
    document.querySelectorAll(".tracked").forEach((el) => el.classList.remove("tracked"));
  }
  render();
  if (["page", "event", "match"].includes(action)) window.scrollTo({ top: 0, behavior: "instant" });
});
function showStartupError(error) {
  console.error("UCL startup error", error);
  const view = document.querySelector("#view");
  if (view)
    view.innerHTML =
      '<section class="panel" style="margin:24px auto;max-width:650px;text-align:center"><h2>Unable to load dashboard</h2><p>Your saved practice sessions have not been deleted.</p><p style="overflow-wrap:anywhere;color:#a70f32;font-weight:700">' +
      safe(error?.message || String(error)) +
      '</p><button class="action primary" id="retryDashboard">Retry</button></section>';
  document.querySelector("#retryDashboard")?.addEventListener("click", () => location.reload());
}
window.addEventListener("error", (e) => {
  if (!document.querySelector("#view")?.children.length)
    showStartupError(e.error || new Error(e.message));
});
window.addEventListener("unhandledrejection", (e) => {
  if (!document.querySelector("#view")?.children.length) showStartupError(e.reason);
});
try {
  // A used or expired confirmation link must offer recovery instead of silently returning home.
  const callback = new URLSearchParams(window.location.hash.slice(1));
  if (callback.has("error_code") || callback.has("error")) {
    history.replaceState(history.state, "", window.location.pathname + window.location.search);
    showEntry(
      "login",
      "This email link could not be used. If you already confirmed your email, try signing in. Otherwise, request a new link from the account confirmation screen."
    );
  } else {
    if (handlePublicHash()) {
      /* Direct public links are account-independent. */
    } else {
      if (hasAccountRoute()) entryMode = "restoring";
      render();
    }
  }
} catch (error) {
  showStartupError(error);
}
const publicEventActive = () =>
  entryMode === "staging" && stagingTab === "events" && !settingsOrigin;
function revalidatePublicEvents(immediate = false) {
  if (publicEventActive())
    void publicEvents.revalidate({
      visible: document.visibilityState === "visible",
      online: navigator.onLine,
      immediate,
    });
}
function revalidateFollowing(immediate = false) {
  if (followingActive())
    spectatorFollowing.revalidate({
      visible: document.visibilityState === "visible",
      online: navigator.onLine,
      immediate,
    });
}
window.addEventListener("online", () => {
  revalidatePublicEvents(true);
  revalidateFollowing(true);
});
window.addEventListener("offline", () => {
  if (publicEventActive()) publicEvents.disconnected();
  if (followingActive()) spectatorFollowing.disconnected();
});
document.addEventListener("visibilitychange", () => {
  revalidatePublicEvents(true);
  revalidateFollowing(true);
});
setInterval(revalidatePublicEvents, 5000);
setInterval(revalidateFollowing, 5000);
// Restore a real session only on the welcome page; spectators can browse even if
// the auth CDN is unreachable. Never treat local demo identities as secure sessions.
getUclAuth()
  .then(async ({ client }) => {
    const before = authIdentity.snapshot();
    client.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        authIdentity.observe(session);
        showEntry("updatepassword");
        return;
      }
      authIdentity.observe(session);
      if (!session) {
        spectatorAuthRestoring = false;
        updateFollowingUI();
      }
    });
    const { data, error } = await client.auth.getSession();
    // A newer Auth callback must win over a delayed initial snapshot.
    if (before !== authIdentity.snapshot()) return;
    if (error) throw error;
    authIdentity.observe(data?.session);
    if (!data?.session) {
      spectatorAuthRestoring = false;
      updateFollowingUI();
    }
    if (!data?.session && entryMode === "restoring")
      showEntry("login", "Please sign in to continue.");
  })
  .catch(() => {
    spectatorAuthRestoring = false;
    updateFollowingUI();
    if (entryMode === "restoring")
      showEntry("login", "Unable to restore your session. Please try signing in again.");
  });
