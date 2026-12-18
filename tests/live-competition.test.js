import test from "node:test";
import assert from "node:assert/strict";
import {
  renderBoardFloor,
  renderRounders,
  renderRoundForm,
  renderSpectator,
  renderRepairWorkspace,
  renderMatchHistory,
  renderEventLifecycle,
} from "../src/live-competition.js";
import { parseCompetitionRoute } from "../src/competition-management.js";
import { pairTeams } from "../src/tournament-formats.js";
const e = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  t = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const match = {
  id: "m",
  match_number: 1,
  tournament_name: "<Tournament>",
  a: "<Team A>",
  b: "Team B",
  score_a: 12,
  score_b: 0,
  status: "live",
  version: 2,
  next_round: 2,
  a_members: [
    { id: "one", name: "A1" },
    { id: "two", name: "A2" },
  ],
  b_members: [
    { id: "three", name: "B1" },
    { id: "four", name: "B2" },
  ],
  rounds: [
    {
      round_number: 1,
      a_thrower_id: "one",
      b_thrower_id: "three",
      a_in: 4,
      a_on: 0,
      b_in: 0,
      b_on: 0,
    },
  ],
};
test("director routes distinguish rounders and event board control", () => {
  assert.equal(parseCompetitionRoute("#director/competition/" + e + "/boards").view, "boards");
  assert.equal(
    parseCompetitionRoute("#director/competition/" + e + "/tournaments/" + t + "/rounders").view,
    "rounders"
  );
  assert.equal(parseCompetitionRoute("#director/competition/" + e + "/boards/extra"), null);
});
test("rounder configuration includes record, PPR, five pairing methods and elimination team sizes", () => {
  const rendered = renderRounders(e, t, {
    started: false,
    event_name: "QA",
    tournament: { name: "QA", format: "doubles_swap", pairing_method: "top_top" },
  });
  for (const method of ["top_top", "top_bottom", "top_middle", "top_bottom_random", "random"])
    assert.match(rendered, new RegExp('value="' + method + '"'));
  assert.match(rendered, /Record \(Win Percentage\)/);
  assert.match(rendered, /Elimination Teams/);
  assert.doesNotMatch(rendered, /playoff/i);
  assert.deepEqual(pairTeams([1, 2, 3, 4, 5], "top-top"), [
    [1, 2],
    [3, 4],
    [5, -1],
  ]);
});
test("board score form uses actual throwers, next version and last round correction, no raw HTML names", () => {
  const rendered = renderBoardFloor(e, {
    event_name: "QA",
    ready: [],
    ready_count: 0,
    boards: [
      {
        id: "b",
        label: "Board 1",
        paired: true,
        last_seen_at: new Date().toISOString(),
        battery_supported: true,
        battery_percent: 19,
        charging: false,
        match,
      },
    ],
    recent: [],
  });
  assert.match(rendered, /19%/);
  assert.match(rendered, /data-version="2"/);
  assert.match(rendered, /value="two" selected/);
  assert.match(rendered, /Correct Last Round/);
  assert.match(rendered, /&lt;Team A&gt;/);
  assert.doesNotMatch(rendered, /<Team A>/);
  assert.doesNotMatch(renderRoundForm({ ...match, frozen: true }), /Save Round/);
});
test("spectator projection shows confirmed score, not token or scoring controls", () => {
  const rendered = renderSpectator({
    event_name: "QA",
    tournaments: [{ id: t, name: "QA" }],
    selected: t,
    matches: [match],
  });
  assert.match(rendered, /12/);
  assert.doesNotMatch(rendered, /Save Round|a_thrower|session_key/);
});

