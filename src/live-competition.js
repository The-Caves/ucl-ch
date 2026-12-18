// Shared server-confirmed scoring controls for the director and paired tablet.
import { batterySummary } from "./board-battery.js";
export const escapeLive = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
const h = escapeLive;
const names = {
  ppr: "PPR",
  record: "Record",
  random: "Random",
  top_top: "Top / Top",
  top_bottom: "Top / Bottom",
  top_middle: "Top / Middle",
  top_bottom_random: "Top / Bottom Random",
};
const options = (items, selected) =>
  items
    .map(
      ([value, label]) =>
        `<option value="${h(value)}"${String(value) === String(selected) ? " selected" : ""}>${h(label)}</option>`
    )
    .join("");
const link = (label, path) =>
  `<a class="entry-button secondary comp-link" href="${h(path)}" data-action="entrycompetition:${h(path.slice("#director/competition".length))}">${h(label)}</a>`;
function action(command, event, board, match, label, extra = "") {
  return `<form class="comp-registration-action live-action" data-live-command="${h(command)}" data-event="${h(event)}" data-board="${h(board)}" data-match="${h(match?.id)}" data-version="${h(match?.version)}">${extra}<button class="entry-button ${["release", "revoke", "share_revoke"].includes(command) ? "secondary" : "primary"}" type="submit">${h(label)}</button><p class="registration-message" role="status"></p></form>`;
}
export function renderRoundForm(m, { eventId = "", tablet = false } = {}) {
  if (!m || m.status !== "live") return "";
  if (m.frozen) return '<p class="competition-hint">Scoring paused by the director.</p>';
  const previous = m.rounds?.at(-1),
    member = (side, list) => {
      const prior = previous?.[side + "_thrower_id"];
      const selected =
        list.length === 2 && prior ? list.find((x) => x.id !== prior)?.id : list[0]?.id;
      return `<label>Thrower<select name="${side}_thrower" required>${options(
        list.map((x) => [x.id, x.name]),
        selected
      )}</select></label>`;
    };
  const bags = (side, name, list) =>
    `<fieldset class="live-bag-side"><legend>${h(name)}</legend>${member(side, list || [])}<div class="live-bag-fields"><label>Bags In<select name="${side}_in">${options(
      [0, 1, 2, 3, 4].map((x) => [x, x]),
      0
    )}</select></label><label>Bags On<select name="${side}_on">${options(
      [0, 1, 2, 3, 4].map((x) => [x, x]),
      0
    )}</select></label></div></fieldset>`;
  return `<form class="live-round-form" data-live-score="${tablet ? "tablet" : "director"}" data-event="${h(eventId)}" data-match="${h(m.id)}" data-version="${h(m.version)}" data-round="${h(m.next_round)}"><h3>Round ${h(m.next_round)}</h3><div class="live-bags-grid">${bags("a", m.a, m.a_members)}${bags("b", m.b, m.b_members)}</div><button type="submit" class="entry-button primary">Save Round</button><p class="registration-message" role="status"></p></form>`;
}
function renderCorrectionForm(m, eventId, repairTournamentId = "") {
  if (!m.rounds?.length || m.forfeit_winner) return "";
  const forms = [...m.rounds]
    .reverse()
    .map((r) => {
      const side = (id, team, members) =>
        `<fieldset class="live-bag-side"><legend>${h(team)}</legend><label>Thrower<select name="${id}_thrower">${options(
          members.map((x) => [x.id, x.name]),
          r[id + "_thrower_id"]
        )}</select></label><div class="live-bag-fields"><label>Bags In<select name="${id}_in">${options(
          [0, 1, 2, 3, 4].map((x) => [x, x]),
          r[id + "_in"]
        )}</select></label><label>Bags On<select name="${id}_on">${options(
          [0, 1, 2, 3, 4].map((x) => [x, x]),
          r[id + "_on"]
        )}</select></label></div></fieldset>`;
      return `<details class="live-rounder-wave"><summary>${Number(r.round_number) === Number(m.next_round || Number(m.rounds.at(-1)?.round_number) + 1) - 1 ? "Correct Last Round" : "Correct Round"} (${h(r.round_number)})</summary><form class="live-round-form" data-live-correction data-event="${h(eventId)}" data-tournament="${h(repairTournamentId)}" data-match="${h(m.id)}" data-version="${h(m.version)}" data-round="${h(r.round_number)}"><p class="competition-hint">Original scores remain in the audit history. Changing a finalized winner requires a frozen active elimination tournament and no started dependent matches.</p><div class="live-bags-grid">${side("a", m.a, m.a_members || [])}${side("b", m.b, m.b_members || [])}</div><label>Correction Reason<input name="reason" required minlength="3" maxlength="1000"></label><button class="entry-button secondary" type="submit">Save Correction</button>${repairTournamentId && m.status === "final" && m.side ? '<button class="entry-button secondary" type="submit" data-winner-repair="true">Preview Winner Repair</button>' : ""}<p class="registration-message" role="status"></p></form></details>`;
    })
    .join("");
  const sides = ["a", "b"].filter((side) => m[side + "_members"]?.length === 2);
  const ends = sides.length
    ? `<details class="live-rounder-wave"><summary>Correct Throwing Ends</summary>${action("correct_throwing_ends", eventId, null, m, "Save Throwing-End Correction", '<p class="competition-hint">Use only when the two registered partners on a side were recorded at the wrong ends throughout the match. Bag counts and team scores stay unchanged. No roster changes.</p>' + sides.map((side) => '<label><input type="checkbox" name="swap_' + side + '"> Correct ' + h(m[side]) + " throwing ends</label>").join("") + '<label>Correction Reason<input name="reason" required minlength="3" maxlength="1000"></label>')}</details>`
    : "";
  return ends + forms;
}
function historyLink(eventId, tournamentId, match) {
  return tournamentId && match?.id
    ? link(
        "Full Match History",
        "#director/competition/" + eventId + "/tournaments/" + tournamentId + "/history/" + match.id
      )
    : "";
}
export function renderEventLifecycle(e, tournaments = [], serverCanClose = null) {
  const completed = e.status === "completed";
  const canClose =
    serverCanClose ??
    (["scheduled", "live"].includes(e.status) &&
      tournaments.some((t) => t.status === "completed") &&
      tournaments.every((t) => ["completed", "cancelled"].includes(t.status)));
  if (!completed && !canClose) return "";
  return action(
    completed ? "event_reopen" : "event_close",
    e.id,
    null,
    { version: e.revision },
    completed ? "Reopen for Corrections" : "Close Event",
    '<p class="competition-hint">' +
      (completed
        ? "Reopening does not reopen registration or change any roster. Correct results, then close the event again."
        : "Close completed event, retain results and revoke old board sessions. All tournaments and pending repairs are verified on the server.") +
      '</p><label>Reason<input name="reason" required minlength="3" maxlength="1000"></label>'
  );
}
function forfeitRepairForm(eventId, tournamentId, m, rounders = false) {
  if (m.status !== "final" || !m.forfeit_winner) return "";
  return action(
    rounders ? "rounder_forfeit_correct" : "forfeit_repair_request",
    eventId,
    null,
    m,
    rounders ? "Correct Rounders Forfeit" : "Preview Forfeit Correction",
    '<input type="hidden" name="tournament" value="' +
      h(tournamentId) +
      '"><label>Correction<select name="mode"><option value="reverse_winner">Reverse Forfeit Winner</option><option value="resume">Undo Forfeit and Resume Match</option></select></label><p class="competition-hint">' +
      (rounders
        ? "A locked qualification may only reverse the forfeited winner before elimination begins. Undo is limited to unplayed later Rounders."
        : "The preview includes affected dependent matches. Actual bag counts and registered players remain unchanged.") +
      '</p><label>Reason<input name="reason" required minlength="3" maxlength="1000"></label>'
  );
}
export function renderMatchHistory(eventId, tournamentId, data) {
  const path = "#director/competition/" + eventId + "/tournaments/" + tournamentId;
  if (!data?.match) return link("Back to Tournament", path) + "<p>Match history unavailable.</p>";
  const m = data.match;
  const locked = data.rounders_locked && !data.rounders_reseed_allowed;
  const rows = [...(m.rounds || [])]
    .reverse()
    .map(
      (r) =>
        "<tr><td>" +
        h(r.round_number) +
        "</td><td>" +
        h(r.a_in) +
        " in / " +
        h(r.a_on) +
        " on · " +
        h(m.a_members?.find((x) => x.id === r.a_thrower_id)?.name || "") +
        "</td><td>" +
        h(r.b_in) +
        " in / " +
        h(r.b_on) +
        " on · " +
        h(m.b_members?.find((x) => x.id === r.b_thrower_id)?.name || "") +
        "</td><td>" +
        h(r.a_points) +
        " – " +
        h(r.b_points) +
        "</td><td>" +
        (r.correction_id ? "Corrected" : "Original") +
        "</td></tr>"
    )
    .join("");
  const page =
    '<div class="competition-actions">' +
    (data.offset > 0
      ? '<button class="entry-button secondary" data-action="entrydirectoroffset:prev">Newer Rounds</button>'
      : "") +
    "<span>" +
    h(data.count ? data.offset + 1 : 0) +
    "–" +
    h(Math.min(data.offset + 25, data.count)) +
    " of " +
    h(data.count) +
    " rounds (newest first)</span>" +
    (data.offset + 25 < data.count
      ? '<button class="entry-button secondary" data-action="entrydirectoroffset:next">Older Rounds</button>'
      : "") +
    "</div>";
  return (
    link(
      "Back to " + (m.rounder_round ? "Rounders" : "Repair Review"),
      path + (m.rounder_round ? "/rounders" : "/repairs")
    ) +
    link("Event", "#director/competition/" + eventId) +
    '<header class="comp-hero"><h1>Match History</h1><p>' +
    h(data.tournament_name) +
    " · Match " +
    h(m.match_number) +
    "</p></header>" +
    liveMatchDisplay(m) +
    (data.archived
      ? '<p class="competition-hint">Archived match — original ledger retained for audit; read-only.</p>'
      : data.event_status === "completed"
        ? '<p class="competition-hint">Reopen the completed event for corrections.</p>'
        : locked
          ? '<p class="competition-hint">Pause the unplayed elimination bracket to correct locked Rounders. Once elimination begins, automatic re-pairing is prohibited.</p>'
          : "") +
    '<section class="admin-data-panel live-rounder-setup"><h2>Recorded Rounds</h2>' +
    page +
    '<div class="live-table-scroll"><table><thead><tr><th>Round</th><th>' +
    h(m.a) +
    "</th><th>" +
    h(m.b) +
    "</th><th>Points</th><th>Record</th></tr></thead><tbody>" +
    rows +
    "</tbody></table></div>" +
    (data.can_correct
      ? m.forfeit_winner
        ? m.rounder_round
          ? forfeitRepairForm(eventId, tournamentId, m, true)
          : link("Review Forfeit Correction", path + "/repairs")
        : renderCorrectionForm(m, eventId, tournamentId)
      : "") +
    "</section>"
  );
}
export function buildRoundRequest(form, requestId) {
  const fd = new FormData(form),
    d = form.dataset,
    n = (key) => Number(fd.get(key));
  const out = {
    p_match: d.match,
    p_request: requestId,
    p_version: Number(d.version),
    p_round: Number(d.round),
    p_a_thrower: fd.get("a_thrower"),
    p_b_thrower: fd.get("b_thrower"),
    p_a_in: n("a_in"),
    p_a_on: n("a_on"),
    p_b_in: n("b_in"),
    p_b_on: n("b_on"),
  };
  for (const side of ["a", "b"]) {
    const a = out["p_" + side + "_in"],
      b = out["p_" + side + "_on"];
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a + b > 4)
      throw Error("Each side can throw at most four bags.");
    if (!out["p_" + side + "_thrower"]) throw Error("Select the actual thrower for each side.");
  }
  return out;
}
export function liveMatchDisplay(m) {
  const awarded = m.forfeit_winner;
  return `<div class="live-match-header"><div><small>${h(m.tournament_name || "")}${m.rounder_round ? " · Rounders " + h(m.rounder_round) : ""}</small><strong>Match ${h(m.match_number)}</strong></div><span class="director-status ${h(m.status)}">${awarded ? "Final · Forfeit" : h(m.status)}</span></div><div class="live-scoreline"><span>${h(m.a || "Awaiting player")}</span><strong>${awarded ? (awarded === "a" ? "W" : "F") : h(m.score_a)}</strong><span>–</span><strong>${awarded ? (awarded === "b" ? "W" : "F") : h(m.score_b)}</strong><span>${h(m.b || "Awaiting player")}</span></div>`;
}
export function deviceConnection(b, now = Date.now()) {
  if (!b.paired) return b.pairing_pending ? "Awaiting pair" : "Not paired";
  const seen = Date.parse(b.last_seen_at || "");
  if (!Number.isFinite(seen) || seen > now + 60000) return "No recent heartbeat";
  const seconds = Math.max(0, Math.floor((now - seen) / 1000));
  if (seconds > 180) return "Heartbeat stale · " + Math.floor(seconds / 60) + " min ago";
  if (seconds > 90) return "Heartbeat delayed · " + Math.floor(seconds / 60) + " min ago";
  return "Checked in · " + seconds + "s ago";
}
export function boardBatteryLabel(b) {
  if (!b.paired) return b.pairing_pending ? "Pairing code issued" : "Not paired";
  const report = {
    at: Date.parse(b.last_seen_at || ""),
    status: b.battery_supported === true ? "available" : "unavailable",
    percent: b.battery_percent,
    charging: b.charging,
  };
  return batterySummary(report).label;
}
export function renderTournamentControl(eventId, t) {
  if (!["ready", "live"].includes(t?.status)) return "";
  const command = t.frozen ? "resume_tournament" : "freeze_tournament";
  return action(
    command,
    eventId,
    null,
    { version: t.revision },
    t.frozen ? "Resume Tournament" : "Pause Tournament",
    `<input type="hidden" name="tournament" value="${h(t.id)}"><label>Reason<input name="reason" required minlength="3" maxlength="1000"></label>`
  );
}
function renderForfeit(eventId, m) {
  if (!m || m.frozen || !["ready", "live"].includes(m.status)) return "";
  return `<details class="live-rounder-wave"><summary>Record Forfeit · Match ${h(m.match_number)}</summary>${action(
    "forfeit",
    eventId,
    null,
    m,
    "Confirm Forfeit",
    `<input type="hidden" name="tournament" value="${h(m.tournament_id)}"><label>Winning Side<select name="winner" required><option value="">Select winner</option>${options(
      [
        ["a", m.a],
        ["b", m.b],
      ]
    )}</select></label><label>Reason<input name="reason" required minlength="3" maxlength="1000"></label><p class="competition-hint">Advances the chosen side, releases any board, and excludes this match from rating calculations.</p>`
  )}</details>`;
}
const queueHoldLabels = {
  event_closed: "Event not open for play",
  tournament_unavailable: "Tournament not ready",
  tournament_paused: "Tournament paused",
  match_paused: "Match paused",
  earlier_rounders: "Earlier Rounder not complete",
  lower_bracket: "Waiting for lower bracket to catch up",
  player_busy: "Player in another match",
};
export function queueHoldLabel(match) {
  const reason = queueHoldLabels[match?.hold_code] || "Not eligible";
  const boards = Array.isArray(match?.busy_boards) ? match.busy_boards.filter(Boolean) : [];
  return (
    reason + (match?.hold_code === "player_busy" && boards.length ? " · " + boards.join(", ") : "")
  );
}
const queueMatchLabel = (m) =>
  `#${m.match_number} · ${m.tournament_name} · ${m.a} / ${m.b}${m.resuming ? " · Resume round " + m.next_round : ""}`;
