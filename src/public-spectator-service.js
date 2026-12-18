// Public spectator data contract v1. Use only the allowlisted RPCs. No client
// caching or stale-data fallback: a withdrawn/unavailable response must clear
// the caller's display rather than reusing a previously published snapshot.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VERSION = /^[0-9a-f]{64}$/;
function id(value) {
  if (typeof value !== "string" || !UUID.test(value)) throw Error("Invalid competition identifier");
  return value;
}
function revision(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw Error("Refresh publication settings first");
  return value;
}
function offset(value) {
  if (!Number.isInteger(value) || value < 0 || value > 10000)
    throw Error("Invalid spectator page offset");
  return value;
}
async function rpc(client, name, args) {
  const result = await client.rpc(name, args);
  if (result?.error) throw result.error;
  return result?.data;
}
async function snapshot(client, name, args, fields, pageSize = 0) {
  const data = await rpc(client, name, args);
  if (
    data?.schema_version !== 1 ||
    !VERSION.test(data?.version || "") ||
    !Number.isFinite(Date.parse(data?.observed_at)) ||
    fields.some((field) => !data[field] || typeof data[field] !== "object") ||
    (pageSize &&
      (!Array.isArray(data.items) ||
        data.items.length > pageSize ||
        !(data.next_offset === null || data.next_offset === args.p_offset + pageSize)))
  )
    throw Error("Public competition response unavailable");
  return data;
}
export function publicSpectatorEvents(
  client,
  { search = "", state = null, status = null, page = 0 } = {}
) {
  if (
    typeof search !== "string" ||
    search.length > 80 ||
    (state !== null && !/^[A-Z]{2}$/.test(state)) ||
    (status !== null && !["scheduled", "live", "completed"].includes(status))
  )
    throw Error("Invalid spectator search");
  return snapshot(
    client,
    "public_spectator_events",
    { p_search: search, p_state: state, p_status: status, p_offset: offset(page) },
    ["items"],
    25
  );
}
const FORMATS = ["singles", "fixed_doubles", "blind_draw_doubles", "singles_swap", "doubles_swap"];
export function validSpectatorDate(value) {
  if (typeof value !== "string" || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
export function publicSpectatorFilteredEvents(
  client,
  {
    search = "",
    state = null,
    status = null,
    from = null,
    through = null,
    format = null,
    page = 0,
  } = {}
) {
  if (
    typeof search !== "string" ||
    search.length > 80 ||
    (state !== null && !/^[A-Z]{2}$/.test(state)) ||
    (status !== null && !["scheduled", "live", "completed"].includes(status)) ||
    (from !== null && !validSpectatorDate(from)) ||
    (through !== null && !validSpectatorDate(through)) ||
    (from && through && from > through) ||
    (format !== null && !FORMATS.includes(format))
  )
    throw Error("Invalid spectator filters");
  return snapshot(
    client,
    "public_spectator_events_filtered",
    {
      p_search: search,
      p_state: state,
      p_status: status,
      p_from: from,
      p_through: through,
      p_format: format,
      p_offset: offset(page),
    },
    ["items"],
    25
  );
}
export async function publicSpectatorEventScoreboard(
  client,
  eventId,
  { status = null, format = null, page = 0 } = {}
) {
  const event = id(eventId);
  if (
    (status !== null && !["live", "upcoming", "final"].includes(status)) ||
    (format !== null && !FORMATS.includes(format))
  )
    throw Error("Invalid scoreboard filters");
  const data = await snapshot(
    client,
    "public_spectator_event_scoreboard",
    {
      p_event: event,
      p_status: status,
      p_format: format,
      p_offset: offset(page),
    },
    ["event", "items"],
    25
  );
  if (
    data.event.id !== event ||
    data.items.some(
      (row) =>
        !UUID.test(row?.tournament?.id || "") ||
        row.tournament.event_id !== event ||
        !UUID.test(row?.match?.id || "") ||
        row.match.event_id !== event ||
        row.match.tournament_id !== row.tournament.id
    )
  )
    throw Error("Public scoreboard scope mismatch");
  return data;
}
export function publicSpectatorEvent(client, eventId, page = 0) {
  return snapshot(
    client,
    "public_spectator_event",
    { p_event: id(eventId), p_offset: offset(page) },
    ["event", "items"],
    25
  );
}
export function publicSpectatorTournament(client, eventId, tournamentId, page = 0) {
  return snapshot(
    client,
    "public_spectator_tournament",
    { p_event: id(eventId), p_tournament: id(tournamentId), p_offset: offset(page) },
    ["event", "tournament", "items"],
    64
  );
}
export function publicSpectatorMatch(client, eventId, tournamentId, matchId) {
  return snapshot(
    client,
    "public_spectator_match",
    { p_event: id(eventId), p_tournament: id(tournamentId), p_match: id(matchId) },
    ["event", "tournament", "match"]
  );
}
export function publicSpectatorStandings(client, eventId, tournamentId, page = 0) {
  return snapshot(
    client,
    "public_spectator_standings",
    { p_event: id(eventId), p_tournament: id(tournamentId), p_offset: offset(page) },
    ["event", "tournament", "items"],
    25
  );
}
export function publicSpectatorPlayerMatches(client, playerId, page = 0) {
  return snapshot(
    client,
    "public_spectator_player_matches",
    { p_player: id(playerId), p_offset: offset(page) },
    ["player", "items"],
    25
  );
}

// Mutations must use the caller's captured identity-bound client. Two
// independently reviewed versions prevent overwriting changed publication or
// competition settings; a stale result is never automatically retried.
export async function setSpectatorPublication(
  client,
  {
    eventId,
    eventRevision,
    eventPublicationVersion,
    tournamentId = null,
    tournamentRevision = null,
    tournamentPublicationVersion = null,
    published,
  }
) {
  if (
    typeof published !== "boolean" ||
    (!tournamentId && (tournamentRevision !== null || tournamentPublicationVersion !== null))
  )
    throw Error("Invalid publication scope");
  const event = id(eventId),
    tournament = tournamentId === null ? null : id(tournamentId);
  const data = await rpc(client, "set_spectator_publication", {
    p_event: event,
    p_event_revision: revision(eventRevision),
    p_event_publication_version: revision(eventPublicationVersion),
    p_tournament: tournament,
    p_tournament_revision: tournament ? revision(tournamentRevision) : null,
    p_tournament_publication_version: tournament ? revision(tournamentPublicationVersion) : null,
    p_published: published,
  });
  if (
    data?.event_id !== event ||
    data?.tournament_id !== tournament ||
    data?.published !== published ||
    typeof data.changed !== "boolean"
  )
    throw Error("Unable to confirm publication. Refresh before retrying.");
  return data;
}
