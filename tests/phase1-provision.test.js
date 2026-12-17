import test from "node:test";
import assert from "node:assert/strict";
import {
  createProvisionHandler,
  QA_ROSTER,
  STAGING_URL,
} from "../supabase/functions/phase1-provision/handler.mjs";
import { accountView } from "../src/entry-views.js";

const origin = "https://the-caves.github.io";
function harness({
  admin = true,
  confirmed = true,
  anonymous = false,
  wrongId = false,
  duplicate = false,
  url = STAGING_URL,
  realisticRandom = false,
  reject = null,
} = {}) {
  const calls = [];
  const mock = async (url, options) => {
    const path = new URL(url).pathname;
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ path, body, headers: options.headers });
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
    if (path === "/auth/v1/user")
      return json({
        id: "admin-id",
        email_confirmed_at: confirmed ? "2026-12-17" : null,
        is_anonymous: anonymous,
      });
    if (path === "/rest/v1/rpc/get_my_access")
      return json({ user_id: wrongId ? "other-id" : "admin-id", platform_admin: admin });
    if (path === "/auth/v1/admin/users") {
      if (new TextEncoder().encode(body.password).length > 72)
        return json({ error_code: "validation_failed" }, 400);
      if (duplicate)
        return json({ message: "sensitive upstream error", error_code: "email_exists" }, 422);
      if (reject) return json({ error_code: reject, message: "sensitive upstream error" }, 400);
      return json({ id: "new-" + calls.length, email: body.email });
    }
    throw Error("unexpected endpoint");
  };
  let serial = 0;
  const handle = createProvisionHandler({
    url,
    anonKey: "public-test-key",
    adminKey: "private-test-key",
    fetcher: mock,
    random: realisticRandom ? () => crypto.randomUUID() : () => "random-value-" + ++serial,
  });
  const send = (
    body = { batch: 0 },
    headers = { Origin: origin, Authorization: "Bearer verified-token" }
  ) =>
    handle(
      new Request(STAGING_URL + "/functions/v1/phase1-provision", {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      })
    );
  return { calls, send };
}
test("fixed roster provides 9 governance personas and 32 distinct private player identities", () => {
  assert.equal(QA_ROSTER.length, 41);
  assert.equal(new Set(QA_ROSTER.map((p) => p.email)).size, 41);
  assert.equal(QA_ROSTER.filter((p) => p.key.startsWith("player-")).length, 32);
  assert.equal(QA_ROSTER.filter((p) => p.role === "state").length, 2);
  assert.equal(QA_ROSTER.filter((p) => p.role === "local").length, 6);
  assert(QA_ROSTER.every((p) => p.email.endsWith("@example.invalid")));
});
test("no service key is used for unconfirmed, anonymous, ordinary, mismatched or non-staging identities", async () => {
  for (const options of [
    { admin: false },
    { confirmed: false },
    { anonymous: true },
    { wrongId: true },
    { url: "https://unrelated.supabase.co" },
  ]) {
    const h = harness(options);
    assert([403, 503].includes((await h.send()).status));
    assert(!h.calls.some((c) => c.headers.apikey === "private-test-key"));
  }
  const h = harness();
  assert.equal(
    (await h.send({ batch: 0 }, { Origin: "https://other.example", Authorization: "Bearer token" }))
      .status,
    403
  );
  assert.equal((await h.send({ batch: 0 }, { Origin: origin })).status, 401);
  assert.equal(h.calls.length, 0);
});
test("caller cannot inject email, password, roles or an unbounded batch", async () => {
  for (const input of [
    { batch: 0, email: "other@example.com" },
    { batch: 0, role: "admin" },
    { batch: 6 },
    { batch: -1 },
    { batch: "0" },
    [],
  ]) {
    const h = harness();
    assert.equal((await h.send(input)).status, 400);
    assert(!h.calls.some((c) => c.path === "/auth/v1/admin/users"));
  }
});
test("successful batch verifies real identity before using server credentials; never grants a role", async () => {
  const h = harness();
  const resp = await h.send();
  assert.equal(resp.status, 200);
  assert.equal(resp.headers.get("cache-control"), "no-store");
  const { results } = await resp.json();
  assert.equal(results.length, 8);
  assert(results.every((r) => r.status === "created" && r.password));
  assert.equal(new Set(results.map((r) => r.password)).size, 8);
  assert.deepEqual(
    h.calls.slice(0, 2).map((c) => c.path),
    ["/auth/v1/user", "/rest/v1/rpc/get_my_access"]
  );
  const writes = h.calls.slice(2);
  assert(
    writes.every(
      (call) => call.path === "/auth/v1/admin/users" && call.headers.apikey === "private-test-key"
    )
  );
  assert(
    writes.every(
      ({ body }) =>
        body.email_confirm === true &&
        body.app_metadata.ucl_qa_fixture === "phase1-v1" &&
        !("role" in body.app_metadata) &&
        !("platform_admin" in body)
    )
  );
  assert.equal(writes[0].body.user_metadata.registration_kind, "player");
  assert.equal(writes[1].body.user_metadata.requested_director_role, "state");
  const last = await (await harness().send({ batch: 5 })).json();
  assert.equal(last.results.length, 1);
});
test("real UUID generator satisfies the actual 72-byte Auth limit for every QA password", async () => {
  const h = harness({ realisticRandom: true });
  const all = [];
  for (let batch = 0; batch < 6; batch++) {
    const result = await (await h.send({ batch })).json();
    assert(result.results.every((r) => r.status === "created"));
    all.push(...result.results.map((r) => r.password));
  }
  assert.equal(all.length, 41);
  assert.equal(new Set(all).size, 41);
  assert(all.every((p) => new TextEncoder().encode(p).length === 68 && /[!]/.test(p)));
});
test("validation rejection reports a safe category rather than upstream error details", async () => {
  const h = harness({ reject: "validation_failed" });
  const raw = await (await h.send()).text();
  assert(JSON.parse(raw).results.every((r) => r.reason === "validation_rejected"));
  assert(!raw.includes("sensitive upstream"));
});
test("existing or conflicting account is never reset, and upstream errors or secrets are not returned", async () => {
  const h = harness({ duplicate: true });
  const body = await (await h.send()).text();
  assert.equal(JSON.parse(body).results.length, 8);
  assert(
    !body.includes("password") &&
      !body.includes("sensitive upstream") &&
      !body.includes("private-test-key")
  );
  assert(
    h.calls.every(
      (c) =>
        c.path === "/auth/v1/admin/users" ||
        c.path === "/auth/v1/user" ||
        c.path === "/rest/v1/rpc/get_my_access"
    )
  );
});
test("only the administrator workspace renders QA provisioning controls, not credentials", () => {
  assert.doesNotMatch(accountView({ profile: {} }), /Initialize QA Accounts/);
  const view = accountView({
    profile: {},
    isAdmin: true,
    adminPage: "system",
    qaSetup: {
      processed: 41,
      created: 41,
      failed: 0,
      hasCredentials: true,
      password: "must-not-render",
    },
  });
  assert.match(view, /Download QA Credentials/);
  assert.doesNotMatch(view, /must-not-render/);
});
