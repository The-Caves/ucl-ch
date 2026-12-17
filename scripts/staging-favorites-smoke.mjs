/* Run only with two distinct dedicated staging-player accounts in protected CI.
 * No admin keys, no printed JWTs, no writes to the official competition tables.
 */
import assert from "node:assert/strict";
const env = process.env,
  ref = "flcqnpbyfgjvptotuhhq";
assert.equal(env.UCL_STAGING_PROJECT_REF, ref, "Only the dedicated UCL staging project is allowed");
const base = new URL(env.UCL_STAGING_URL || "https://invalid.invalid");
assert.equal(base.href, "https://" + ref + ".supabase.co/", "Unexpected staging URL");
const key = env.UCL_STAGING_PUBLISHABLE_KEY || "";
assert(
  key.startsWith("sb_publishable_") ||
    (() => {
      try {
        return JSON.parse(Buffer.from(key.split(".")[1], "base64url")).role === "anon";
      } catch {
        return false;
      }
    })(),
  "Use a browser-safe staging key"
);
for (const name of [
  "UCL_STAGING_PLAYER_EMAIL",
  "UCL_STAGING_PLAYER_PASSWORD",
  "UCL_STAGING_PLAYER_B_EMAIL",
  "UCL_STAGING_PLAYER_B_PASSWORD",
])
  assert(env[name], "Missing protected environment variable " + name);
const api = async (path, { method = "GET", token, body, prefer } = {}) => {
  const res = await fetch(new URL(path, base), {
    method,
    headers: {
      apikey: key,
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(prefer ? { Prefer: prefer } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(12000),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  return { ok: res.ok, status: res.status, data };
};
const ok = (r, label) => {
  assert(r.ok, label + " failed (HTTP " + r.status + ")");
  return r.data;
};
const login = async (email, password) => {
  const r = ok(
    await api("/auth/v1/token?grant_type=password", { method: "POST", body: { email, password } }),
    "Auth sign-in"
  );
  assert(r?.access_token && r?.user?.id, "No verified user session");
  return { token: r.access_token, id: r.user.id };
};
const list = (actor, owner) =>
  api("/rest/v1/preview_favorites?select=kind,target_key&user_id=eq." + encodeURIComponent(owner), {
    token: actor.token,
  });
const resource = (owner, target) =>
  "/rest/v1/preview_favorites?user_id=eq." +
  encodeURIComponent(owner) +
  "&kind=eq.player&target_key=eq." +
  encodeURIComponent(target);
const A = await login(env.UCL_STAGING_PLAYER_EMAIL, env.UCL_STAGING_PLAYER_PASSWORD),
  B = await login(env.UCL_STAGING_PLAYER_B_EMAIL, env.UCL_STAGING_PLAYER_B_PASSWORD);
assert.notEqual(A.id, B.id, "Configure distinct QA accounts");
const before = ok(await list(A, A.id), "Account A read");
const id = Array.from({ length: 8 }, (_, i) => String(i + 1)).find(
  (x) => !before.some((r) => r.kind === "player" && r.target_key === x)
);
assert(id, "No unsaved fixture; clear one test-account favorite first");
const write = (actor, owner) =>
  api("/rest/v1/preview_favorites", {
    method: "POST",
    token: actor.token,
    body: { user_id: owner, kind: "player", target_key: id },
  });
const guest = await api("/rest/v1/preview_favorites?select=kind&limit=1");
assert(!guest.ok, "Guest accessed private favorites");
let created = false;
try {
  const inserted = await write(A, A.id);
  ok(inserted, "Owner insert");
  created = true;
  const fresh = await login(env.UCL_STAGING_PLAYER_EMAIL, env.UCL_STAGING_PLAYER_PASSWORD);
  assert(
    ok(await list(fresh, A.id), "Fresh session read").some(
      (r) => r.kind === "player" && r.target_key === id
    ),
    "Favorite missing in fresh session"
  );
  assert.equal(
    ok(await list(B, A.id), "Other account read").length,
    0,
    "Other account saw owner rows"
  );
  assert(!(await write(B, A.id)).ok, "Forged owner insert accepted");
  ok(
    await api(resource(A.id, id), { method: "DELETE", token: B.token }),
    "RLS-filtered foreign delete"
  );
  assert(
    ok(await list(A, A.id), "Owner recheck").some(
      (r) => r.kind === "player" && r.target_key === id
    ),
    "Unauthorized delete succeeded"
  );
  console.log(
    "PASS: account-owned favorites, fresh-session persistence, anonymous restriction and cross-account isolation"
  );
} finally {
  if (created) {
    ok(await api(resource(A.id, id), { method: "DELETE", token: A.token }), "Owner cleanup");
    assert(
      !ok(await list(A, A.id), "Owner post-remove read").some(
        (r) => r.kind === "player" && r.target_key === id
      ),
      "Confirmed cleanup did not persist"
    );
    console.log("PASS: owner delete and fixture cleanup");
  }
}
