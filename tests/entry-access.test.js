import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  entryView,
  accountView,
  directorApplicationView,
  publicNotice,
  directorPendingView,
  PUBLIC_ACTIONS,
  PUBLIC_PAGES,
  STATES,
} from "../src/entry-views.js";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
test("landing offers real sign-in, registration, public spectator and a secondary director entry", () => {
  const h = entryView("landing");
  for (const v of [
    'data-action="entrylogin"',
    'data-action="entryregister"',
    'data-action="entryspectate"',
    'data-action="entrydirector"',
    'data-action="entrydemo"',
    "public/ucl-mark.svg",
  ])
    assert.ok(h.includes(v), v);
  assert.match(h, /Continue as Spectator/);
  assert.match(h, /<h1>United Cornhole <em>League<\/em><\/h1>/);
  assert.doesNotMatch(h, /Every board|Every match|One community/i);
});
test("landing includes functional auth entry screens but never a director role selector during signup", () => {
  const register = entryView("register"),
    director = entryView("director"),
    login = entryView("login"),
    forgot = entryView("forgot");
  assert.match(register, /uclAuthForm/);
  assert.match(register, /minlength="12"/);
  assert.doesNotMatch(register, /name="role"|name="director"/);
  assert.match(director, /Apply for a local or state director role/i);
  assert.match(director, /director access/i);
  assert.match(login, /Sign In/);
  assert.match(forgot, /uclResetForm/);
});
test("director request stays pending and lists all supported state codes", () => {
  const h = directorApplicationView();
  assert.match(h, /id="uclDirectorApplyForm"/);
  assert.match(h, /value="local"/);
  assert.match(h, /value="state"/);
  assert.equal(STATES.length, 51);
  assert.equal(new Set(STATES.map((s) => s[0])).size, 51);
  assert.match(h, /pending until an authorized director reviews/i);
  for (const name of ["businessName", "venueAddress", "venueCity", "venuePostal"])
    assert.match(h, new RegExp('name="' + name + '"'));
});
test("UI escapes supplied profile and application content", () => {
  const h = accountView({
    profile: { display_name: "<img src=x onerror=alert(1)>" },
    applications: [
      {
        mine: true,
        requested_role: "local",
        state_code: "NC",
        created_at: "2026-12-16",
        status: "pending",
      },
    ],
  });
  assert.doesNotMatch(h, /<img src=x/);
  assert.match(h, /&lt;img src=x/);
  assert.match(h, /pending/);
});
test("spectators have only read/navigation actions, not submission or profile mutations", () => {
  for (const name of [
    "register",
    "unregister",
    "favorite",
    "director",
    "boardassign",
    "boardtablet",
    "toggleplayerfollow",
    "entrypaid",
    "doorpaid",
    "login",
    "logout",
  ])
    assert.equal(PUBLIC_ACTIONS.has(name), false, name);
  assert.equal(PUBLIC_PAGES.has("director"), false);
  assert.equal(PUBLIC_PAGES.has("practice"), false);
  assert.equal(PUBLIC_PAGES.has("events"), true);
  assert.match(publicNotice(false), /Demonstration Data/);
  assert.doesNotMatch(publicNotice(false), /Spectator Preview/);
});
test("app separates real auth state from local demo, with explicit spectator guards", () => {
  const js = read("src/app.js");
  assert.match(js, /entryMode\s*=\s*"landing"/);
  assert.match(js, /getUclAuth\(/);
  assert.match(js, /refreshRealAccount/);
  assert.match(js, /client\.from\("director_applications"\)\.insert\(input\)/);
  assert.match(js, /client\.rpc\("review_director_application"/);
  assert.match(js, /entryMode\s*===\s*"browse"\s*&&\s*!publicActionAllowed\(action,\s*value\)/);
  assert.match(js, /entryMode\s*===\s*"demo"/);
  const index = read("index.html");
  assert.match(index, /data-action="entrywelcome"/);
  assert.match(index, /src\/entry\.css/);
});
test("public config contains publishable key only and never a secret key", () => {
  const config = read("src/ucl-public-config.js");
  assert.match(config, /UCL_SUPABASE_URL/);
  assert.match(config, /sb_publishable_/);
  assert.doesNotMatch(
    config,
    /^(?:export|const|let)\s+[^\n]*(?:service_role|sb_secret_|DATABASE_PASSWORD|PRIVATE_KEY)/im
  );
});
test("governance migration protects review flow with RLS and approved-only appointments", () => {
  const sql = read(
    "supabase/migrations/20261216202816_director_governance_applications_and_approvals.sql"
  );
  for (const table of [
    "public.director_applications",
    "app_private.director_appointments",
    "app_private.director_review_audit",
  ])
    assert.match(
      sql,
      new RegExp("alter table " + table.replace(".", "\\.") + " enable row level security")
    );
  assert.match(sql, /create unique index director_appointments_one_active_state_idx/i);
  assert.match(
    sql,
    /if req\.applicant_user_id=actor then raise exception 'Cannot approve own application'/i
  );
  assert.match(sql, /p_role='local'/);
  assert.match(sql, /p_role='state'/);
  assert.match(sql, /public\.review_director_application\(/);
  assert.match(sql, /security invoker/);
  assert.doesNotMatch(sql, /grant update on public\.director_applications to authenticated/i);
});

test("player registration excludes director application messaging; director registration uses names without granting a role", () => {
  const player = entryView("register"),
    director = entryView("register", "", true),
    signin = entryView("login");
  assert.match(player, /name="firstName"/);
  assert.match(player, /name="lastName"/);
  assert.match(player, /name="confirmPassword"/);
  assert.doesNotMatch(player, /name="displayName"/);
  assert.doesNotMatch(player, /apply for director|director privileges|Supabase/i);
  assert.match(director, /name="firstName"/);
  assert.match(director, /name="lastName"/);
  assert.doesNotMatch(director, /name="displayName"|name="role"/);
  assert.match(director, /name="confirmPassword"/);
  assert.match(director, /After Creating Your Account/);
  assert.doesNotMatch(signin, /public event previews|Supabase/i);
});
test("password control exposes an accessible visibility toggle and consistent help text", () => {
  const player = entryView("register");
  assert.match(player, /data-password-toggle="ucl-password"/);
  assert.match(player, /aria-label="Show password"/);
  assert.match(player, /aria-describedby="ucl-password-help"/);
  assert.match(player, /12–256 characters/);
  assert.match(player, /minlength="12" maxlength="256"/);
});
test("browse uses anonymous navigation rather than demo identity", () => {
  const js = read("src/app.js");
  assert.match(js, /browserAudience\s*=\s*"spectator";\s*accountId\s*=\s*null/);
  assert.match(js, /isPublicView\(\)\s*\?\s*\[\]\s*:\s*accounts/);
  assert.match(js, /page\s*=\s*"spectatorhome"/);
  assert.equal(PUBLIC_PAGES.has("spectatorhome"), true);
  assert.equal(PUBLIC_PAGES.has("equipmentbags"), true);
  assert.equal(PUBLIC_PAGES.has("equipmentboards"), true);
  assert.equal(PUBLIC_ACTIONS.has("eventgroupscores"), true);
  assert.match(read("index.html"), /class="avatar" hidden><\/span>/);
});

test("registration requires city and state; director account explicitly requests a governed role", () => {
  const player = entryView("register"),
    director = entryView("register", "", true);
  for (const view of [player, director]) {
    assert.match(view, /name="city" required/);
    assert.match(view, /name="state" required/);
  }
  assert.match(director, /name="requestedRole" required/);
  assert.match(director, /name="directorStatement"/);
  assert.doesNotMatch(player, /requestedRole|directorStatement/);
});
test("pending director sees reference and only refresh or signout actions", () => {
  const h = directorPendingView({
    applications: [
      {
        mine: true,
        id: "abc-reference",
        requested_role: "local",
        state_code: "NC",
        status: "pending",
      },
    ],
  });
  assert.match(h, /Director Approval Pending/);
  assert.match(h, /abc-reference/);
  assert.match(h, /entryrefresh/);
  assert.match(h, /entrysignout/);
  assert.doesNotMatch(h, /page:events|entrybackbrowse|entryapply|entrywelcome/);
});
