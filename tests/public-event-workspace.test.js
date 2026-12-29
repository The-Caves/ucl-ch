import assert from "node:assert/strict";
import test from "node:test";
import {
  anonymousSpectatorClient,
  createPublicEventWorkspace,
  parsePublicEventRoute,
  publicEventRoute,
  renderPublicEventWorkspace,
  venueDay,
} from "../src/public-event-workspace.js";
const event = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  tournament = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  match = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const header = {
  id: event,
  name: "Published <Event>",
  starts_at: "2026-12-19T02:00:00Z",
  time_zone: "America/New_York",
  status: "scheduled",
  state: "NC",
  venue: "Venue",
};
const child = {
  id: tournament,
  name: "Singles",
  format: "singles",
  elimination: "single",
  status: "ready",
};
const row = {
  id: match,
  match_number: 1,
  status: "final",
  score_a: 12,
  score_b: 0,
  result_type: "forfeit",
  winner_entry_id: "b",
  a: { id: "a", players: [{ name: "Public A" }] },
  b: { id: "b", players: [{ name: "Private Player" }] },
};
const wrap = (content) => ({
  data: {
    schema_version: 1,
    version: "a".repeat(64),
    observed_at: "2026-12-18T12:00:00Z",
    ...content,
  },
});
const flush = () => new Promise((r) => setImmediate(r));
test("strict shareable event, tournament, standings and match route round trips", () => {
  for (const r of [
    { kind: "directory" },
    { kind: "players" },
    { kind: "event", event },
    { kind: "scoreboard", event },
    { kind: "tournament", event, tournament },
    { kind: "standings", event, tournament },
    { kind: "match", event, tournament, match },
  ])
    assert.deepEqual(parsePublicEventRoute(publicEventRoute(r)), r);
  assert.equal(parsePublicEventRoute("#spectate/event/invalid"), null);
  assert.equal(
    parsePublicEventRoute(
      "#spectate/event/" + event + "/tournament/" + tournament + "/match/invalid"
    ),
    null
  );
  assert.throws(() => publicEventRoute({ kind: "event", event: "<script>" }));
});
test("anonymous transport never attaches Auth, credentials, or caching and rejects non-public RPCs", async () => {
  let req;
  const client = anonymousSpectatorClient(async (url, init) => {
    req = { url, init };
    return { ok: true, json: async () => ({}) };
  });
  await client.rpc("public_spectator_events", { p_offset: 0 });
  assert.match(req.url, /\/rest\/v1\/rpc\/public_spectator_events$/);
  assert.equal(req.init.credentials, "omit");
  assert.equal(req.init.cache, "no-store");
  assert.equal(req.init.headers.Authorization, undefined);
  await assert.rejects(client.rpc("set_spectator_publication", {}), /Unexpected/);
});
test("directory submits server-side state/status/name filters, server cursor, and global venue-local date/format", async () => {
  const calls = [];
  const workspace = createPublicEventWorkspace({
    client: {
      rpc: async (n, args) => {
        calls.push({ n, args });
        return wrap({ items: [header], next_offset: args.p_offset === 0 ? 25 : null });
      },
    },
  });
  workspace.open({ kind: "directory" });
  await flush();
  workspace.setFilters({
    search: " Event ",
    state: "NC",
    status: "scheduled",
    from: "2026-12-18",
    through: "2026-12-18",
    format: "fixed_doubles",
  });
  await flush();
  assert.deepEqual(calls.at(-1).args, {
    p_search: "Event",
    p_state: "NC",
    p_status: "scheduled",
    p_from: "2026-12-18",
    p_through: "2026-12-18",
    p_format: "fixed_doubles",
    p_offset: 0,
  });
  assert.equal(venueDay(header.starts_at, header.time_zone), "2026-12-18");
  assert.equal(venueDay(header.starts_at, "UTC"), "2026-12-19");
  const html = renderPublicEventWorkspace(workspace.state());
  assert.match(html, /aria-label="State"/);
  assert.match(html, /aria-label="Status"/);
  assert.match(html, /Published &lt;Event&gt;/);
  assert.doesNotMatch(html, /Published <Event>/);
  workspace.page("next");
  await flush();
  assert.equal(calls.at(-1).args.p_offset, 25);
  workspace.setFilters({ from: "2026-12-19", through: "2026-12-18" });
  assert.match(workspace.state().filterError, /End date/);
});
test("late old-route reads and withdrawal never leave previous private/public snapshot on screen", async () => {
  let resolveOld;
  const workspace = createPublicEventWorkspace({
    client: {
      rpc: async (n) => {
        if (n === "public_spectator_event")
          return new Promise((r) => {
            resolveOld = r;
          });
        if (n === "public_spectator_tournament")
          return wrap({ event: header, tournament: child, items: [row], next_offset: null });
        return { error: { code: "42501", status: 401 } };
      },
    },
  });
  workspace.open({ kind: "event", event });
  workspace.open({ kind: "tournament", event, tournament });
  await flush();
  resolveOld(wrap({ event: header, items: [child], next_offset: null }));
  await flush();
  assert.equal(workspace.state().route.kind, "tournament");
  assert.equal(workspace.state().data.items[0].id, match);
  workspace.open({ kind: "match", event, tournament, match });
  await flush();
  assert.equal(workspace.state().phase, "unavailable");
  assert.equal(workspace.state().data, null);
  assert.doesNotMatch(renderPublicEventWorkspace(workspace.state()), /Public A/);
});
test("authoritative forfeiture preserves trailing recorded score, winner and masked name; disconnect clears", async () => {
  const workspace = createPublicEventWorkspace({
    client: { rpc: async () => wrap({ event: header, tournament: child, match: row }) },
  });
  workspace.open({ kind: "match", event, tournament, match });
  await flush();
  const html = renderPublicEventWorkspace(workspace.state());
  assert.match(html, /Public A<\/span><strong>12<\/strong>/);
  assert.match(html, /is-winner"><span>Private Player<small>Winner<\/small><\/span><strong>0/);
  assert.match(html, /Forfeit/);
  workspace.disconnected();
  assert.equal(workspace.state().data, null);
  assert.match(renderPublicEventWorkspace(workspace.state()), /Connection lost/);
  await workspace.refresh();
  assert.equal(workspace.state().phase, "ready");
  workspace.close();
  assert.equal(workspace.state().data, null);
});
test("locked standings use server rank and other-scope envelopes fail closed", async () => {
  let valid = true;
  const workspace = createPublicEventWorkspace({
    client: {
      rpc: async () =>
        wrap({
          event: valid ? header : { ...header, id: tournament },
          tournament: child,
          items: [{ rank: 1, player: { name: "Private Player" }, games: 2, wins: 1, losses: 1 }],
          kind: "rounders",
          locked: true,
          next_offset: null,
        }),
    },
  });
  workspace.open({ kind: "standings", event, tournament });
  await flush();
  assert.match(
    renderPublicEventWorkspace(workspace.state()),
    /Official Locked Qualification Standings/
  );
  valid = false;
  await workspace.refresh();
  assert.equal(workspace.state().data, null);
  assert.equal(workspace.state().phase, "error");
});

test("directory revalidation is bounded, visible, online and single-flight on the committed page", async () => {
  let now = 0,
    hold = false,
    release;
  const calls = [],
    changes = [];
  const workspace = createPublicEventWorkspace({
    now: () => now,
    onChange: (state, meta) => changes.push({ state, meta }),
    client: {
      rpc: async (name, args) => {
        calls.push({ name, args });
        if (hold)
          await new Promise((resolve) => {
            release = resolve;
          });
        return wrap({
          items: hold ? [] : [header],
          next_offset: args.p_offset === 0 ? 25 : null,
          version: (hold ? "b" : "a").repeat(64),
        });
      },
    },
  });
  workspace.open({ kind: "directory" });
  await flush();
  workspace.setFilters({ search: "Event", state: "NC", status: "scheduled" });
  await flush();
  workspace.page("next");
  await flush();
  const visible = { visible: true, online: true };
  now = 29999;
  await workspace.revalidate(visible);
  assert.equal(calls.length, 3);
  now = 30000;
  await workspace.revalidate({ ...visible, visible: false });
  await workspace.revalidate({ ...visible, online: false, immediate: true });
  assert.equal(calls.length, 3);
  hold = true;
  const inFlight = workspace.revalidate(visible);
  now += 60000;
  await workspace.revalidate(visible);
  await workspace.revalidate({ ...visible, immediate: true });
  assert.equal(calls.length, 4);
  assert.deepEqual(calls.at(-1).args, {
    p_search: "Event",
    p_state: "NC",
    p_status: "scheduled",
    p_from: null,
    p_through: null,
    p_format: null,
    p_offset: 25,
  });
  release();
  await inFlight;
  assert.equal(workspace.state().offset, 25);
  assert.deepEqual(workspace.state().data.items, []);
  assert.deepEqual(changes.at(-1).meta, { unchanged: false, background: true });
  workspace.close();
  await workspace.revalidate({ ...visible, immediate: true });
  assert.equal(calls.length, 4);
});

test("event scoreboard is one scoped request, server filters reset page and withdrawal clears results", async () => {
  const calls = [];
  const scoreboardRow = {
    tournament: { ...child, event_id: event },
    match: { ...row, event_id: event, tournament_id: tournament },
  };
  let withdrawn = false;
  const workspace = createPublicEventWorkspace({
    client: {
      rpc: async (name, args) => {
        calls.push({ name, args });
        if (withdrawn) return { error: { code: "42501", status: 401 } };
        return wrap({
          event: header,
          items: [scoreboardRow],
          next_offset: args.p_offset === 0 ? 25 : null,
        });
      },
    },
  });
  workspace.open({ kind: "scoreboard", event });
  await flush();
  assert.deepEqual(calls, [
    {
      name: "public_spectator_event_scoreboard",
      args: { p_event: event, p_status: null, p_format: null, p_offset: 0 },
    },
  ]);
  assert.match(renderPublicEventWorkspace(workspace.state()), /Event Scoreboard/);
  assert.match(renderPublicEventWorkspace(workspace.state()), /Forfeit/);
  assert.match(renderPublicEventWorkspace(workspace.state()), /Private Player<small>Winner/);
  workspace.page("next");
  await flush();
  assert.equal(calls.at(-1).args.p_offset, 25);
  workspace.setFormat("singles");
  await flush();
  workspace.setMatchFilter("final");
  await flush();
  assert.deepEqual(calls.at(-1).args, {
    p_event: event,
    p_status: "final",
    p_format: "singles",
    p_offset: 0,
  });
  assert.equal(calls.length, 4);
  withdrawn = true;
  await workspace.refresh({ background: true });
  assert.equal(workspace.state().data, null);
  assert.doesNotMatch(renderPublicEventWorkspace(workspace.state()), /Private Player/);
  assert.equal(workspace.state().phase, "unavailable");
});

test("player tracking route, server-derived side, bounded status and board, delayed response isolation", async () => {
  const player = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const second = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const scope = { kind: "player", player };
  assert.deepEqual(parsePublicEventRoute(publicEventRoute(scope)), scope);
  assert.equal(parsePublicEventRoute("#spectate/player/bad"), null);
  const scopedChild = { ...child, event_id: event };
  const scopedRow = {
    ...row,
    event_id: event,
    tournament_id: tournament,
    board: "Board 4",
    status: "live",
    result_type: null,
    winner_entry_id: null,
  };
  let release;
  const requests = [];
  const workspace = createPublicEventWorkspace({
    client: {
      rpc: async (name, args) => {
        requests.push({ name, args });
        assert.equal(name, "public_spectator_player_tracking");
        const result = wrap({
          player: { id: args.p_player, name: "Tracked <Player>", state: "NC" },
          items: [{ event: header, tournament: scopedChild, match: scopedRow, player_side: "b" }],
          next_offset: null,
        });
        if (args.p_status === "final")
          return new Promise((resolve) => {
            release = () => resolve(result);
          });
        return result;
      },
    },
  });
  workspace.open(scope);
  await flush();
  const html = renderPublicEventWorkspace(workspace.state());
  assert.match(html, /Tracked &lt;Player&gt;/);
  assert.match(html, /Match 1 · Board 4/);
  assert.match(html, /Opponent<\/small>Public A/);
  assert.match(html, /Tracked Player’s Side<\/small>Private Player/);
  assert.match(html, /All Players/);
  workspace.setMatchFilter("final");
  assert.deepEqual(requests.at(-1).args, { p_player: player, p_status: "final", p_offset: 0 });
  workspace.open({ kind: "player", player: second });
  await flush();
  release();
  await flush();
  assert.equal(workspace.state().data.player.id, second);
  assert.equal(workspace.state().matchFilter, "");
});

test("player tracking fails closed on withdrawn player or cross-scope match response", async () => {
  const player = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const valid = {
    event: header,
    tournament: { ...child, event_id: event },
    match: { ...row, event_id: event, tournament_id: tournament },
    player_side: null,
  };
  let response = wrap({
    player: { id: player, name: "Public Name", state: "NC" },
    items: [valid],
    next_offset: null,
  });
  const workspace = createPublicEventWorkspace({ client: { rpc: async () => response } });
  workspace.open({ kind: "player", player });
  await flush();
  assert.match(renderPublicEventWorkspace(workspace.state()), /Public Name/);
  assert.doesNotMatch(
    renderPublicEventWorkspace(workspace.state()),
    /Tracked Player’s Side|Opponent<\/small>/
  );
  response = wrap({
    player: { id: player, name: "Public Name", state: "NC" },
    items: [{ ...valid, match: { ...valid.match, event_id: "wrong" } }],
    next_offset: null,
  });
  await workspace.refresh({ background: true });
  assert.equal(workspace.state().data, null);
  assert.equal(workspace.state().phase, "error");
  response = { error: { code: "42501", status: 401 } };
  await workspace.refresh();
  assert.equal(workspace.state().phase, "unavailable");
  assert.doesNotMatch(renderPublicEventWorkspace(workspace.state()), /Public Name/);
});

test("complete graphical bracket renders only authoritative winner/loser edges and bounds zoom", async () => {
  const a = match,
    b = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const route = { kind: "bracket", event, tournament };
  assert.deepEqual(parsePublicEventRoute(publicEventRoute(route)), route);
  const nodes = [
    {
      ...row,
      event_id: event,
      tournament_id: tournament,
      bracket_side: "W",
      bracket_round: 1,
      bracket_slot: 0,
      sources: [],
    },
    {
      ...row,
      id: b,
      event_id: event,
      tournament_id: tournament,
      bracket_side: "L",
      bracket_round: 1,
      bracket_slot: 0,
      sources: [{ slot: "a", match_id: a, outcome: "loser" }],
    },
  ];
  let response = wrap({
    event: header,
    tournament: { ...child, event_id: event, elimination: "double" },
    items: nodes,
  });
  const requests = [];
  const w = createPublicEventWorkspace({
    client: {
      rpc: async (n, args) => {
        requests.push({ n, args });
        return response;
      },
    },
  });
  w.open(route);
  await flush();
  assert.deepEqual(requests, [
    { n: "public_spectator_bracket", args: { p_event: event, p_tournament: tournament } },
  ]);
  let html = renderPublicEventWorkspace(w.state());
  assert.match(html, /Winners Bracket/);
  assert.match(html, /Losers Bracket/);
  assert.match(html, /spectator-graph-edge is-loser/);
  assert.equal((html.match(/<polyline /g) || []).length, 1);
  assert.match(html, /Forfeit/);
  assert.match(html, /Private Player <small>Winner/);
  w.setBracketZoom("out");
  w.setBracketZoom("out");
  w.setBracketZoom("out");
  assert.equal(w.state().bracketZoom, 50);
  assert.match(renderPublicEventWorkspace(w.state()), /transform:scale\(0.5\)/);
  w.setBracketZoom("reset");
  assert.equal(w.state().bracketZoom, 100);
  response = wrap({
    event: header,
    tournament: { ...child, event_id: event },
    items: [{ ...nodes[1], sources: [{ slot: "a", match_id: "not-in-graph", outcome: "loser" }] }],
  });
  await w.refresh({ background: true });
  assert.equal(w.state().data, null);
  assert.doesNotMatch(renderPublicEventWorkspace(w.state()), /spectator-graph-node/);
});

test("conditional reset note follows the persisted state and a live reset displays its board", async () => {
  const first = {
    ...row,
    event_id: event,
    tournament_id: tournament,
    bracket_side: "F",
    bracket_round: 1,
    bracket_slot: 0,
    sources: [],
  };
  const reset = {
    ...first,
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    match_number: 2,
    bracket_round: 2,
    conditional_reset: true,
    status: "pending",
    result_type: null,
    winner_entry_id: null,
    a: null,
    b: null,
    resolution: null,
    board: null,
    sources: [
      { slot: "a", match_id: first.id, outcome: "loser" },
      { slot: "b", match_id: first.id, outcome: "winner" },
    ],
  };
  let response;
  const w = createPublicEventWorkspace({ client: { rpc: async () => response } });
  for (const [i, state, label, note] of [
    [1, { status: "pending" }, "Upcoming", "If Needed"],
    [2, { status: "ready", a: row.a, b: row.b }, "Ready", "Reset Activated"],
    [3, { status: "live", a: row.a, b: row.b, board: "Board 12" }, "Live", "Board 12"],
    [
      4,
      { status: "final", result_type: "played", a: row.a, b: row.b, winner_entry_id: "a" },
      "Final",
      null,
    ],
    [5, { status: "void", resolution: "reset_not_needed" }, "Reset Not Needed", null],
  ]) {
    response = wrap({
      version: String(i).repeat(64),
      event: header,
      tournament: { ...child, event_id: event, elimination: "double" },
      items: [first, { ...reset, ...state }],
    });
    if (i === 1) {
      w.open({ kind: "bracket", event, tournament });
      await flush();
    } else await w.refresh({ background: true });
    const html = renderPublicEventWorkspace(w.state());
    const resetCard = html.match(
      /<a class="spectator-graph-node [^>]+><div class="spectator-graph-node-head"><span>Match 2<\/span>.*?<\/a>/
    )?.[0];
    assert.ok(resetCard);
    assert.ok(resetCard.includes(">" + label + "</span>"));
    if (note)
      assert.ok(
        resetCard.includes('class="spectator-graph-note" title="' + note + '">' + note + "</span>")
      );
    else assert.doesNotMatch(resetCard, /spectator-graph-note/);
    if (state.status !== "pending") assert.doesNotMatch(resetCard, /If Needed/);
    if (state.status === "live") assert.match(resetCard, /spectator-graph-node is-live/);
  }
});

test("conditional anonymous transport uses only the approved endpoint and a compact current validator", async () => {
  const previous = wrap({ items: [header], next_offset: null }).data;
  const args = { p_event: event, p_offset: 0 };
  const observed_at = "2026-12-18T12:00:15Z";
  let sent;
  const client = anonymousSpectatorClient(async (url, init) => {
    sent = { url, init };
    return {
      ok: true,
      json: async () => ({
        schema_version: 1,
        version: previous.version,
        observed_at,
        unchanged: true,
      }),
    };
  });
  const result = await client.revalidate("public_spectator_event", args, previous);
  assert.match(sent.url, /\/public_spectator_revalidate$/);
  assert.deepEqual(JSON.parse(sent.init.body), {
    p_endpoint: "public_spectator_event",
    p_parameters: args,
    p_known_version: previous.version,
  });
  assert.equal(sent.init.credentials, "omit");
  assert.equal(sent.init.cache, "no-store");
  assert.equal(sent.init.headers.Authorization, undefined);
  assert.deepEqual(result.data, { ...previous, observed_at });
  assert.notEqual(previous.observed_at, observed_at);
  await assert.rejects(client.revalidate("my_spectator_activity", {}, previous), /Unexpected/);
  await assert.rejects(
    client.revalidate("public_spectator_event", args, { version: "x" }),
    /Invalid/
  );
});

test("conditional client rejects malformed, mismatched, older or embellished unchanged markers", async () => {
  const previous = wrap({ event: header, items: [child], next_offset: null }).data;
  const good = {
    schema_version: 1,
    version: previous.version,
    observed_at: "2026-12-18T12:00:15Z",
    unchanged: true,
  };
  for (const marker of [
    { ...good, version: "b".repeat(64) },
    { ...good, schema_version: 2 },
    { ...good, observed_at: "bad" },
    { ...good, observed_at: null },
    { ...good, observed_at: "2026-12-18T11:00:00Z" },
    { ...good, unchanged: false },
    { ...good, items: [{ name: "not a marker" }] },
  ]) {
    const client = anonymousSpectatorClient(async () => ({ ok: true, json: async () => marker }));
    await assert.rejects(
      client.revalidate("public_spectator_event", { p_event: event, p_offset: 0 }, previous),
      /confirmation unavailable/
    );
  }
});

test("same exact query alone may reuse a confirmed snapshot; filters, page and route use fresh reads", async () => {
  const calls = [],
    updates = [];
  let t = 0;
  const workspace = createPublicEventWorkspace({
    now: () => t,
    client: anonymousSpectatorClient(async (url, init) => {
      const name = url.split("/").at(-1),
        args = JSON.parse(init.body);
      calls.push({ name, args });
      if (name === "public_spectator_revalidate")
        return {
          ok: true,
          json: async () => ({
            schema_version: 1,
            version: args.p_known_version,
            observed_at: "2026-12-18T12:00:30Z",
            unchanged: true,
          }),
        };
      return {
        ok: true,
        json: async () =>
          wrap(
            name === "public_spectator_events_filtered"
              ? { items: [header], next_offset: args.p_offset === 0 ? 25 : null }
              : { event: header, items: [child], next_offset: null }
          ).data,
      };
    }),
    onChange: (state, flags) => updates.push({ state, flags }),
  });
  workspace.open({ kind: "directory" });
  await flush();
  const first = workspace.state().data;
  t = 30000;
  await workspace.revalidate({ visible: true, online: true });
  assert.equal(calls.at(-1).name, "public_spectator_revalidate");
  assert.deepEqual(calls.at(-1).args.p_parameters, calls[0].args);
  assert.equal(workspace.state().data.items, first.items);
  assert.equal(workspace.state().lastConfirmedAt, "2026-12-18T12:00:30Z");
  assert.equal(updates.at(-1).flags.unchanged, true);
  workspace.setFilters({ search: "Winter", state: "NC" });
  await flush();
  assert.equal(calls.at(-1).name, "public_spectator_events_filtered");
  assert.equal(calls.at(-1).args.p_search, "Winter");
  workspace.page("next");
  await flush();
  assert.equal(calls.at(-1).name, "public_spectator_events_filtered");
  assert.equal(calls.at(-1).args.p_offset, 25);
  workspace.open({ kind: "event", event });
  await flush();
  assert.equal(calls.at(-1).name, "public_spectator_event");
  assert.equal(calls.at(-1).args.p_event, event);
});

test("conditional failure clears prior public content, retains only outage timestamp, then recovers by full read", async () => {
  const calls = [];
  let next = { ok: true, data: wrap({ event: header, tournament: child, match: row }).data };
  const workspace = createPublicEventWorkspace({
    client: anonymousSpectatorClient(async (url) => {
      calls.push(url.split("/").at(-1));
      return { ok: next.ok, status: next.status, json: async () => next.data };
    }),
  });
  workspace.open({ kind: "match", event, tournament, match });
  await flush();
  assert.equal(workspace.state().phase, "ready");
  next = { ok: false, status: 503, data: { code: "PGRST000" } };
  await workspace.refresh({ background: true });
  assert.equal(calls.at(-1), "public_spectator_revalidate");
  assert.equal(workspace.state().data, null);
  assert.equal(workspace.state().lastConfirmedAt, "2026-12-18T12:00:00Z");
  assert.match(renderPublicEventWorkspace(workspace.state()), /Current Data Unavailable/);
  assert.doesNotMatch(renderPublicEventWorkspace(workspace.state()), /Public A|Private Player/);
  next = {
    ok: true,
    data: wrap({
      event: header,
      tournament: child,
      match: { ...row, score_a: 21 },
      version: "b".repeat(64),
    }).data,
  };
  await workspace.refresh({ background: true });
  assert.equal(calls.at(-1), "public_spectator_match");
  assert.equal(workspace.state().data.match.score_a, 21);
  next = { ok: false, status: 403, data: { code: "42501" } };
  await workspace.refresh({ background: true });
  assert.equal(workspace.state().phase, "unavailable");
  assert.equal(workspace.state().lastConfirmedAt, null);
  assert.equal(workspace.state().data, null);
});

test("delayed conditional response cannot resurrect a route after withdrawal, navigation or disconnect", async () => {
  const full = wrap({ event: header, tournament: child, match: row }).data;
  let release;
  const workspace = createPublicEventWorkspace({
    client: anonymousSpectatorClient(async (url) => {
      if (url.endsWith("/public_spectator_revalidate"))
        return new Promise((r) => {
          release = r;
        });
      if (url.endsWith("/public_spectator_event"))
        return { ok: false, status: 403, json: async () => ({ code: "42501" }) };
      return { ok: true, json: async () => full };
    }),
  });
  workspace.open({ kind: "match", event, tournament, match });
  await flush();
  const pending = workspace.refresh({ background: true });
  workspace.open({ kind: "event", event });
  await flush();
  release({
    ok: true,
    json: async () => ({
      schema_version: 1,
      version: full.version,
      observed_at: full.observed_at,
      unchanged: true,
    }),
  });
  await pending;
  assert.equal(workspace.state().phase, "unavailable");
  assert.equal(workspace.state().data, null);
  workspace.open({ kind: "match", event, tournament, match });
  await flush();
  const held = workspace.refresh({ background: true });
  workspace.disconnected();
  release({
    ok: true,
    json: async () => ({
      schema_version: 1,
      version: full.version,
      observed_at: full.observed_at,
      unchanged: true,
    }),
  });
  await held;
  assert.equal(workspace.state().phase, "error");
  assert.equal(workspace.state().data, null);
});
