import { formatLeagueDate, paginateResults, discoveryPager } from "./public-discovery-utils.js";
// Public browsing of the explicitly fictional local event fixtures.
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
const btn = (text, route, kind = "") =>
  '<button type="button" class="public-link ' +
  kind +
  '" data-action="' +
  esc(route) +
  '">' +
  esc(text) +
  "</button>";
const eventOrder = (s) => (s === "Active" || s === "Live" ? 0 : s === "Upcoming" ? 1 : 2);
function card(event) {
  const live = eventOrder(event.status) === 0;
  const label = live ? "Live" : event.status === "Completed" ? "Completed" : "Upcoming";
  const location = [event.venue, event.city].filter(Boolean).join(" · ");
  return (
    '<article class="public-event-card"><div class="public-event-meta"><span class="public-event-status ' +
    (live ? "live" : label === "Completed" ? "final" : "upcoming") +
    '">' +
    (live ? '<span aria-hidden="true" class="live-dot"></span>' : "") +
    label +
    "</span>" +
    (event.date ? "<span>" + esc(formatLeagueDate(event.date)) + "</span>" : "") +
    "</div><h3>" +
    esc(event.name) +
    "</h3><p>" +
    esc(location || "Location to Be Announced") +
    '</p><div class="public-event-bottom"><span>' +
    Number(event.count || 0) +
    " " +
    (event.count === 1 ? "Tournament" : "Tournaments") +
    "</span>" +
    btn(
      live ? "View Live Scores" : "View Event",
      (live ? "eventgroupscores:" : "eventgroup:") + event.id,
      "primary"
    ) +
    "</div></article>"
  );
}
// City-center distances for the known fictional preview geography. No device location is used.
const CITY_CENTERS = Object.freeze({
  "Charlotte, NC": [35.2271, -80.8431],
  "Raleigh, NC": [35.7796, -78.6382],
  "Greensboro, NC": [36.0726, -79.792],
  "Columbia, SC": [34.0007, -81.0348],
  "Durham, NC": [35.994, -78.8986],
  "Winston-Salem, NC": [36.0999, -80.2442],
  "Chapel Hill, NC": [35.9132, -79.0558],
});
export const publicCities = () => Object.keys(CITY_CENTERS).sort();
function cityCenter(value) {
  const q = String(value || "")
    .trim()
    .toLowerCase();
  if (!q) return null;
  const found = Object.entries(CITY_CENTERS).filter(
    ([name]) => name.toLowerCase() === q || name.split(",")[0].toLowerCase() === q
  );
  return found.length === 1 ? found[0][1] : null;
}
export function distanceMiles(a, b) {
  if (!a || !b) return null;
  const rad = (x) => (x * Math.PI) / 180,
    dLat = rad(b[0] - a[0]),
    dLon = rad(b[1] - a[1]);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 3958.76 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}
