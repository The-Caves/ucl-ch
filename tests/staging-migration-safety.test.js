import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("staging migration names match applied Supabase versions, legacy draft is archived", () => {
  const hard = read("supabase/migrations/20261216183704_account_foundation_hardened.sql");
  const auto = read(
    "supabase/migrations/20261216183449_restrict_auto_rls_event_trigger_execution.sql"
  );
  const legacy = read("docs/archive/202611170001_account_foundation_legacy_draft.sql");
  assert.match(hard, /create table if not exists public\.profiles/);
  assert.match(auto, /revoke execute on function public\.rls_auto_enable\(\)/i);
  assert.match(legacy, /UCL production authentication/);
  assert.doesNotMatch(
    hard,
    /create or replace function public\.(?:is_platform_admin|is_org_member|is_org_manager|handle_new_auth_user)/
  );
});
test("account migration defaults to private profiles and RLS on all five tables", () => {
  const sql = read("supabase/migrations/20261216183704_account_foundation_hardened.sql");
  assert.match(sql, /discoverable boolean not null default false/i);
  for (const t of [
    "public.profiles",
    "public.organizations",
    "public.organization_memberships",
    "app_private.platform_admins",
    "app_private.authorization_audit",
  ])
    assert.ok(sql.includes("alter table " + t + " enable row level security"), t);
  assert.match(
    sql,
    /grant update \(display_name, username, city, state, avatar_url, discoverable\)/
  );
  assert.match(sql, /with check \(id = \(select auth.uid\(\)\)\)/);
});
test("privileged authorization functions are out of the exposed public schema", () => {
  const sql = read("supabase/migrations/20261216183704_account_foundation_hardened.sql");
  for (const fn of [
    "is_platform_admin",
    "is_org_member",
    "is_org_manager",
    "handle_new_auth_user",
    "touch_profile_updated_at",
    "create_organization_owner_membership",
  ])
    assert.ok(sql.includes("create or replace function app_private." + fn + "("), fn);
  assert.match(sql, /create or replace function public\.get_my_access\(\)/);
  assert.match(sql, /returns jsonb language sql stable security invoker/);
  assert.match(
    sql,
    /revoke all on function public\.get_my_access\(\) from public, anon, authenticated;/
  );
  assert.match(sql, /grant execute on function public\.get_my_access\(\) to authenticated;/);
});

test("structured names and director contact fields preserve existing UUIDs and privacy", () => {
  const sql = read(
    "supabase/migrations/20261216214626_structured_registration_and_director_details.sql"
  );
  assert.match(sql, /add column first_name text/);
  assert.match(sql, /add column last_name text/);
  assert.match(sql, /new\.id, case when char_length\(candidate\)/);
  assert.match(sql, /alter table public\.director_applications/);
  assert.match(sql, /add column venue_address text/);
  assert.doesNotMatch(
    sql,
    /grant select.*to anon|grant update.*director_applications|insert into app_private\.director_appointments/i
  );
});
test("confirmed director signup is private, requires location, and queues without assigning roles", () => {
  const sql = read("supabase/migrations/20261216222512_confirmed_director_signup_workflow.sql");
  assert.match(sql, /alter table app_private.director_signup_requests enable row level security/);
  assert.match(
    sql,
    /revoke all on app_private.director_signup_requests from public, anon, authenticated/
  );
  assert.match(sql, /after update of email_confirmed_at on auth.users/);
  assert.match(sql, /insert into public.director_applications/);
  assert.doesNotMatch(
    sql,
    /insert into app_private.director_appointments|grant update.*account_kind/
  );
});
