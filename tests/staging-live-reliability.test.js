import test from "node:test";
import assert from "node:assert/strict";
import { validateFixture, validateAnonKey, BASE } from "../scripts/staging-live-reliability.mjs";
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
