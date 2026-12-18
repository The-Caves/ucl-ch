import test from "node:test";
import assert from "node:assert/strict";
import {
  publicSpectatorEvents,
  publicSpectatorFilteredEvents,
  publicSpectatorEventScoreboard,
  publicSpectatorEvent,
  publicSpectatorTournament,
  publicSpectatorMatch,
  publicSpectatorStandings,
  publicSpectatorPlayerMatches,
  setSpectatorPublication,
} from "../src/public-spectator-service.js";
import { spectatorPublicationControl } from "../src/competition-management.js";

const e = "a4444444-4444-4444-8444-444444444444";
const t = "a5555555-5555-4555-8555-555555555555";
const m = "a7777777-7777-4777-8777-777777777777";
const snapshot = {
  schema_version: 1,
  version: "a".repeat(64),
  observed_at: "2026-12-18T00:00:00Z",
  items: [],
  next_offset: null,
  event: {},
  tournament: {},
  match: {},
  player: {},
};
function client(data = snapshot, error = null) {
  const calls = [];
  return {
    calls,
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data, error };
    },
  };
}
test("public spectator RPCs use exact scoped bounded parameters, no auth or private table access", async () => {
  const c = client();
  await publicSpectatorEvents(c, { search: "Winter", state: "NC", status: "live", page: 25 });
  await publicSpectatorEvent(c, e);
  await publicSpectatorTournament(c, e, t, 64);
  await publicSpectatorMatch(c, e, t, m);
  await publicSpectatorStandings(c, e, t);
  await publicSpectatorPlayerMatches(c, m, 25);
  assert.deepEqual(c.calls, [
    {
      name: "public_spectator_events",
      args: { p_search: "Winter", p_state: "NC", p_status: "live", p_offset: 25 },
    },
    { name: "public_spectator_event", args: { p_event: e, p_offset: 0 } },
    { name: "public_spectator_tournament", args: { p_event: e, p_tournament: t, p_offset: 64 } },
    { name: "public_spectator_match", args: { p_event: e, p_tournament: t, p_match: m } },
    { name: "public_spectator_standings", args: { p_event: e, p_tournament: t, p_offset: 0 } },
    { name: "public_spectator_player_matches", args: { p_player: m, p_offset: 25 } },
  ]);
});
test("spectator client rejects bad IDs filters and out-of-bound offsets before request", () => {
  const c = client();
  assert.throws(() => publicSpectatorEvents(c, { search: "x".repeat(81) }));
  assert.throws(() => publicSpectatorEvents(c, { state: "NC OR true" }));
  assert.throws(() => publicSpectatorEvents(c, { status: "draft" }));
  assert.throws(() => publicSpectatorTournament(c, e, t, 10001));
  assert.throws(() => publicSpectatorMatch(c, e, t, "bad"));
  assert.equal(c.calls.length, 0);
});
test("spectator client rejects oversized/malformed responses and propagates withdrawal without stale fallback", async () => {
  const c = client({ ...snapshot, items: Array(26).fill({}) });
  await assert.rejects(publicSpectatorEvents(c), /unavailable/);
  await assert.rejects(
    publicSpectatorEvent(client({ ...snapshot, version: "bad" }), e),
    /unavailable/
  );
  const revoked = { code: "42501", message: "Public competition unavailable" };
  const a = client(null, revoked);
  await assert.rejects(publicSpectatorMatch(a, e, t, m), (err) => err === revoked);
  assert.equal(a.calls.length, 1);
});
test("publication binds reviewed event and child versions with no client actor authority", async () => {
  const c = client({ changed: true, published: true, event_id: e, tournament_id: t });
  await setSpectatorPublication(c, {
    eventId: e,
    eventRevision: 3,
    eventPublicationVersion: 2,
    tournamentId: t,
    tournamentRevision: 4,
    tournamentPublicationVersion: 1,
    published: true,
  });
  assert.deepEqual(c.calls, [
    {
      name: "set_spectator_publication",
      args: {
        p_event: e,
        p_event_revision: 3,
        p_event_publication_version: 2,
        p_tournament: t,
        p_tournament_revision: 4,
        p_tournament_publication_version: 1,
        p_published: true,
      },
    },
  ]);
});
test("publication rejects stale errors, malformed receipts and incomplete versions without retry", async () => {
  const args = { eventId: e, eventRevision: 3, eventPublicationVersion: 2, published: true };
  const stale = { code: "40001" };
  const c = client(null, stale);
  await assert.rejects(setSpectatorPublication(c, args), (err) => err === stale);
  assert.equal(c.calls.length, 1);
  await assert.rejects(
    setSpectatorPublication(
      client({ changed: true, published: true, event_id: "different", tournament_id: null }),
      args
    ),
    /Unable to confirm/
  );
  const noWrite = client();
  await assert.rejects(
    setSpectatorPublication(noWrite, { ...args, eventPublicationVersion: undefined })
  );
  assert.equal(noWrite.calls.length, 0);
});
test("publication control is hidden on old schema and fails closed for draft or private parent", () => {
  const old = { id: e, revision: 1, status: "scheduled" };
  assert.equal(spectatorPublicationControl(old), "");
  const event = { ...old, spectator_published: false, spectator_publication_version: 0 };
  const tournament = {
    id: t,
    status: "registration",
    revision: 1,
    spectator_published: false,
    spectator_publication_version: 0,
  };
  assert.match(spectatorPublicationControl(event), /Publish Event Publicly/);
  assert.doesNotMatch(
    spectatorPublicationControl(event, tournament),
    /data-spectator-publication data-event/
  );
  assert.doesNotMatch(
    spectatorPublicationControl({ ...event, status: "draft" }),
    /data-spectator-publication data-event/
  );
  assert.match(
    spectatorPublicationControl({ ...event, spectator_published: true }, tournament),
    /Publish Tournament Publicly/
  );
  assert.match(
    spectatorPublicationControl(
      { ...event, spectator_published: true },
      { ...tournament, spectator_published: true }
    ),
    /Withdraw Public Tournament/
  );
});

