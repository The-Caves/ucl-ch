import test from "node:test";
import assert from "node:assert/strict";
import {
  leagueEventScope,
  loadLeagueEventDrafts,
  createLeagueEventDraft,
} from "../src/league-event-service.js";
import { leagueEventDraftView, accountView } from "../src/entry-views.js";
const org = "f0c20000-0000-4000-8000-000000000101";
const other = "f0c20000-0000-4000-8000-000000000102";
const event = "f0c20000-0000-4000-8000-000000000200";
const local = [{ role: "local", state_code: "NC" }];
const access = {
  organizations: [
    { organization_id: org, status: "active", role: "director" },
    { organization_id: other, status: "active", role: "scorekeeper" },
  ],
};
test("scope requires active manager membership and active league role", () => {
  assert.deepEqual(leagueEventScope(access, local), { organizationIds: [org], stateCodes: ["NC"] });
  assert.equal(leagueEventScope(access, [{ role: "national" }]).stateCodes.length, 51);
  assert.deepEqual(leagueEventScope(access, []).stateCodes, []);
  assert.deepEqual(
    leagueEventScope(
      { organizations: [{ organization_id: org, status: "suspended", role: "owner" }] },
      local
    ).organizationIds,
    []
  );
});
test("workspace avoids loading operational data without both capabilities", async () => {
  const client = {
    from() {
      throw Error("Should not query");
    },
  };
  assert.deepEqual(await loadLeagueEventDrafts(client, access, []), {
    organizations: [],
    stateCodes: [],
    drafts: [],
  });
  assert.deepEqual(await loadLeagueEventDrafts(client, { organizations: [] }, local), {
    organizations: [],
    stateCodes: ["NC"],
    drafts: [],
  });
});
test("workspace selects real draft rows by authorized organization and state", async () => {
  const calls = [];
  const client = {
    from(table) {
      const chain = {
        then(resolve) {
          return Promise.resolve({
            data:
              table === "organizations"
                ? [{ id: org, name: "NC club" }]
                : [{ id: event, name: "League event draft" }],
          }).then(resolve);
        },
      };
      for (const method of ["select", "in", "eq", "order", "limit"])
        chain[method] = (...args) => {
          calls.push([table, method, ...args]);
          return chain;
        };
      return chain;
    },
  };
  const workspace = await loadLeagueEventDrafts(client, access, local);
  assert.deepEqual(workspace.organizations, [{ id: org, name: "NC club" }]);
  assert.equal(workspace.drafts[0].id, event);
  assert.deepEqual(
    calls.filter((x) => x[0] === "events" && x[1] === "in"),
    [
      ["events", "in", "organization_id", [org]],
      ["events", "in", "state", ["NC"]],
    ]
  );
  assert.ok(
    calls.some((x) => JSON.stringify(x) === JSON.stringify(["events", "eq", "status", "draft"]))
  );
});
const input = {
  organizationId: org,
  name: "  Friendly event ",
  venue: "Venue",
  city: "Raleigh",
  stateCode: "NC",
  startsAt: "2027-01-15T23:00:00Z",
};
test("create calls the authorized command with allowlisted metadata, never raw insert or publication flags", async () => {
  let called;
  const client = {
    rpc(name, payload) {
      called = { name, payload };
      return { data: event };
    },
    from() {
      throw Error("Do not write tables");
    },
  };
  assert.equal(
    await createLeagueEventDraft(client, { ...input, status: "live", event_tier: "national" }),
    event
  );
  assert.deepEqual(called, {
    name: "create_league_event_draft",
    payload: {
      p_organization_id: org,
      p_name: "Friendly event",
      p_venue: "Venue",
      p_city: "Raleigh",
      p_state_code: "NC",
      p_starts_at: input.startsAt,
    },
  });
});
test("invalid input fails before the network and permission errors are propagated", async () => {
  const blocked = {
    rpc() {
      throw Error("Unexpected RPC");
    },
  };
  await assert.rejects(
    createLeagueEventDraft(blocked, { ...input, stateCode: "XX" }),
    /Choose an organization and state/
  );
  await assert.rejects(
    createLeagueEventDraft(blocked, { ...input, startsAt: "bad" }),
    /valid start time/
  );
  await assert.rejects(
    createLeagueEventDraft(
      {
        rpc() {
          return { error: Error("Not authorized") };
        },
      },
      input
    ),
    /Not authorized/
  );
});
test("player accounts do not render event write controls; approved but unprovisioned users receive clear status", () => {
  assert.doesNotMatch(accountView(), /uclEventDraftForm/);
  const h = leagueEventDraftView({ organizations: [], stateCodes: ["NC"], drafts: [] });
  assert.doesNotMatch(h, /uclEventDraftForm/);
  assert.match(h, /membership and a valid league appointment/);
});
test("authorized workspace limits state options, escapes draft content, and labels nonpublic drafts", () => {
  const h = accountView({
    roles: local,
    directorPage: "competition",
    operations: {
      counts: {},
      events: [
        {
          name: "<script>alert(1)</script>",
          state: "NC",
          city: "Raleigh",
          starts_at: input.startsAt,
          status: "draft",
          managed: true,
        },
      ],
      directors: [],
      applications: [],
    },
    draftWorkspace: {
      organizations: [{ id: org, name: "<img src=x>" }],
      stateCodes: ["NC"],
      drafts: [
        {
          name: "<script>alert(1)</script>",
          state: "NC",
          city: "Raleigh",
          starts_at: input.startsAt,
        },
      ],
    },
  });
  assert.match(h, /uclEventDraftForm/);
  assert.match(h, /value="NC"/);
  assert.doesNotMatch(h, /value="SC"/);
  assert.doesNotMatch(h, /<script>alert/);
  assert.match(h, /&lt;script&gt;/);
  assert.match(h, /not published/);
});
