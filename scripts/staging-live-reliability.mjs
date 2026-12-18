/**
 * Explicitly opt-in, bounded network QA against the UCL staging project.
 * Requires a disposable, empty, operator-approved M3 fixture (two directors,
 * one outsider, two players, two empty singles tournaments). No admin key.
 * Never print credentials or RPC bodies. Operator must archive/revoke even
 * after a failure. Do not run on existing player accounts or events.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

export const BASE = "https://flcqnpbyfgjvptotuhhq.supabase.co";
const QA_NAME = "M3 Disposable Network QA";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const check = (condition, label) => {
  assert(condition, label);
  console.log("PASS: " + label);
};
export function validateFixture(fixture) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  assert(
    uuid.test(fixture?.org) &&
      uuid.test(fixture.event) &&
      fixture.tournaments?.length === 2 &&
      fixture.tournaments.every((id) => uuid.test(id)) &&
      fixture.users?.length === 5 &&
      fixture.users.every(
        (user, i) =>
          uuid.test(user.id) &&
          user.email === "ucl-m3-network-" + user.id + "@example.invalid" &&
          user.label === ["director-a", "director-b", "outsider", "player-a", "player-b"][i] &&
          typeof user.password === "string" &&
          user.password.length >= 16
      ) &&
      new Set([
        fixture.org,
        fixture.event,
        ...fixture.tournaments,
        ...fixture.users.map((u) => u.id),
      ]).size === 9,
    "A dedicated, uniquely identified M3 QA fixture is required"
  );
}
export function validateAnonKey(key) {
  let role;
  try {
    role = JSON.parse(Buffer.from(key.split(".")[1], "base64url")).role;
  } catch {}
  assert(role === "anon", "Use a legacy staging anon JWT, never a server/admin key");
}
function client(key, token = key) {
  const request = async (path, body, method = "POST") => {
    const response = await fetch(BASE + path, {
      method,
      headers: {
        apikey: key,
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    const data = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, code: data?.code, data };
  };
  const rpc = (name, args) => request("/rest/v1/rpc/" + name, args);
  const call = async (name, args) => {
    const result = await rpc(name, args);
    assert(result.ok, name + " failed: HTTP " + result.status + " " + (result.code || ""));
    return result.data;
  };
  return { request, rpc, call, token };
}
async function signIn(key, user) {
  const result = await client(key).request("/auth/v1/token?grant_type=password", {
    email: user.email,
    password: user.password,
  });
  const data = result.data;
  assert(
    result.ok &&
      data?.access_token &&
      data.user?.id === user.id &&
      data.user?.app_metadata?.ucl_qa_fixture === "m3-network",
    "Dedicated QA Auth sign-in failed"
  );
  return client(key, data.access_token);
}
export function assertFixtureIdentity(user, token, remoteUser, access, roles, org, state) {
  // A server-verified Auth user must agree with both the JWT and the RLS access RPC.
  const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url"));
  assert(
    remoteUser?.id === user.id &&
      remoteUser.email === user.email &&
      remoteUser.email_confirmed_at &&
      remoteUser.app_metadata?.ucl_qa_fixture === "m3-network" &&
      claims.sub === user.id &&
      claims.role === "authenticated" &&
      typeof claims.session_id === "string" &&
      /^[0-9a-f-]{36}$/i.test(claims.session_id) &&
      access?.user_id === user.id &&
      access.platform_admin === false &&
      Array.isArray(access.organizations) &&
      Array.isArray(roles),
    "Fixture Auth identity and server access must agree"
  );
  const director = user.label.startsWith("director-");
  if (director) {
    assert(
      access.organizations.length === 1 &&
        access.organizations[0].organization_id === org &&
        ["owner", "director"].includes(access.organizations[0].role) &&
        access.organizations[0].status === "active" &&
        roles.length === 1 &&
        roles[0].role === "local" &&
        roles[0].state_code === state,
      "Fixture director must have only the designated local jurisdiction and membership"
    );
  } else {
    assert(
      access.organizations.length === 0 && roles.length === 0,
      "Fixture player or outsider unexpectedly has manager privileges"
    );
  }
  return claims.session_id;
}
async function verifyIdentity(actor, user, org, state) {
  const response = await actor.request("/auth/v1/user", undefined, "GET");
  assert(response.ok, "Auth user lookup failed");
  const profile = await actor.request(
    "/rest/v1/profiles?select=id,discoverable&id=eq." + user.id,
    undefined,
    "GET"
  );
  assert(
    profile.ok &&
      profile.data?.length === 1 &&
      profile.data[0].id === user.id &&
      profile.data[0].discoverable === false,
    "Fictional account own private profile inaccessible or discoverable"
  );
  return assertFixtureIdentity(
    user,
    actor.token,
    response.data,
    await actor.call("get_my_access", {}),
    await actor.call("get_my_director_roles", {}),
    org,
    state
  );
}
// Phoenix JSON protocol v1, using a separate real socket for every persona.
// No message bodies or topic strings are logged.
export async function openPrivateChannel(key, token, topic, expectAllowed = true) {
  const socket = new WebSocket(
    BASE.replace("https:", "wss:") +
      "/realtime/v1/websocket?apikey=" +
      encodeURIComponent(key) +
      "&vsn=1.0.0"
  );
  const name = "realtime:" + topic;
  let clock = 1,
    heartbeat,
    joinStatus;
  const signals = [];
  let settled = false;
  const push = (event, payload, channel = name, ref = String(++clock)) =>
    socket.send(JSON.stringify({ topic: channel, event, payload, ref, join_ref: "1" }));
  const close = () => {
    clearInterval(heartbeat);
    if (socket.readyState < 2) socket.close();
  };
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        settled = true;
        reject(Error("Private socket join timed out"));
      }, 15000);
      socket.onopen = () =>
        push(
          "phx_join",
          {
            config: {
              private: true,
              broadcast: { ack: true, self: false },
              presence: { enabled: false },
              postgres_changes: [],
            },
            access_token: token,
          },
          name,
          "1"
        );
      socket.onerror = () => {
        clearTimeout(timeout);
        if (!settled) {
          settled = true;
          reject(Error("Private socket connection failed"));
        }
      };
      socket.onclose = () => {
        clearTimeout(timeout);
        clearInterval(heartbeat);
        if (!settled) {
          settled = true;
          reject(Error("Private socket closed before join"));
        }
      };
      socket.onmessage = (evt) => {
        let msg;
        try {
          msg = JSON.parse(evt.data);
        } catch {
          return;
        }
        if (msg.event === "phx_reply" && msg.ref === "1") {
          joinStatus = msg.payload?.status;
          clearTimeout(timeout);
          settled = true;
          resolve();
        } else if (
          msg.topic === name &&
          msg.event === "broadcast" &&
          msg.payload?.event === "changed"
        ) {
          signals.push({ at: performance.now(), payload: msg.payload.payload });
        }
      };
    });
    assert(
      joinStatus === (expectAllowed ? "ok" : "error"),
      expectAllowed
        ? "Authorized private channel join denied"
        : "Unauthorized private channel join allowed"
    );
    if (!expectAllowed) {
      close();
      return { close, signals };
    }
    heartbeat = setInterval(() => {
      if (socket.readyState === 1) push("heartbeat", {}, "phoenix");
    }, 20000);
    return { close, signals };
  } catch (error) {
    close();
    throw error;
  }
}
const roundArgs = (m, request = randomUUID(), aIn = 4) => ({
  p_match: m.id,
  p_request: request,
  p_version: m.version,
  p_round: m.next_round,
  p_a_thrower: m.a_members[0].id,
  p_b_thrower: m.b_members[0].id,
  p_a_in: aIn,
  p_a_on: 0,
  p_b_in: 0,
  p_b_on: 0,
});
async function waitSignal(channel, after, start) {
  for (let i = 0; i < 100 && channel.signals.length <= after; i++) await sleep(100);
  const item = channel.signals[after];
  assert(item, "Expected committed change signal did not arrive");
  assert(
    item.payload &&
      (Object.keys(item.payload).length === 0 ||
        (Object.keys(item.payload).length === 1 &&
          typeof item.payload.id === "string" &&
          /^[0-9a-f-]{36}$/i.test(item.payload.id))),
    "Signal exposed data instead of an invalidation"
  );
  return Math.max(0, Math.round(item.at - start));
}
export async function runLiveReliability(key, fixture, resumeUnscored = false) {
  validateAnonKey(key);
  validateFixture(fixture);
  const connections = [];
  const logins = [];
  const event = fixture.event;
  const anon = client(key);
  let completed = false;
  try {
    // Sign-in before mutation. Each token originates from a separate Auth request.
    for (const user of fixture.users) logins.push(await signIn(key, user));
    const [a, b, outsider, playerA, playerB] = logins;
    check(
      new Set(logins.map((s) => s.token)).size === 5,
      "Five independent Auth-issued access tokens"
    );
    const detail = () => a.call("competition_event_detail", { p_event: event, p_offset: 0 });
    const meta = await detail();
    check(
      meta.event.id === event &&
        meta.event.organization_id === fixture.org &&
        meta.event.name === QA_NAME &&
        meta.event.status === "scheduled" &&
        meta.board_count === (resumeUnscored ? 2 : 0) &&
        meta.participant_count === (resumeUnscored ? 2 : 0) &&
        meta.tournaments.length === 2 &&
        meta.tournaments.every(
          (t, i) =>
            fixture.tournaments.includes(t.id) &&
            t.name.startsWith("QA Network ") &&
            t.format === "singles" &&
            (resumeUnscored ? ["ready", "live"].includes(t.status) : t.status === "draft")
        ),
      resumeUnscored
        ? "Verified dedicated QA checkpoint before resuming"
        : "Verified isolated, empty QA event before writes"
    );
    const sessionIds = [];
    for (let i = 0; i < logins.length; i++) {
      sessionIds.push(
        await verifyIdentity(logins[i], fixture.users[i], fixture.org, meta.event.state)
      );
      check(
        true,
        "Verified Auth identity, private profile and server role: " + fixture.users[i].label
      );
    }
    check(new Set(sessionIds).size === 5, "Five distinct Auth session IDs");
    const floor = (actor = a) => actor.call("competition_board_floor", { p_event: event });
    check(
      (await floor(b)).boards.length === (resumeUnscored ? 2 : 0),
      "Second authorized director sees same event"
    );
    for (const actor of [outsider, playerA, playerB]) {
      const denied = await actor.rpc("competition_board_floor", { p_event: event });
      check(!denied.ok && denied.code === "42501", "Non-director cannot read private floor");
      const refused = await actor.rpc("competition_registration_write", {
        p_event: event,
        p_tournament: fixture.tournaments[0],
        p_command: "register",
        p_player: fixture.users[3].id,
      });
      check(
        !refused.ok && refused.code === "42501",
        "Non-director cannot use director registration"
      );
    }
    if (!resumeUnscored)
      for (const tournament of fixture.tournaments) {
        for (const user of fixture.users.slice(3)) {
          const registered = await a.call("competition_registration_write", {
            p_event: event,
            p_tournament: tournament,
            p_command: "register",
            p_player: user.id,
          });
          await a.call("competition_registration_write", {
            p_event: event,
            p_tournament: tournament,
            p_command: "check_in",
            p_player: registered.participant_id,
          });
        }
        const plan = await a.call("competition_seed_write", {
          p_event: event,
          p_tournament: tournament,
          p_command: "prepare",
          p_plan: null,
        });
        await a.call("competition_seed_write", {
          p_event: event,
          p_tournament: tournament,
          p_command: "lock",
          p_plan: plan.id,
        });
        await a.call("competition_generate_bracket", { p_event: event, p_tournament: tournament });
      }
    const command = (actor, cmd, board = null, match = null, label = null) =>
      actor.call("competition_board_command", {
        p_event: event,
        p_command: cmd,
        p_board: board,
        p_match: match?.id ?? null,
        p_version: match?.version ?? null,
        p_label: label,
      });
    const prior = resumeUnscored ? await floor() : null;
    if (resumeUnscored) {
      const active = prior.boards.filter((x) => x.match);
      assert(
        prior.boards.length === 2 &&
          prior.boards.every((x, i) => x.label === "QA Network Board " + (i + 1)) &&
          active.length === 1 &&
          active[0].match.next_round === 1 &&
          active[0].match.score_a === 0 &&
          active[0].match.score_b === 0 &&
          active[0].match.rounds.length === 0 &&
          prior.held_count === 1 &&
          prior.ready_count === 0 &&
          prior.recent.length === 0,
        "Resume requires one unscored assigned match in the designated fixture"
      );
      await command(a, "release", active[0].id, active[0].match);
      check(true, "Released unscored QA checkpoint before repeating assignment race");
    }
    const boards = [],
      keys = [],
      topics = [];
    for (let i = 0; i < 2; i++) {
      const board = resumeUnscored
        ? prior.boards[i].id
        : (await command(a, "add", null, null, "QA Network Board " + (i + 1))).id;
      boards.push(board);
      const pair = (await command(a, "pair", board)).pairing_code;
      const key = (await anon.call("competition_tablet_pair", { p_code: pair })).session_key;
      keys.push(key);
      check(
        !(await anon.rpc("competition_tablet_pair", { p_code: pair })).ok,
        "Single-use pairing code " + (i + 1)
      );
      topics.push(await anon.call("competition_live_topic", { p_kind: "tablet", p_token: key }));
    }
    const share = (await a.call("competition_spectator_share", { p_event: event, p_revoke: false }))
      .share_code;
    const spectatorTopic = await anon.call("competition_live_topic", {
      p_kind: "spectator",
      p_token: share,
    });
    const readTablet = (i) => anon.call("competition_tablet_read", { p_token: keys[i] });
    const readSpectator = (t) =>
      anon.call("competition_spectator_read", { p_code: share, p_tournament: t });
    const mgrTopic = "ucl-event:" + event;
    for (const [token, topic] of [
      [a.token, mgrTopic],
      [b.token, mgrTopic],
      [key, topics[0]],
      [key, topics[1]],
      [key, spectatorTopic],
    ])
      connections.push(await openPrivateChannel(key, token, topic));
    check(connections.length === 5, "Five authorized private WebSocket connections");
    for (const actor of [outsider, playerA, playerB])
      await openPrivateChannel(key, actor.token, mgrTopic, false);
    await openPrivateChannel(key, key, mgrTopic, false);
    await openPrivateChannel(key, key, "ucl-cap:" + "0".repeat(64), false);
    check(true, "Outsider, both players, anonymous manager and invalid capability joins denied");
    const q = await floor();
    check(
      q.ready_count === 2 && q.held_count === 0,
      "Two overlapping tournaments initially eligible"
    );
    const preview = q.ready[0];
    const marks = connections.map((c) => c.signals.length),
      started = performance.now();
    const assigned = await Promise.all(
      [a, b].map((actor, i) =>
        actor.rpc("competition_assign_next", {
          p_event: event,
          p_board: boards[i],
          p_match: preview.id,
          p_version: preview.version,
        })
      )
    );
    check(
      assigned.filter((r) => r.ok).length === 1 &&
        assigned.some((r) => !r.ok && r.code === "40001"),
      "Concurrent director recommendation: one assignment and one stale conflict"
    );
    const idx = assigned.findIndex((r) => r.ok),
      other = 1 - idx,
      tournament = preview.tournament_id;
    const latency = await Promise.all(connections.map((c, i) => waitSignal(c, marks[i], started)));
    console.log(
      "OBSERVED: five assignment invalidations (ms from request start): " + latency.join(", ")
    );
    const afterAssign = await floor(b);
    check(
      afterAssign.held_count === 1 && afterAssign.ready_count === 0,
      "Overlapping tournament held after real concurrent assignment"
    );
    let m = (await readTablet(idx)).match;
    const first = roundArgs(m),
      tabletRound = (i, args) =>
        anon.rpc("competition_tablet_round", { p_token: keys[i], ...args });
    const saves = await Promise.all([tabletRound(idx, first), tabletRound(idx, first)]);
    check(
      saves.every((r) => r.ok) &&
        saves.filter((r) => r.data.changed === true).length === 1 &&
        saves.filter((r) => r.data.changed === false).length === 1,
      "Concurrent duplicate score commits exactly once"
    );
    m = (await readTablet(idx)).match;
    check(
      m.next_round === 2 && m.score_a === 12 && m.rounds.length === 1,
      "Exactly one recorded 12-point round"
    );
    const spectator = (await readSpectator(tournament)).matches.find((x) => x.id === m.id);
    check(
      spectator.score_a === 12 && spectator.status === "live",
      "Independent spectator reads committed score"
    );
    const conflict = await Promise.all([
      tabletRound(idx, roundArgs(m, randomUUID(), 1)),
      a.rpc("competition_director_round", { p_event: event, ...roundArgs(m, randomUUID(), 2) }),
    ]);
    check(
      conflict.filter((r) => r.ok).length === 1 &&
        conflict.some((r) => !r.ok && r.code === "40001"),
      "Concurrent conflicting director/tablet round: one commit, one stale conflict"
    );
    m = (await readTablet(idx)).match;
    check(
      m.next_round === 3 && m.rounds.length === 2 && [15, 18].includes(m.score_a),
      "Only the winning round submission affected score"
    );
    connections[4].close(); // Simulate a lost spectator connection.
    const move = await b.call("competition_move_board", {
      p_event: event,
      p_source: boards[idx],
      p_destination: boards[other],
      p_match: m.id,
      p_version: m.version,
      p_reason: "Fictional staging network QA",
    });
    const moved = (await readTablet(other)).match;
    check(
      move.match.id === m.id &&
        moved.score_a === m.score_a &&
        moved.rounds.length === 2 &&
        moved.version === m.version + 1,
      "Atomic physical board move preserved ledger"
    );
    check(
      !(await readTablet(idx)).match && !(await tabletRound(idx, roundArgs(moved))).ok,
      "Old tablet cannot submit on moved match"
    );
    const replay = await tabletRound(idx, first);
    check(
      replay.ok && replay.data.changed === false,
      "Old tablet recovers exact saved receipt after move"
    );
    connections[4] = await openPrivateChannel(key, key, spectatorTopic);
    const reconnect = (await readSpectator(tournament)).matches.find((x) => x.id === m.id);
    check(
      reconnect.score_a === moved.score_a && reconnect.board === "QA Network Board " + (other + 1),
      "Reconnected spectator recovers move and score from authoritative snapshot"
    );
    const paused = (await command(a, "freeze", boards[other], moved)).match;
    check(!(await tabletRound(other, roundArgs(paused))).ok, "Paused match rejects fresh round");
    const resumed = (await command(b, "unfreeze", boards[other], paused)).match;
    const final = await tabletRound(other, roundArgs(resumed));
    check(
      final.ok && final.data.match.status === "final" && final.data.match.score_a >= 21,
      "Destination tablet resumes and finalizes match"
    );
    const remaining = (await floor()).ready[0];
    check(
      remaining && remaining.tournament_id !== tournament,
      "Held bracket becomes eligible after finalization"
    );
    await a.call("competition_director_control", {
      p_event: event,
      p_tournament: remaining.tournament_id,
      p_command: "forfeit",
      p_match: remaining.id,
      p_version: remaining.version,
      p_reason: "Fictional QA closure",
      p_winner: "a",
    });
    for (const board of boards) await command(a, "revoke", board);
    await a.call("competition_spectator_share", { p_event: event, p_revoke: true });
    check(
      !(await anon.rpc("competition_tablet_read", { p_token: keys[other] })).ok &&
        !(await anon.rpc("competition_spectator_read", { p_code: share, p_tournament: tournament }))
          .ok,
      "Revoked tablet and spectator snapshots denied"
    );
    await openPrivateChannel(key, key, topics[other], false);
    await openPrivateChannel(key, key, spectatorTopic, false);
    check(true, "Revoked capabilities cannot rejoin private sockets");
    const latest = await detail();
    const closed = await a.call("competition_event_lifecycle", {
      p_event: event,
      p_revision: latest.event.revision,
      p_command: "close",
      p_reason: "Archived fictional network QA",
    });
    check(closed.status === "completed", "Fictional QA event closed through audited lifecycle");
    completed = true;
  } finally {
    for (const c of connections) c.close();
    // Local Auth sign-out. Operator additionally suspends all fixture grants
    // and expires the test accounts, whether the test succeeded or failed.
    const logout = await Promise.allSettled(
      logins.map((actor) => actor.request("/auth/v1/logout?scope=local"))
    );
    const allLoggedOut =
      logout.length === 5 && logout.every((r) => r.status === "fulfilled" && r.value.ok);
    if (completed) check(allLoggedOut, "All five independent Auth sessions signed out");
    else if (!allLoggedOut) console.warn("Operator cleanup required after incomplete test");
  }
}
async function main() {
  const key = process.env.UCL_STAGING_LIVE_ANON_KEY;
  validateAnonKey(key);
  if (process.argv.includes("--probe-only")) {
    await openPrivateChannel(key, key, "ucl-event:" + randomUUID(), false);
    check(true, "Real staging socket rejects anonymous nonexistent private event");
    return;
  }
  assert(
    process.env.UCL_STAGING_LIVE_WRITE === "approved-disposable-qa",
    "Explicit disposable staging write opt-in required"
  );
  assert(process.env.UCL_STAGING_QA_CONFIG, "Provide private local fixture configuration path");
  const fixture = JSON.parse(readFileSync(process.env.UCL_STAGING_QA_CONFIG, "utf8"));
  await runLiveReliability(key, fixture, process.argv.includes("--resume-unscored"));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    // Only controlled labels, never raw exception objects, request payloads or secrets.
    console.error(
      "FAIL: " +
        (error instanceof assert.AssertionError ? error.message : "Network or setup failure")
    );
    process.exitCode = 1;
  });
