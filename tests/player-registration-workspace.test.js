import test from "node:test";
import assert from "node:assert/strict";
import {
  createRegistrationWorkspace,
  renderRegistrationWorkspace,
} from "../src/player-registration-workspace.js";
import { playerRegistrationControl } from "../src/competition-management.js";

const actor = "10000000-0000-4000-8000-000000000001",
  partner = "10000000-0000-4000-8000-000000000002",
  eventId = "10000000-0000-4000-8000-000000000003",
  tournamentId = "10000000-0000-4000-8000-000000000004",
  entryId = "10000000-0000-4000-8000-000000000005",
  noticeId = "10000000-0000-4000-8000-000000000006";
const token = "a".repeat(64),
  newToken = "b".repeat(64);
const option = {
  event_id: eventId,
  tournament_id: tournamentId,
  event_name: "QA Event",
  tournament_name: "QA Tournament",
  state: "NC",
  event_city: "Raleigh",
  format: "fixed_doubles",
  elimination: "double",
  entry_capacity: 4,
  registered_count: 1,
  entry_fee_enabled: true,
  entry_fee_cents: 1500,
  door_fee_cents: 500,
  configuration_token: token,
  starts_at: "2030-01-01T18:00:00Z",
  time_zone: "UTC",
};
const settle = () => new Promise((resolve) => setImmediate(resolve));
function harness(handler) {
  const calls = [];
  const client = {
    rpc: async (name, args) => {
      calls.push([name, args]);
      return handler(name, args);
    },
  };
  const workspace = createRegistrationWorkspace({
    getClient: async () => client,
    onChange: () => {},
  });
  return { workspace, calls, client };
}
test("reviewed token remains immutable after a stale rejection; refresh never registers automatically", async () => {
  let current = { ...option },
    reject = true;
  const { workspace: w, calls } = harness((name, args) => {
    if (name === "player_registration_options") return { data: [current] };
    if (name === "public_player_directory")
      return {
        data: [
          { id: actor, display_name: "Self" },
          { id: partner, display_name: "Partner", state: "NC", city: "Private City" },
        ],
      };
    if (name === "player_register") {
      if (reject) {
        current = { ...option, entry_fee_cents: 2500, configuration_token: newToken };
        reject = false;
        return { error: { code: "40001", message: "Registration details changed" } };
      }
      return { data: { changed: true, status: "registered", entry_id: entryId } };
    }
    return { data: [] };
  });
  w.sync(actor);
  await settle();
  w.act("review", tournamentId);
  await w.searchPartners("Partner");
  assert.deepEqual(w.state().partners, [{ id: partner, display_name: "Partner", state: "NC" }]);
  w.act("partner", partner);
  await w.act("confirm");
  assert.equal(w.state().review.configuration_token, token);
  assert.equal(w.state().blocked, true);
  assert.match(renderRegistrationWorkspace(w.state()), /Refresh Tournament Details/);
  assert.doesNotMatch(renderRegistrationWorkspace(w.state()), /Private City/);
  await w.act("confirm");
  assert.equal(calls.filter(([n]) => n === "player_register").length, 1);
  await w.act("refresh");
  assert.equal(w.state().review, null);
  assert.equal(calls.filter(([n]) => n === "player_register").length, 1);
  w.act("review", tournamentId);
  assert.equal(w.state().review.configuration_token, newToken);
  assert.equal(w.state().partner, null);
  await w.searchPartners("Partner");
  w.act("partner", partner);
  await w.act("confirm");
  assert.equal(w.state().tab, "mine");
  assert.match(w.state().message, /confirmed/);
  assert.deepEqual(
    calls.filter(([n]) => n === "player_register").map(([, a]) => a.p_configuration_token),
    [token, newToken]
  );
});
test("out-of-order and previous-account requests cannot expose stale private records", async () => {
  let resolve;
  const { workspace: w } = harness((name) =>
    name === "player_registration_options"
      ? new Promise((r) => {
          resolve = r;
        })
      : { data: [] }
  );
  w.sync(actor);
  await settle();
  const oldResolve = resolve;
  w.sync(partner);
  await settle();
  resolve({ data: [{ ...option, tournament_name: "New account result" }] });
  await settle();
  oldResolve({ data: [{ ...option, tournament_name: "Old account private result" }] });
  await settle();
  assert.equal(w.state().items[0].tournament_name, "New account result");
  w.sync(null);
  assert.equal(w.state().items.length, 0);
});
test("partner notice is not marked read until server receipt; failed read remains unread", async () => {
  let fail = true;
  const { workspace: w } = harness((name) => {
    if (name === "my_registration_notices")
      return {
        data: [
          {
            id: noticeId,
            actor_name: "Partner",
            tournament_name: "QA",
            event_name: "Event",
            read_at: null,
          },
        ],
      };
    if (name === "read_registration_notice")
      return fail
        ? { error: { code: "42501" } }
        : { data: { id: noticeId, read_at: "2030-01-01T00:00:00Z" } };
    return { data: [] };
  });
  w.sync(actor);
  await settle();
  await w.act("tab", "notices");
  await w.act("read", noticeId);
  assert.equal(w.state().items[0].read_at, null);
  fail = false;
  await w.act("read", noticeId);
  assert.equal(w.state().items[0].read_at, "2030-01-01T00:00:00Z");
});
test("a full tournament, uncertain registration outcome, and rejected official eligibility never show fake success", async () => {
  let r = { ...option, format: "singles", registered_count: 4 },
    error = { code: "22023", message: "Player does not meet the official rating requirements" };
  const { workspace: w, calls } = harness((name) =>
    name === "player_registration_options"
      ? { data: [r] }
      : name === "player_register"
        ? { error }
        : { data: [] }
  );
  w.sync(actor);
  await settle();
  w.act("review", tournamentId);
  await w.act("confirm");
  assert.equal(calls.filter(([n]) => n === "player_register").length, 0);
  r = { ...r, registered_count: 1 };
  await w.act("refresh");
  w.act("review", tournamentId);
  await w.act("confirm");
  assert.match(w.state().error, /official rating requirements/);
  assert.equal(w.state().tab, "find");
  error = new Error("Network lost");
  await w.act("confirm");
  assert.equal(w.state().uncertain, true);
  assert.equal(w.state().blocked, true);
  assert.match(renderRegistrationWorkspace(w.state()), /Check My Tournaments/);
});
test("director controls reflect server opt-in, window, lock and capacity rather than public roster", () => {
  const event = { id: eventId, status: "scheduled", time_zone: "UTC" };
  const t = {
    id: tournamentId,
    format: "fixed_doubles",
    status: "draft",
    revision: 3,
    player_registration_enabled: false,
    entry_capacity: 4,
  };
  let html = playerRegistrationControl(event, t, { entry_count: 1 });
  assert.match(html, /Enable Player Registration/);
  assert.match(html, /data-revision="3"/);
  assert.match(html, /1 \/ 4 Teams/);
  html = playerRegistrationControl({ ...event, status: "draft" }, t, { entry_count: 0 });
  assert.doesNotMatch(html, />Enable Player Registration</);
  html = playerRegistrationControl(
    event,
    { ...t, player_registration_enabled: true, frozen: true },
    { entry_count: 1 }
  );
  assert.match(html, /Tournament Locked/);
  assert.match(html, /Disable Player Registration/);
});
test("registration cards and partner data escape untrusted labels", () => {
  const html = renderRegistrationWorkspace({
    tab: "find",
    items: [{ ...option, tournament_name: "<img src=x onerror=alert(1)>" }],
    offset: 0,
    loading: false,
  });
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /<img src=x/);
});

