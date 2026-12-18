import test from "node:test";
import assert from "node:assert/strict";
import {
  loadPlayerRegistrationOptions,
  loadMyPlayerRegistrations,
  loadMyRegistrationNotices,
  markRegistrationNoticeRead,
  registerAsPlayer,
  setPlayerRegistration,
} from "../src/player-registration-service.js";

const eventId = "00000000-0000-4000-8000-000000000001";
const tournamentId = "00000000-0000-4000-8000-000000000002";
const partnerId = "00000000-0000-4000-8000-000000000003";
const noticeId = "00000000-0000-4000-8000-000000000004";
const entryId = "00000000-0000-4000-8000-000000000005";
const mock = (result) => {
  const calls = [];
  return {
    calls,
    async rpc(name, params) {
      calls.push([name, params]);
      return result;
    },
  };
};

test("player RPC sends only current entry and optional partner; never actor or role", async () => {
  const result = { changed: true, status: "registered", entry_id: entryId };
  const client = mock({ data: result });
  assert.deepEqual(
    await registerAsPlayer(client, {
      eventId,
      tournamentId,
      partnerId,
      playerId: entryId,
      role: "national",
      command: "check_in",
    }),
    result
  );
  await registerAsPlayer(client, { eventId, tournamentId });
  assert.deepEqual(client.calls, [
    ["player_register", { p_event: eventId, p_tournament: tournamentId, p_partner: partnerId }],
    ["player_register", { p_event: eventId, p_tournament: tournamentId, p_partner: null }],
  ]);
});

test("player registration handles an exact retry and rejects unknown or malformed responses", async () => {
  const result = { changed: false, status: "checked_in", participant_id: partnerId };
  assert.equal(await registerAsPlayer(mock({ data: result }), { eventId, tournamentId }), result);
  await assert.rejects(
    registerAsPlayer(mock({ data: { changed: true, status: "registered" } }), {
      eventId,
      tournamentId,
    }),
    /Unable to confirm/
  );
  const client = mock({ data: result });
  await assert.rejects(registerAsPlayer(client, { eventId, tournamentId: "bad" }), /tournament/);
  assert.equal(client.calls.length, 0);
});

test("discovery and private reads are bounded and never accept a profile identifier", async () => {
  const client = mock({ data: [] });
  await loadPlayerRegistrationOptions(client, {
    search: " ".repeat(4) + "x".repeat(81),
    offset: -1,
  });
  await loadMyPlayerRegistrations(client, 500000);
  await loadMyRegistrationNotices(client, 25);
  assert.deepEqual(client.calls, [
    ["player_registration_options", { p_search: "x".repeat(80), p_offset: 0 }],
    ["my_player_registrations", { p_offset: 100000 }],
    ["my_registration_notices", { p_offset: 25 }],
  ]);
  await assert.rejects(loadMyPlayerRegistrations(mock({ data: null })), /Unable to load/);
});

test("notice read and director opt-in use narrow RPCs and confirm server receipts", async () => {
  const notice = { id: noticeId, read_at: "2026-12-18T11:00:00Z" };
  const reader = mock({ data: notice });
  assert.equal(await markRegistrationNoticeRead(reader, noticeId), notice);
  assert.deepEqual(reader.calls, [["read_registration_notice", { p_notice: noticeId }]]);
  const receipt = { tournament_id: tournamentId, player_registration_enabled: true, revision: 3 };
  const manager = mock({ data: receipt });
  assert.equal(
    await setPlayerRegistration(manager, { eventId, tournamentId, revision: 2, enabled: true }),
    receipt
  );
  assert.deepEqual(manager.calls, [
    [
      "set_player_registration",
      { p_event: eventId, p_tournament: tournamentId, p_revision: 2, p_enabled: true },
    ],
  ]);
  await assert.rejects(
    setPlayerRegistration(manager, { eventId, tournamentId, revision: 2, enabled: false }),
    /Unable to confirm/
  );
  await assert.rejects(
    setPlayerRegistration(manager, { eventId, tournamentId, revision: null, enabled: true }),
    /Refresh/
  );
});

test("server capacity, rating, and authorization errors are propagated instead of hidden", async () => {
  const error = { code: "22023", message: "Tournament capacity reached" };
  await assert.rejects(
    () => registerAsPlayer(mock({ error }), { eventId, tournamentId }),
    (received) => received === error
  );
});