test("spectator reads preserve server result types and winners instead of inferring from scores", async () => {
  const forfeit = {
    id: m,
    status: "final",
    result_type: "forfeit",
    score_a: 12,
    score_b: 0,
    winner_entry_id: "entry-b",
    a: { id: "entry-a" },
    b: { id: "entry-b" },
  };
  const matches = [
    forfeit,
    { ...forfeit, result_type: "played", winner_entry_id: "entry-a" },
    { ...forfeit, status: "void", result_type: "bye", resolution: "bye", score_a: 0 },
    { ...forfeit, status: "live", result_type: null, winner_entry_id: null },
  ];
  assert.deepEqual(
    (await publicSpectatorMatch(client({ ...snapshot, match: forfeit }), e, t, m)).match,
    forfeit
  );
  assert.deepEqual(
    (await publicSpectatorTournament(client({ ...snapshot, items: matches }), e, t)).items,
    matches
  );
  const history = [{ event: {}, tournament: {}, match: forfeit }];
  assert.deepEqual(
    (await publicSpectatorPlayerMatches(client({ ...snapshot, items: history }), m)).items,
    history
  );
});

test("spectator standings preserve the authoritative lock state and server-ordered rows", async () => {
  const items = [
    { rank: 1, games: 2, wins: 1, losses: 1, player: { name: "Private Player", state: null } },
    { rank: 2, games: 2, wins: 2, losses: 0, player: { name: "Public Player", state: "NC" } },
  ];
  for (const locked of [false, true]) {
    const data = { ...snapshot, kind: "rounders", locked, items };
    const result = await publicSpectatorStandings(client(data), e, t);
    assert.equal(result.locked, locked);
    assert.deepEqual(result.items, items);
  }
});

test("filtered discovery sends inclusive venue dates and format to a single bounded RPC", async () => {
  const c = client();
  await publicSpectatorFilteredEvents(c, {
    search: "Winter",
    state: "NC",
    status: "live",
    from: "2026-12-18",
    through: "2026-12-19",
    format: "fixed_doubles",
    page: 25,
  });
  assert.deepEqual(c.calls, [
    {
      name: "public_spectator_events_filtered",
      args: {
        p_search: "Winter",
        p_state: "NC",
        p_status: "live",
        p_from: "2026-12-18",
        p_through: "2026-12-19",
        p_format: "fixed_doubles",
        p_offset: 25,
      },
    },
  ]);
  for (const options of [
    { from: "2026-02-30" },
    { from: "0000-01-01" },
    { from: "2026-12-19", through: "2026-12-18" },
    { format: "private" },
    { page: 10001 },
  ])
    assert.throws(() => publicSpectatorFilteredEvents(c, options), /Invalid/);
  assert.equal(c.calls.length, 1);
});
test("scoreboard rejects mixed event or tournament scope, invalid filters and oversized pages", async () => {
  const row = {
    tournament: { id: t, event_id: e },
    match: { id: m, event_id: e, tournament_id: t },
  };
  const good = client({ ...snapshot, event: { id: e }, items: [row] });
  await publicSpectatorEventScoreboard(good, e, { status: "final", format: "singles" });
  assert.deepEqual(good.calls, [
    {
      name: "public_spectator_event_scoreboard",
      args: { p_event: e, p_status: "final", p_format: "singles", p_offset: 0 },
    },
  ]);
  await assert.rejects(
    publicSpectatorEventScoreboard(client({ ...snapshot, event: { id: m }, items: [row] }), e),
    /scope/
  );
  await assert.rejects(
    publicSpectatorEventScoreboard(
      client({
        ...snapshot,
        event: { id: e },
        items: [{ ...row, match: { ...row.match, tournament_id: m } }],
      }),
      e
    ),
    /scope/
  );
  await assert.rejects(
    publicSpectatorEventScoreboard(
      client({ ...snapshot, event: { id: e }, items: Array(26).fill(row) }),
      e
    ),
    /unavailable/
  );
  await assert.rejects(publicSpectatorEventScoreboard(good, e, { status: "private" }), /Invalid/);
  assert.equal(good.calls.length, 1);
});
