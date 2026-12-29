// Published competition only: never use account-session credentials, demo
// fixtures, table reads, or a stale fallback after a failed authorization.
import { followButton, followingRoute } from "./spectator-following.js";
import { bracketLayout } from "./bracket-layout.js";
import { UCL_SUPABASE_URL, UCL_SUPABASE_PUBLISHABLE_KEY } from "./ucl-public-config.js";
import {
  publicSpectatorFilteredEvents,
  publicSpectatorEventScoreboard,
  validSpectatorDate,
  publicSpectatorEvent,
  publicSpectatorTournament,
  publicSpectatorMatch,
  publicSpectatorStandings,
  publicSpectatorPlayerTracking,
  publicSpectatorBracket,
} from "./public-spectator-service.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED = new Set([
  "public_spectator_events",
  "public_spectator_events_filtered",
  "public_spectator_event_scoreboard",
  "public_spectator_event",
  "public_spectator_tournament",
  "public_spectator_match",
  "public_spectator_standings",
  "public_spectator_player_tracking",
  "public_spectator_bracket",
]);
const STATES =
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(
    " "
  );
const FORMATS = {
  singles: "Singles",
  fixed_doubles: "Fixed Doubles",
  blind_draw_doubles: "Blind Draw",
  singles_swap: "Singles Swap",
  doubles_swap: "Doubles Swap",
};
const STATUS = {
  scheduled: "Upcoming",
  live: "Live",
  completed: "Completed",
  registration: "Registration",
  ready: "Ready",
  pending: "Upcoming",
  final: "Final",
  void: "Void",
};
export const directoryRoute = "#spectate/events";
export const playerDirectoryRoute = "#spectate/players";
export function parsePublicEventRoute(hash) {
  if (hash === directoryRoute) return { kind: "directory" };
  if (hash === playerDirectoryRoute) return { kind: "players" };
  if (hash === followingRoute) return { kind: "following" };
  const parts = String(hash).split("/");
  if (
    parts.length === 3 &&
    parts[0] === "#spectate" &&
    parts[1] === "player" &&
    UUID.test(parts[2] || "")
  )
    return { kind: "player", player: parts[2] };
  if (parts[0] !== "#spectate" || parts[1] !== "event" || !UUID.test(parts[2] || "")) return null;
  const event = parts[2];
  if (parts.length === 3) return { kind: "event", event };
  if (parts.length === 4 && parts[3] === "scoreboard") return { kind: "scoreboard", event };
  if (parts[3] !== "tournament" || !UUID.test(parts[4] || "")) return null;
  const tournament = parts[4];
  if (parts.length === 5) return { kind: "tournament", event, tournament };
  if (parts.length === 6 && parts[5] === "bracket") return { kind: "bracket", event, tournament };
  if (parts.length === 6 && parts[5] === "standings")
    return { kind: "standings", event, tournament };
  if (parts.length === 7 && parts[5] === "match" && UUID.test(parts[6]))
    return { kind: "match", event, tournament, match: parts[6] };
  return null;
}
export function publicEventRoute(route) {
  if (route.kind === "directory") return directoryRoute;
  if (route.kind === "players") return playerDirectoryRoute;
  if (route.kind === "following") return followingRoute;
  if (route.kind === "player" && UUID.test(route.player || ""))
    return "#spectate/player/" + route.player;
  if (!UUID.test(route.event || "")) throw Error("Invalid public event route");
  const event = "#spectate/event/" + route.event;
  if (route.kind === "event") return event;
  if (route.kind === "scoreboard") return event + "/scoreboard";
  if (!UUID.test(route.tournament || "")) throw Error("Invalid public tournament route");
  const tournament = event + "/tournament/" + route.tournament;
  if (route.kind === "tournament") return tournament;
  if (route.kind === "standings") return tournament + "/standings";
  if (route.kind === "bracket") return tournament + "/bracket";
  if (route.kind === "match" && UUID.test(route.match || ""))
    return tournament + "/match/" + route.match;
  throw Error("Invalid public competition route");
}

