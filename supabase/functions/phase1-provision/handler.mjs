/** Staging-only, fixed-size QA provisioning. No arbitrary identities or role grants. */
export const STAGING_URL = "https://flcqnpbyfgjvptotuhhq.supabase.co";
const ORIGIN = "https://the-caves.github.io";
const MARKER = "phase1-v1";

function slot(key, name, state, role = null) {
  return {
    key,
    name,
    state,
    city: state === "SC" ? "Columbia" : "Raleigh",
    role,
    email: "ucl-qa-phase1-" + key + "@example.invalid",
  };
}
export const QA_ROSTER = [
  slot("national", "QA National Director", "NC"),
  slot("state-nc", "QA NC State Director", "NC", "state"),
  slot("state-sc", "QA SC State Director", "SC", "state"),
  slot("local-nc-1", "QA NC Local One", "NC", "local"),
  slot("local-nc-2", "QA NC Local Two", "NC", "local"),
  slot("local-sc-1", "QA SC Local One", "SC", "local"),
  slot("local-sc-2", "QA SC Local Two", "SC", "local"),
  slot("pending-nc", "QA NC Pending", "NC", "local"),
  slot("pending-sc", "QA SC Pending", "SC", "local"),
  ...Array.from({ length: 32 }, (_, i) => {
    const n = String(i + 1).padStart(2, "0");
    return slot("player-" + n, "QA Player " + n, i < 16 ? "NC" : "SC");
  }),
];
export const BATCH_SIZE = 8;

function metadata(person) {
  const [first, ...last] = person.name.split(" ");
  return {
    first_name: first,
    last_name: last.join(" "),
    display_name: person.name,
    city: person.city,
    state: person.state,
    registration_kind: person.role ? "director" : "player",
    ...(person.role
      ? {
          requested_director_role: person.role,
          director_statement:
            "Synthetic staging QA application for approval and jurisdiction testing.",
        }
      : {}),
  };
}

// Only the verified administrator's JWT can reach the server-held Auth admin key.
// Each invocation attempts one bounded, deterministic batch; existing identities are never changed.
export function createProvisionHandler({
  url,
  anonKey,
  adminKey,
  fetcher = fetch,
  random = () => crypto.randomUUID(),
}) {
  const headers = {
    "Access-Control-Allow-Origin": ORIGIN,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    "Content-Type": "application/json",
    Vary: "Origin",
  };
  const response = (status, value) => new Response(JSON.stringify(value), { status, headers });
  const api = (path, key, authorization, body) =>
    fetcher(STAGING_URL + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { apikey: key, Authorization: authorization, "Content-Type": "application/json" },
      redirect: "error",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(12000),
    });
  return async function handle(request) {
    if (request.headers.get("Origin") !== ORIGIN)
      return response(403, { error: "Origin not allowed" });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return response(405, { error: "POST required" });
    if (url?.replace(/\/$/, "") !== STAGING_URL || !anonKey || !adminKey)
      return response(503, { error: "Staging provisioning unavailable" });
    const authorization = request.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return response(401, { error: "Sign in required" });
    try {
      const verified = await api("/auth/v1/user", anonKey, authorization);
      if (!verified.ok) return response(401, { error: "Sign in required" });
      const user = await verified.json();
      if (!user.id || !user.email_confirmed_at || user.is_anonymous)
        return response(403, { error: "Confirmed platform administrator required" });
      const access = await api("/rest/v1/rpc/get_my_access", anonKey, authorization, {});
      if (!access.ok) return response(403, { error: "Platform administrator required" });
      const permissions = await access.json();
      if (permissions.user_id !== user.id || permissions.platform_admin !== true)
        return response(403, { error: "Platform administrator required" });

      // No emails, passwords, roles, IDs or other account fields are accepted from callers.
      let input;
      try {
        input = await request.json();
      } catch {
        return response(400, { error: "Invalid request" });
      }
      if (
        !input ||
        Object.keys(input).length !== 1 ||
        !Number.isInteger(input.batch) ||
        input.batch < 0 ||
        input.batch >= Math.ceil(QA_ROSTER.length / BATCH_SIZE)
      )
        return response(400, { error: "Invalid QA batch" });

      const results = [];
      for (const person of QA_ROSTER.slice(
        input.batch * BATCH_SIZE,
        (input.batch + 1) * BATCH_SIZE
      )) {
        // Auth uses bcrypt: 72 ASCII bytes maximum. Two stripped UUIDs retain 244 random bits.
        const password = random().replaceAll("-", "") + "!aA2" + random().replaceAll("-", "");
        try {
          const created = await api("/auth/v1/admin/users", adminKey, "Bearer " + adminKey, {
            email: person.email,
            password,
            email_confirm: true,
            user_metadata: metadata(person),
            app_metadata: { ucl_qa_fixture: MARKER, ucl_qa_slot: person.key },
          });
          if (!created.ok) {
            // Do not upsert, reset, or adopt existing accounts, even if the address matches.
            const error = await created.json().catch(() => ({}));
            const code = error.error_code || error.code;
            const reason =
              code === "email_exists" || code === "user_already_exists"
                ? "existing_account"
                : code === "validation_failed" ||
                    code === "weak_password" ||
                    code === "email_address_invalid"
                  ? "validation_rejected"
                  : created.status === 429
                    ? "rate_limited"
                    : "auth_rejected";
            results.push({ slot: person.key, status: "not_created", reason });
            continue;
          }
          const account = await created.json();
          if (!account.id || account.email !== person.email) {
            results.push({
              slot: person.key,
              status: "not_created",
              reason: "unverified_response",
            });
            continue;
          }
          results.push({
            slot: person.key,
            status: "created",
            id: account.id,
            email: person.email,
            password,
          });
        } catch {
          results.push({ slot: person.key, status: "not_created", reason: "request_failed" });
        }
      }
      return response(200, { results });
    } catch {
      // Never expose or log errors containing request headers, passwords or tokens.
      return response(503, {
        error: "Provisioning unavailable. Check staging records before retrying.",
      });
    }
  };
}
