/**
 * Read-only smoke tests against a *staging* Supabase project after provisioning.
 * Deliberately no service_role / secret key, no fixture mutations, no token logs.
 * Do NOT connect this runner to production.
 *
 * Required GitHub Environment secrets: UCL_STAGING_URL,
 * UCL_STAGING_PUBLISHABLE_KEY, UCL_STAGING_PLAYER_EMAIL, UCL_STAGING_PLAYER_PASSWORD.
 * Optional director test: UCL_STAGING_DIRECTOR_EMAIL and _PASSWORD.
 */
import assert from "node:assert/strict";

const required = [
  "UCL_STAGING_URL",
  "UCL_STAGING_PROJECT_REF",
  "UCL_STAGING_PUBLISHABLE_KEY",
  "UCL_STAGING_PLAYER_EMAIL",
  "UCL_STAGING_PLAYER_PASSWORD",
];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  throw Error("Staging setup incomplete. Missing environment variables: " + missing.join(", "));
}
const base = new URL(process.env.UCL_STAGING_URL);
const ref = String(process.env.UCL_STAGING_PROJECT_REF);
// Dedicated UCL staging only. A future production project must use a separate runner.
if (
  ref !== "flcqnpbyfgjvptotuhhq" ||
  base.protocol !== "https:" ||
  base.hostname !== ref + ".supabase.co" ||
  base.pathname !== "/" ||
  base.search ||
  base.hash ||
  base.username ||
  base.password ||
  base.port
) {
  throw Error("Staging URL must be exactly https://<configured-staging-project-ref>.supabase.co/");
}
const apiKey = process.env.UCL_STAGING_PUBLISHABLE_KEY;
function isBrowserKey(key) {
  if (key.startsWith("sb_publishable_")) return true;
  // Legacy anon JWT compatibility. Never accept service_role or secret keys.
  try {
    return (
      key.split(".").length === 3 &&
      JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString()).role === "anon"
    );
  } catch {
    return false;
  }
}
assert(isBrowserKey(apiKey), "Use only the staging publishable or legacy anon key");
const tournamentTables = [
  "events",
  "tournaments",
  "event_participants",
  "tournament_entries",
  "entry_members",
  "event_boards",
  "matches",
  "match_rounds",
];
const log = (label) => process.stdout.write("PASS: " + label + "\n");
const endpoint = (path) => new URL(path, base).toString();
async function jsonRequest(path, { method = "GET", bearer = null, body } = {}) {
  const response = await fetch(endpoint(path), {
    method,
    headers: {
      apikey: apiKey,
      ...(bearer ? { Authorization: "Bearer " + bearer } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(12000),
  });
  // No response bodies are written to Actions logs (may contain PII).
  let data = null;
  try {
    data = await response.json();
  } catch {}
  return { status: response.status, ok: response.ok, data };
}
function success(response, label) {
  assert(response.ok, label + " responded HTTP " + response.status);
  return response.data;
}
async function logIn(email, password) {
  const response = await jsonRequest("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: { email, password },
  });
  const data = success(response, "Staging password sign-in");
  assert(data?.access_token, "Staging credentials did not produce an access token");
  assert(data?.user?.id, "Staging token has no user ID");
  return { token: data.access_token, userId: data.user.id };
}
async function checkAccount(kind, email, password) {
  const { token, userId } = await logIn(email, password);
  log(kind + " can sign in to real Supabase Auth");

  const verified = success(
    await jsonRequest("/auth/v1/user", { bearer: token }),
    kind + " verified identity"
  );
  assert.equal(verified.id, userId);
  log(kind + " auth token verified");

  const profile = success(
    await jsonRequest(
      "/rest/v1/profiles?select=id,display_name,discoverable&id=eq." + encodeURIComponent(userId),
      { bearer: token }
    ),
    kind + " profile lookup"
  );
  assert(
    Array.isArray(profile) && profile.length === 1 && profile[0].id === userId,
    "Own RLS profile was not visible"
  );
  log(kind + " can read own profile row through RLS");

  const access = success(
    await jsonRequest("/rest/v1/rpc/get_my_access", {
      method: "POST",
      bearer: token,
      body: {},
    }),
    kind + " access RPC"
  );
  assert.equal(access.user_id, userId);
  assert.equal(typeof access.platform_admin, "boolean");
  assert(Array.isArray(access.organizations), "Membership array unavailable");
  assert.equal(
    access.platform_admin,
    false,
    "Dedicated staging test account must NOT be a platform admin"
  );

  if (kind === "player") {
    assert(
      !access.organizations.some((m) => ["owner", "director", "scorekeeper"].includes(m.role)),
      "Regular player unexpectedly has organization privileges"
    );
  } else {
    assert(
      access.organizations.some(
        (m) => ["owner", "director"].includes(m.role) && m.status === "active"
      ),
      "Staging director has no active owner/director membership"
    );
  }
  log(kind + " capabilities come from the server, not browser state");
  const managedOrgs = new Set(
    access.organizations
      .filter((m) => ["owner", "director"].includes(m.role) && m.status === "active")
      .map((m) => m.organization_id)
  );
  for (const table of tournamentTables) {
    const rows = success(
      await jsonRequest("/rest/v1/" + table + "?select=organization_id&limit=50", {
        bearer: token,
      }),
      kind + " " + table + " lookup"
    );
    assert(Array.isArray(rows), "Expected table rows");
    assert(
      rows.every((row) => managedOrgs.has(row.organization_id)),
      kind + " saw an operational row outside managed organizations"
    );
  }
  log(kind + " tournament tables do not expose unrelated organization rows");

  // Positive and negative fixture tests avoid mistaking an empty database
  // for a working tenant boundary. Check known IDs, not only paginated lists.
  const ownEvent = process.env.UCL_STAGING_DIRECTOR_EVENT_ID;
  const otherEvent = process.env.UCL_STAGING_OTHER_EVENT_ID;
  if (ownEvent || otherEvent) {
    const isUuid = (id) =>
      typeof id === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    assert(
      isUuid(ownEvent) && isUuid(otherEvent) && ownEvent !== otherEvent,
      "Configure two distinct fixture event UUIDs from different organizations"
    );
    for (const [label, id, shouldSee] of [
      ["director-owned event", ownEvent, kind === "director"],
      ["unrelated event", otherEvent, false],
    ]) {
      const rows = success(
        await jsonRequest("/rest/v1/events?select=id&id=eq." + encodeURIComponent(id), {
          bearer: token,
        }),
        kind + " known fixture lookup"
      );
      assert(
        Array.isArray(rows) && rows.length === (shouldSee ? 1 : 0),
        kind + " unexpected access to " + label
      );
    }
    log(kind + " verified against known event fixtures");
  } else {
    process.stdout.write("SKIP: known-tenant fixture checks (two event IDs not configured)\n");
  }
}
async function checkAnonymous() {
  const publicData = success(
    await jsonRequest("/rest/v1/rpc/public_player_directory", {
      method: "POST",
      body: { p_search: "" },
    }),
    "Anonymous public profile query"
  );
  assert(Array.isArray(publicData), "Profile directory did not return a list");
  assert(
    publicData.every((row) => Object.keys(row).sort().join(",") === "display_name,id,state"),
    "Public player projection returned unexpected fields"
  );
  log("Anonymous directory exposes only player identity, name and state");
  const privateProfiles = await jsonRequest("/rest/v1/profiles?select=id,city&limit=1");
  assert([401, 403].includes(privateProfiles.status), "Anonymous base profile access not denied");
  const hiddenProfileId = process.env.UCL_STAGING_PRIVATE_PROFILE_ID;
  if (hiddenProfileId) {
    assert(/^[0-9a-fA-F-]{36}$/.test(hiddenProfileId), "Invalid private profile fixture ID");
    assert(!publicData.some((row) => row.id === hiddenProfileId), "Private profile listed");
    const hidden = await jsonRequest("/rest/v1/profiles?select=id&id=eq." + hiddenProfileId);
    assert([401, 403].includes(hidden.status), "Anonymous private profile access not denied");
    log("Anonymous request cannot discover private profile fixture through the base table");
  }
  const privateOrgs = await jsonRequest("/rest/v1/organizations?select=id&limit=1");
  assert(
    [401, 403].includes(privateOrgs.status),
    "Anonymous clients may access organizations without authentication"
  );
  log("Anonymous clients cannot read private organizations");
  for (const table of tournamentTables) {
    const result = await jsonRequest("/rest/v1/" + table + "?select=organization_id&limit=1");
    assert([401, 403].includes(result.status), "Anonymous operational read not denied: " + table);
  }
  log("Anonymous access denied to all eight operational tables");
}

await checkAccount(
  "player",
  process.env.UCL_STAGING_PLAYER_EMAIL,
  process.env.UCL_STAGING_PLAYER_PASSWORD
);
const directorEmail = process.env.UCL_STAGING_DIRECTOR_EMAIL;
const directorPassword = process.env.UCL_STAGING_DIRECTOR_PASSWORD;
if (directorEmail || directorPassword) {
  assert(
    directorEmail && directorPassword,
    "Set both UCL_STAGING_DIRECTOR_EMAIL and UCL_STAGING_DIRECTOR_PASSWORD"
  );
  await checkAccount("director", directorEmail, directorPassword);
} else {
  process.stdout.write("SKIP: director role smoke (staging director credentials not configured)\n");
}
await checkAnonymous();
process.stdout.write("PASS: staging Auth/RLS read-only smoke completed\n");