const CONDITIONAL = "public_spectator_revalidate";
const VALIDATOR = /^[0-9a-f]{64}$/;
export function anonymousSpectatorClient(fetcher = globalThis.fetch) {
  async function request(name, args) {
    const response = await fetcher(UCL_SUPABASE_URL + "/rest/v1/rpc/" + name, {
      method: "POST",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      headers: { apikey: UCL_SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(12000),
    });
    const data = await response.json().catch(() => null);
    return response.ok ? { data } : { error: { code: data?.code, status: response.status } };
  }
  function allowed(name) {
    if (!ALLOWED.has(name)) throw Error("Unexpected public spectator endpoint");
  }
  return {
    async rpc(name, args) {
      allowed(name);
      return request(name, args);
    },
    // Only a fresh server confirmation permits reusing the currently
    // displayed, already validated public content. No storage or stale fallback.
    async revalidate(name, args, previous) {
      allowed(name);
      if (name === "public_spectator_events" || !VALIDATOR.test(previous?.version || ""))
        throw Error("Invalid public snapshot validator");
      const response = await request(CONDITIONAL, {
        p_endpoint: name,
        p_parameters: args,
        p_known_version: previous.version,
      });
      if (response.error) return response;
      const marker = response.data;
      if (marker && Object.hasOwn(marker, "unchanged")) {
        if (
          marker.unchanged !== true ||
          Object.keys(marker).length !== 4 ||
          marker.schema_version !== 1 ||
          marker.version !== previous.version ||
          typeof marker.observed_at !== "string" ||
          !Number.isFinite(Date.parse(marker.observed_at)) ||
          Date.parse(marker.observed_at) < Date.parse(previous.observed_at)
        )
          throw Error("Public competition confirmation unavailable");
        return { data: { ...previous, observed_at: marker.observed_at } };
      }
      return response;
    },
  };
}
const defaultFilters = () => ({
  search: "",
  state: "",
  status: "",
  from: "",
  through: "",
  format: "",
});
export function venueDay(value, zone) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: zone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const part = (type) => parts.find((p) => p.type === type)?.value;
    return [part("year"), part("month"), part("day")].join("-");
  } catch {
    return "";
  }
}
function dateLabel(value, zone) {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime())) return "Schedule To Be Announced";
  try {
    return (
      new Intl.DateTimeFormat("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: zone || "UTC",
      }).format(date) +
      " " +
      (zone || "UTC")
    );
  } catch {
    return "Schedule To Be Announced";
  }
}
function filtersFrom(values) {
  const date = (value) => {
    if (!value) return "";
    if (!validSpectatorDate(value)) throw Error("Enter a valid calendar date.");
    return value;
  };
  const from = date(values.from),
    through = date(values.through);
  if (from && through && from > through) throw Error("End date must be on or after start date.");
  return {
    search: String(values.search || "")
      .trim()
      .slice(0, 80),
    state: STATES.includes(values.state) ? values.state : "",
    status: ["live", "scheduled", "completed"].includes(values.status) ? values.status : "",
    from,
    through,
    format: Object.hasOwn(FORMATS, values.format) ? values.format : "",
  };
}

export function createPublicEventWorkspace({
  client = anonymousSpectatorClient(),
  onChange = () => {},
  now = Date.now,
} = {}) {
  let route = { kind: "directory" },
    offset = 0,
    data = null,
    phase = "idle",
    error = "",
    generation = 0,
    active = false,
    filters = defaultFilters(),
    format = "",
    matchFilter = "",
    bracketZoom = 100,
    filterError = "",
    pending = 0,
    lastRead = -Infinity,
    lastConfirmedAt = null,
    confirmedRequestKey = null;
  function view() {
    return {
      route,
      offset,
      data,
      phase,
      error,
      filters: { ...filters },
      format,
      matchFilter,
      bracketZoom,
      filterError,
      lastConfirmedAt,
    };
  }
  function notify(unchanged = false, background = false) {
    onChange(view(), { unchanged, background });
  }
  async function load({ background = false } = {}) {
    if (!active) return;
    if (background && pending) return;
    ++pending;
    lastRead = now();
    const request = ++generation,
      target = route,
      page = offset;
    const previous = background ? data : null;
    const priorKey = background ? confirmedRequestKey : null;
    const previousVersion = previous?.version;
    let requestKey = null;
    // Only this exact endpoint, normalized parameters, page and current route
    // can reuse its validated in-memory snapshot. No account or shared cache.
    const reader = {
      rpc(name, args) {
        requestKey = JSON.stringify([name, args]);
        if (previous && priorKey === requestKey && typeof client.revalidate === "function")
          return client.revalidate(name, args, previous);
        return client.rpc(name, args);
      },
    };
    let unchanged = false;
    if (!background || !data) {
      phase = "loading";
      data = null;
    } else phase = "refreshing";
    error = "";
    // Background refresh does not destroy focus on a still usable page. A
    // failed authorization, network failure or route change always clears it.
    if (phase === "loading") notify(false, background);
    try {
      let result;
      switch (target.kind) {
        case "directory":
          result = await publicSpectatorFilteredEvents(reader, {
            search: filters.search,
            state: filters.state || null,
            status: filters.status || null,
            from: filters.from || null,
            through: filters.through || null,
            format: filters.format || null,
            page,
          });
          break;
        case "player":
          result = await publicSpectatorPlayerTracking(reader, target.player, {
            status: matchFilter || null,
            page,
          });
          break;
        case "event":
          result = await publicSpectatorEvent(reader, target.event, page);
          break;
        case "scoreboard":
          result = await publicSpectatorEventScoreboard(reader, target.event, {
            status: matchFilter || null,
            format: format || null,
            page,
          });
          break;
        case "tournament":
          result = await publicSpectatorTournament(reader, target.event, target.tournament, page);
          break;
        case "match":
          result = await publicSpectatorMatch(
            reader,
            target.event,
            target.tournament,
            target.match
          );
          break;
        case "bracket":
          result = await publicSpectatorBracket(reader, target.event, target.tournament);
          break;
        case "standings":
          result = await publicSpectatorStandings(reader, target.event, target.tournament, page);
          break;
        default:
          return;
      }
      if (!active || request !== generation) return;
      if (
        (target.player && result.player?.id !== target.player) ||
        (target.event && result.event?.id !== target.event) ||
        (target.tournament && result.tournament?.id !== target.tournament) ||
        (target.match && result.match?.id !== target.match)
      )
        throw Error("Public competition scope mismatch");
      unchanged = Boolean(
        priorKey === requestKey && previousVersion && previousVersion === result.version
      );
      data = result;
      lastConfirmedAt = result.observed_at;
      confirmedRequestKey = requestKey;
      phase = "ready";
    } catch (e) {
      if (!active || request !== generation) return;
      data = null;
      confirmedRequestKey = null;
      phase =
        e?.code === "42501" || ([401, 403, 404].includes(e?.status) && e?.code !== "PGRST202")
          ? "unavailable"
          : "error";
      if (phase === "unavailable") lastConfirmedAt = null;
      error =
        phase === "unavailable"
          ? target.kind === "player"
            ? "This player is unavailable or no longer publicly discoverable."
            : "This competition is unavailable or no longer published."
          : "Unable to confirm current public results. Check your connection and retry.";
    } finally {
      --pending;
      if (active && request === generation)
        notify(unchanged, background || target.kind === "directory");
    }
  }
  return {
    state: view,
    open(next) {
      const hash = publicEventRoute(next);
      if (active && publicEventRoute(route) === hash && phase !== "idle") return;
      active = true;
      route = next;
      offset = 0;
      format = "";
      matchFilter = "";
      bracketZoom = 100;
      filterError = "";
      data = null;
      lastConfirmedAt = null;
      confirmedRequestKey = null;
      phase = "idle";
      void load();
    },
    close() {
      active = false;
      ++generation;
      data = null;
      lastConfirmedAt = null;
      confirmedRequestKey = null;
      phase = "idle";
      error = "";
    },
    refresh: load,
    revalidate({ visible, online, immediate = false }) {
      if (!active || !visible || !online || pending) return;
      const interval = ["directory", "bracket"].includes(route.kind) ? 30000 : 15000;
      if (immediate || now() - lastRead >= interval) return load({ background: true });
    },
    disconnected() {
      if (active) {
        ++generation;
        lastRead = -Infinity;
        data = null;
        confirmedRequestKey = null;
        phase = "error";
        error = "Connection lost. Current public results cannot be confirmed.";
        notify(false, true);
      }
    },
    setFilters(values) {
      try {
        filters = filtersFrom(values);
        lastConfirmedAt = null;
        filterError = "";
        offset = 0;
        void load();
      } catch (e) {
        filterError = e.message;
        notify();
      }
    },
    clearFilters() {
      filters = defaultFilters();
      lastConfirmedAt = null;
      filterError = "";
      offset = 0;
      void load();
    },
    setFormat(value) {
      format = Object.hasOwn(FORMATS, value) ? value : "";
      if (route.kind === "scoreboard") {
        lastConfirmedAt = null;
        offset = 0;
        void load();
      } else notify();
    },
    setMatchFilter(value) {
      matchFilter = ["live", "upcoming", "final"].includes(value) ? value : "";
      if (route.kind === "scoreboard" || route.kind === "player") {
        lastConfirmedAt = null;
        offset = 0;
        void load();
      } else notify();
    },
    setBracketZoom(action) {
      if (route.kind !== "bracket" || !data) return;
      bracketZoom =
        action === "reset"
          ? 100
          : Math.min(125, Math.max(50, bracketZoom + (action === "in" ? 25 : -25)));
      notify(false, true);
    },
    page(value) {
      if (!data || !["ready", "refreshing"].includes(phase)) return;
      const size = route.kind === "tournament" ? 64 : 25;
      const target = value === "next" ? data.next_offset : Math.max(0, offset - size);
      if (Number.isInteger(target) && target >= 0 && target <= 10000 && target !== offset) {
        offset = target;
        lastConfirmedAt = null;
        void load();
      }
    },
  };
}