function renderVenueQueue(data) {
  // Earlier staging deployments returned only ready; keep the existing manual
  // controls usable until the migrated server response is available.
  if (!data.queue_policy)
    return `<p class="competition-hint">${(data.ready || []).length} of ${h(data.ready_count)} ready matches shown. Scores are server-confirmed.</p>`;
  const boards = data.boards || [],
    active = boards.filter((b) => b.match).length,
    free = boards.filter((b) => b.enabled !== false && !b.match).length,
    ready = data.ready || [],
    held = data.held || [],
    tournaments = data.tournament_queue || [];
  return `<section class="admin-data-panel live-queue-dashboard">
    <div class="live-queue-stats">
      <div><strong>${h(free)}</strong><span>Available Boards</span></div>
      <div><strong>${h(active)}</strong><span>Active Matches</span></div>
      <div><strong>${h(data.ready_count)}</strong><span>Eligible Matches</span></div>
      <div><strong>${h(data.held_count)}</strong><span>Held Matches</span></div>
    </div>
    <div class="live-queue-recommendation">${ready.length ? `<div><small>Next Recommended Match</small><strong>${h(queueMatchLabel(ready[0]))}</strong></div>` : "<strong>No eligible match right now</strong>"}${ready.length && !free ? "<span>Waiting for an available board</span>" : ""}</div>
    ${tournaments.length ? `<h2>Tournament Queue</h2><div class="live-table-scroll"><table><thead><tr><th>Tournament</th><th>In Play</th><th>Eligible</th><th>Held</th><th>Pending</th><th>Completed</th></tr></thead><tbody>${tournaments.map((t) => `<tr><td><strong>${h(t.name)}</strong>${t.frozen ? '<small class="live-queue-state">Paused</small>' : ""}</td><td>${h(t.active_count)}</td><td>${h(t.ready_count)}</td><td>${h(t.held_count)}</td><td>${h(t.pending_count)}</td><td>${h(t.completed_count)}</td></tr>`).join("")}</tbody></table></div>` : ""}
    ${Number(data.ready_count) > ready.length || Number(data.tournament_queue_count) > tournaments.length ? `<p class="competition-hint">Showing ${ready.length} of ${h(data.ready_count)} eligible matches and ${tournaments.length} of ${h(data.tournament_queue_count)} tournaments.</p>` : ""}
    ${held.length ? `<details class="live-rounder-wave live-queue-held" data-queue-held><summary>Held Matches · ${h(data.held_count)}</summary><div class="live-table-scroll"><table><thead><tr><th>Match</th><th>Assignment Hold</th></tr></thead><tbody>${held.map((m) => `<tr><td>${h(queueMatchLabel(m))}</td><td>${h(queueHoldLabel(m))}</td></tr>`).join("")}</tbody></table></div>${Number(data.held_count) > held.length ? `<p class="competition-hint">Showing ${held.length} of ${h(data.held_count)} held matches.</p>` : ""}</details>` : ""}
  </section>`;
}
export function renderBoardFloor(eventId, data, invite) {
  if (!data) return '<p class="admin-empty">Board floor unavailable.</p>';
  const path = "#director/competition/" + eventId;
  const ready = data.ready || [];
  const available = (data.boards || []).filter((b) => b.enabled !== false && !b.match);
  const boardCards = (data.boards || [])
    .map((b) => {
      const m = b.match,
        enabled = b.enabled !== false;
      const queue = ready.map((x) => [x.id + "|" + x.version, queueMatchLabel(x)]);
      const destinations = available
        .filter((other) => other.id !== b.id)
        .map((other) => [other.id, other.label + (other.paired ? "" : " · Not paired")]);
      const move =
        data.queue_policy && m && destinations.length
          ? `<details class="live-rounder-wave" data-move-board="${h(b.id)}"><summary>Move Match to Another Board</summary>${action("move_board", eventId, b.id, m, "Move Match", `<label>Destination Board<select name="destination_board" required><option value="">Select available board</option>${options(destinations)}</select></label><label>Reason<input name="reason" required minlength="3" maxlength="1000"></label>`)}</details>`
          : "";
      const assignments = !enabled
        ? '<p class="competition-hint">Board disabled.</p>'
        : queue.length
          ? (data.queue_policy
              ? action("assign_next", eventId, b.id, ready[0], "Assign Recommended Match")
              : "") +
            action(
              "assign",
              eventId,
              b.id,
              null,
              "Assign Match",
              `<label>Eligible Match<select name="assignment" required>${options(queue)}</select></label>`
            )
          : '<p class="competition-hint">No eligible matches.</p>';
      return `<article class="admin-data-panel live-board-card"><header><h3>${h(b.label)}</h3><span class="live-battery" data-device-battery="${h(b.id)}">${h(boardBatteryLabel(b))}</span></header><p class="competition-hint" data-device-heartbeat="${h(b.id)}">${h(deviceConnection(b))}</p>${m ? liveMatchDisplay(m) + renderRoundForm(m, { eventId }) + historyLink(eventId, m.tournament_id, m) + renderCorrectionForm(m, eventId) + renderForfeit(eventId, m) + `<div class="competition-actions">${action(m.frozen ? "unfreeze" : "freeze", eventId, b.id, m, m.frozen ? "Resume" : "Pause")}${action("release", eventId, b.id, m, "Release Board")}</div>` + move : assignments}${enabled ? `<div class="competition-actions">${action("pair", eventId, b.id, null, b.paired ? "Replace Tablet" : "Pair Tablet")}${b.paired || b.pairing_pending ? action("revoke", eventId, b.id, null, "Revoke Tablet") : ""}</div>` : ""}</article>`;
    })
    .join("");
  const recent = (data.recent || [])
    .map(
      (m) =>
        `<article class="admin-data-panel live-board-card">${liveMatchDisplay(m)}${historyLink(eventId, m.tournament_id, m)}${renderCorrectionForm(m, eventId)}</article>`
    )
    .join("");
  // Existing director forfeit capabilities remain available for otherwise ready
  // matches that are held for pacing or player availability, not paused/closed rows.
  const forfeits = [
    ...ready,
    ...(data.held || []).filter((m) =>
      ["player_busy", "earlier_rounders", "lower_bracket"].includes(m.hold_code)
    ),
  ]
    .map((m) => renderForfeit(eventId, m))
    .filter(Boolean)
    .join("");
  return `${link("← Event", path)}<header class="comp-hero"><h1>Board Control</h1><p>${h(data.event_name)}</p><p data-live-status role="status"></p></header><div class="competition-actions">${action("add", eventId, null, null, "Add Board", '<label>Board Name (Optional)<input name="label" maxlength="80" placeholder="Board"></label>')}${action("share", eventId, null, null, "Create Spectator Code")}${action("share_revoke", eventId, null, null, "Revoke Spectator Code")}<button class="entry-button secondary" data-live-refresh>Refresh</button></div>${invite ? `<section class="admin-data-panel live-invite"><h2>${invite.kind === "pair" ? "Tablet Pairing Code" : "Spectator Access Code"}</h2><p>Open <a href="live.html?mode=${invite.kind === "pair" ? "tablet" : "spectator"}" target="_blank" rel="noopener">the ${invite.kind === "pair" ? "scoring tablet" : "spectator"} page</a> on the other device and enter this code. Valid for ${invite.kind === "pair" ? "10 minutes and one use" : "24 hours"}.</p><input aria-label="Access code" readonly value="${h(invite.code)}"><button class="entry-button secondary" type="button" data-live-copy>Copy Code</button></section>` : ""}${renderVenueQueue(data)}<div class="live-board-grid">${boardCards || '<p class="admin-empty">Add a board to begin.</p>'}</div>${forfeits ? `<details class="admin-data-panel live-rounder-setup"><summary>Ready Match Forfeits</summary>${forfeits}</details>` : ""}${recent ? `<section class="admin-data-panel live-rounder-setup"><h2>Recent Completed Matches</h2><div class="live-board-grid">${recent}</div></section>` : ""}`;
}
export function renderRounders(eventId, tournamentId, data) {
  const path = "#director/competition/" + eventId + "/tournaments/" + tournamentId,
    t = data?.tournament;
  if (!t) return '<p class="admin-empty">Rounders unavailable.</p>';
  const header = `${link("← Tournament", path)}<header class="comp-hero"><h1>Rounders</h1><p>${h(t.name)} · ${h(data.event_name)}</p><p data-live-status role="status"></p></header>`;
  if (!data.started)
    return (
      header +
      `<section class="admin-data-panel live-rounder-setup"><h2>Rounder Configuration</h2><p>At least 4 checked-in players are required. Check in or withdraw every active player before starting. Start locks the roster, ranking rule and elimination team setup. Rotating sit-outs are recorded when necessary.</p>${action(
        "rounders_start",
        eventId,
        null,
        null,
        "Start Rounders",
        `<label>Rank By<select name="ranking">${options(
          [
            ["ppr", "PPR"],
            ["record", "Record (Win Percentage)"],
          ],
          "ppr"
        )}</select></label><label>Elimination Teams<select name="team_size">${options(
          [
            [1, "Singles"],
            [2, "Doubles"],
          ].filter(
            ([size]) =>
              t.rounders_elimination_team_size == null ||
              size === Number(t.rounders_elimination_team_size)
          ),
          Number(t.rounders_elimination_team_size ?? (t.format === "doubles_swap" ? 2 : 1))
        )}</select></label><label>Pairing Method<select name="pairing">${options(
          Object.entries(names).filter(([key]) => !["ppr", "record"].includes(key)),
          t.pairing_method || "top_bottom"
        )}</select></label><input type="hidden" name="tournament" value="${h(tournamentId)}">`
      )}</section>`
    );
  const done = (data.rounds || []).every((r) => Number(r.final) === Number(r.matches));
  const standings = (data.standings || [])
    .map(
      (x) =>
        `<tr><td>${x.games ? h(x.rank) : "—"}</td><td>${h(x.display_name)}</td><td>${h(x.wins)}–${h(x.losses)}</td><td>${x.ppr == null ? "—" : Number(x.ppr).toFixed(2)}</td><td>${h(x.sitouts)}</td></tr>`
    )
    .join("");
  const rounds = (data.rounds || [])
    .map(
      (r) =>
        `<details class="live-rounder-wave"><summary>Rounder ${h(r.round)} · ${h(r.final)} / ${h(r.matches)} Complete</summary>${(
          data.matches || []
        )
          .filter((m) => m.round === r.round)
          .map((m) => liveMatchDisplay(m) + historyLink(eventId, tournamentId, m))
          .join("")}</details>`
    )
    .join("");
  return (
    header +
    `<div class="competition-actions">${link("Board Control", "#director/competition/" + eventId + "/boards")}<button class="entry-button secondary" data-live-refresh>Refresh</button>${data.locked ? link("View Elimination Bracket", path + "/bracket") : done ? action("rounders_finish", eventId, null, null, "Generate Elimination Bracket", `<input type="hidden" name="tournament" value="${h(tournamentId)}">`) : ""}</div><section class="admin-data-panel live-rounder-setup"><h2>Rounder Standings</h2><p>Ranked by ${h(names[data.ranking])} · ${h(data.team_size === 2 ? names[data.pairing] + " Doubles" : "Singles")} · ${data.locked ? "Locked" : "In Progress"}</p><div class="live-table-scroll"><table><thead><tr><th>Rank</th><th>Player</th><th>Record</th><th>PPR</th><th>Sit-outs</th></tr></thead><tbody>${standings}</tbody></table></div></section><section class="admin-data-panel live-rounder-setup"><h2>Rounders</h2>${rounds}</section>`
  );
}
export function renderSpectator(data) {
  const list = (data.matches || []).map((m) =>
    liveMatchDisplay({
      ...m,
      tournament_name: m.board
        ? m.board
        : m.stage === "rounders"
          ? "Rounders " + m.round
          : "Elimination",
    })
  );
  return `<header class="live-page-top"><h1>${h(data.event_name)}</h1><span class="live-battery">Live Scores · Staging</span></header><label>Tournament<select id="liveSpectatorTournament">${options(
    (data.tournaments || []).map((t) => [t.id, t.name]),
    data.selected
  )}</select></label><div class="live-spectator-matches">${list.join("") || "<p>No active or completed matches yet.</p>"}</div>`;
}

