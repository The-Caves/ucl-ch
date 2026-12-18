import test from "node:test";
import assert from "node:assert/strict";
import {
  createAuthIdentityBoundary,
  identityAccessToken,
  identityFetch,
} from "../src/auth-identity.js";

const jwt = (actor, version = 1, role = "authenticated") =>
  "test." +
  Buffer.from(JSON.stringify({ sub: actor, role, version })).toString("base64url") +
  ".mock";
const session = (actor, version = 1) => ({
  user: { id: actor },
  access_token: jwt(actor, version),
});
const result = (s) => ({ data: { session: s } });
const changed = { code: "UCL_ACCOUNT_CHANGED" };

test("identity boundary invalidates sign-out and A -> B -> A, not same-account token refresh", () => {
  const events = [];
  const b = createAuthIdentityBoundary((next, previous) =>
    events.push([next.actor, previous.actor])
  );
  b.observe(session("A"));
  const a = b.capture("A");
  assert.equal(b.observe(session("A", 2)), false);
  assert.equal(b.capture("A"), a);
  b.observe(session("B"));
  assert.equal(b.current(a), false);
  b.observe(session("A"));
  assert.notEqual(b.capture("A"), a);
  b.observe(null);
  assert.equal(b.capture("A"), null);
  assert.deepEqual(events, [
    ["A", null],
    ["B", "A"],
    ["A", "B"],
    [null, "A"],
  ]);
});

test("request bearer checks shared storage even before cross-tab Auth notification", async () => {
  const b = createAuthIdentityBoundary();
  b.observe(session("A"));
  let stored = session("A");
  const getToken = identityAccessToken(b, b.capture("A"), async () => result(stored));
  assert.equal(await getToken(), stored.access_token);
  stored = session("B");
  await assert.rejects(getToken, changed);
  assert.ok(b.capture("B"));
});

test("identity change during token lookup rejects even when lookup returns the prior account", async () => {
  const b = createAuthIdentityBoundary();
  b.observe(session("A"));
  let resolve;
  const getToken = identityAccessToken(
    b,
    b.capture("A"),
    () =>
      new Promise((r) => {
        resolve = r;
      })
  );
  const pending = getToken();
  b.observe(session("B"));
  b.observe(session("A", 2));
  resolve(result(session("A")));
  await assert.rejects(pending, changed);
});

test("ordinary same-account refresh supplies new bearer without invalidating review scope", async () => {
  const b = createAuthIdentityBoundary();
  b.observe(session("A"));
  const scope = b.capture("A");
  let stored = session("A");
  const getToken = identityAccessToken(b, scope, async () => result(stored));
  const dispatched = await getToken();
  stored = session("A", 2);
  b.observe(stored);
  assert.equal(b.capture("A"), scope);
  assert.equal(await getToken(), stored.access_token);
  b.observe(session("B"));
  assert.equal(dispatched, jwt("A")); // an already captured request stays A's bearer
  await assert.rejects(getToken, changed);
});

test("inconsistent cached user and JWT subject or non-authenticated JWT fail closed", async () => {
  const b = createAuthIdentityBoundary();
  b.observe(session("A"));
  for (const token of [jwt("B"), jwt("A", 1, "anon"), "malformed", undefined]) {
    const getToken = identityAccessToken(b, b.capture("A"), async () =>
      result({ user: { id: "A" }, access_token: token })
    );
    await assert.rejects(getToken, changed);
  }
  assert.ok(b.capture("A"));
});

test("a delayed private transport response is rejected if shared storage changed before its Auth event", async () => {
  const b = createAuthIdentityBoundary();
  b.observe(session("A"));
  let stored = session("A");
  let release;
  const token = identityAccessToken(b, b.capture("A"), async () => result(stored));
  const fetch = identityFetch(
    token,
    async () =>
      new Promise((r) => {
        release = r;
      })
  );
  const pending = fetch("/private");
  await new Promise((r) => setImmediate(r));
  stored = session("B");
  release({ private: "A only" });
  await assert.rejects(pending, changed);
  assert.ok(b.capture("B"));
});