test("tournament-wide controls, forfeits and candidate CSR history remain explicit", async () => {
  const { renderTournamentControl, liveMatchDisplay, renderBoardFloor } = await import(
    "../src/live-competition.js"
  );
  const { renderRatingCandidate } = await import("../src/entry-views.js");
  const t = { id: "t", status: "live", revision: 3, frozen: false };
  assert.match(renderTournamentControl("e", t), /Pause Tournament/);
  assert.match(renderTournamentControl("e", { ...t, frozen: true }), /Resume Tournament/);
  assert.equal(renderTournamentControl("e", { ...t, status: "completed" }), "");
  const m = {
    id: "m",
    status: "ready",
    version: 2,
    match_number: 1,
    tournament_id: "t",
    a: "A",
    b: "B",
    score_a: 0,
    score_b: 0,
  };
  assert.match(
    renderBoardFloor("e", { event_name: "QA", boards: [], ready: [m], ready_count: 1 }),
    /Confirm Forfeit/
  );
  assert.match(liveMatchDisplay({ ...m, status: "final", forfeit_winner: "b" }), /Final · Forfeit/);
  assert.match(
    liveMatchDisplay({ ...m, status: "final", forfeit_winner: "b" }),
    /<strong>F<\/strong>.*<strong>W<\/strong>/
  );
  assert.match(
    renderRatingCandidate({ status: "reconciliation_required" }),
    /paused pending score reconciliation/
  );
  const html = renderRatingCandidate({
    status: "candidate",
    ratings: [{ discipline: "doubles", csr: 1508, games: 1, provisional: true }],
    tournaments: [
      {
        job_id: 1,
        discipline: "doubles",
        tournament_name: "<test>",
        before_csr: 1500,
        after_csr: 1508,
        team_delta: -4,
        individual_delta: 12,
      },
    ],
    matches: [
      {
        job_id: 1,
        discipline: "doubles",
        match_number: 1,
        won: false,
        ppr: 9,
        opponent_ppr: 6,
        team_delta: -4,
        individual_delta: 12,
      },
    ],
  });
  assert.match(html, /Doubles CSR 1508/);
  assert.match(html, /not official CSR/);
  assert.match(html, /&lt;test&gt;/);
  assert.match(html, /\+12\.00/);
  assert.match(html, /-4\.00/);
});

test("repair workspace distinguishes requester and independent reviewer and escapes audit text", () => {
  const base = {
    event_name: "QA",
    tournament_name: "Tournament",
    tournament_status: "live",
    frozen: true,
    matches: [{ ...match, status: "final" }],
  };
  const path = "#director/competition/" + e + "/tournaments/" + t + "/repairs";
  assert.equal(parseCompetitionRoute(path).view, "repairs");
  const report = renderRepairWorkspace(e, t, { ...base, cases: [] });
  assert.match(report, /repair_winner_request/);
  assert.match(report, /repair_roster_request/);
  assert.match(report, /&lt;Team A&gt;/);
  assert.doesNotMatch(
    renderRepairWorkspace(e, t, { ...base, frozen: false, cases: [] }),
    /repair_winner_request/
  );
  const c = {
    id: "case",
    match_number: 1,
    kind: "winner",
    status: "pending",
    reason: "<script>",
    mine: true,
    can_review: false,
    impact: [],
  };
  const mine = renderRepairWorkspace(e, t, { ...base, cases: [c] });
  assert.match(mine, /repair_cancel/);
  assert.match(mine, /&lt;script&gt;/);
  assert.doesNotMatch(mine, /repair_apply|repair_winner_request/);
  const reviewer = renderRepairWorkspace(e, t, {
    ...base,
    cases: [{ ...c, mine: false, can_review: true }],
  });
  assert.match(reviewer, /repair_apply/);
  assert.match(reviewer, /repair_reject/);
  assert.doesNotMatch(reviewer, /repair_cancel/);
  const roster = renderRepairWorkspace(e, t, {
    ...base,
    cases: [{ ...c, kind: "roster", mine: false, can_review: true }],
  });
  assert.match(roster, /repair_manual_review/);
  assert.doesNotMatch(roster, /repair_apply/);
});

