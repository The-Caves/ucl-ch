import {
  rounderStandings,
  SOLO_PARTNER_ID,
  FORMAT_TYPES,
  PARTNER_MODES,
  SEED_MODES,
} from "./tournament-formats.js";
import { boardStations, availableMatches, boardMatch } from "./board-control.js";
import { transferOptions } from "./director-operations.js";
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
const btn = (label, action, cls = "") =>
  '<button type="button" class="action ' +
  cls +
  '" data-action="' +
  esc(action) +
  '">' +
  label +
  "</button>";
const sel = (name, list, selected) =>
  '<select class="field" name="' +
  name +
  '">' +
  list
    .map(
      (x) =>
        '<option value="' +
        esc(x.value) +
        '" ' +
        (String(selected) === String(x.value) ? "selected" : "") +
        ">" +
        esc(x.label) +
        "</option>"
    )
    .join("") +
  "</select>";
const opts = (values) => values.map(([value, label]) => ({ value, label }));
const nameOf = (roster, id) =>
  Number(id) === SOLO_PARTNER_ID
    ? "Solo Slot"
    : roster.find((x) => Number(x.id) === Number(id))?.name || "Player " + id;
const fmtOpts = opts([
  ["singles", "Singles"],
  ["fixed-doubles", "Set-Teams Doubles"],
  ["blind-draw", "Blind-Draw Doubles"],
  ["swap-singles", "Singles Swap Rounders"],
  ["swap-doubles", "Doubles Swap Rounders"],
]);
const formatText = (t) => fmtOpts.find((x) => x.value === t.format)?.label || t.format;
function eventInfo(event) {
  return event
    ? '<span class="director-event-sub">' +
        esc(event.name) +
        " · " +
        esc(event.venue || "Venue TBA") +
        "</span>"
    : "";
}
export function renderTournamentStudio(state, { parentId, tournamentId, roster, doorDate = null }) {
  const parents = state.eventGroups || [],
    parent = parents.find((x) => x.id === parentId) || parents[0],
    events = (state.events || []).filter((x) => x.parentEventId === parent?.id);
  const tournament = events.find((x) => x.id === tournamentId) || events[0];
  const parentSelect = sel(
    "parentId",
    parents.map((x) => ({ value: x.id, label: x.name + " · " + x.city })),
    parent?.id
  );
  const eventFee = parent?.doorFee || { amount: 0, scope: "event" };
  const eventKey = (playerId) =>
    String(playerId) +
    (eventFee.scope === "day" ? ":" + String(doorDate || parent?.date || "date-unspecified") : "");
  const options = roster.map((p) => ({
    value: p.id,
    label: p.name + (p.city ? " · " + p.city : ""),
  }));
  const table = tournament
    ? '<div class="director-studio-toolbar"><h2>' +
      esc(tournament.name) +
      '</h2><span class="director-studio-chip">' +
      esc(tournament.stage || "Legacy") +
      '</span></div><p class="small">' +
      esc(formatText(tournament)) +
      " · " +
      esc(tournament.elimination || "double") +
      " elimination · " +
      (tournament.roundLimit ? tournament.roundLimit + " round cap" : "21-point games") +
      "</p>"
    : "<p>Choose or create a tournament to manage its registration.</p>";
  const selected = sel(
    "selectedTournament",
    events.map((t) => ({ value: t.id, label: t.name + " [" + (t.stage || t.status) + "]" })),
    tournament?.id
  );
  const eligible = tournament?.stage === "signup" && tournament.status === "Upcoming";
  const signupRows =
    tournament?.registration
      ?.map((r) => {
        const doorPaid = Boolean(parent?.doorPayments?.[eventKey(r.playerId)]);
        return (
          '<div class="director-reg-row"><div><strong>' +
          esc(nameOf(roster, r.playerId)) +
          "</strong><small>ID " +
          r.playerId +
          '</small></div><button class="director-pay-state ' +
          (r.paid ? "paid" : "unpaid") +
          '" data-action="entrypaid:' +
          tournament.id +
          ":" +
          r.playerId +
          '">Entry ' +
          (r.paid ? "Paid" : "Unpaid") +
          '</button><button class="director-pay-state ' +
          (doorPaid ? "paid" : "unpaid") +
          '" data-action="doorpaid:' +
          parent?.id +
          ":" +
          r.playerId +
          '">Door ' +
          (doorPaid ? "Paid" : "Unpaid") +
          "</button></div>"
        );
      })
      .join("") ||
    '<p class="director-empty">No registrations yet. Find players by name and add them below.</p>';
  let teamForm = "";
  if (eligible && tournament.format === "fixed-doubles") {
    const added = tournament.fixedTeams || [];
    const memberOpts = options.filter((x) => tournament.registeredIds.includes(Number(x.value)));
    teamForm =
      '<div class="director-studio-section"><h3>Build Set Teams</h3><p class="small">Add two registered players to each team. If one player remains unpaired, that player receives a Solo Slot.</p><form id="studioTeamForm" class="studio-inline"><label>Player A' +
      sel("a", memberOpts) +
      "</label><label>Player B" +
      sel("b", memberOpts) +
      '</label><button class="action primary" type="submit">Add Team</button></form><div class="studio-teams">' +
      (added.length
        ? added
            .map(
              (team, i) =>
                "<span>Team " +
                (i + 1) +
                ": " +
                team.map((id) => esc(nameOf(roster, id))).join(" & ") +
                "</span>"
            )
            .join("")
        : "No teams formed yet") +
      "</div></div>";
  }
  let rounders = "";
  if (tournament?.stage === "rounders") {
    const standings = rounderStandings(state, tournament.id);
    const finished = state.matches
      .filter((m) => m.eventId === tournament.id && m.rounder)
      .every((m) => m.status === "Final");
    rounders =
      '<section class="panel director-studio-section"><h3>Swap Rounder Standings</h3><p class="small">Players rank by recorded PPR (then wins). Complete every rounder match to generate seeded teams.</p><div class="studio-standing">' +
      standings
        .map(
          (p, i) =>
            "<div><strong>#" +
            (i + 1) +
            " " +
            esc(nameOf(roster, p.id)) +
            "</strong><span>" +
            (p.ppr == null ? "—" : p.ppr.toFixed(2)) +
            " PPR · " +
            p.wins +
            " wins · " +
            p.games +
            " games</span></div>"
        )
        .join("") +
      "</div>" +
      (finished
        ? btn("Generate Bracket from Standings", "studioadvance:" + tournament.id, "primary")
        : '<p class="director-waiting">Rounders still in progress. Use board scoring or director result entry to finish the matches.</p>') +
      "</section>";
  }
  const feeOptions = opts([
    ["event", "Once per event"],
    ["day", "Each event day"],
  ]);
  return (
    '<div class="director-studio"><div class="eyebrow">EVENT MANAGEMENT</div><h1>Tournament Studio</h1><p class="small">Create tournaments as children of an event, register players, track payment flags, and launch brackets when the roster is ready.</p><div class="board-local-notice">Browser-local prototype: payments are director-entered indicators only. No payment collection, receipt verification, or server-backed registration is connected.</div><section class="panel director-studio-section"><div class="director-studio-top"><h2>Hosted Event</h2>' +
    btn("Back to Director", "page:director", "ghost") +
    '</div><label>Choose event<select id="studioEventSelect" class="field">' +
    parents
      .map(
        (x) =>
          '<option value="' +
          esc(x.id) +
          '" ' +
          (x.id === parent?.id ? "selected" : "") +
          ">" +
          esc(x.name) +
          "</option>"
      )
      .join("") +
    "</select></label>" +
    eventInfo(parent) +
    (eventFee.scope === "day"
      ? '<label class="studio-day-select">Door-fee day<input class="field" id="studioDoorDay" type="date" value="' +
        esc(doorDate || parent?.date || "") +
        '"></label>'
      : "") +
    '<form id="studioDoorFeeForm" class="studio-inline"><label>Optional door fee ($)<input class="field" name="amount" type="number" min="0" step="0.01" value="' +
    esc(eventFee.amount) +
    '"></label><label>Charge schedule' +
    sel("scope", feeOptions, eventFee.scope) +
    '</label><button type="submit" class="action ghost">Save Door Fee</button></form></section><section class="panel director-studio-section"><h2>Create a Tournament</h2><form id="studioTournamentForm" class="studio-form"><label>Name<input class="field" name="name" required maxlength="80" placeholder="Competitive Singles"></label><label>Format' +
    sel("format", fmtOpts, "singles") +
    "</label><label>Elimination" +
    sel(
      "elimination",
      opts([
        ["double", "Double Elimination"],
        ["single", "Single Elimination"],
      ]),
      "double"
    ) +
    "</label><label>Seedings" +
    sel(
      "seeding",
      opts([
        ["random", "Random"],
        ["event-points", "Event points (director-entered)"],
        ["state-ranking", "State standing (director-entered)"],
        ["national-ranking", "National standing (director-entered)"],
        ["rounder-ppr", "Rounder PPR (swap only)"],
      ]),
      "random"
    ) +
    "</label><label>Swap pairing style" +
    sel(
      "partnerMode",
      opts([
        ["top-bottom", "Top PPR + Bottom PPR"],
        ["top-middle", "Top PPR + Middle PPR"],
        ["top-bottom-random", "Random top-half + bottom-half"],
        ["blind-draw", "Random"],
        ["top-top", "Top / Top"],
      ]),
      "top-bottom"
    ) +
    '</label><label>Number of swap rounders<input class="field" name="rounders" type="number" min="1" max="20" value="4"></label><label>Round cap (0 = normal scoring)<input class="field" name="roundLimit" type="number" min="0" max="30" value="0"></label><label>Entry fee ($)<input class="field" name="feeAmount" type="number" min="0" step="0.01" value="0"></label><button type="submit" class="action primary">Create Upcoming Tournament</button></form></section><section class="panel director-studio-section"><h2>Tournament Registration & Launch</h2><label>Choose tournament<select id="studioTournamentSelect" class="field">' +
    events
      .map(
        (t) =>
          '<option value="' +
          esc(t.id) +
          '" ' +
          (t.id === tournament?.id ? "selected" : "") +
          ">" +
          esc(t.name) +
          " · " +
          esc(t.stage || t.status) +
          "</option>"
      )
      .join("") +
    "</select></label>" +
    table +
    (tournament
      ? '<div class="director-studio-payments"><h3>Signup & Payment Indicators</h3><p class="small">Entry fee: $' +
        Number(tournament.feeAmount || 0).toFixed(2) +
        " · Door fee: $" +
        Number(eventFee.amount || 0).toFixed(2) +
        " (" +
        esc(eventFee.scope) +
        ")</p>" +
        signupRows +
        "</div>"
      : "") +
    (eligible
      ? '<form id="studioSignupForm" class="studio-inline"><label>Search registered player database<input name="playerQuery" class="field" list="studioPlayerOptions" placeholder="Start typing a player name" autocomplete="off" required><datalist id="studioPlayerOptions">' +
        roster.map((p) => '<option value="' + esc(p.name + " #" + p.id) + '"></option>').join("") +
        '</datalist></label><button class="action primary" type="submit">Add Player</button></form>' +
        teamForm +
        '<div class="director-studio-section"><h3>Seeding Data (optional)</h3><p class="small">Enter event points or official rank values manually before selecting standings-based seeding. This prototype does not claim verified league rankings.</p><form id="studioMetricsForm" class="studio-inline"><label>Player' +
        sel(
          "playerId",
          options.filter((o) => tournament.registeredIds.includes(Number(o.value)))
        ) +
        '</label><label>Event points<input name="points" class="field" type="number" min="0" step="0.1" placeholder="Optional"></label><label>State rank<input name="stateRank" class="field" type="number" min="1" step="1" placeholder="Optional"></label><label>National rank<input name="nationalRank" class="field" type="number" min="1" step="1" placeholder="Optional"></label><button class="action ghost" type="submit">Save Seed Data</button></form></div>' +
        btn("Launch Tournament", "studiolaunch:" + tournament.id, "primary studio-launch")
      : "") +
    (tournament && tournament.stage !== "signup"
      ? btn("View Tournament", "event:" + tournament.id, "ghost studio-launch")
      : "") +
    "</section>" +
    rounders +
    "</div>"
  );
}
export function renderBoardFlex(state, { stationId, person }) {
  const station = state.boardStations?.find((s) => s.id === stationId);
  if (!station)
    return (
      '<section class="panel"><h2>Board unavailable</h2>' +
      btn("Board Center", "page:boardcenter", "primary") +
      "</section>"
    );
  const current = boardMatch(state, station.id),
    available = transferOptions(state, station.parentEventId).filter(
      (m) => m.id !== station.matchId
    );
  const child = (m) => state.events.find((t) => t.id === m.eventId)?.name || "Tournament";
  return (
    '<div class="board-flex"><div class="eyebrow">BOARD OPERATIONS</div><h1>Reassign ' +
    esc(station.label) +
    '</h1><p>Move a match to this board or flex it to another child tournament at the same event.</p><div class="board-local-notice">A match with saved rounds cannot be displaced. Move the running game to a free board first; otherwise, wait until that board is free.</div><section class="panel board-flex-current"><h2>Current Assignment</h2><p>' +
    (current
      ? esc(person(current.a)) + " vs " + esc(person(current.b)) + " · " + esc(child(current))
      : "Board is available") +
    "</p>" +
    btn("Back to Board Center", "page:boardcenter", "ghost") +
    '</section><section class="panel board-flex-form"><h2>Choose a Match</h2><form id="studioFlexForm"><label>Ready or currently assigned game<select class="field" name="matchId">' +
    available
      .map(
        (m) =>
          '<option value="' +
          esc(m.id) +
          '">' +
          esc(child(m)) +
          " · " +
          esc(person(m.a)) +
          " vs " +
          esc(person(m.b)) +
          " [" +
          esc(m.status) +
          "]</option>"
      )
      .join("") +
    '</select></label><button class="action primary" type="submit" ' +
    (available.length ? "" : "disabled") +
    ">Assign / Transfer to " +
    esc(station.label) +
    "</button></form></section></div>"
  );
}