const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
const link = (label, route, klass = "") =>
  '<a class="spectator-link ' +
  klass +
  '" href="' +
  esc(publicEventRoute(route)) +
  '">' +
  esc(label) +
  "</a>";
const status = (value) =>
  '<span class="spectator-status ' +
  (value === "live" ? "is-live" : value === "completed" || value === "final" ? "is-final" : "") +
  '">' +
  esc(STATUS[value] || "Unavailable") +
  "</span>";
const option = (value, label, selected) =>
  '<option value="' +
  esc(value) +
  '"' +
  (selected === value ? " selected" : "") +
  ">" +
  esc(label) +
  "</option>";
const empty = (text) => '<p class="spectator-empty">' + esc(text) + "</p>";
function pageControls(s, size) {
  return (
    '<nav class="spectator-pager" aria-label="Results pages"><button type="button" class="entry-button secondary" data-spectator-page="previous" ' +
    (s.offset === 0 ? "disabled" : "") +
    ">Previous</button><span>Page " +
    (Math.floor(s.offset / size) + 1) +
    '</span><button type="button" class="entry-button secondary" data-spectator-page="next" ' +
    (s.data.next_offset === null ? "disabled" : "") +
    ">Next</button></nav>"
  );
}
function eventMeta(e) {
  return (
    '<p class="spectator-muted">' +
    esc([e.venue, e.city, e.state].filter(Boolean).join(" · ") || "Venue To Be Announced") +
    '</p><p class="spectator-date">' +
    esc(dateLabel(e.starts_at, e.time_zone)) +
    "</p>"
  );
}
function directoryView(s) {
  const f = s.filters;
  return (
    '<section class="spectator-directory"><form data-spectator-filters class="spectator-filters"><label class="spectator-query">Search Events<input name="search" type="search" maxlength="80" placeholder="Event, city or venue" value="' +
    esc(f.search) +
    '"></label><label>State<select name="state" aria-label="State">' +
    option("", "All States", f.state) +
    STATES.map((x) => option(x, x, f.state)).join("") +
    '</select></label><label>Status<select name="status" aria-label="Status">' +
    [
      ["", "All Events"],
      ["live", "Live"],
      ["scheduled", "Upcoming"],
      ["completed", "Completed"],
    ]
      .map(([v, l]) => option(v, l, f.status))
      .join("") +
    '</select></label><label>Format<select name="format" aria-label="Format">' +
    option("", "All Formats", f.format) +
    Object.entries(FORMATS)
      .map(([v, l]) => option(v, l, f.format))
      .join("") +
    '</select></label><label>From (Venue Date)<input name="from" type="date" value="' +
    esc(f.from) +
    '"></label><label>Through (Venue Date)<input name="through" type="date" value="' +
    esc(f.through) +
    '"></label><div class="spectator-filter-actions"><button class="entry-button primary" type="submit">Search</button><button type="button" class="entry-button secondary" data-spectator-clear>Reset</button></div></form>' +
    (s.filterError ? '<p role="alert">' + esc(s.filterError) + "</p>" : "") +
    "<div data-spectator-directory-results>" +
    directoryResults(s) +
    "</div></section>"
  );
}
function directoryResults(s) {
  const filtered = s.data?.items || [];
  return s.data
    ? '<div class="spectator-section-heading"><h2 tabindex="-1">Published Events</h2><span>' +
        filtered.length +
        ' on this page</span></div><div class="spectator-card-grid">' +
        filtered
          .map(
            (e) =>
              '<article class="spectator-event-card"><div class="spectator-card-top">' +
              status(e.status) +
              "</div><h3>" +
              esc(e.name) +
              "</h3>" +
              eventMeta(e) +
              link("View Event", { kind: "event", event: e.id }, "primary") +
              followButton("event", e.id) +
              "</article>"
          )
          .join("") +
        "</div>" +
        (!filtered.length
          ? empty(
              s.offset > 0
                ? "No events on this page. Return to the previous page."
                : Object.values(s.filters).some(Boolean)
                  ? "No published events match these filters."
                  : "No published events yet."
            )
          : "") +
        pageControls(s, 25)
    : "";
}

