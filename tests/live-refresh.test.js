import test from "node:test";
import assert from "node:assert/strict";
import {
  createLiveRefresh,
  definitiveScoreError,
  pendingRoundStore,
  scoreFormChanged,
  subscribeLiveSignals,
} from "../src/live-refresh.js";
import { deviceConnection } from "../src/live-competition.js";

test("private realtime joins listen only and catch up after each connection", () => {
  let changes = 0,
    onMessage,
    onStatus,
    removed = false;
  const states = [];
  const topic = "ucl-cap:" + "a".repeat(64);
  const channel = {
    on(type, filter, cb) {
      assert.equal(type, "broadcast");
      assert.deepEqual(filter, { event: "changed" });
      onMessage = cb;
      return this;
    },
    subscribe(cb) {
      onStatus = cb;
    },
  };
  const client = {
    channel(name, config) {
      assert.equal(name, topic);
      assert.deepEqual(config, { config: { private: true } });
      return channel;
    },
    removeChannel(target) {
      assert.equal(target, channel);
      removed = true;
    },
  };
  const stop = subscribeLiveSignals(
    client,
    topic,
    () => changes++,
    (s) => states.push(s)
  );
  onStatus("SUBSCRIBED");
  onMessage({ payload: { untrusted_score: 999 } });
  onStatus("CHANNEL_ERROR");
  onStatus("SUBSCRIBED");
  assert.equal(changes, 3);
  assert.deepEqual(states, ["realtime", "polling", "realtime"]);
  stop();
  onMessage({});
  onStatus("CLOSED");
  assert.equal(changes, 3);
  assert.equal(removed, true);
});

test("no SDK or invalid topic falls back without joining a channel", () => {
  const states = [];
  subscribeLiveSignals(
    {},
    "ucl-cap:" + "a".repeat(64),
    () => assert.fail(),
    (s) => states.push(s)
  );
  subscribeLiveSignals(
    { channel: () => assert.fail() },
    "public",
    () => assert.fail(),
    (s) => states.push(s)
  );
  assert.deepEqual(states, ["polling", "polling"]);
});

test("refresh bursts coalesce and a notification during a read causes one replay", async () => {
  const queue = [];
  let reads = 0,
    eligible = false,
    resolveRead;
  const refresh = createLiveRefresh({
    read: () => {
      reads++;
      if (reads === 1) return new Promise((r) => (resolveRead = r));
    },
    eligible: () => eligible,
    schedule: (cb) => (queue.push(cb), queue.length),
    cancel: () => {},
  });
  refresh.request();
  assert.equal(queue.length, 0);
  eligible = true;
  refresh.request();
  refresh.request();
  assert.equal(queue.length, 1);
  const pending = queue.shift()();
  refresh.request();
  refresh.request();
  assert.equal(queue.length, 0);
  resolveRead();
  await pending;
  assert.equal(queue.length, 1);
  await queue.shift()();
  assert.equal(reads, 2);
  refresh.stop();
  refresh.request();
  assert.equal(queue.length, 0);
});

test("pending round survives reload unchanged without a stored scoring credential", () => {
  const map = new Map();
  const storage = {
    getItem: (k) => map.get(k),
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
  const request = {
    p_request: "request-id",
    p_match: "match-id",
    p_round: 4,
    p_version: 8,
    p_a_in: 4,
    p_b_in: 1,
  };
  const first = pendingRoundStore(storage, "pending");
  assert.equal(first.save(request), true);
  assert.deepEqual(pendingRoundStore(storage, "pending").read(), request);
  assert.ok(!map.get("pending").includes("p_token"));
  first.clear();
  assert.equal(pendingRoundStore(storage, "pending").read(), null);
});

test("outbox retains memory if storage is denied and does not treat gateway timeout as a rejection", () => {
  const outbox = pendingRoundStore(
    {
      setItem: () => {
        throw Error();
      },
    },
    "pending"
  );
  const r = { p_request: "request", p_match: "match", p_round: 1 };
  assert.equal(outbox.save(r), false);
  assert.deepEqual(outbox.read(), r);
  assert.equal(definitiveScoreError("PGRST504"), false);
  assert.equal(definitiveScoreError(undefined), false);
  assert.equal(definitiveScoreError("40001"), true);
  assert.equal(definitiveScoreError("42501"), true);
});

test("dirty form detects changed match, version, pause or release", () => {
  const base = { match: { id: "a", version: 2, next_round: 3, frozen: false, status: "live" } };
  assert.equal(scoreFormChanged(base, structuredClone(base)), false);
  for (const patch of [
    { id: "b" },
    { version: 3 },
    { next_round: 4 },
    { frozen: true },
    { status: "final" },
  ])
    assert.equal(scoreFormChanged(base, { match: { ...base.match, ...patch } }), true);
  assert.equal(scoreFormChanged(base, { match: null }), true);
});

test("board heartbeat distinguishes recent, delayed and stale independently of battery", () => {
  const now = Date.parse("2026-12-18T03:00:00Z");
  const board = (age) => ({
    paired: true,
    last_seen_at: new Date(now - age).toISOString(),
    battery_supported: false,
  });
  assert.match(deviceConnection(board(20000), now), /Checked in/);
  assert.match(deviceConnection(board(100000), now), /delayed/);
  assert.match(deviceConnection(board(200000), now), /stale/);
  assert.equal(deviceConnection({ paired: false, pairing_pending: true }, now), "Awaiting pair");
});