// A reviewed repair never silently changes the roster or overwrites the played bag ledger.
export function renderRepairWorkspace(
  eventId,
  tournamentId,
  data,
  { candidates = [], candidateError = false, search = "" } = {}
) {
  const back = link(
    "Back to Tournament",
    "#director/competition/" + eventId + "/tournaments/" + tournamentId
  );
  if (!data) return back + '<p class="competition-hint">Repair workspace unavailable.</p>';
  const tournament = '<input type="hidden" name="tournament" value="' + h(tournamentId) + '">';
  const reason =
    '<label>Reason<input name="reason" required minlength="3" maxlength="1000"></label>';
  const cases = data.cases || [];
  const pending = cases.some((x) => x.status === "pending");
  const allowed = (data.frozen || data.tournament_status === "completed") && !pending;
  const substitutionForm =
    data.substitution_supported && data.tournament_status === "ready" && allowed
      ? '<section class="admin-data-panel panel comp-section"><h2>Replace Incorrect Player</h2><div class="comp-section-body"><p class="competition-hint">Correct an incorrectly entered player before play starts. The correct entrant keeps the seed and teammate. Only unplayed bracket slots are rebuilt. The roster locks when play starts.</p>' +
        '<form id="directorFilterForm" class="comp-filter roster-filter"><label>Search Replacement Player<input type="search" name="search" minlength="2" maxlength="80" value="' +
        h(search) +
        '" required placeholder="Player name or username"></label><button class="entry-button primary" type="submit">Search</button></form>' +
        (candidateError
          ? '<p role="alert">Replacement search unavailable. Refresh and try again.</p>'
          : search.length >= 2 && !candidates.length
            ? "<p>No available eligible replacement players found.</p>"
            : "") +
        (candidates.length
          ? action(
              "substitution_request",
              eventId,
              null,
              { version: data.tournament_revision },
              data.local_direct ? "Preview Player Correction" : "Request Player Replacement",
              tournament +
                '<label>Incorrect Player<select required name="original_member"><option value="">Choose an entrant</option>' +
                options(
                  (data.substitution_entries || []).flatMap((e) =>
                    (e.members || []).map((m) => [
                      e.id + "|" + m.id,
                      "Seed " + e.seed + " · " + m.name + " (" + e.name + ")",
                    ])
                  )
                ) +
                "</select></label>" +
                '<label>Correct Replacement<select name="replacement_profile" required><option value="">Select replacement</option>' +
                options(
                  candidates.map((p) => [
                    p.id,
                    p.display_name +
                      (p.username ? " (@" + p.username + ")" : "") +
                      (p.state ? " · " + p.state : ""),
                  ])
                ) +
                "</select></label>" +
                reason +
                (data.local_direct
                  ? '<p class="competition-hint">Review the change before applying it. The director and reason are recorded in the audit history.</p>'
                  : '<p class="competition-hint">A second authorized director must review the correction before changes are applied.</p>')
            )
          : "") +
        "</div></section>"
      : data.substitution_locked || ["live", "completed"].includes(data.tournament_status)
        ? '<p class="competition-hint">Roster locked once the tournament starts. Use round or throwing-end corrections instead. No player substitution is allowed.</p>'
        : data.substitution_supported === false && allowed
          ? '<p class="competition-hint">Direct replacement is unavailable for this bracket. Locked Rounders qualification and other unsupported states require manual review.</p>'
          : "";
  const matchForms = (data.matches || [])
    .map((m) => {
      const r = m.rounds?.at(-1);
      const side = (id) =>
        '<fieldset class="live-bag-side"><legend>' +
        h(m[id]) +
        '</legend><label>Actual Thrower<select name="' +
        id +
        '_thrower" required>' +
        options(
          (m[id + "_members"] || []).map((x) => [x.id, x.name]),
          r[id + "_thrower_id"]
        ) +
        '</select></label><div class="live-bag-fields">' +
        ["in", "on"]
          .map(
            (bag) =>
              "<label>Bags " +
              bag +
              '<select name="' +
              id +
              "_" +
              bag +
              '">' +
              options(
                [0, 1, 2, 3, 4].map((n) => [n, n]),
                r[id + "_" + bag]
              ) +
              "</select></label>"
          )
          .join("") +
        "</div></fieldset>";
      return (
        '<details class="live-rounder-wave"><summary>Match ' +
        h(m.match_number) +
        " · " +
        h(m.a) +
        " vs " +
        h(m.b) +
        " · " +
        h(m.status) +
        "</summary>" +
        liveMatchDisplay(m) +
        historyLink(eventId, tournamentId, m) +
        renderCorrectionForm(m, eventId) +
        forfeitRepairForm(eventId, tournamentId, m) +
        (m.status === "final" && r && !m.forfeit_winner
          ? action(
              "repair_winner_request",
              eventId,
              null,
              m,
              "Request Winner Correction",
              tournament +
                '<p class="competition-hint">Correct this recorded round. A finalized winner must reverse. Use Full Match History for earlier rounds. ' +
                (data.local_direct
                  ? "Review the replay plan before applying."
                  : "An independent reviewer must approve the replay plan.") +
                '</p><div class="live-bags-grid">' +
                side("a") +
                side("b") +
                "</div>" +
                reason
            )
          : "") +
        action(
          "repair_roster_request",
          eventId,
          null,
          m,
          "Report Matchup Issue",
          tournament +
            '<p class="competition-hint">Records a matchup issue only. Does not transfer scores or change registered players.</p>' +
            reason
        ) +
        "</details>"
      );
    })
    .join("");
  return (
    back +
    '<section class="competition-hero"><h1>Repair Review</h1><p>' +
    h(data.event_name) +
    " · " +
    h(data.tournament_name) +
    '</p></section><p class="competition-hint">' +
    (data.local_direct
      ? "Authorized local directors can apply audited corrections to local tournaments without additional approval."
      : "A winner correction requires independent state or national review with organization access.") +
    " Only affected downstream matches are replaced; original scores and rounds remain in the audit history. Reopened tournaments remain paused.</p>" +
    '<section class="competition-panel"><h2>Repair Cases</h2>' +
    (cases.length
      ? cases
          .map((c) => {
            const extra =
              tournament +
              '<input type="hidden" name="repair_case" value="' +
              h(c.id) +
              '">' +
              reason;
            const proposal = c.proposal;
            return (
              '<article class="live-rounder-wave"><h3>Match ' +
              h(c.match_number) +
              " · " +
              h(
                c.kind === "winner"
                  ? c.proposal?.operation === "forfeit"
                    ? "Forfeit Correction"
                    : "Winner Correction"
                  : c.substitution
                    ? "Player Replacement"
                    : "Roster Dispute"
              ) +
              "</h3><p><strong>" +
              h(c.status.replaceAll("_", " ")) +
              "</strong> · " +
              h(c.reason) +
              "</p>" +
              (c.substitution
                ? "<p><strong>" +
                  h(c.substitution.outgoing_name) +
                  " → " +
                  h(c.substitution.incoming_name) +
                  "</strong> · Seed " +
                  h(c.substitution.seed) +
                  "</p><p>Only the affected branch is rebuilt. Past bags are not transferred.</p>"
                : "") +
              (proposal?.operation === "forfeit"
                ? "<p>" +
                  h(
                    proposal.mode === "resume"
                      ? "Resume actual original match"
                      : "Reverse forfeited winner"
                  ) +
                  " — raw bag counts unchanged.</p>"
                : proposal
                  ? "<p>" +
                    (proposal.round_number ? "Round " + h(proposal.round_number) + " · " : "") +
                    "Proposed score: " +
                    h(proposal.old_score_a) +
                    " – " +
                    h(proposal.old_score_b) +
                    " → " +
                    h(proposal.score_a) +
                    " – " +
                    h(proposal.score_b) +
                    "</p>"
                  : "") +
              "<p>" +
              h(c.impact?.length || 0) +
              (c.substitution
                ? " affected matches in review plan</p>"
                : " dependent matches in review plan</p>") +
              ((c.impact || []).length
                ? "<ul>" +
                  c.impact
                    .map(
                      (m) =>
                        "<li>Match " +
                        h(m.match_number) +
                        " · " +
                        h(m.status) +
                        " · " +
                        h(m.a || "TBD") +
                        " " +
                        h(m.a_score) +
                        " – " +
                        h(m.b_score) +
                        " " +
                        h(m.b || "TBD") +
                        " · " +
                        h(m.recorded_rounds) +
                        " recorded rounds " +
                        historyLink(eventId, tournamentId, m) +
                        "</li>"
                    )
                    .join("") +
                  "</ul>"
                : "") +
              (c.review_reason ? "<p>Decision: " + h(c.review_reason) + "</p>" : "") +
              (c.status === "manual_review"
                ? "<p>Roster dispute referred for manual handling; no players or scores were changed.</p>"
                : "") +
              (c.status === "applied"
                ? "<p>" + h(c.replaced_matches) + " replacement matches created.</p>"
                : "") +
              (c.can_review &&
              c.status === "pending" &&
              (!c.substitution || (data.tournament_status === "ready" && !data.substitution_locked))
                ? (c.kind === "winner"
                    ? action(
                        "repair_apply",
                        eventId,
                        null,
                        null,
                        data.local_direct ? "Apply and Rebuild" : "Approve and Rebuild",
                        extra
                      )
                    : c.substitution
                      ? action(
                          "substitution_apply",
                          eventId,
                          null,
                          null,
                          data.local_direct
                            ? "Apply Player Correction"
                            : "Approve Player Replacement",
                          extra
                        )
                      : action(
                          "repair_manual_review",
                          eventId,
                          null,
                          null,
                          "Refer for Manual Handling",
                          extra
                        )) + action("repair_reject", eventId, null, null, "Reject Request", extra)
                : "") +
              (c.mine && c.status === "pending"
                ? action("repair_cancel", eventId, null, null, "Cancel Request", extra)
                : "") +
              "</article>"
            );
          })
          .join("")
      : "<p>No repair cases.</p>") +
    "</section>" +
    substitutionForm +
    '<section class="competition-panel"><h2>Report a Match Issue</h2>' +
    (allowed
      ? matchForms || "<p>No eligible matches.</p>"
      : pending
        ? "<p>Resolve or cancel the pending case before creating another.</p>"
        : "<p>Pause the active tournament before requesting a repair.</p>") +
    "</section>"
  );
}
