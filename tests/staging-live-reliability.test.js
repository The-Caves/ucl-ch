import test from "node:test";
import assert from "node:assert/strict";
import {
  validateFixture,
  validateAnonKey,
  assertFixtureIdentity,
  BASE,
} from "../scripts/staging-live-reliability.mjs";
const id = (i) => "f0000000-0000-4000-8000-" + String(i).padStart(12, "0");
const fixture = () => ({
  org: id(1),
  event: id(2),
  tournaments: [id(3), id(4)],
  users: ["director-a", "director-b", "outsider", "player-a", "player-b"].map((label, i) => ({
    id: id(i + 5),
    email: "ucl-m3-network-" + id(i + 5) + "@example.invalid",
    password: "fictional-test-placeholder",
    label,
  })),
});
test("staging network test only accepts distinct, explicitly fictional fixture identities", () => {
  const f = fixture();
  assert.doesNotThrow(() => validateFixture(f));
  assert.equal(BASE, "https://flcqnpbyfgjvptotuhhq.supabase.co");
  assert.throws(() => validateFixture({ ...f, event: f.org }));
  assert.throws(() => validateFixture({ ...f, tournaments: [f.tournaments[0], f.tournaments[0]] }));
  assert.throws(() =>
    validateFixture({
      ...f,
      users: f.users.map((u, i) => (i === 0 ? { ...u, email: "real@example.com" } : u)),
    })
  );
  assert.throws(() => validateFixture({ ...f, users: f.users.slice(0, 4) }));
});
test("network probe rejects non-anonymous or absent keys", () => {
  const token = (role) =>
    "header." + Buffer.from(JSON.stringify({ role })).toString("base64url") + ".signature";
  assert.doesNotThrow(() => validateAnonKey(token("anon")));
  for (const k of [
    token("service_role"),
    token("authenticated"),
    "sb_secret_placeholder",
    undefined,
  ])
    assert.throws(() => validateAnonKey(k));
});

test("fixture verifies server identity, local scope and independent session claim for all five accounts", () => {
  const f = fixture();
  const seen = new Set();
  for (const [i, user] of f.users.entries()) {
    const session = id(i + 20);
    const token =
      "header." +
      Buffer.from(
        JSON.stringify({ sub: user.id, role: "authenticated", session_id: session })
      ).toString("base64url") +
      ".signature";
    const remote = {
      id: user.id,
      email: user.email,
      email_confirmed_at: "2026-12-18",
      app_metadata: { ucl_qa_fixture: "m3-network" },
    };
    const access = {
      user_id: user.id,
      platform_admin: false,
      organizations: i < 2 ? [{ organization_id: f.org, role: "director", status: "active" }] : [],
    };
    const roles = i < 2 ? [{ role: "local", state_code: "NC" }] : [];
    seen.add(assertFixtureIdentity(user, token, remote, access, roles, f.org, "NC"));
    assert.throws(() =>
      assertFixtureIdentity(user, token, { ...remote, id: id(99) }, access, roles, f.org, "NC")
    );
    assert.throws(() =>
      assertFixtureIdentity(
        user,
        token,
        remote,
        { ...access, platform_admin: true },
        roles,
        f.org,
        "NC"
      )
    );
    assert.throws(() =>
      assertFixtureIdentity(user, token, remote, access, [{ role: "national" }], f.org, "NC")
    );
    if (i < 2)
      assert.throws(() => assertFixtureIdentity(user, token, remote, access, roles, id(99), "SC"));
  }
  assert.equal(seen.size, 5);
});
