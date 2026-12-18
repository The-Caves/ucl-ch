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
function renderCorrectionForm(m, eventId) {
  if (!m.rounds?.length || m.forfeit_winner) return "";
  const forms = [...m.rounds]
    .reverse()
    .map((r, index) => {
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
      return `<details class="live-rounder-wave"><summary>${index === 0 ? "Correct Last Round" : "Correct Round"} (${h(r.round_number)})</summary><form class="live-round-form" data-live-correction data-event="${h(eventId)}" data-match="${h(m.id)}" data-version="${h(m.version)}" data-round="${h(r.round_number)}"><p class="competition-hint">Original scores remain in the audit history. Changing a finalized winner requires a frozen active elimination tournament and no started dependent matches.</p><div class="live-bags-grid">${side("a", m.a, m.a_members || [])}${side("b", m.b, m.b_members || [])}</div><label>Correction Reason<input name="reason" required minlength="3" maxlength="1000"></label><button class="entry-button secondary" type="submit">Save Correction</button><p class="registration-message" role="status"></p></form></details>`;
    })
    .join("");
  const sides = ["a", "b"].filter((side) => m[side + "_members"]?.length === 2);
  const ends = sides.length
    ? `<details class="live-rounder-wave"><summary>Correct Throwing Ends</summary>${action("correct_throwing_ends", eventId, null, m, "Save Throwing-End Correction", '<p class="competition-hint">Use only when the two registered partners on a side were recorded at the wrong ends throughout the match. Bag counts and team scores stay unchanged. No roster changes.</p>' + sides.map((side) => '<label><input type="checkbox" name="swap_' + side + '"> Correct ' + h(m[side]) + " throwing ends</label>").join("") + '<label>Correction Reason<input name="reason" required minlength="3" maxlength="1000"></label>')}</details>`
    : "";
  return ends + forms;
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
function battery(b) {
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
export function renderBoardFloor(eventId, data, invite) {
  if (!data) return '<p class="admin-empty">Board floor unavailable.</p>';
  const path = "#director/competition/" + eventId;
  const ready = data.ready || [];
  const boardCards = (data.boards || [])
    .map((b) => {
      const m = b.match;
      const queue = ready.map((x) => [
        x.id + "|" + x.version,
        `#${x.match_number} · ${x.tournament_name} · ${x.a} / ${x.b}`,
      ]);
      return `<article class="admin-data-panel live-board-card"><header><h3>${h(b.label)}</h3><span class="live-battery">${h(battery(b))}</span></header>${m ? liveMatchDisplay(m) + renderRoundForm(m, { eventId }) + renderCorrectionForm(m, eventId) + renderForfeit(eventId, m) + `<div class="competition-actions">${action(m.frozen ? "unfreeze" : "freeze", eventId, b.id, m, m.frozen ? "Resume" : "Pause")}${action("release", eventId, b.id, m, "Release Board")}</div>` : queue.length ? action("assign", eventId, b.id, null, "Assign Match", `<label>Ready Match<select name="assignment" required>${options(queue)}</select></label>`) : '<p class="competition-hint">No ready matches.</p>'}<div class="competition-actions">${action("pair", eventId, b.id, null, b.paired ? "Replace Tablet" : "Pair Tablet")}${b.paired || b.pairing_pending ? action("revoke", eventId, b.id, null, "Revoke Tablet") : ""}</div></article>`;
    })
    .join("");
  const recent = (data.recent || [])
    .map(
      (m) =>
        `<article class="admin-data-panel live-board-card">${liveMatchDisplay(m)}${renderCorrectionForm(m, eventId)}</article>`
    )
    .join("");
  return `${link("← Event", path)}<header class="comp-hero"><h1>Board Control</h1><p>${h(data.event_name)}</p></header><div class="competition-actions">${action("add", eventId, null, null, "Add Board", '<label>Board Name (Optional)<input name="label" maxlength="80" placeholder="Board"></label>')}${action("share", eventId, null, null, "Create Spectator Code")}${action("share_revoke", eventId, null, null, "Revoke Spectator Code")}<button class="entry-button secondary" data-live-refresh>Refresh</button></div>${invite ? `<section class="admin-data-panel live-invite"><h2>${invite.kind === "pair" ? "Tablet Pairing Code" : "Spectator Access Code"}</h2><p>Open <a href="live.html?mode=${invite.kind === "pair" ? "tablet" : "spectator"}" target="_blank" rel="noopener">the ${invite.kind === "pair" ? "scoring tablet" : "spectator"} page</a> on the other device and enter this code. Valid for ${invite.kind === "pair" ? "10 minutes and one use" : "24 hours"}.</p><input aria-label="Access code" readonly value="${h(invite.code)}"><button class="entry-button secondary" type="button" data-live-copy>Copy Code</button></section>` : ""}<p class="competition-hint">${ready.length} of ${h(data.ready_count)} ready matches shown. Scores are server-confirmed; this private staging view refreshes periodically.</p><div class="live-board-grid">${boardCards || '<p class="admin-empty">Add a board to begin.</p>'}</div>${ready.length ? `<details class="admin-data-panel live-rounder-setup"><summary>Ready Match Forfeits</summary>${ready.map((m) => renderForfeit(eventId, m)).join("")}</details>` : ""}${recent ? `<section class="admin-data-panel live-rounder-setup"><h2>Recent Completed Matches</h2><div class="live-board-grid">${recent}</div></section>` : ""}`;
}
export function renderRounders(eventId, tournamentId, data) {
  const path = "#director/competition/" + eventId + "/tournaments/" + tournamentId,
    t = data?.tournament;
  if (!t) return '<p class="admin-empty">Rounders unavailable.</p>';
  const header = `${link("← Tournament", path)}<header class="comp-hero"><h1>Rounders</h1><p>${h(t.name)} · ${h(data.event_name)}</p></header>`;
  if (!data.started)
    return (
      header +
      `<section class="admin-data-panel live-rounder-setup"><h2>Rounder Configuration</h2><p>Check in every player. Start locks the roster, ranking rule and elimination team setup. Rotating sit-outs are recorded when necessary.</p>${action(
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
          ],
          t.format === "doubles_swap" ? 2 : 1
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
          .map((m) => liveMatchDisplay(m))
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
        renderCorrectionForm(m, eventId) +
        (m.status === "final" && r && !m.forfeit_winner
          ? action(
              "repair_winner_request",
              eventId,
              null,
              m,
              "Request Winner Correction",
              tournament +
                '<p class="competition-hint">Correct the last round only. A finalized winner must reverse. ' +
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
                  ? "Winner Correction"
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
              (proposal
                ? "<p>Proposed score: " +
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
                        " recorded rounds</li>"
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
