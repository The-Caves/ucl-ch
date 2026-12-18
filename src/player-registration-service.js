// Narrow RPC contract for the signed-in player workspace. The database, not
// these client checks, derives the actor and enforces all eligibility/capacity.
const CONFIGURATION_TOKEN = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireId(id, label) {
  if (typeof id !== "string" || !UUID.test(id)) throw Error("Choose a valid " + label);
  return id;
}

function pageOffset(offset) {
  return Number.isInteger(offset) ? Math.min(100000, Math.max(0, offset)) : 0;
}

async function rpc(client, name, args) {
  const result = await client.rpc(name, args);
  if (result?.error) throw result.error;
  return result?.data;
}

async function list(client, name, args) {
  const data = await rpc(client, name, args);
  if (!Array.isArray(data)) throw Error("Unable to load registration information");
  return data;
}

export async function loadPlayerRegistrationOptions(client, { search = "", offset = 0 } = {}) {
  const options = await list(client, "player_registration_options", {
    p_search: String(search ?? "")
      .trim()
      .slice(0, 80),
    p_offset: pageOffset(offset),
  });
  if (options.some((option) => !validConfigurationToken(option?.configuration_token)))
    throw Error("Unable to confirm tournament details. Refresh registration options.");
  return options;
}

export function loadMyPlayerRegistrations(client, offset = 0) {
  return list(client, "my_player_registrations", { p_offset: pageOffset(offset) });
}

export function loadMyRegistrationNotices(client, offset = 0) {
  return list(client, "my_registration_notices", { p_offset: pageOffset(offset) });
}

function validConfigurationToken(token) {
  return typeof token === "string" && CONFIGURATION_TOKEN.test(token);
}

export async function registerAsPlayer(
  client,
  { eventId, tournamentId, configurationToken, partnerId = null }
) {
  // Only a fixed-doubles partner can be supplied. Never send a registrant ID,
  // role, capacity override, or check-in command from the player workspace.
  // Do not auto-refresh the token or retry a stale confirmation. The caller
  // must show refreshed details and obtain explicit player reconfirmation.
  if (!validConfigurationToken(configurationToken))
    throw Error("Refresh and review the tournament details before confirming again.");
  const result = await rpc(client, "player_register", {
    p_event: requireId(eventId, "event"),
    p_tournament: requireId(tournamentId, "tournament"),
    p_configuration_token: configurationToken,
    p_partner: partnerId === null ? null : requireId(partnerId, "partner"),
  });
  if (
    typeof result?.changed !== "boolean" ||
    !["registered", "checked_in"].includes(result.status) ||
    (!UUID.test(result.entry_id ?? "") && !UUID.test(result.participant_id ?? ""))
  ) {
    throw Error("Unable to confirm registration. Refresh your registrations before retrying.");
  }
  return result;
}

export async function markRegistrationNoticeRead(client, noticeId) {
  const id = requireId(noticeId, "notice");
  const result = await rpc(client, "read_registration_notice", { p_notice: id });
  if (result?.id !== id || !Number.isFinite(Date.parse(result?.read_at)))
    throw Error("Unable to confirm notice status");
  return result;
}

export async function setPlayerRegistration(client, { eventId, tournamentId, revision, enabled }) {
  const id = requireId(tournamentId, "tournament");
  if (!Number.isSafeInteger(revision) || revision < 0 || typeof enabled !== "boolean")
    throw Error("Refresh the tournament before changing registration access");
  const result = await rpc(client, "set_player_registration", {
    p_event: requireId(eventId, "event"),
    p_tournament: id,
    p_revision: revision,
    p_enabled: enabled,
  });
  if (
    result?.tournament_id !== id ||
    result?.player_registration_enabled !== enabled ||
    !Number.isSafeInteger(result?.revision) ||
    result.revision < revision
  ) {
    throw Error("Unable to confirm registration setting. Refresh before retrying.");
  }
  return result;
}