export function spectatorHome(
  groups,
  {
    tab = "players",
    playersHtml = "",
    status = "all",
    query = "",
    origin = "",
    radius = "all",
    page = 1,
  } = {}
) {
  return (
    '<div class="spectator-shell"><header class="discovery-heading"><h1>Spectator Home</h1><div class="discovery-toggle" role="group" aria-label="Discover"><button data-action="spectatortab:players" aria-pressed="' +
    (tab === "players") +
    '">Players</button><button data-action="spectatortab:events" aria-pressed="' +
    (tab === "events") +
    '">Events</button></div></header>' +
    (tab === "events"
      ? spectatorEvents(groups, { status, query, origin, radius, page })
      : playersHtml) +
    "</div>"
  );
}
export function filterPublicEvents(
  groups,
  status = "all",
  query = "",
  origin = "",
  radius = "all"
) {
  const terms = String(query).trim().toLowerCase().split(/\s+/).filter(Boolean),
    center = cityCenter(origin),
    distanceLimit = Number(radius),
    within = radius !== "all" && Number.isFinite(distanceLimit) && distanceLimit > 0;
  return groups
    .filter((g) => {
      const hay = [g.name, g.venue, g.city, ...(g.tournamentNames || [])]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      const distance = distanceMiles(center, cityCenter(g.city));
      return (
        (status === "all" ||
          (status === "live" && eventOrder(g.status) === 0) ||
          (status === "upcoming" && g.status === "Upcoming") ||
          (status === "completed" && g.status === "Completed")) &&
        terms.every((t) => hay.includes(t)) &&
        (!within || (distance !== null && distance <= distanceLimit))
      );
    })
    .sort(
      (a, b) =>
        eventOrder(a.status) - eventOrder(b.status) ||
        (a.status === "Completed"
          ? String(b.date || "").localeCompare(String(a.date || ""))
          : String(a.date || "9999").localeCompare(String(b.date || "9999")))
    );
}
export function spectatorEvents(
  groups,
  { status = "all", query = "", origin = "", radius = "all", page = 1 } = {}
) {
  const result = paginateResults(
      filterPublicEvents(groups, status, query, origin, radius),
      page,
      6
    ),
    rows = result.rows;
  const invalid = radius !== "all" && !cityCenter(origin);
  const sections = [
    ["Live Events", (r) => eventOrder(r.status) === 0],
    ["Upcoming Events", (r) => r.status === "Upcoming"],
    ["Completed Events", (r) => r.status === "Completed"],
  ]
    .map(([label, filter]) => {
      const items = rows.filter(filter);
      return items.length
        ? '<section class="public-list-section discovery-section"><div class="public-section-heading"><h2>' +
            label +
            "</h2><span>" +
            items.length +
            '</span></div><div class="public-event-grid">' +
            items.map(card).join("") +
            "</div></section>"
        : "";
    })
    .join("");
  return (
    '<section class="public-directory"><div class="discovery-filter-panel"><label class="public-search" for="spectatorEventSearch">Search Events<input id="spectatorEventSearch" type="search" autocomplete="off" placeholder="Event, Tournament, City or Venue" value="' +
    esc(query) +
    '"></label><div class="discovery-filter-grid"><label>City for Radius<input id="spectatorOrigin" list="spectatorCities" placeholder="e.g. Raleigh, NC" value="' +
    esc(origin) +
    '"><datalist id="spectatorCities">' +
    publicCities()
      .map((c) => '<option value="' + esc(c) + '"></option>')
      .join("") +
    '</datalist></label><label>Distance<select id="spectatorRadius">' +
    [
      ["all", "Any Distance"],
      ["25", "25 Miles"],
      ["50", "50 Miles"],
      ["100", "100 Miles"],
      ["250", "250 Miles"],
      ["500", "500 Miles"],
    ]
      .map(
        ([v, l]) =>
          '<option value="' +
          v +
          '" ' +
          (String(radius) === v ? "selected" : "") +
          ">" +
          l +
          "</option>"
      )
      .join("") +
    '</select></label></div><p class="discovery-help">Distance uses approximate city centers in this preview. Select a listed city for radius filtering.</p><div class="public-filters" role="group" aria-label="Event Status">' +
    [
      ["all", "All"],
      ["live", "Live"],
      ["upcoming", "Upcoming"],
      ["completed", "Completed"],
    ]
      .map(
        ([id, label]) =>
          '<button type="button" data-action="spectatorfilter:' +
          id +
          '" aria-pressed="' +
          (status === id) +
          '" class="' +
          (status === id ? "active" : "") +
          '">' +
          label +
          "</button>"
      )
      .join("") +
    '</div></div><p class="public-result-count">' +
    result.total +
    " " +
    (result.total === 1 ? "Event" : "Events") +
    (result.total ? " · Showing " + result.start + "–" + result.end : "") +
    "</p>" +
    (invalid
      ? '<div class="public-empty">Choose a supported city to apply the distance filter.</div>'
      : rows.length
        ? sections + discoveryPager(result, "spectatoreventpage")
        : '<div class="public-empty">No events match your search.</div>') +
    "</section>"
  );
}
export function publicHeaderNav(
  page,
  { includeHome = true, mobile = false, member = false, memberHome = false } = {}
) {
  const links = includeHome
    ? [
        ["spectatorhome", memberHome ? "Dashboard" : "Home"],
        ["leaderboard", "Leaderboard"],
      ]
    : [];
  if (member) links.push(["favorites", "Favorites"]);
  const active = (id) =>
    id === "spectatorhome"
      ? !memberHome &&
        [
          "spectatorhome",
          "events",
          "players",
          "eventgroup",
          "event",
          "match",
          "publicplayer",
          "publicplayerhistory",
        ].includes(page)
      : page === id;
  return (
    links
      .map(
        ([id, label]) =>
          '<button type="button" class="' +
          (id === "favorites" ? "favorites-nav " : "") +
          (active(id) ? "active" : "") +
          '" data-action="page:' +
          id +
          '"' +
          (active(id) ? ' aria-current="page"' : "") +
          ">" +
          label +
          "</button>"
      )
      .join("") +
    (mobile
      ? '<div class="drawer-section-label">Equipment</div>' +
        [
          ["equipmentbags", "Bags"],
          ["equipmentboards", "Boards"],
        ]
          .map(
            ([id, label]) =>
              '<button type="button" data-action="page:' +
              id +
              '" class="drawer-equipment ' +
              (id === page || (id === "equipmentbags" && page === "equipmentcompany")
                ? "active"
                : "") +
              '">' +
              label +
              "</button>"
          )
          .join("")
      : equipmentMenu(page))
  );
}
export function equipmentMenu(page) {
  const active = ["equipmentbags", "equipmentcompany", "equipmentboards"].includes(page);
  return (
    '<details class="equipment-menu' +
    (active ? " current" : "") +
    '"><summary' +
    (active ? ' aria-current="page"' : "") +
    '>Equipment <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m5 7 5 5 5-5"/></svg></summary><div class="equipment-menu-items"><button type="button" data-action="page:equipmentbags"' +
    (["equipmentbags", "equipmentcompany"].includes(page) ? ' class="active"' : "") +
    '>Bags</button><button type="button" data-action="page:equipmentboards"' +
    (page === "equipmentboards" ? ' class="active"' : "") +
    ">Boards</button></div></details>"
  );
}
