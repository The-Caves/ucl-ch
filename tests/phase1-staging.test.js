import test from "node:test";
import assert from "node:assert/strict";
import { accountView, entryView, stagingDirectoryView } from "../src/entry-views.js";
import { UCL_AUTH_REDIRECT_URL } from "../src/ucl-public-config.js";
import { createProductionAccountService } from "../src/production-account-service.js";

test("confirmation has a dedicated screen, next step and resend, not a sign-in form", () => {
  const view = entryView("confirmemail");
  assert.match(view, /Confirm Your Email/);
  assert.match(view, /entryresend/);
  assert.match(view, /Continue to Sign In/);
  assert.doesNotMatch(view, /id="uclAuthForm"/);
  assert.match(entryView("confirmemail", "", true), /director application will be submitted/);
  assert.equal(UCL_AUTH_REDIRECT_URL, "https://the-caves.github.io/ucl-ch/");
});

test("resending uses canonical confirmation URL and never sends a password", async () => {
  let request;
  const service = createProductionAccountService(
    {
      auth: {
        signUp() {},
        getUser() {},
        async resend(body) {
          request = body;
          return { data: {} };
        },
      },
      from() {},
      rpc() {},
    },
    { emailConfirmRedirectTo: UCL_AUTH_REDIRECT_URL }
  );
  await service.resendConfirmation("QA@example.invalid");
  assert.deepEqual(request, {
    type: "signup",
    email: "qa@example.invalid",
    options: { emailRedirectTo: UCL_AUTH_REDIRECT_URL },
  });
});

test("admin receives only supplied records and actual application references", () => {
  const profile = { display_name: "Test Admin" };
  const normal = accountView({ profile });
  assert.doesNotMatch(normal, /<h1>Operations Center/);
  const options = {
    profile,
    isAdmin: true,
    adminOverview: {
      counts: { accounts: 1, confirmed: 1, pending: 1 },
      profiles: [{ display_name: "<script>", confirmed: true }],
      escalations: [{ id: "qa-123", requested_role: "local", state_code: "NC" }],
    },
    applications: [{ id: "qa-123", status: "pending", requested_role: "local", state_code: "NC" }],
  };
  const admin = accountView(options);
  assert.match(admin, /<h1>Operations Center/);
  assert.match(admin, /Platform Administrator/);
  assert.match(admin, /Account Support/);
  assert.match(admin, /Competition Operations/);
  assert.doesNotMatch(
    admin,
    /My Statistics|Apply to Direct|Show My Public Profile|QA Preview Favorites/
  );
  assert.doesNotMatch(admin, /NaN/);
  assert.doesNotMatch(admin, /entryreview:qa-123|id="admin-accounts"/);
  const access = accountView({ ...options, adminPage: "access" });
  assert.match(access, /entryreview:qa-123/);
  const work = accountView({ ...options, adminPage: "work" });
  assert.match(work, /No eligible state director/);
  assert.match(work, /entryreview:qa-123/);
  const accounts = accountView({ ...options, adminPage: "accounts" });
  assert.match(accounts, /&lt;script&gt;/);
  assert.doesNotMatch(accounts, /<script>/);
  assert.doesNotMatch(accounts, /entryreview:qa-123/);
  assert.match(accountView({ profile, isAdmin: true }), /Unable to load the admin overview/);
});

test("default staging directory never substitutes sample competition", () => {
  const players = stagingDirectoryView();
  assert.match(players, /No discoverable players found/);
  assert.doesNotMatch(players, /Jordan Matthews/);
  assert.match(stagingDirectoryView({ tab: "events" }), /No published events yet/);
  assert.match(
    stagingDirectoryView({
      players: [{ display_name: "QA Player", city: "Raleigh", state: "NC" }],
    }),
    /QA Player/
  );
  assert.match(entryView(), /entrypreview/);
});

test("director workspace separates player tools and role-scoped operations", () => {
  const options = {
    profile: { display_name: "QA Director" },
    roles: [{ role: "national" }],
    operations: {
      counts: { pending: 1, directors: 1 },
      directors: [],
      events: [],
      applications: [
        {
          id: "application",
          applicant_name: "QA Candidate",
          requested_role: "state",
          state_code: "SC",
          status: "pending",
          created_at: "2026-12-17",
        },
      ],
    },
  };
  const manager = accountView(options);
  assert.match(manager, /Director Dashboard/);
  assert.match(manager, /entryswitch:player/);
  assert.doesNotMatch(manager, /QA Preview Favorites|My Statistics|Apply for Another Role/);
  assert.match(manager, /Welcome, QA Director/);
  const local = accountView({
    ...options,
    roles: [{ role: "local", state_code: "SC" }],
    directorPage: "approvals",
  });
  assert.doesNotMatch(
    local,
    /entrydirectorpage:approvals|entryreview:application|Your Approval Queue/
  );
  const queue = accountView({ ...options, directorPage: "approvals" });
  assert.match(queue, /QA Candidate/);
  assert.match(queue, /entryreview:application"/);
  assert.doesNotMatch(queue, /entryreview:application:approved/);
  const player = accountView({ ...options, playerMode: true });
  assert.match(player, /entryswitch:director/);
  assert.match(player, /My Statistics/);
  assert.doesNotMatch(player, /entryreview:application|Director Dashboard/);
  assert.doesNotMatch(accountView({ ...options, isAdmin: true }), /entryswitch:player/);
});

test("player workspace has distinct views, personal identity, and no simulated ratings", () => {
  const data = {
    profile: { display_name: "QA Director", city: "Raleigh", state: "NC" },
    roles: [{ role: "national" }],
    playerMode: true,
    playerCompetition: [
      {
        tournament_name: "Real QA Event",
        event_name: "NC QA",
        registration_status: "registered",
        starts_at: "2026-12-17",
      },
    ],
  };
  for (const page of ["home", "events", "players", "stats", "favorites", "profile"]) {
    const html = accountView({
      ...data,
      playerPage: page,
      registrationWorkspace: {
        tab: "mine",
        items: data.playerCompetition,
        offset: 0,
        loading: false,
      },
      playerDirectory: {
        players: [{ display_name: "Real QA Player", city: "Raleigh", state: "NC" }],
      },
    });
    assert.match(html, /member-workspace/);
    assert.match(html, /entryswitch:director/);
    assert.doesNotMatch(
      html,
      /Spectator Home|admin-command-header|Jordan Matthews|Director Applications/
    );
    if (page === "home" || page === "events") assert.match(html, /Real QA Event/);
    if (page === "players") assert.match(html, /Real QA Player/);
    if (page === "stats") assert.match(html, /My Statistics/);
  }
});

test("public player directory links only discoverable rows with valid public identifiers", () => {
  const html = stagingDirectoryView({
    players: [
      {
        id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
        display_name: "Public Name",
        state: "NC",
        city: "Hidden City",
      },
      { id: "bad", display_name: "Bad ID", state: "SC" },
    ],
  });
  assert.match(html, /#spectate\/player\/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee/);
  assert.doesNotMatch(html, /Hidden City|#spectate\/player\/bad/);
});