test("reviewed player substitution displays eligible search, seed, and correct independent action", () => {
  const data = {
    event_name: "QA",
    tournament_name: "QA",
    tournament_status: "ready",
    frozen: true,
    tournament_revision: 15,
    substitution_supported: true,
    substitution_entries: [
      {
        id: "seed-entry",
        seed: 2,
        name: "<Original> / Teammate",
        members: [
          { id: "out", name: "<Original>", slot: 1 },
          { id: "stay", name: "Teammate", slot: 2 },
        ],
      },
    ],
    matches: [],
    cases: [],
  };
  const candidates = [
    { id: "incoming", display_name: "<Replacement>", username: "qa", state: "NC" },
  ];
  const html = renderRepairWorkspace(e, t, data, { candidates, search: "qa" });
  assert.match(html, /Replace Incorrect Player/);
  assert.match(html, /data-live-command="substitution_request"/);
  assert.match(html, /data-version="15"/);
  assert.match(html, /seed-entry\|out/);
  assert.match(html, /&lt;Replacement&gt;/);
  assert.doesNotMatch(html, /<Replacement>/);
  assert.doesNotMatch(
    renderRepairWorkspace(e, t, { ...data, frozen: false }, { candidates, search: "qa" }),
    /substitution_request/
  );
  const c = {
    id: "sub-case",
    match_number: 1,
    kind: "roster",
    status: "pending",
    reason: "QA error",
    mine: true,
    can_review: false,
    substitution: { outgoing_name: "<Original>", incoming_name: "<Replacement>", seed: 2 },
    impact: [],
  };
  const mine = renderRepairWorkspace(e, t, { ...data, cases: [c] }, { candidates, search: "qa" });
  assert.match(mine, /Player Replacement/);
  assert.match(mine, /repair_cancel/);
  assert.doesNotMatch(mine, /substitution_request|substitution_apply/);
  const review = renderRepairWorkspace(e, t, {
    ...data,
    cases: [{ ...c, mine: false, can_review: true }],
  });
  assert.match(review, /substitution_apply/);
  const local = renderRepairWorkspace(e, t, {
    ...data,
    local_direct: true,
    cases: [{ ...c, can_review: true }],
  });
  assert.match(local, /Apply Player Correction/);
  const locked = renderRepairWorkspace(
    e,
    t,
    {
      ...data,
      tournament_status: "live",
      substitution_locked: true,
      cases: [{ ...c, can_review: true }],
    },
    { candidates }
  );
  assert.match(locked, /Roster locked/);
  assert.doesNotMatch(locked, /substitution_request|substitution_apply/);
  assert.doesNotMatch(review, /repair_manual_review|repair_cancel/);
  assert.match(review, /affected matches in review plan/);
  assert.match(
    renderRepairWorkspace(e, t, { ...data, substitution_supported: false }),
    /Locked Rounders qualification/
  );
});

test("complete history is paginated, supports earlier-round winner previews, and protects archived ledgers", () => {
  const matchId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const route = "#director/competition/" + e + "/tournaments/" + t + "/history/" + matchId;
  assert.deepEqual(parseCompetitionRoute(route), {
    view: "history",
    eventId: e,
    tournamentId: t,
    matchId,
  });
  assert.equal(parseCompetitionRoute(route + "/extra"), null);
  const data = {
    event_status: "live",
    tournament_name: "QA",
    offset: 25,
    count: 30,
    can_correct: true,
    match: { ...match, id: matchId, side: "W", status: "final", next_round: 31 },
  };
  const page = renderMatchHistory(e, t, data);
  assert.match(page, /26–30 of 30 rounds/);
  assert.match(page, /Newer Rounds/);
  assert.doesNotMatch(page, /Older Rounds/);
  assert.match(page, /Correct Round \(1\)/);
  assert.match(page, /data-tournament="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"/);
  assert.match(page, /Preview Winner Repair/);
  const archived = renderMatchHistory(e, t, { ...data, archived: true, can_correct: false });
  assert.match(archived, /Archived match/);
  assert.doesNotMatch(archived, /data-live-correction|Preview Winner Repair/);
});
test("event closure and reopening do not present registration edits", () => {
  const event = { id: e, status: "live", revision: 4 };
  assert.equal(renderEventLifecycle(event, [{ status: "live" }]), "");
  assert.equal(renderEventLifecycle(event, [{ status: "completed" }], false), "");
  assert.match(renderEventLifecycle(event, [], true), /data-live-command="event_close"/);
  assert.match(
    renderEventLifecycle(event, [{ status: "completed" }]),
    /data-live-command="event_close"/
  );
  assert.match(
    renderEventLifecycle({ ...event, status: "completed" }, []),
    /data-live-command="event_reopen"/
  );
  const forfeits = renderRepairWorkspace(e, t, {
    event_name: "QA",
    tournament_name: "QA",
    tournament_status: "completed",
    matches: [{ ...match, status: "final", forfeit_winner: "a" }],
  });
  assert.match(forfeits, /data-live-command="forfeit_repair_request"/);
  assert.match(forfeits, /Undo Forfeit and Resume Match/);
  assert.doesNotMatch(forfeits, /repair_winner_request/);
});

