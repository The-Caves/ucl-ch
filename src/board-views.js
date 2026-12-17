import { boardStations, boardMatch, availableMatches } from "./board-control.js";
import { scorecard } from "./scorecard.js";
import { scheduleCandidates } from "./scheduling-policy.js";
import { childTournaments } from "./event-hierarchy.js";
import { batterySummary } from "./board-battery.js";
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

export function renderBoardCommand(state, parentId, person, batteryReports = {}) {
  const parent = state.eventGroups?.find((x) => x.id === parentId);
  const groups = state.eventGroups || [];
  const stations = parent ? boardStations(state, parent.id) : [];
  const ready = parent ? availableMatches(state, parent.id) : [];
  const queue = parent
    ? scheduleCandidates(
        state.matches,
        new Set(childTournaments(state, parent.id).map((t) => t.id))
      )
    : { held: [] };
  const frozen = parent
    ? state.matches.filter(
        (m) => childTournaments(state, parent.id).some((t) => t.id === m.eventId) && m.frozen
      )
    : [];
  const boardCard = (s) => {
    const m = boardMatch(state, s.id);
    const child = m ? state.events.find((t) => t.id === m.eventId) : null;
    const battery = batterySummary(batteryReports[s.id]);
    const batteryInfo =
      '<div class="board-battery board-battery-' +
      esc(battery.status) +
      '" title="' +
      esc(battery.detail) +
      '"><span aria-hidden="true">▣</span><strong>' +
      esc(battery.label) +
      '</strong><span class="board-battery-detail">' +
      esc(battery.detail) +
      "</span></div>";
    return (
      '<article class="board-floor-card ' +
      (m ? "occupied" : "empty") +
      '"><div class="board-floor-top"><h3>' +
      esc(s.label) +
      '</h3><span class="board-floor-status ' +
      (m ? "occupied" : "available") +
      '">' +
      (m ? "IN PROGRESS" : "AVAILABLE") +
      "</span></div>" +
      (m
        ? '<p class="board-floor-match">' +
          esc(person(m.a)) +
          " vs " +
          esc(person(m.b)) +
          '</p><p class="small">' +
          esc(child?.name || "Tournament") +
          "</p>"
        : '<p class="board-floor-match">Ready for next match</p>') +
      batteryInfo +
      '<div class="board-floor-actions">' +
      btn("Tablet Scoring", "boardtablet:" + s.id, "primary") +
      (!m
        ? btn("Assign Next", "boardassign:" + s.id, "ghost")
        : btn("Correct Match", "directorcorrect:" + m.id, "ghost")) +
      btn("Flex Board", "boardflexscreen:" + s.id, "ghost") +
      "</div></article>"
    );
  };
  const children = parent ? childTournaments(state, parent.id) : [];
  const holds =
    '<section class="panel board-hold-section"><h2>Tournament Assignment Holds</h2><p class="small">A hold blocks new board assignments without interrupting scoring already in progress.</p><div class="board-hold-list">' +
    children
      .map(
        (t) =>
          '<div class="board-hold-row"><strong>' +
          esc(t.name) +
          "</strong><span>" +
          esc(t.status) +
          "</span>" +
          btn(
            t.frozen ? "Unfreeze" : "Freeze",
            "holdtournament:" + t.id,
            t.frozen ? "ghost frozen" : "ghost"
          ) +
          "</div>"
      )
      .join("") +
    "</div></section>";
  return (
    '<div class="board-command"><div class="eyebrow">DIRECTOR OPERATIONS</div><h1>Board Command Center</h1><p class="board-floor-lead">Assign matches from any bracket in this event to physical boards. Open a board display to record each round and advance matches.</p><div class="board-local-notice"><strong>Local prototype</strong> — this view works in one browser and can sync other tabs on that browser. It is not yet paired to remote tablets.</div><div class="board-floor-controls"><label>Hosted event<select id="floorEventSelect" class="field">' +
    groups
      .map(
        (g) =>
          '<option value="' +
          esc(g.id) +
          '" ' +
          (g.id === parentId ? "selected" : "") +
          ">" +
          esc(g.name) +
          "</option>"
      )
      .join("") +
    "</select></label>" +
    btn("Add Board", "boardadd", "primary") +
    btn("Back to Director", "page:director", "ghost") +
    '</div><div class="board-floor-summary"><span><strong>' +
    stations.length +
    "</strong> boards</span><span><strong>" +
    stations.filter((s) => s.matchId).length +
    "</strong> in progress</span><span><strong>" +
    ready.length +
    "</strong> ready matches</span><span><strong>" +
    queue.held.length +
    '</strong> upper-bracket holds</span></div><div class="board-floor-grid">' +
    (stations.length
      ? stations.map(boardCard).join("")
      : '<p class="empty-tournaments">No boards assigned to this event. Add the first board to begin.</p>') +
    "</div>" +
    holds +
    '<section class="panel director-queue-panel"><h2>Next Matches</h2><p class="small">Ready games are prioritized by balanced winners/losers bracket waves. Late winners games wait until the corresponding losers round catches up.</p><div class="director-queue-list">' +
    (ready.length
      ? ready
          .slice(0, 10)
          .map(
            (m) =>
              '<div class="director-queue-row"><div><strong>' +
              esc(person(m.a)) +
              " vs " +
              esc(person(m.b)) +
              "</strong><p>" +
              esc(state.events.find((t) => t.id === m.eventId)?.name || "Tournament") +
              " · " +
              m.side +
              " round " +
              m.round +
              "</p></div>" +
              btn(m.frozen ? "Unfreeze" : "Freeze", "holdmatch:" + m.id, "ghost") +
              "</div>"
          )
          .join("")
      : '<p class="small">No ready games at the moment.</p>') +
    "</div>" +
    (queue.held.length
      ? '<p class="director-queue-held">' +
        queue.held.length +
        " winners-bracket match(es) are temporarily held while the lower bracket catches up.</p>"
      : "") +
    (frozen.length
      ? '<div class="director-queue-held"><strong>Manually frozen matches</strong>' +
        frozen
          .map(
            (m) =>
              '<div class="board-hold-row"><span>' +
              esc(m.id) +
              "</span>" +
              btn("Unfreeze", "holdmatch:" + m.id, "ghost") +
              "</div>"
          )
          .join("") +
        "</div>"
      : "") +
    "</section></div>"
  );
}
function select(name) {
  return (
    '<select class="field board-score-select" name="' +
    name +
    '">' +
    [0, 1, 2, 3, 4].map((x) => '<option value="' + x + '">' + x + "</option>").join("") +
    "</select>"
  );
}
export function renderBoardTablet(state, stationId, person) {
  const station = state.boardStations?.find((s) => s.id === stationId);
  if (!station)
    return (
      '<div class="board-tablet"><h1>Board not found</h1>' +
      btn("Return to Board Center", "page:boardcenter", "primary") +
      "</div>"
    );
  const m = boardMatch(state, stationId),
    t = m ? state.events.find((e) => e.id === m.eventId) : null,
    rows = m ? state.scorecards.filter((r) => r.matchId === m.id) : [],
    sc = m ? scorecard(rows, m.a, m.b, { maxRounds: Number(t?.roundLimit || 0) }) : null;
  const actor = (side, team) =>
    Array.isArray(team)
      ? '<label class="board-thrower">Current thrower<select class="field" name="thrower' +
        side +
        '">' +
        team
          .filter((id) => Number(id) > 0)
          .map((id) => '<option value="' + esc(id) + '">' + esc(person(id)) + "</option>")
          .join("") +
        "</select></label>"
      : "";
  const teamSection = (team, side) =>
    '<section class="board-score-entry-team"><h3>' +
    esc(person(team)) +
    "</h3>" +
    actor(side, team) +
    "<label>Bags in hole" +
    select(side.toLowerCase() + "In") +
    "</label><label>Bags on board" +
    select(side.toLowerCase() + "On") +
    "</label></section>";
  const info = station.lastMatchId
    ? '<p class="board-last-match">Last completed match: ' + esc(station.lastMatchId) + "</p>"
    : "";
  return (
    '<div class="board-tablet"><header class="board-tablet-header"><div><span>UCL SCORING · ' +
    esc(station.label) +
    "</span><h1>" +
    esc(station.label) +
    "</h1></div>" +
    btn("Board Center", "page:boardcenter", "ghost") +
    '</header><div class="board-local-notice">Local demonstration only — secure remote pairing and multi-device synchronization require the shared backend. Battery reporting on the director board card is optional and browser-dependent; unsupported devices show Battery unavailable.</div>' +
    (m
      ? '<div class="board-match-title"><strong>' +
        esc(t?.name || "Tournament") +
        "</strong><span>Round " +
        (rows.length + 1) +
        (t?.roundLimit
          ? "/" + t.roundLimit + (rows.length >= t.roundLimit ? " · tiebreak" : "")
          : "") +
        '</span></div><div class="board-big-score"><div><span>' +
        esc(person(m.a)) +
        "</span><strong>" +
        sc.scoreA +
        "</strong></div><b>–</b><div><span>" +
        esc(person(m.b)) +
        "</span><strong>" +
        sc.scoreB +
        '</strong></div></div><div class="board-live-ppr"><span>Team 1 PPR <strong>' +
        (sc.statsA.ppr ?? "—") +
        "</strong></span><span>Team 2 PPR <strong>" +
        (sc.statsB.ppr ?? "—") +
        '</strong></span></div><form id="boardRoundForm" class="board-round-form"><input type="hidden" name="stationId" value="' +
        esc(station.id) +
        '"><input type="hidden" name="matchId" value="' +
        esc(m.id) +
        '"><input type="hidden" name="expectedRound" value="' +
        rows.length +
        '"><div class="board-round-teams">' +
        teamSection(m.a, "A") +
        teamSection(m.b, "B") +
        '</div><button class="board-save-round" type="submit">Save Round ' +
        (rows.length + 1) +
        '</button></form><div class="board-saved-rounds"><h2>Saved Rounds</h2>' +
        (sc.history.length
          ? sc.history
              .slice()
              .reverse()
              .map(
                (r, i) =>
                  "<div><span>Round " +
                  (sc.history.length - i) +
                  "</span><strong>" +
                  r.scoreA +
                  "–" +
                  r.scoreB +
                  "</strong><span>" +
                  r.pointsA +
                  " vs " +
                  r.pointsB +
                  " bags pts</span></div>"
              )
              .join("")
          : "<p>No rounds saved yet.</p>") +
        "</div>"
      : '<section class="board-waiting"><h2>Board available</h2><p>There is no match assigned to this board. Ask the director to assign the next ready match.</p>' +
        info +
        "</section>") +
    "</div>"
  );
}
