/**
 * Manual, network-backed 4.4 registration QA. No server key, no email sending,
 * no existing events or players. Requires the separately approved 4.4A schema
 * and five disposable, confirmed fixture accounts tagged by the operator.
 * Never run against a different project; do not log tokens or response bodies.
 * The operator must revoke fixture identities and archive/clean up the fixture.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const BASE = "https://flcqnpbyfgjvptotuhhq.supabase.co";
const MARKER = "ucl-44-registration";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const labels = ["director", "player", "partner", "outsider", "unrelated-director"];
const check = (condition, label) => {
  assert(condition, label);
  console.log("PASS: " + label);
};
const safeEqual = (a, b, label) => check(a === b, label);

assert(
  process.env.UCL_STAGING_REGISTRATION_QA === "approved-disposable-fixture",
  "Explicit staging QA opt-in required"
);
assert(
  process.env.UCL_STAGING_PROJECT_REF === "flcqnpbyfgjvptotuhhq",
  "Only dedicated UCL staging is allowed"
);
const fixture = JSON.parse(readFileSync(process.env.UCL_STAGING_REGISTRATION_FIXTURE, "utf8"));
const key = process.env.UCL_STAGING_PUBLISHABLE_KEY;
let anonRole;
try {
  anonRole = JSON.parse(Buffer.from(key.split(".")[1], "base64url")).role;
} catch {}
assert(anonRole === "anon" || key?.startsWith("sb_publishable_"), "Use only a staging browser key");
assert(
  fixture.users?.length === 5 &&
    labels.every((label, i) => {
      const u = fixture.users[i];
      return (
        u?.label === label &&
        UUID.test(u.id) &&
        u.email === "ucl-44-registration-" + u.id + "@example.invalid" &&
        typeof u.password === "string" &&
        u.password.length >= 16
      );
    }),
  "Five exact disposable account identities required"
);
const scoped = [
  fixture.org,
  fixture.event,
  fixture.singles,
  fixture.doubles,
  fixture.hidden,
  ...fixture.users.map((u) => u.id),
];
assert(
  scoped.every((x) => typeof x === "string" && UUID.test(x)) &&
    new Set(scoped).size === scoped.length,
  "Invalid/distinct fixture IDs required"
);
const { event, singles, doubles, hidden, org } = fixture;
const req = async (token, path, body, method = "POST") => {
  const response = await fetch(BASE + path, {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: {
      apikey: key,
      ...(token ? { Authorization: "Bearer " + token } : {}),
      "Content-Type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, code: data?.code, data };
};
const rpc = (token, name, args = {}) => req(token, "/rest/v1/rpc/" + name, args);
const call = async (token, name, args = {}) => {
  const result = await rpc(token, name, args);
  assert(result.ok, name + " failed: HTTP " + result.status + " " + (result.code || ""));
  return result.data;
};
const fail = async (token, name, args, code, label) => {
  const r = await rpc(token, name, args);
  check(!r.ok && (!code || r.code === code), label);
};
const sessions = new Set(),
  tokens = [];
try {
  for (const u of fixture.users) {
    const login = await req(null, "/auth/v1/token?grant_type=password", {
      email: u.email,
      password: u.password,
    });
    assert(
      login.ok &&
        login.data?.user?.id === u.id &&
        login.data?.user?.app_metadata?.ucl_qa_fixture === MARKER,
      "Fixture Auth sign-in failed"
    );
    const token = login.data.access_token;
    tokens.push(token);
    const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url"));
    const verified = await req(token, "/auth/v1/user", undefined, "GET");
    assert(
      verified.ok &&
        verified.data.id === u.id &&
        verified.data.email === u.email &&
        verified.data.email_confirmed_at &&
        verified.data.app_metadata?.ucl_qa_fixture === MARKER &&
        claims.sub === u.id &&
        claims.role === "authenticated" &&
        UUID.test(claims.session_id),
      "Fixture identity validation failed"
    );
    sessions.add(claims.session_id);
    const access = await call(token, "get_my_access");
    assert(access.user_id === u.id && !access.platform_admin, "Unexpected fixture access");
    const manager = access.organizations?.some(
      (m) =>
        m.organization_id === org && ["owner", "director"].includes(m.role) && m.status === "active"
    );
    assert(Boolean(manager) === (u.label === "director"), "Unexpected fixture organization grants");
    const roles = await call(token, "get_my_director_roles");
    assert(
      Array.isArray(roles) &&
        roles.length > 0 === ["director", "unrelated-director"].includes(u.label),
      "Unexpected fixture director grants"
    );
    console.log("PASS: " + u.label + " signed in and verified server identity and role");
  }
  safeEqual(sessions.size, 5, "Five distinct Auth sessions");
  const [director, player, partner, outsider, otherDirector] = tokens;
  const partnerId = fixture.users[2].id;
  const record = (t, roster = false) =>
    call(director, "competition_record", {
      p_event: event,
      p_tournament: t,
      p_roster: roster,
      p_participant: null,
      p_offset: 0,
      p_search: "",
    });
  const setting = (t, revision, enabled) => ({
    p_event: event,
    p_tournament: t,
    p_revision: revision,
    p_enabled: enabled,
  });
  const discover = (token) =>
    call(token, "player_registration_options", { p_search: "4.4 Disposable QA", p_offset: 0 });
  const option = async (token, t) =>
    (await discover(token)).find((r) => r.event_id === event && r.tournament_id === t);
  const register = (t, token, p = null) => ({
    p_event: event,
    p_tournament: t,
    p_configuration_token: token,
    p_partner: p,
  });
  for (const [t, name, format] of [
    [singles, "4.4 Disposable QA Singles", "singles"],
    [doubles, "4.4 Disposable QA Doubles", "fixed_doubles"],
    [hidden, "4.4 Disposable QA Hidden", "singles"],
  ]) {
    const r = await record(t);
    assert(
      r.event.id === event &&
        r.event.organization_id === org &&
        r.event.name === "4.4 Disposable QA Event" &&
        r.event.status === "scheduled" &&
        r.tournament.id === t &&
        r.tournament.name === name &&
        r.tournament.format === format &&
        r.tournament.status === "draft" &&
        !r.tournament.frozen &&
        r.tournament.player_registration_enabled === false &&
        r.entry_count === 0,
      "Fixture must be pristine, exact and disabled"
    );
  }
  check(
    !(await option(player, hidden)) && !(await option(player, singles)),
    "Disabled tournaments are absent from discovery"
  );
  await fail(null, "player_registration_options", {}, null, "Anonymous discovery denied");
  await fail(
    null,
    "player_register",
    register(singles, "0".repeat(64)),
    null,
    "Anonymous registration denied"
  );
  const initial = await record(singles);
  await fail(
    player,
    "set_player_registration",
    setting(singles, initial.tournament.revision, true),
    "42501",
    "Regular player cannot enable registration"
  );
  await fail(
    otherDirector,
    "set_player_registration",
    setting(singles, initial.tournament.revision, true),
    "42501",
    "Unrelated director cannot enable registration"
  );
  await fail(
    outsider,
    "player_register",
    register(hidden, "0".repeat(64)),
    "42501",
    "Player cannot enter disabled tournament"
  );
  const publicRows = await req(
    player,
    "/rest/v1/events?select=id&id=eq." + event,
    undefined,
    "GET"
  );
  check(
    publicRows.ok && Array.isArray(publicRows.data) && publicRows.data.length === 0,
    "Player cannot read event operational rows"
  );
  // Only after the pristine fixture and all role checks pass may it be mutated.
  try {
    for (const t of [singles, doubles]) {
      const r = await record(t);
      await call(director, "set_player_registration", setting(t, r.tournament.revision, true));
    }
    const first = await option(player, singles),
      team = await option(player, doubles);
    check(
      first?.configuration_token && team?.configuration_token && !(await option(player, hidden)),
      "Player sees only opted-in fixture tournaments"
    );
    const r = await record(singles),
      t = r.tournament;
    await call(director, "competition_write", {
      p_command: "edit_tournament",
      p_event: event,
      p_tournament: singles,
      p_expected_revision: t.revision,
      p_fields: {
        name: t.name,
        format: "singles",
        elimination: t.elimination,
        entry_capacity: t.entry_capacity,
        seeding_method: t.seeding_method,
        round_limit: t.round_limit,
        entry_fee_enabled: true,
        entry_fee_cents: (t.entry_fee_cents || 0) + 500,
      },
    });
    await fail(
      player,
      "player_register",
      register(singles, first.configuration_token),
      "40001",
      "Stale reviewed entry fee is rejected"
    );
    safeEqual((await record(singles, true)).entry_count, 0, "No entry after stale confirmation");
    const fresh = await option(player, singles);
    check(
      fresh.configuration_token !== first.configuration_token &&
        fresh.entry_fee_cents !== first.entry_fee_cents,
      "Fresh discovery returns changed fee and token"
    );
    const firstReceipt = await call(
      player,
      "player_register",
      register(singles, fresh.configuration_token)
    );
    check(
      firstReceipt.changed && firstReceipt.status === "registered",
      "Player registers after explicit reconfirmation"
    );
    const retry = await call(
      player,
      "player_register",
      register(singles, fresh.configuration_token)
    );
    check(
      !retry.changed && retry.entry_id === firstReceipt.entry_id,
      "Unchanged confirmation is idempotent"
    );
    const partnerDirectory = await call(player, "public_player_directory", {
      p_search: "4.4 QA Partner",
    });
    check(
      partnerDirectory.some((p) => p.id === partnerId) &&
        partnerDirectory.every((p) => !("city" in p)),
      "Partner searchable by name/state without city"
    );
    const teamReceipt = await call(
      player,
      "player_register",
      register(doubles, team.configuration_token, partnerId)
    );
    check(
      teamReceipt.changed && teamReceipt.status === "registered",
      "Team registration succeeds with unaffected sibling token"
    );
    const historyFor = async (token) => call(token, "my_player_registrations", { p_offset: 0 });
    const noticesFor = async (token) => call(token, "my_registration_notices", { p_offset: 0 });
    check(
      (await historyFor(player)).some((x) => x.tournament_id === doubles) &&
        (await historyFor(partner)).some((x) => x.tournament_id === doubles),
      "Both partners see own registration"
    );
    check(
      !(await historyFor(outsider)).some((x) => x.event_id === event),
      "Unrelated player cannot see fixture registrations"
    );
    const notices = (await noticesFor(partner)).filter(
      (n) => n.event_id === event && n.tournament_id === doubles
    );
    check(notices.length === 1 && !notices[0].read_at, "Partner has one unread notification");
    await fail(
      outsider,
      "read_registration_notice",
      { p_notice: notices[0].id },
      "42501",
      "Unrelated player cannot mutate partner notice"
    );
    check(
      !(await noticesFor(player)).some((n) => n.event_id === event),
      "Registering player does not see partner notice"
    );
    check(
      Boolean(
        (await call(partner, "read_registration_notice", { p_notice: notices[0].id })).read_at
      ),
      "Partner marks own notice read"
    );
    const roster = await record(doubles, true);
    check(
      roster.entry_count === 1 &&
        roster.team_roster?.length === 1 &&
        roster.team_roster[0].members?.length === 2,
      "Director sees exactly one intact team"
    );
  } finally {
    for (const t of [singles, doubles]) {
      const r = await record(t);
      if (r.tournament.player_registration_enabled)
        await call(director, "set_player_registration", setting(t, r.tournament.revision, false));
    }
  }
  check(
    !(await option(player, singles)) && !(await option(partner, doubles)),
    "Director disable removes discovery without withdrawal"
  );
  check(
    (await call(player, "my_player_registrations", { p_offset: 0 })).some(
      (x) => x.tournament_id === singles
    ),
    "Existing registration remains in history"
  );
  console.log(
    "PASS: hosted registration verification finished; operator must archive fixture and revoke all five identities"
  );
} finally {
  // Revoke the exact runner sessions even if a check failed. Operator cleanup
  // must still disable synthetic accounts and remove any leftover sessions.
  await Promise.allSettled(tokens.map((token) => req(token, "/auth/v1/logout?scope=local", {})));
}