test("board scheduling exposes recommendation, exact counts, and separate escaped holds", () => {
  const eligible = { ...match, id: "eligible", version: 9, status: "ready", resuming: true };
  const held = {
    ...match,
    id: "blocked",
    status: "ready",
    hold_code: "player_busy",
    busy_boards: ["<Board 1>"],
  };
  const html = renderBoardFloor(e, {
    event_name: "QA",
    queue_policy: "ucl-event-fair-wave-v1",
    ready: [eligible],
    ready_count: 260,
    held: [held],
    held_count: 140,
    tournament_queue_count: 1,
    tournament_queue: [
      {
        name: "<Tournament>",
        active_count: 1,
        ready_count: 260,
        held_count: 140,
        pending_count: 2,
        completed_count: 3,
      },
    ],
    boards: [
      { id: "free", label: "Free", enabled: true },
      { id: "off", label: "Disabled", enabled: false },
    ],
  });
  assert.match(html, /Next Recommended Match/);
  assert.match(
    html,
    /data-live-command="assign_next"[^>]*data-board="free"[^>]*data-match="eligible"[^>]*data-version="9"/
  );
  assert.match(html, /value="eligible\|9"/);
  assert.doesNotMatch(html, /value="blocked\|/);
  assert.doesNotMatch(html, /data-live-command="assign_next"[^>]*data-board="off"/);
  assert.match(html, /Resume round 2/);
  assert.match(html, /Player in another match · &lt;Board 1&gt;/);
  assert.doesNotMatch(html, /<Board 1>/);
  assert.match(html, /Showing 1 of 260 eligible matches/);
  assert.match(html, /Showing 1 of 140 held matches/);
});

test("physical board move requires a reason and offers only empty enabled destinations", () => {
  const html = renderBoardFloor(e, {
    event_name: "QA",
    queue_policy: "ucl-event-fair-wave-v1",
    ready: [],
    ready_count: 0,
    held_count: 0,
    boards: [
      { id: "source", label: "Source", enabled: true, match: { ...match, frozen: true } },
      { id: "busy", label: "Busy", enabled: true, match: { ...match, id: "other" } },
      { id: "free", label: "<Free>", enabled: true, paired: false },
      { id: "disabled", label: "Disabled", enabled: false },
    ],
  });
  assert.match(html, /data-move-board="source"/);
  const move = html.match(
    /data-live-command="move_board"[^>]*data-board="source"[\s\S]*?<\/form>/
  )[0];
  assert.match(move, /data-version="2"/);
  assert.match(move, /value="free">&lt;Free&gt; · Not paired/);
  assert.doesNotMatch(move, /value="(source|busy|disabled)"/);
  assert.match(move, /name="reason" required minlength="3"/);
  assert.match(html, /Scoring paused by the director/);
  assert.match(html, /No eligible match right now/);
});