function childCards(s) {
  const e = s.data.event,
    items = s.data.items.filter((t) => !s.format || t.format === s.format);
  return (
    '<div class="spectator-breadcrumb">' +
    link("All Events", { kind: "directory" }) +
    '</div><header class="spectator-event-hero">' +
    status(e.status) +
    "<h2>" +
    esc(e.name) +
    "</h2>" +
    eventMeta(e) +
    '<div class="spectator-card-links">' +
    link("Event Scoreboard", { kind: "scoreboard", event: e.id }, "primary") +
    followButton("event", e.id) +
    '</div></header><div class="spectator-section-heading"><h2>Tournaments</h2><label>Format (This Page)<select data-spectator-format aria-label="Format (This Page)">' +
    option("", "All Formats", s.format) +
    Object.entries(FORMATS)
      .map(([v, l]) => option(v, l, s.format))
      .join("") +
    '</select></label></div><div class="spectator-card-grid">' +
    items
      .map(
        (t) =>
          '<article class="spectator-event-card">' +
          status(t.status) +
          "<h3>" +
          esc(t.name) +
          "</h3><p>" +
          esc(FORMATS[t.format] || "Tournament") +
          " · " +
          esc(t.elimination === "double" ? "Double Elimination" : "Single Elimination") +
          '</p><p class="spectator-muted">' +
          esc(dateLabel(t.starts_at, e.time_zone)) +
          '</p><div class="spectator-card-links">' +
          link(
            "Scores & Bracket",
            { kind: "tournament", event: e.id, tournament: t.id },
            "primary"
          ) +
          link("Graphical Bracket", { kind: "bracket", event: e.id, tournament: t.id }) +
          link("Standings", { kind: "standings", event: e.id, tournament: t.id }) +
          "</div></article>"
      )
      .join("") +
    "</div>" +
    (!items.length
      ? empty(
          s.data.items.length
            ? "No tournaments match this format on this page."
            : s.offset > 0
              ? "No tournaments on this page. Return to the previous page."
              : "No published tournaments yet."
        )
      : "") +
    pageControls(s, 25)
  );
}
const names = (entry) =>
  entry?.players?.length
    ? entry.players.map((p) => p.name || "Private Player").join(" & ")
    : "To Be Determined";
