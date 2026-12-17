// Real staging event drafts only; never use browser-local demo state or privileged keys.
import { STATES } from "./entry-views.js";
const supported = new Set(STATES.map(([code]) => code));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function unwrap(result) {
  if (result?.error) throw result.error;
  return result?.data;
}
export function leagueEventScope(access, roles = []) {
  const organizationIds = [
    ...new Set(
      (access?.organizations || [])
        .filter(
          (m) =>
            m.status === "active" &&
            ["owner", "director"].includes(m.role) &&
            uuid.test(m.organization_id)
        )
        .map((m) => m.organization_id)
    ),
  ];
  const national = roles.some((r) => r.role === "national");
  const stateCodes = national
    ? [...supported]
    : [
        ...new Set(
          roles
            .filter((r) => ["local", "state"].includes(r.role) && supported.has(r.state_code))
            .map((r) => r.state_code)
        ),
      ];
  return { organizationIds, stateCodes };
}
export async function loadLeagueEventDrafts(client, access, roles, { includeDrafts = true } = {}) {
  const { organizationIds, stateCodes } = leagueEventScope(access, roles);
  if (!organizationIds.length || !stateCodes.length)
    return { organizations: [], stateCodes, drafts: [] };
  const [organizationResult, eventResult] = await Promise.all([
    client.from("organizations").select("id,name").in("id", organizationIds).order("name"),
    includeDrafts
      ? client
          .from("events")
          .select("id,organization_id,name,venue,city,state,starts_at,status")
          .in("organization_id", organizationIds)
          .in("state", stateCodes)
          .eq("status", "draft")
          .order("starts_at", { ascending: true })
          .limit(50)
      : Promise.resolve({ data: [] }),
  ]);
  return {
    organizations: unwrap(organizationResult) || [],
    stateCodes,
    drafts: unwrap(eventResult) || [],
  };
}
export async function createLeagueEventDraft(
  client,
  { organizationId, name, venue, city, stateCode, startsAt }
) {
  const input = {
    p_organization_id: organizationId,
    p_name: String(name ?? "").trim(),
    p_venue: String(venue ?? "").trim(),
    p_city: String(city ?? "").trim(),
    p_state_code: stateCode,
    p_starts_at: startsAt,
  };
  if (!uuid.test(organizationId) || !supported.has(stateCode))
    throw Error("Choose an organization and state");
  if (
    input.p_name.length < 2 ||
    input.p_name.length > 120 ||
    !input.p_venue ||
    input.p_venue.length > 160 ||
    !input.p_city ||
    input.p_city.length > 100
  )
    throw Error("Enter a valid event name, venue and city");
  if (typeof startsAt !== "string" || !Number.isFinite(Date.parse(startsAt)))
    throw Error("Choose a valid start time");
  const id = unwrap(await client.rpc("create_league_event_draft", input));
  if (typeof id !== "string" || !uuid.test(id))
    throw Error("Unable to confirm draft creation. Refresh before retrying.");
  return id;
}
