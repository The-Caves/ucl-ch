import test from "node:test";
import assert from "node:assert/strict";
import { createAuthIdentityBoundary } from "../src/auth-identity.js";
import {
  createFollowingWorkspace,
  loadFollows,
  loadActivity,
  writeFollow,
  readNotice,
  renderFollowing,
} from "../src/spectator-following.js";
const id = (n) => "f0c53b00-0000-4000-8000-" + String(n).padStart(12, "0");
const key = "a".repeat(64),
  at = "2026-12-19T12:00:00Z";
const follow = (name = "Player A") => ({
  id: id(3),
  kind: "player",
  target_id: id(4),
  notifications: true,
  label: { name, state: "NC" },
});
const event = { id: id(5), name: "Event" };
const item = {
  key,
  kind: "event",
  object_id: event.id,
  event,
  status: "live",
  at,
  read: false,
  tournament: null,
  match: null,
};
const tick = () => new Promise((resolve) => setImmediate(resolve));
const reply = (data) => ({ data });
function deferred() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
test("following RPCs use bounded scope and explicit mutations with no actor ids", async () => {
  let calls = [];
  const client = {
    rpc: async (name, args) => {
      calls.push([name, args]);
      return reply({ ok: true });
    },
  };
  await writeFollow(client, "add", { kind: "player", target: id(4) });
  await writeFollow(client, "mute", { follow: id(3) });
  await readNotice(client, id(5), key);
  assert.deepEqual(calls, [
    [
      "write_spectator_follow",
      { p_action: "add", p_kind: "player", p_target: id(4), p_follow: null },
    ],
    ["write_spectator_follow", { p_action: "mute", p_kind: null, p_target: null, p_follow: id(3) }],
    ["read_spectator_notice", { p_object: id(5), p_key: key }],
  ]);
  await assert.rejects(writeFollow(client, "add", { kind: "player", target: "bad" }));
  await assert.rejects(writeFollow(client, "mute", { follow: id(3), target: id(4) }));
  await assert.rejects(readNotice(client, id(5), "bogus"));
});
test("invalid, duplicate or over-limit follow payloads fail closed", async () => {
  for (const r of [
    [follow(), follow()],
    Array.from({ length: 101 }, (_, n) => ({ ...follow(), id: id(n) })),
    [{ ...follow(), label: null }],
  ]) {
    await assert.rejects(loadFollows({ rpc: async () => reply(r) }));
  }
  const hidden = { ...follow(), label: null, target_id: null };
  assert.deepEqual(await loadFollows({ rpc: async () => reply([hidden]) }), [hidden]);
});
test("notice projection validates scope, keyset cursor and page limit", async () => {
  const rpc = (data) => ({ rpc: async () => reply(data) });
  assert.deepEqual(await loadActivity(rpc({ items: [item], next_cursor: null })), {
    items: [item],
    next_cursor: null,
  });
  await assert.rejects(
    loadActivity(rpc({ items: [{ ...item, object_id: id(6) }], next_cursor: null }))
  );
  await assert.rejects(loadActivity(rpc({ items: [item], next_cursor: { at, key } })));
  await assert.rejects(
    loadActivity(
      rpc({ items: [{ ...item, kind: "match", match: { id: id(6) } }], next_cursor: null })
    )
  );
});
test("cross-tab switch drops delayed private reads even A to B to A", async () => {
  const boundary = createAuthIdentityBoundary(),
    held = deferred();
  let actor = id(1),
    delayed = true;
  boundary.observe({ user: { id: actor } });
  const ws = createFollowingWorkspace({
    current: (s) => boundary.current(s),
    getClient: async (scope) => ({
      rpc: async (name) => {
        if (name === "my_spectator_follows" && scope.actor === id(1) && delayed) {
          delayed = false;
          return held.promise;
        }
        return reply(
          name === "my_spectator_follows"
            ? [follow(scope.actor === id(1) ? "New A" : "B")]
            : { items: [], next_cursor: null }
        );
      },
    }),
  });
  ws.sync(boundary.capture(actor), true);
  await tick();
  actor = id(2);
  boundary.observe({ user: { id: actor } });
  ws.sync(boundary.capture(actor), true);
  await tick();
  assert.equal(ws.state().follows[0].label.name, "B");
  actor = id(1);
  boundary.observe({ user: { id: actor } });
  ws.sync(boundary.capture(actor), true);
  await tick();
  held.resolve(reply([follow("Old Private A")]));
  await tick();
  assert.equal(ws.state().follows[0].label.name, "New A");
});
test("mutation cannot dispatch under a different scope after async client setup", async () => {
  const boundary = createAuthIdentityBoundary(),
    held = deferred();
  let block = false,
    writes = 0;
  boundary.observe({ user: { id: id(1) } });
  const a = boundary.capture(id(1));
  const client = {
    rpc: async (name) => {
      if (name === "write_spectator_follow") writes++;
      return reply(name === "my_spectator_follows" ? [follow()] : { ok: true });
    },
  };
  const ws = createFollowingWorkspace({
    current: (s) => boundary.current(s),
    getClient: async () => (block ? held.promise : client),
  });
  ws.sync(a, false);
  await tick();
  block = true;
  const pending = ws.mutate(a, "remove", { follow: id(3) });
  boundary.observe({ user: { id: id(2) } });
  ws.clear();
  held.resolve(client);
  await pending;
  assert.equal(writes, 0);
  assert.deepEqual(ws.state().follows, []);
});
test("same-account refresh retains state; no overlapping background refresh", async () => {
  const boundary = createAuthIdentityBoundary();
  boundary.observe({ user: { id: id(1) } });
  const scope = boundary.capture(id(1));
  const held = deferred();
  let read = 0;
  const ws = createFollowingWorkspace({
    current: (s) => boundary.current(s),
    getClient: async () => ({
      rpc: async () => {
        read++;
        return read === 1 ? held.promise : reply([follow()]);
      },
    }),
  });
  ws.sync(scope, false);
  await tick();
  ws.revalidate({ visible: true, online: true, immediate: true });
  assert.equal(read, 1);
  assert.equal(boundary.observe({ user: { id: id(1) }, access_token: "refreshed" }), false);
  held.resolve(reply([follow()]));
  await tick();
  ws.sync(boundary.capture(id(1)), false);
  assert.equal(ws.state().follows[0].label.name, "Player A");
  assert.equal(read, 1);
});
test("offline and failed reads clear private records; no stale replacement", async () => {
  const boundary = createAuthIdentityBoundary();
  boundary.observe({ user: { id: id(1) } });
  const s = boundary.capture(id(1));
  let fail = false;
  const ws = createFollowingWorkspace({
    current: (x) => boundary.current(x),
    getClient: async () => ({
      rpc: async () => (fail ? { error: { code: "42501" } } : reply([follow()])),
    }),
  });
  ws.sync(s, false);
  await tick();
  assert.equal(ws.state().loaded, true);
  fail = true;
  await ws.refresh();
  assert.deepEqual(ws.state().follows, []);
  assert.equal(ws.state().loaded, false);
  ws.disconnected();
  assert.deepEqual(ws.state().items, []);
  assert.match(ws.state().error, /Offline/);
});
test("render masks hidden target and escapes public strings", () => {
  const html = renderFollowing(
    {
      loaded: true,
      items: [],
      follows: [{ ...follow(), label: null, target_id: null }, follow("<img src=x onerror=evil>")],
      previous: [],
      next: null,
    },
    true
  );
  assert.match(html, /Unavailable Player/);
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /<img src/);
});
test("a dispatched prior-account receipt never populates the new account", async () => {
  const boundary = createAuthIdentityBoundary(),
    held = deferred();
  boundary.observe({ user: { id: id(1) } });
  const a = boundary.capture(id(1));
  const ws = createFollowingWorkspace({
    current: (s) => boundary.current(s),
    getClient: async (scope) => ({
      rpc: async (name) => {
        if (name === "write_spectator_follow") return held.promise;
        return reply(
          name === "my_spectator_follows"
            ? [follow(scope.actor === id(1) ? "A" : "B")]
            : { items: [], next_cursor: null }
        );
      },
    }),
  });
  ws.sync(a, true);
  await tick();
  const pending = ws.mutate(a, "remove", { follow: id(3) });
  await tick();
  boundary.observe({ user: { id: id(2) } });
  ws.sync(boundary.capture(id(2)), true);
  await tick();
  held.resolve(reply({ ok: true }));
  await pending;
  assert.equal(ws.state().follows[0].label.name, "B");
  assert.equal(ws.state().message, "");
});