function matchCard(m, route, detail = false, playerSide = null) {
  const isWinner = (entry) => Boolean(entry?.id && entry.id === m.winner_entry_id);
  const side = (entry, score, sideName) =>
    '<div class="spectator-score-side ' +
    (isWinner(entry) ? "is-winner" : "") +
    '"><span>' +
    (playerSide
      ? '<small class="spectator-tracking-side">' +
        (sideName === playerSide ? "Tracked Player’s Side" : "Opponent") +
        "</small>"
      : "") +
    esc(names(entry)) +
    (isWinner(entry) ? "<small>Winner</small>" : "") +
    "</span><strong>" +
    esc(Number.isInteger(score) ? score : "—") +
    "</strong></div>";
  const outcome =
    m.result_type === "forfeit"
      ? "Forfeit"
      : m.result_type === "bye"
        ? "Bye"
        : m.result_type === "played"
          ? "Final"
          : "";
  return (
    '<article class="spectator-match-card"><div class="spectator-card-top"><span>Match ' +
    esc(m.match_number) +
    (m.board ? " · " + esc(m.board) : "") +
    "</span>" +
    status(m.status) +
    "</div>" +
    (m.bracket_side
      ? '<p class="spectator-muted">Bracket ' +
        esc(m.bracket_side) +
        " · Round " +
        esc(m.bracket_round) +
        "</p>"
      : m.rounder_round
        ? '<p class="spectator-muted">Round ' + esc(m.rounder_round) + "</p>"
        : "") +
    '<div class="spectator-score">' +
    side(m.a, m.score_a, "a") +
    side(m.b, m.score_b, "b") +
    "</div>" +
    (outcome ? '<p class="spectator-outcome">' + esc(outcome) + "</p>" : "") +
    (detail
      ? ""
      : link("Match Details", {
          kind: "match",
          event: route.event,
          tournament: route.tournament,
          match: m.id,
        })) +
    "</article>"
  );
}
function tournamentHeading(s) {
  const { event: e, tournament: t } = s.data;
  return (
    '<div class="spectator-breadcrumb">' +
    link("All Events", { kind: "directory" }) +
    ' <span aria-hidden="true">/</span> ' +
    link(e.name, { kind: "event", event: e.id }) +
    '</div><header class="spectator-event-hero">' +
    status(t.status) +
    "<h2>" +
    esc(t.name) +
    "</h2><p>" +
    esc(FORMATS[t.format] || "Tournament") +
    " · " +
    esc(e.name) +
    '</p></header><nav class="spectator-subnav" aria-label="Tournament views">' +
    link(
      "Scores & Bracket",
      { kind: "tournament", event: e.id, tournament: t.id },
      s.route.kind === "tournament" ? "primary" : ""
    ) +
    link(
      "Graphical Bracket",
      { kind: "bracket", event: e.id, tournament: t.id },
      s.route.kind === "bracket" ? "primary" : ""
    ) +
    link(
      "Standings",
      { kind: "standings", event: e.id, tournament: t.id },
      s.route.kind === "standings" ? "primary" : ""
    ) +
    "</nav>"
  );
}
function tournamentView(s) {
  const items = s.data.items.filter(
    (m) =>
      !s.matchFilter ||
      (s.matchFilter === "live" && m.status === "live") ||
      (s.matchFilter === "upcoming" && ["pending", "ready"].includes(m.status)) ||
      (s.matchFilter === "final" && ["final", "void"].includes(m.status))
  );
  return (
    tournamentHeading(s) +
    '<div class="spectator-section-heading"><h2>Scoreboard & Bracket Matches</h2><label>Match Status (This Page)<select data-spectator-match-filter aria-label="Match Status (This Page)">' +
    [
      ["", "All Matches"],
      ["live", "On Boards"],
      ["upcoming", "Upcoming"],
      ["final", "Results"],
    ]
      .map(([v, l]) => option(v, l, s.matchFilter))
      .join("") +
    '</select></label></div><div class="spectator-match-grid">' +
    items.map((m) => matchCard(m, s.route)).join("") +
    "</div>" +
    (!items.length
      ? empty(
          s.data.items.length
            ? "No matches with this status on this page."
            : s.offset > 0
              ? "No matches on this page. Return to the previous page."
              : "No published matches yet."
        )
      : "") +
    pageControls(s, 64)
  );
}
function scoreboardHeader(s) {
  const e = s.data.event;
  return (
    '<div class="spectator-breadcrumb">' +
    link("All Events", { kind: "directory" }) +
    ' <span aria-hidden="true">/</span> ' +
    link(e.name, { kind: "event", event: e.id }) +
    '</div><header class="spectator-event-hero">' +
    status(e.status) +
    "<h2>" +
    esc(e.name) +
    "</h2>" +
    eventMeta(e) +
    '</header><div class="spectator-section-heading"><h2>Event Scoreboard</h2></div>'
  );
}
function scoreboardView(s) {
  return (
    "<div data-spectator-scoreboard-heading>" +
    scoreboardHeader(s) +
    "</div>" +
    '<div class="spectator-scoreboard-filters"><label>Match Status<select data-spectator-match-filter aria-label="Match Status">' +
    [
      ["", "All Matches"],
      ["live", "On Boards"],
      ["upcoming", "Upcoming"],
      ["final", "Results"],
    ]
      .map(([v, l]) => option(v, l, s.matchFilter))
      .join("") +
    '</select></label><label>Format<select data-spectator-format aria-label="Scoreboard Format">' +
    option("", "All Formats", s.format) +
    Object.entries(FORMATS)
      .map(([v, l]) => option(v, l, s.format))
      .join("") +
    "</select></label></div><div data-spectator-scoreboard-results>" +
    scoreboardResults(s) +
    "</div>"
  );
}
function scoreboardResults(s) {
  const e = s.data.event;
  return (
    '<div class="spectator-match-grid">' +
    s.data.items
      .map(
        ({ tournament: t, match: m }) =>
          '<section class="spectator-scoreboard-item" data-scoreboard-match="' +
          esc(m.id) +
          '"><div class="spectator-scoreboard-tournament">' +
          link(t.name, { kind: "tournament", event: e.id, tournament: t.id }) +
          '<span class="spectator-muted">' +
          esc(FORMATS[t.format] || "Tournament") +
          "</span></div>" +
          matchCard(m, { event: e.id, tournament: t.id }) +
          "</section>"
      )
      .join("") +
    "</div>" +
    (!s.data.items.length
      ? empty(
          s.offset > 0
            ? "No matches on this page. Return to the previous page."
            : "No published matches match these filters."
        )
      : "") +
    pageControls(s, 25)
  );
}
function playerTrackingHeader(s) {
  return (
    '<div class="spectator-breadcrumb">' +
    link("All Players", { kind: "players" }) +
    '</div><header class="spectator-event-hero"><h2>' +
    esc(s.data.player.name) +
    "</h2><p>" +
    esc(s.data.player.state || "State not provided") +
    "</p>" +
    followButton("player", s.data.player.id) +
    '</header><div class="spectator-section-heading"><h2>Live & Recent Matches</h2></div>'
  );
}
function playerTrackingResults(s) {
  return (
    '<div class="spectator-match-grid">' +
    s.data.items
      .map(
        ({ event: e, tournament: t, match: m, player_side: side }) =>
          '<section class="spectator-scoreboard-item" data-scoreboard-match="' +
          esc(m.id) +
          '"><div class="spectator-tracking-context">' +
          link(e.name, { kind: "event", event: e.id }) +
          '<div class="spectator-scoreboard-tournament">' +
          link(t.name, { kind: "tournament", event: e.id, tournament: t.id }) +
          '<span class="spectator-muted">' +
          esc(FORMATS[t.format] || "Tournament") +
          "</span></div></div>" +
          matchCard(m, { event: e.id, tournament: t.id }, false, side) +
          "</section>"
      )
      .join("") +
    "</div>" +
    (!s.data.items.length
      ? empty(
          s.offset
            ? "No matches on this page. Return to the previous page."
            : s.matchFilter
              ? "No published matches match this status."
              : "No published matches for this player yet."
        )
      : "") +
    pageControls(s, 25)
  );
}
function playerTrackingView(s) {
  return (
    "<div data-spectator-scoreboard-heading>" +
    playerTrackingHeader(s) +
    '</div><div class="spectator-scoreboard-filters"><label>Match Status<select data-spectator-match-filter aria-label="Match Status">' +
    [
      ["", "All Matches"],
      ["live", "On Boards"],
      ["upcoming", "Upcoming"],
      ["final", "Results"],
    ]
      .map(([v, l]) => option(v, l, s.matchFilter))
      .join("") +
    "</select></label></div><div data-spectator-scoreboard-results>" +
    playerTrackingResults(s) +
    "</div>"
  );
}
function bracketNode(m, position, route, cardW) {
  const label =
    m.resolution === "reset_not_needed"
      ? "Reset Not Needed"
      : m.resolution === "empty"
        ? "Empty Slot"
        : m.result_type === "bye"
          ? "Bye"
          : m.result_type === "forfeit"
            ? "Forfeit"
            : STATUS[m.status] || "Unavailable";
  const entry = (x, score) =>
    '<div class="spectator-graph-entry ' +
    (x?.id && x.id === m.winner_entry_id ? "is-winner" : "") +
    '"><span title="' +
    esc(names(x)) +
    '">' +
    esc(names(x)) +
    (x?.id && x.id === m.winner_entry_id ? " <small>Winner</small>" : "") +
    "</span><strong>" +
    esc(Number.isInteger(score) ? score : "—") +
    "</strong></div>";
  const note =
    m.conditional_reset && m.status === "pending" && !m.resolution
      ? "If Needed"
      : m.board || (m.conditional_reset && m.status === "ready" ? "Reset Activated" : "");
  return (
    '<a class="spectator-graph-node ' +
    (m.status === "live" ? "is-live " : "") +
    '" style="left:' +
    position.x +
    "px;top:" +
    position.y +
    "px;width:" +
    cardW +
    'px" href="' +
    esc(publicEventRoute({ ...route, kind: "match", match: m.id })) +
    '"><div class="spectator-graph-node-head"><span>Match ' +
    esc(m.match_number) +
    '</span><span title="' +
    esc(label + (m.board ? " · " + m.board : "")) +
    '">' +
    esc(label) +
    "</span></div>" +
    entry(m.a, m.score_a) +
    entry(m.b, m.score_b) +
    (note
      ? '<span class="spectator-graph-note" title="' + esc(note) + '">' + esc(note) + "</span>"
      : "") +
    "</a>"
  );
}
function bracketContents(s) {
  const rows = s.data.items;
  if (!rows.length) return empty("No elimination bracket has been generated for this tournament.");
  const nodes = rows.map((m) => ({
    id: m.id,
    side: m.bracket_side,
    round: m.bracket_round,
    slot: m.bracket_slot,
    sourceA: m.sources.find((x) => x.slot === "a") && {
      id: m.sources.find((x) => x.slot === "a").match_id,
      outcome: m.sources.find((x) => x.slot === "a").outcome,
    },
    sourceB: m.sources.find((x) => x.slot === "b") && {
      id: m.sources.find((x) => x.slot === "b").match_id,
      outcome: m.sources.find((x) => x.slot === "b").outcome,
    },
  }));
  const layout = bracketLayout(nodes),
    positions = [...layout.positions.values()];
  const width = Math.max(...positions.map((p) => p.x)) + layout.cardW + 28;
  const height = Math.max(...positions.map((p) => p.y)) + layout.cardH + 28;
  const zoom = s.bracketZoom / 100;
  const label = (title, x, y) =>
    '<h3 class="spectator-graph-label" style="left:' +
    x +
    "px;top:" +
    y +
    'px">' +
    esc(title) +
    "</h3>";
  const lines = layout.lines
    .map(
      (edge) =>
        '<polyline class="spectator-graph-edge ' +
        (edge.outcome === "loser" ? "is-loser" : "") +
        '" points="' +
        esc(edge.points) +
        '" data-source-match="' +
        esc(edge.from) +
        '" data-target-match="' +
        esc(edge.to) +
        '" data-target-slot="' +
        esc(edge.targetSlot) +
        '" data-outcome="' +
        esc(edge.outcome) +
        '" />'
    )
    .join("");
  return (
    '<div class="spectator-graph-controls"><div><button type="button" class="entry-button secondary" data-spectator-bracket-zoom="out" ' +
    (s.bracketZoom <= 50 ? "disabled" : "") +
    '>Zoom Out</button><span aria-live="polite">' +
    s.bracketZoom +
    '%</span><button type="button" class="entry-button secondary" data-spectator-bracket-zoom="in" ' +
    (s.bracketZoom >= 125 ? "disabled" : "") +
    '>Zoom In</button><button type="button" class="entry-button secondary" data-spectator-bracket-zoom="reset">Reset Zoom</button></div>' +
    '<p class="spectator-muted">Scroll or swipe to move through the bracket. Select a match for details.</p><div class="spectator-graph-legend"><span>Winner Advances</span><span>Loser Advances</span></div></div>' +
    '<div class="spectator-graph-viewport" tabindex="0" role="region" aria-label="Elimination bracket, scroll to explore">' +
    '<div class="spectator-graph-scaled" style="width:' +
    Math.ceil(width * zoom) +
    "px;height:" +
    Math.ceil(height * zoom) +
    'px">' +
    '<div class="spectator-graph-map" style="width:' +
    width +
    "px;height:" +
    height +
    "px;transform:scale(" +
    zoom +
    ')">' +
    (nodes.some((m) => m.side === "W") ? label("Winners Bracket", 24, 10) : "") +
    (nodes.some((m) => m.side === "L") ? label("Losers Bracket", 24, layout.losersTop - 60) : "") +
    (nodes.some((m) => m.side === "F") ? label("Championship", layout.finalX, 10) : "") +
    '<svg class="spectator-graph-lines" aria-hidden="true" width="' +
    width +
    '" height="' +
    height +
    '" viewBox="0 0 ' +
    width +
    " " +
    height +
    '">' +
    lines +
    "</svg>" +
    rows.map((m) => bracketNode(m, layout.positions.get(m.id), s.route, layout.cardW)).join("") +
    "</div></div></div>"
  );
}
function bracketView(s) {
  return (
    "<div data-spectator-bracket-heading>" +
    tournamentHeading(s) +
    "</div>" +
    '<div class="spectator-section-heading"><h2>Graphical Bracket</h2></div><div data-spectator-bracket-results>' +
    bracketContents(s) +
    "</div>"
  );
}
export function updatePublicBracket(root, s, workspace, { unchanged = false } = {}) {
  const results = root.querySelector("[data-spectator-bracket-results]"),
    heading = root.querySelector("[data-spectator-bracket-heading]"),
    confirmed = root.querySelector("[data-spectator-confirmed]");
  if (!results || !heading || !confirmed || !s.data) return false;
  confirmed.textContent = confirmedText(s);
  if (unchanged) return true;
  const old = results.querySelector(".spectator-graph-viewport");
  const focused = root.ownerDocument.activeElement;
  const inHeading = heading.contains(focused);
  const href = (results.contains(focused) || inHeading) && focused.getAttribute("href");
  const action = results.contains(focused) && focused.dataset.spectatorBracketZoom;
  const viewportFocused = focused === old;
  const x = old?.scrollLeft || 0,
    y = old?.scrollTop || 0;
  heading.innerHTML = tournamentHeading(s);
  results.innerHTML = bracketContents(s);
  const next = results.querySelector(".spectator-graph-viewport");
  if (next) {
    next.scrollLeft = x;
    next.scrollTop = y;
  }
  bindBracketControls(results, workspace);
  const replacement = href
    ? Array.from((inHeading ? heading : results).querySelectorAll("a")).find(
        (a) => a.getAttribute("href") === href
      )
    : action
      ? Array.from(results.querySelectorAll("[data-spectator-bracket-zoom]")).find(
          (b) => b.dataset.spectatorBracketZoom === action && !b.disabled
        )
      : null;
  (replacement || (href || action || viewportFocused ? next : null))?.focus({
    preventScroll: true,
  });
  return true;
}
function bindBracketControls(root, workspace) {
  root
    .querySelectorAll("[data-spectator-bracket-zoom]")
    .forEach((button) =>
      button.addEventListener("click", () =>
        workspace.setBracketZoom(button.dataset.spectatorBracketZoom)
      )
    );
}
function standingsView(s) {
  return (
    tournamentHeading(s) +
    '<h2 class="spectator-section-heading">Standings</h2>' +
    (s.data.kind === "rounders"
      ? "<p>" +
        (s.data.locked
          ? "Official Locked Qualification Standings"
          : "Current Qualification Standings") +
        '</p><div class="spectator-standings"><table><thead><tr><th>Rank</th><th>Player</th><th>Games</th><th>Wins</th><th>Losses</th></tr></thead><tbody>' +
        s.data.items
          .map(
            (r) =>
              "<tr><td>" +
              esc(r.rank) +
              "</td><td>" +
              esc(r.player?.name || "Private Player") +
              "</td><td>" +
              esc(r.games) +
              "</td><td>" +
              esc(r.wins) +
              "</td><td>" +
              esc(r.losses) +
              "</td></tr>"
          )
          .join("") +
        "</tbody></table></div>" +
        (!s.data.items.length ? empty("No standings are available.") : "") +
        pageControls(s, 25)
      : empty(
          "Elimination results are available under Scores & Bracket. No placement rankings are inferred."
        ))
  );
}
function confirmedText(s) {
  return s.phase === "loading"
    ? "Loading public competition…"
    : s.phase === "refreshing"
      ? "Checking for updates…"
      : s.data
        ? "Last Confirmed " + new Date(s.data.observed_at).toLocaleTimeString()
        : s.phase === "error" && s.lastConfirmedAt
          ? "Last Confirmed " +
            new Date(s.lastConfirmedAt).toLocaleTimeString() +
            " · Current Data Unavailable"
          : "";
}
function refreshError(s) {
  return s.phase === "error" || s.phase === "unavailable"
    ? '<div class="spectator-empty" role="alert">' + esc(s.error) + "</div>"
    : "";
}
// Keep the filter form (including unsubmitted values and caret) mounted.
export function updatePublicDirectory(root, s, workspace, { unchanged = false } = {}) {
  const results = root.querySelector("[data-spectator-directory-results]");
  const confirmed = root.querySelector("[data-spectator-confirmed]");
  const feedback = root.querySelector("[data-spectator-error]");
  if (!results || !confirmed || !feedback) return false;
  confirmed.textContent = confirmedText(s);
  if (s.phase !== "loading") root.querySelector("[data-spectator-refresh]").disabled = false;
  feedback.innerHTML = refreshError(s);
  if (unchanged) return true;
  const focused = root.ownerDocument.activeElement;
  const inside = results.contains(focused);
  const href = inside && focused.getAttribute("href");
  const pager = inside && focused.dataset.spectatorPage;
  const follow = inside && focused.dataset.followTarget;
  results.innerHTML = directoryResults(s);
  bindPager(results, workspace);
  if (inside) {
    const replacement = Array.from(results.querySelectorAll("a[href],button:not([disabled])")).find(
      (el) =>
        href
          ? el.getAttribute("href") === href
          : follow
            ? el.dataset.followTarget === follow
            : pager && el.dataset.spectatorPage === pager
    );
    (replacement || results.querySelector("h2") || root.querySelector("[name=search]"))?.focus({
      preventScroll: true,
    });
  }
  return true;
}
export function updatePublicScoreboard(root, s, workspace, { unchanged = false } = {}) {
  const heading = root.querySelector("[data-spectator-scoreboard-heading]");
  const results = root.querySelector("[data-spectator-scoreboard-results]");
  const confirmed = root.querySelector("[data-spectator-confirmed]");
  if (!s.data || !heading || !results || !confirmed) return false;
  confirmed.textContent = confirmedText(s);
  if (unchanged) return true;
  const focused = root.ownerDocument.activeElement;
  const section = results.contains(focused) ? results : heading.contains(focused) ? heading : null;
  const href = section && focused.getAttribute("href");
  const match = section && focused.closest("[data-scoreboard-match]")?.dataset.scoreboardMatch;
  const pager = section && focused.dataset.spectatorPage;
  const follow = section && focused.dataset.followTarget;
  heading.innerHTML = s.route.kind === "player" ? playerTrackingHeader(s) : scoreboardHeader(s);
  results.innerHTML = s.route.kind === "player" ? playerTrackingResults(s) : scoreboardResults(s);
  bindPager(results, workspace);
  if (section) {
    const replacement = Array.from(section.querySelectorAll("a[href],button:not([disabled])")).find(
      (el) =>
        href
          ? el.getAttribute("href") === href &&
            (!match || el.closest("[data-scoreboard-match]")?.dataset.scoreboardMatch === match)
          : follow
            ? el.dataset.followTarget === follow
            : pager && el.dataset.spectatorPage === pager
    );
    (replacement || root.querySelector("[data-spectator-match-filter]"))?.focus({
      preventScroll: true,
    });
  }
  return true;
}
export function renderPublicEventWorkspace(s) {
  const body =
    s.route.kind === "directory"
      ? directoryView(s)
      : s.data
        ? s.route.kind === "player"
          ? playerTrackingView(s)
          : s.route.kind === "event"
            ? childCards(s)
            : s.route.kind === "scoreboard"
              ? scoreboardView(s)
              : s.route.kind === "tournament"
                ? tournamentView(s)
                : s.route.kind === "bracket"
                  ? bracketView(s)
                  : s.route.kind === "standings"
                    ? standingsView(s)
                    : tournamentHeading(s) + matchCard(s.data.match, s.route, true)
        : '<div class="spectator-breadcrumb">' +
          (s.route.kind === "player"
            ? link("All Players", { kind: "players" })
            : link("All Events", { kind: "directory" })) +
          "</div>";
  return (
    '<div class="spectator-public-workspace"><div class="spectator-refresh"><span role="status" data-spectator-confirmed>' +
    esc(confirmedText(s)) +
    '</span><button type="button" class="entry-button secondary" data-spectator-refresh ' +
    (s.phase === "loading" ? "disabled" : "") +
    ">Refresh</button></div>" +
    body +
    "<div data-spectator-error>" +
    refreshError(s) +
    "</div></div>"
  );
}
export function bindPublicEventWorkspace(root, workspace) {
  root.querySelector("[data-spectator-filters]")?.addEventListener("submit", (e) => {
    e.preventDefault();
    workspace.setFilters(Object.fromEntries(new FormData(e.currentTarget)));
  });
  root.querySelector("[data-spectator-refresh]")?.addEventListener(
    "click",
    () =>
      void workspace.refresh({
        background: ["directory", "player", "bracket"].includes(workspace.state().route.kind),
      })
  );
  root
    .querySelector("[data-spectator-clear]")
    ?.addEventListener("click", () => workspace.clearFilters());
  root
    .querySelector("[data-spectator-format]")
    ?.addEventListener("change", (e) => workspace.setFormat(e.target.value));
  root
    .querySelector("[data-spectator-match-filter]")
    ?.addEventListener("change", (e) => workspace.setMatchFilter(e.target.value));
  bindPager(root, workspace);
  bindBracketControls(root, workspace);
}
function bindPager(root, workspace) {
  root
    .querySelectorAll("[data-spectator-page]")
    .forEach((b) => b.addEventListener("click", () => workspace.page(b.dataset.spectatorPage)));
}