test("back from known stale terms refreshes discovery instead of reopening the obsolete card", async () => {
  let current = { ...option, format: "singles" };
  const { workspace: w, calls } = harness((name) => {
    if (name === "player_registration_options") return { data: [current] };
    if (name === "player_register") {
      current = { ...current, configuration_token: newToken };
      return { error: { code: "40001" } };
    }
    return { data: [] };
  });
  w.sync(actor);
  await settle();
  w.act("review", tournamentId);
  await w.act("confirm");
  assert.equal(w.state().blocked, true);
  await w.act("back");
  assert.equal(w.state().review, null);
  assert.equal(w.state().items[0].configuration_token, newToken);
  assert.equal(calls.filter(([n]) => n === "player_register").length, 1);
});

test("switching accounts during confirmation invalidates the review, selected partner and receipt", async () => {
  let resolve;
  const { workspace: w, calls } = harness((name) => {
    if (name === "player_registration_options") return { data: [option] };
    if (name === "public_player_directory")
      return { data: [{ id: partner, display_name: "Partner" }] };
    if (name === "player_register")
      return new Promise((r) => {
        resolve = r;
      });
    return { data: [] };
  });
  w.sync(actor);
  await settle();
  w.act("review", tournamentId);
  await w.searchPartners("Partner");
  w.act("partner", partner);
  const pending = w.act("confirm");
  await settle();
  assert.equal(w.state().busy, true);
  w.sync(partner);
  assert.equal(w.state().review, null);
  assert.equal(w.state().partner, null);
  assert.equal(w.state().busy, false);
  await settle();
  resolve({ data: { changed: true, status: "registered", entry_id: entryId } });
  await pending;
  assert.equal(w.state().tab, "find");
  assert.equal(w.state().message, "");
  await w.act("confirm");
  assert.equal(calls.filter(([n]) => n === "player_register").length, 1);
});

test("delayed private history and notices are discarded even after returning to the original account", async () => {
  for (const [tab, rpcName] of [
    ["mine", "my_player_registrations"],
    ["notices", "my_registration_notices"],
  ]) {
    let resolve;
    const { workspace: w } = harness((name) =>
      name === rpcName
        ? new Promise((r) => {
            resolve = r;
          })
        : { data: [option] }
    );
    w.sync(actor);
    await settle();
    const pending = w.act("tab", tab);
    await settle();
    w.sync(partner);
    w.sync(actor);
    await settle();
    resolve({
      data: [{ tournament_name: "Old private record", actor_name: "Old private notice" }],
    });
    await pending;
    assert.equal(w.state().tab, "find");
    assert.doesNotMatch(renderRegistrationWorkspace(w.state()), /Old private/);
  }
});
