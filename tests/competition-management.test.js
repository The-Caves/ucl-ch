import test from "node:test";
import assert from "node:assert/strict";
import {
  competitionDetailView,
  competitionFields,
  eventCreateForm,
  parseCompetitionRoute,
  competitionPage,
  singlesRegistrationAvailable,
  registrationAvailable,
} from "../src/competition-management.js";

test("private setup respects director level and escapes organization fields", () => {
  const html = eventCreateForm(
    [{ id: "x", name: "<script>" }],
    [["NC", "North Carolina"]],
    [{ role: "local" }]
  );
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /value="national"/);
  assert.match(html, /name="starts_local"/);
  assert.match(html, /name="time_zone"/);
});
test("setup sends allowlisted fields and converts dollars into integer cents", () => {
  const values = new FormData();
  values.set("name", "Singles");
  values.set("format", "singles");
  values.set("entry_fee_enabled", "on");
  values.set("entry_fee", "12.50");
  values.set("status", "live");
  assert.deepEqual(competitionFields("create_tournament", values), {
    name: "Singles",
    format: "singles",
    entry_fee_cents: 1250,
    entry_fee_enabled: true,
  });
  values.set("entry_fee", "12.555");
  assert.throws(() => competitionFields("create_tournament", values), /valid entry fee/);
});
test("detail has revision-aware setup, private scheduling and safe audit history", () => {
  const detail = {
    event: { id: "event", name: "<script>", state: "NC", status: "draft", revision: 2 },
    tournament_count: 1,
    board_count: 2,
    participant_count: 3,
    tournaments: [
      {
        id: "t",
        name: "Doubles",
        format: "fixed_doubles",
        status: "draft",
        revision: 3,
        entry_fee_cents: 1000,
      },
    ],
    audit: [{ action: "competition_edit_event", actor: "<script>", occurred_at: "2026-12-17" }],
  };
  const html = competitionDetailView(detail, [{ role: "national" }]);
  assert.doesNotMatch(html, /data-competition-command/);
  assert.match(html, /Manage Tournament/);
  assert.match(
    competitionPage(
      { view: "edit_event", eventId: "event" },
      { eventDetail: detail },
      {},
      [],
      [{ role: "national" }],
      {}
    ),
    /data-revision="2"/
  );
  assert.match(html, /Schedule Event/);
  assert.match(html, /Cancel Event/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  detail.event.status = "cancelled";
  assert.doesNotMatch(competitionDetailView(detail, []), /data-competition-command/);
});

test("competition routes are strict and restore dedicated pages", () => {
  const e = "12345678-1234-1234-1234-123456789abc";
  assert.equal(parseCompetitionRoute("#director/competition/new").view, "new_event");
  assert.equal(
    parseCompetitionRoute("#director/competition/" + e + "/tournaments/" + e + "/edit").view,
    "edit_tournament"
  );
  assert.equal(
    parseCompetitionRoute("#director/competition/" + e + "/participants/" + e).participantId,
    e
  );
  assert.equal(
    parseCompetitionRoute("#director/competition/" + e + "/tournaments/not-a-uuid"),
    null
  );
});

test("registration controls use scheduled singles and server-side eligibility", () => {
  const e = { id: "12345678-1234-1234-1234-123456789abc", status: "scheduled", name: "QA" };
  const t = {
    id: "23456789-1234-1234-1234-123456789abc",
    name: "Singles",
    status: "draft",
    format: "singles",
  };
  const route = parseCompetitionRoute(
    "#director/competition/" + e.id + "/tournaments/" + t.id + "/participants/add"
  );
  assert.equal(route.view, "add_participant");
  assert.equal(singlesRegistrationAvailable(e, t), true);
  for (const modified of [{ format: "fixed_doubles" }, { status: "ready" }, { frozen: true }]) {
    assert.equal(singlesRegistrationAvailable(e, { ...t, ...modified }), false);
  }
  assert.equal(singlesRegistrationAvailable({ ...e, status: "draft" }, t), false);
  const candidates = [
    {
      id: "p",
      display_name: "<script>Player</script>",
      username: "player",
      city: "Raleigh",
      state: "NC",
    },
  ];
  const page = competitionPage(
    route,
    { record: { event: e, tournament: t }, candidates },
    {},
    [],
    [],
    { search: "Pl" }
  );
  assert.match(page, /data-registration-command="register"/);
  assert.match(page, /&lt;script&gt;Player/);
  assert.doesNotMatch(page, /<script>/);
  const roster = competitionPage(
    { ...route, view: "roster" },
    {
      record: {
        event: e,
        tournament: t,
        roster: [
          { id: "registered", display_name: "Player A", status: "registered", has_profile: true },
          { id: "checked", display_name: "Player B", status: "checked_in", has_profile: true },
          { id: "withdrawn", display_name: "Player C", status: "withdrawn", has_profile: true },
        ],
      },
    },
    {},
    [],
    [],
    {}
  );
  assert.match(roster, /Register Player/);
  assert.equal((roster.match(/data-registration-command="check_in"/g) || []).length, 1);
  assert.equal((roster.match(/data-registration-command="withdraw"/g) || []).length, 2);
  const limited = competitionPage(
    { ...route, view: "roster" },
    { record: { event: e, tournament: { ...t, csr_min: 1400 }, roster: [] } },
    {},
    [],
    [],
    {}
  );
  assert.match(limited, /Register Player/);
  const ratedSearch = competitionPage(
    route,
    { record: { event: e, tournament: { ...t, csr_min: 1400 } }, candidates: [] },
    {},
    [],
    [],
    { search: "QA" }
  );
  assert.match(ratedSearch, /No eligible players match your search/);
});

test("fixed doubles registration is pair-based and team roster actions do not split partners", () => {
  const e = { id: "12345678-1234-1234-1234-123456789abc", status: "scheduled", name: "QA Event" };
  const t = {
    id: "23456789-1234-1234-1234-123456789abc",
    status: "registration",
    format: "fixed_doubles",
    name: "Doubles",
  };
  const route = parseCompetitionRoute(
    "#director/competition/" + e.id + "/tournaments/" + t.id + "/participants/add"
  );
  const members = [
    { id: "p1", display_name: "<QA Player A>", has_profile: true },
    { id: "p2", display_name: "QA Player B", has_profile: true },
  ];
  assert.equal(registrationAvailable(e, t), true);
  assert.equal(registrationAvailable(e, { ...t, csr_min: 1200 }), true);
  assert.equal(registrationAvailable(e, { ...t, format: "blind_draw_doubles" }), true);
  const first = competitionPage(
    route,
    { record: { event: e, tournament: t }, candidates: members, teamSelection: [members[0]] },
    {},
    [],
    [],
    { search: "QA" }
  );
  assert.match(first, /Team Members/);
  assert.match(first, /&lt;QA Player A&gt;/);
  assert.match(first, /data-team-select="p1" disabled/);
  assert.doesNotMatch(first, /data-registration-command="register"/);
  const second = competitionPage(
    route,
    { record: { event: e, tournament: t }, candidates: members, teamSelection: members },
    {},
    [],
    [],
    { search: "QA" }
  );
  assert.match(second, /data-team="true"/);
  assert.match(second, /data-player-a="p1" data-player-b="p2"/);
  const roster = competitionPage(
    { ...route, view: "roster" },
    {
      record: {
        event: e,
        tournament: t,
        entry_count: 1,
        team_roster_count: 2,
        team_roster: [
          { id: "team1", status: "registered", members },
          { id: "team2", status: "withdrawn", members },
        ],
      },
    },
    {},
    [],
    [],
    {}
  );
  assert.match(roster, /Team Roster/);
  assert.match(roster, /Register Team/);
  assert.equal((roster.match(/data-registration-command="check_in"/g) || []).length, 1);
  assert.equal((roster.match(/data-registration-command="withdraw"/g) || []).length, 1);
  assert.equal((roster.match(/class="admin-record comp-team-row"/g) || []).length, 2);
  assert.doesNotMatch(roster, /<QA Player A>/);
});

test("blind draw and swap intake is an individual pool, not a team or seeded entry", () => {
  const e = { id: "12345678-1234-1234-1234-123456789abc", status: "scheduled", name: "Pool Event" };
  const tid = "23456789-1234-1234-1234-123456789abc";
  const route = parseCompetitionRoute(
    "#director/competition/" + e.id + "/tournaments/" + tid + "/participants/add"
  );
  for (const format of ["blind_draw_doubles", "singles_swap", "doubles_swap"]) {
    const t = { id: tid, status: "registration", format, name: "QA Pool", entry_capacity: 12 };
    const record = {
      event: e,
      tournament: t,
      entry_count: 0,
      pool_registration_count: 2,
      pool_checked_in_count: 1,
      roster: [
        { id: "p1", display_name: "QA Checked", status: "checked_in", has_profile: true },
        { id: "p2", display_name: "QA Registered", status: "registered", has_profile: true },
      ],
    };
    assert.equal(registrationAvailable(e, t), true);
    assert.equal(registrationAvailable(e, { ...t, ppr_max: 7 }), true);
    assert.equal(registrationAvailable({ ...e, status: "draft" }, t), false);
    const add = competitionPage(
      route,
      { record, candidates: [{ id: "p3", display_name: "QA New" }] },
      {},
      [],
      [],
      { search: "QA" }
    );
    assert.match(add, /Register a Player/);
    assert.match(add, /Pairing takes place after check-in/);
    assert.match(add, /data-registration-command="register"/);
    assert.doesNotMatch(add, /data-team-select|Register Team/);
    const roster = competitionPage({ ...route, view: "roster" }, { record }, {}, [], [], {});
    assert.match(roster, /Player Pool/);
    assert.match(roster, /Active Players/);
    assert.match(roster, /Player Capacity/);
    assert.match(roster, /Checked In/);
    assert.equal((roster.match(/data-registration-command="check_in"/g) || []).length, 1);
    assert.doesNotMatch(roster, /Team Roster|Register Team/);
    const locked = competitionPage(
      { ...route, view: "roster" },
      { record: { ...record, entry_count: 1 } },
      {},
      [],
      [],
      {}
    );
    assert.doesNotMatch(locked, /Register Player|data-registration-command/);
  }
});

test("seed previews are server-owned, visibly reviewable and separately locked", () => {
  const e = { id: "12345678-1234-1234-1234-123456789abc", status: "scheduled", name: "QA Event" };
  const t = {
    id: "23456789-1234-1234-1234-123456789abc",
    name: "QA Blind Draw",
    status: "registration",
    format: "blind_draw_doubles",
    seeding_method: "random",
  };
  const route = parseCompetitionRoute("#director/competition/" + e.id + "/tournaments/" + t.id);
  const render = (t, seed_plan) =>
    competitionPage(
      route,
      {
        record: { event: e, tournament: t, entry_count: 0, pool_registration_count: 3, seed_plan },
      },
      {},
      [],
      [],
      {}
    );
  assert.match(render(t, null), /Prepare Seed Preview/);
  assert.doesNotMatch(render(t, null), /data-seed-command="lock"/);
  const plan = {
    id: "plan",
    locked: false,
    entries: [
      { seed: 1, display_name: "<QA> / Partner", members: ["a", "b"] },
      { seed: 2, display_name: "Solo", members: ["c"], solo: true },
    ],
  };
  const preview = render(t, plan);
  assert.match(preview, /Regenerate Preview/);
  assert.match(preview, /data-seed-command="lock"/);
  assert.match(preview, /data-plan="plan"/);
  assert.match(preview, /Seed 1 · &lt;QA&gt; \/ Partner/);
  assert.match(preview, /Solo Slot/);
  assert.doesNotMatch(preview, /<QA>/);
  const locked = render({ ...t, status: "ready" }, { ...plan, locked: true });
  assert.match(locked, /Seeds are locked/);
  assert.match(locked, /Generate Bracket/);
  assert.doesNotMatch(locked, /data-seed-command="lock"/);
  assert.match(render({ ...t, seeding_method: "manual" }, null), /Prepare Seed Preview/);
  assert.match(render({ ...t, seeding_method: "manual" }, plan), /Save Manual Seed Order/);
  assert.doesNotMatch(render({ ...t, format: "doubles_swap" }, null), /data-seed-command/);
});

test("event portfolio uses scope-wide authoritative counts, row status and authorized controls", () => {
  const id = "12345678-1234-1234-1234-123456789abc";
  const event = {
    id,
    name: "<Friday> Event",
    status: "live",
    managed: true,
    organization: "QA League",
    time_zone: "America/New_York",
    starts_at: "2027-01-15T23:00:00Z",
    tournament_count: 4,
    participant_count: 25,
    tournaments: [
      { name: "<Singles>", status: "live" },
      { name: "Doubles", status: "ready" },
      { name: "Swap", status: "registration" },
    ],
  };
  const operations = {
    counts: { live: 7, scheduled: 9, drafts: 12, completed: 80, managed: 33 },
    events: [
      event,
      {
        ...event,
        id: "23456789-1234-1234-1234-123456789abc",
        managed: false,
        name: "Oversight Event",
      },
    ],
  };
  const html = competitionPage(
    { view: "dashboard" },
    operations,
    { organizations: [{ id }], stateCodes: ["NC"] },
    [],
    [],
    { status: "live" }
  );
  assert.match(
    html,
    /director-status-metric live" aria-current="true"><span>Live<\/span><strong>7<\/strong>/
  );
  assert.match(html, /entrydirectorfilter:scheduled/);
  assert.equal((html.match(/>Manage Event<\/a>/g) || []).length, 1);
  assert.equal((html.match(/>Board Control<\/a>/g) || []).length, 1);
  assert.match(html, /Oversight Only/);
  assert.match(html, /&lt;Friday&gt; Event/);
  assert.match(html, /&lt;Singles&gt;/);
  assert.match(html, /\+1 More/);
  assert.doesNotMatch(html, /<Friday>|<Singles>/);
  assert.match(html, /Jan 15, 2027/);
  assert.match(html, /entrycompetition:\/new/);
  const empty = competitionPage(
    { view: "dashboard" },
    { counts: operations.counts, events: [] },
    {},
    [],
    [],
    { status: "draft" }
  );
  assert.match(empty, /No events match your filters/);
  assert.doesNotMatch(empty, /entrycompetition:\/new/);
  assert.match(empty, /director-status-metric live"><span>Live<\/span><strong>7<\/strong>/);
});

test("event and tournament configuration layouts preserve the existing private draft contract", () => {
  const org = { id: "org", name: "QA Organization" };
  const event = { id: "event", name: "Parent Event", status: "scheduled", state: "NC" };
  const eventForm = eventCreateForm([org], [["NC", "North Carolina"]], [{ role: "local" }]);
  assert.match(eventForm, /data-setup-summary/);
  assert.match(eventForm, /Save a private draft/);
  assert.match(eventForm, /Save Event Draft/);
  assert.match(eventForm, /value="NC" selected/);
  const tForm = competitionPage(
    { view: "new_tournament", eventId: event.id },
    { eventDetail: { event } },
    {},
    [],
    [],
    {}
  );
  assert.match(tForm, /data-competition-command="create_tournament"/);
  assert.match(tForm, /Parent Event: <strong>Parent Event/);
  assert.match(tForm, /data-format-hint/);
  assert.match(tForm, /data-capacity-hint/);
  assert.match(tForm, /data-setup-summary/);
  assert.match(tForm, /Candidate ratings never qualify players/);
  assert.equal((tForm.match(/name="description"/g) || []).length, 1);
  assert.equal((tForm.match(/type="submit"/g) || []).length, 1);
});

test("registration capacity follows elimination entries, including rounders team size", () => {
  for (const [format, teamSize, minimum, maximum] of [
    ["singles", "", 2, 128],
    ["fixed_doubles", "", 2, 128],
    ["blind_draw_doubles", "", 3, 256],
    ["singles_swap", "1", 4, 128],
    ["singles_swap", "2", 4, 256],
    ["doubles_swap", "1", 4, 128],
    ["doubles_swap", "2", 4, 256],
  ]) {
    const values = new FormData();
    values.set("format", format);
    if (teamSize) values.set("rounders_elimination_team_size", teamSize);
    for (const command of ["create_tournament", "edit_tournament"]) {
      values.set("entry_capacity", String(minimum - 1));
      assert.throws(
        () => competitionFields(command, values),
        new RegExp(`${minimum} to ${maximum} ${format === "fixed_doubles" ? "teams" : "players"}`)
      );
      values.set("entry_capacity", String(minimum));
      assert.equal(competitionFields(command, values).entry_capacity, String(minimum));
      values.set("entry_capacity", String(minimum + 0.5));
      assert.throws(() => competitionFields(command, values), /whole number/);
    }
    values.set("entry_capacity", String(maximum));
    assert.equal(competitionFields("create_tournament", values).entry_capacity, String(maximum));
    values.set("entry_capacity", String(maximum + 1));
    assert.throws(() => competitionFields("create_tournament", values), /launch limit/);
    values.set("entry_capacity", "");
    assert.equal(competitionFields("create_tournament", values).entry_capacity, "");
  }
});
