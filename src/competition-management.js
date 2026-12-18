import {
  renderBoardFloor,
  renderRounders,
  renderTournamentControl,
  renderRepairWorkspace,
  renderMatchHistory,
  renderEventLifecycle,
} from "./live-competition.js";
import { bracketLayout } from "./bracket-layout.js";
// Private, server-authorized staging setup. Never read or mutate the demo simulator.
const html = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
const tiers = [
  ["local", "Local"],
  ["regional", "Regional"],
  ["state", "State"],
  ["open", "Open"],
  ["national", "National"],
];
const zones = [
  ["America/New_York", "Eastern"],
  ["America/Chicago", "Central"],
  ["America/Denver", "Mountain"],
  ["America/Phoenix", "Arizona"],
  ["America/Los_Angeles", "Pacific"],
  ["America/Anchorage", "Alaska"],
  ["America/Adak", "Aleutian"],
  ["Pacific/Honolulu", "Hawaii"],
  ["America/Indiana/Indianapolis", "Indiana"],
  ["UTC", "UTC"],
];
const formats = [
  ["singles", "Singles"],
  ["fixed_doubles", "Fixed Doubles"],
  ["blind_draw_doubles", "Blind Draw Doubles"],
  ["singles_swap", "Singles Swap"],
  ["doubles_swap", "Doubles Swap"],
];
const poolFormats = ["blind_draw_doubles", "singles_swap", "doubles_swap"];
export const registrationMinimum = (format) =>
  format === "blind_draw_doubles" ? 3 : ["singles_swap", "doubles_swap"].includes(format) ? 4 : 2;
const capacityUnit = (format) => (format === "fixed_doubles" ? "teams" : "players");
export const registrationLimit = (format, teamSize) =>
  format === "blind_draw_doubles" ||
  (["singles_swap", "doubles_swap"].includes(format) &&
    Number(teamSize || (format === "doubles_swap" ? 2 : 1)) === 2)
    ? 256
    : 128;
const capacityValue = (t) =>
  t.entry_capacity ?? registrationLimit(t.format, t.rounders_elimination_team_size);
const usesPlayerPool = (t) => poolFormats.includes(t?.format);
const capacityLabel = (t) => (t?.format === "fixed_doubles" ? "Team Capacity" : "Player Capacity");
const ratingRestricted = (t) =>
  [t?.csr_min, t?.csr_max, t?.ppr_min, t?.ppr_max].some((v) => v != null);
const seedMethods = [
  ["random", "Random"],
  ["manual", "Manual"],
  ["csr", "CSR"],
  ["ppr", "PPR"],
  ["qualification", "Rounders Standings"],
];
const pairs = [
  ["", "Not Applicable"],
  ["random", "Random"],
  ["top_bottom", "Top / Bottom"],
  ["top_middle", "Top / Middle"],
  ["top_bottom_random", "Top / Bottom Random"],
  ["top_top", "Top / Top"],
];
const select = (label, name, options, value, required = true) =>
  `<label>${label}<select name="${name}" ${required ? "required" : ""}>${options.map(([key, text]) => `<option value="${html(key)}"${key === value ? " selected" : ""}>${html(text)}</option>`).join("")}</select></label>`;
const input = (label, name, value, attrs = "") =>
  `<label>${label}<input name="${name}" value="${html(value)}" ${attrs}></label>`;
const description = (value) =>
  `<label class="competition-wide">Description<textarea name="description" maxlength="1000" rows="3">${html(value)}</textarea></label>`;
const status = () => '<p class="competition-wide competition-form-status" role="status"></p>';
const title = (value) =>
  String(value || "")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
const button = (label) =>
  `<button type="submit" class="entry-button primary competition-wide">${label}</button>`;
const localDate = (value, zone) => {
  if (!value) return "";
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
        .formatToParts(new Date(value))
        .map((p) => [p.type, p.value])
    );
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
  } catch {
    return "";
  }
};
const eventFields = (event = {}, organizations = [], states = [], roles = []) => {
  const editing = Boolean(event.id),
    zone = event.time_zone || "America/New_York";
  const permitted = roles.some((r) => r.role === "national")
    ? tiers
    : roles.some((r) => r.role === "state")
      ? tiers.filter(([id]) => id !== "national")
      : tiers.slice(0, 1);
  const levelOptions =
    editing && !permitted.some(([id]) => id === event.event_tier)
      ? [...permitted, [event.event_tier, title(event.event_tier)]]
      : permitted;
  return `${formSection(
    "Event Details",
    `
    ${editing ? "" : select("Organization", "organization_id", [["", "Choose Organization"], ...organizations.map((o) => [o.id, o.name])], organizations.length === 1 ? organizations[0].id : "")}
    ${input("Event Name", "name", event.name, 'required minlength="2" maxlength="120"')}
    ${select("Event Level", "event_tier", levelOptions, event.event_tier || "local")}
    ${input("Player Capacity (Optional)", "participant_capacity", event.participant_capacity, 'type="number" min="2" max="10000"')}
    ${description(event.description)}`
  )}
  ${formSection(
    "Venue",
    `
    <div class="competition-wide venue-picker" data-venue-picker data-organization="${html(event.organization_id || "")}" data-state="${html(event.state || "")}" data-selected="${html(event.venue_id || "")}"><label>Find a Saved Venue<input type="search" name="venue_search" maxlength="80" placeholder="Venue, city or ZIP"></label><button type="button" class="entry-button secondary" data-venue-search>Search Venues</button><label class="competition-wide">Saved Venue<select name="venue_id"><option value="">Enter a Venue</option>${event.venue_id ? `<option value="${html(event.venue_id)}" selected>${html(event.venue)}</option>` : ""}</select></label><p data-venue-status role="status" class="competition-wide"></p></div>
    ${input("Venue Name", "venue", event.venue, 'required maxlength="160"')}
    ${input("Street Address", "venue_address", event.venue_address, 'required maxlength="200"')}
    ${input("City", "city", event.city, 'required maxlength="100"')}
    ${editing ? `<label>State<input name="state" value="${html(event.state)}" disabled></label>` : select("State", "state", [["", "Choose State"], ...states], states.length === 1 ? states[0][0] : "")}
    ${input("ZIP Code", "postal_code", event.postal_code, 'required maxlength="10" pattern="[0-9]{5}(-[0-9]{4})?"')}
    ${select("Venue Time Zone", "time_zone", zones, zone)}
    <label class="competition-check competition-wide"><input type="checkbox" name="save_venue" checked> Save new venue for future events</label>
    <p class="competition-wide competition-hint">Enter the full address as it appears on the venue's listing. Address verification is not yet connected.</p>`
  )}
  ${formSection(
    "Schedule and Registration",
    `
    <p class="competition-wide competition-hint">Enter dates and times in the venue time zone. Registration windows do not publish the draft.</p>
    ${input("Start Date and Time", "starts_local", localDate(event.starts_at, zone), 'type="datetime-local" required')}
    ${input("End Date and Time (Optional)", "ends_local", localDate(event.ends_at, zone), 'type="datetime-local"')}
    ${input("Registration Opens", "registration_opens_local", localDate(event.registration_opens_at, zone), 'type="datetime-local"')}
    ${input("Registration Closes", "registration_closes_local", localDate(event.registration_closes_at, zone), 'type="datetime-local"')}`
  )}
  ${formSection("Venue Admission", feeControl("door_fee", "Door Fee", event.door_fee_cents, event.door_fee_cents != null))}`;
};
const formSection = (label, body) =>
  `<section class="competition-form-section competition-wide"><h2>${label}</h2><div class="competition-field-grid">${body}</div></section>`;
const feeControl = (name, label, cents, enabled) => `
  <label class="competition-check competition-wide"><input type="checkbox" name="${name}_enabled" ${enabled ? "checked" : ""}> Include ${label}</label>
  <div class="competition-wide" data-fee-field="${name}" ${enabled ? "" : "hidden"}>${input(label + " ($)", name, cents == null ? "0.00" : (cents / 100).toFixed(2), 'type="number" min="0" max="10000" step=".01"')}</div>`;
const base = "#director/competition";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Strict, refresh-safe director competition routes. */
export function parseCompetitionRoute(hash) {
  const [root, section, eventId, segment, tournamentId, sub, participantId] =
    String(hash).split("/");
  if (root !== "#director" || section !== "competition" || String(hash).split("/").length > 7)
    return null;
  if (!eventId) return { view: "dashboard" };
  if (eventId === "new" && !segment) return { view: "new_event" };
  if (!uuid.test(eventId)) return null;
  if (!segment) return { view: "event", eventId };
  if (segment === "boards" && !tournamentId) return { view: "boards", eventId };
  if (["edit", "schedule", "cancel"].includes(segment) && !tournamentId)
    return { view: segment + "_event", eventId };
  if (segment === "participants" && !sub && (!tournamentId || uuid.test(tournamentId)))
    return { view: tournamentId ? "participant" : "roster", eventId, participantId: tournamentId };
  if (segment !== "tournaments") return null;
  if (tournamentId === "new" && !sub) return { view: "new_tournament", eventId };
  if (!uuid.test(tournamentId || "")) return null;
  if (!sub) return { view: "tournament", eventId, tournamentId };
  if (sub === "history" && uuid.test(participantId || ""))
    return { view: "history", eventId, tournamentId, matchId: participantId };
  if (["bracket", "rounders", "repairs"].includes(sub) && !participantId)
    return { view: sub, eventId, tournamentId };
  if (["edit", "cancel"].includes(sub) && !participantId)
    return { view: sub + "_tournament", eventId, tournamentId };
  if (sub === "participants" && participantId === "add")
    return { view: "add_participant", eventId, tournamentId };
  if (sub === "participants" && (!participantId || uuid.test(participantId)))
    return { view: participantId ? "participant" : "roster", eventId, tournamentId, participantId };
  return null;
}
const routeLink = (label, path, kind = "secondary") =>
  `<a class="entry-button ${kind} comp-link" href="${html(path)}" data-action="entrycompetition:${html(path.slice(base.length))}">${label}</a>`;
const back = (label, path) => routeLink("← " + label, path, "secondary");
const setupSummary = (kind, editing, label, path, event = {}) =>
  `<aside class="director-setup-summary" aria-label="Review Configuration"><section class="director-summary-card"><h2>Review Configuration</h2><dl data-setup-summary></dl><p class="competition-hint">${editing ? "Changes are checked against the existing record before saving." : kind === "event" ? "Save a private draft, then add tournaments and schedule the event." : "Creates a draft inside this event. Registration, bracket generation and play are separate steps."}</p>${kind === "tournament" ? `<p class="competition-hint">Parent Event: <strong>${html(event.name)}</strong></p>` : ""}${status()}<div class="competition-actions competition-wide">${button(label)}${routeLink("Cancel", path)}</div></section></aside>`;
const formFooter = (label, path) =>
  `<div class="competition-actions competition-wide">${routeLink("Cancel", path)}${button(label)}</div>`;
export function eventCreateForm(organizations, states, roles, event = {}) {
  return `<form id="uclEventDraftForm" class="entry-form competition-form comp-page-form" data-competition-command="${event.id ? "edit_event" : "create_event"}" data-event="${html(event.id)}" data-revision="${html(event.revision)}"><div class="director-setup-layout"><div class="director-setup-fields">${eventFields(event, organizations, states, roles)}</div>${setupSummary("event", !!event.id, event.id ? "Save Event" : "Save Event Draft", event.id ? base + "/" + event.id : base)}</div></form>`;
}
const transitionForm = (command, event, tournament, label, path) =>
  `<form class="entry-form competition-form comp-page-form" data-competition-command="${command}" data-event="${html(event.id)}" data-tournament="${html(tournament?.id)}" data-revision="${html(tournament?.revision ?? event.revision)}">${formSection(label, command.startsWith("cancel") ? '<label class="competition-wide">Reason<textarea name="reason" minlength="3" maxlength="1000" required rows="3"></textarea></label>' : '<p class="competition-wide">Scheduling keeps this event private and does not open registration.</p>')}${status()}${formFooter(label, path)}</form>`;
const tournamentForm = (
  event,
  t = {}
) => `<form class="entry-form competition-form comp-page-form" data-competition-command="${t.id ? "edit_tournament" : "create_tournament"}" data-event="${html(event.id)}" data-tournament="${html(t.id)}" data-revision="${html(t.revision)}">
<div class="director-setup-layout"><div class="director-setup-fields">
${formSection(
  "Tournament Details",
  `
${input("Tournament Name", "name", t.name, 'required minlength="2" maxlength="120"')}
${description(t.description)}
  `
)}
${formSection(
  "Competition Format",
  `
${select("Format", "format", formats, t.format || "singles")}
<p class="competition-wide competition-hint" data-format-hint></p>
${select(
  "Bracket",
  "elimination",
  [
    ["single", "Single Elimination"],
    ["double", "Double Elimination"],
  ],
  t.elimination || "double"
)}
${select("Seeding", "seeding_method", seedMethods, t.seeding_method || "random")}
<p class="competition-hint competition-wide" data-seeding-hint></p>
${input("Entry Capacity", "entry_capacity", t.entry_capacity, `type="number" min="${registrationMinimum(t.format)}" max="${registrationLimit(t.format, t.rounders_elimination_team_size)}"`)}
<p class="competition-hint competition-wide" data-capacity-hint></p>
${input("Round Limit (Optional)", "round_limit", t.round_limit, 'type="number" min="1" max="100"')}
<div class="competition-wide competition-swap" ${["singles_swap", "doubles_swap"].includes(t.format) ? "" : "hidden"}>
${input("Rounders", "qualification_rounds", t.qualification_rounds, 'type="number" min="1" max="20"')}
${select("Pairing Method", "pairing_method", pairs, t.pairing_method || "", false)}
${select(
  "Elimination Teams",
  "rounders_elimination_team_size",
  [
    ["1", "Singles"],
    ["2", "Doubles"],
  ],
  String(t.rounders_elimination_team_size ?? (t.format === "doubles_swap" ? 2 : 1))
)}</div>
`
)}
${formSection(
  "Schedule and Registration",
  `<p class="competition-wide competition-hint">${html(event.venue)} · ${html(event.city)}, ${html(event.state)} · ${html(event.time_zone)}. Leave dates blank to use the event schedule.</p>
${input("Start Date and Time (Optional)", "starts_local", localDate(t.starts_at, event.time_zone), 'type="datetime-local"')}
${input("End Date and Time (Optional)", "ends_local", localDate(t.ends_at, event.time_zone), 'type="datetime-local"')}
${input("Registration Opens", "registration_opens_local", localDate(t.registration_opens_at, event.time_zone), 'type="datetime-local"')}
${input("Registration Closes", "registration_closes_local", localDate(t.registration_closes_at, event.time_zone), 'type="datetime-local"')}`
)}
${formSection("Entry Fees", feeControl("entry_fee", "Entry Fee", t.entry_fee_cents, t.entry_fee_enabled ?? t.entry_fee_cents > 0) + (event.door_fee_cents != null ? `<p class="competition-wide competition-hint">Event door fee: $${(event.door_fee_cents / 100).toFixed(2)}</p>` : ""))}
${formSection(
  "Player Eligibility",
  `<p class="competition-wide competition-hint">Leave either limit blank for no restriction. Limits use official discipline-specific ratings; players need at least ten completed games. Candidate ratings never qualify players. Leave all limits blank for unrestricted registration.</p>
${input("Minimum CSR", "csr_min", t.csr_min, 'type="number" min="0" step="1"')}
${input("Maximum CSR", "csr_max", t.csr_max, 'type="number" min="0" step="1"')}
${input("Minimum PPR", "ppr_min", t.ppr_min, 'type="number" min="0" max="12" step=".01"')}
${input("Maximum PPR", "ppr_max", t.ppr_max, 'type="number" min="0" max="12" step=".01"')}`
)}
</div>${setupSummary("tournament", !!t.id, t.id ? "Save Tournament" : "Create Tournament", base + "/" + event.id + (t.id ? "/tournaments/" + t.id : ""), event)}</div></form>`;
export function syncCompetitionForm(form) {
  for (const container of form.querySelectorAll("[data-fee-field]")) {
    const name = container.dataset.feeField;
    const enabled = form.elements.namedItem(name + "_enabled").checked;
    container.hidden = !enabled;
    const amount = form.elements.namedItem(name);
    amount.disabled = !enabled;
    amount.required = enabled;
  }
  const format = form.elements.namedItem("format");
  if (!format) {
    syncSetupSummary(form);
    return;
  }
  const isSwap = ["singles_swap", "doubles_swap"].includes(format.value);
  const swap = form.querySelector(".competition-swap");
  swap.hidden = !isSwap;
  for (const name of ["qualification_rounds", "pairing_method", "rounders_elimination_team_size"]) {
    const field = form.elements.namedItem(name);
    field.disabled = !isSwap;
    field.required = isSwap;
  }
  const teamSize = form.elements.namedItem("rounders_elimination_team_size");
  if (form.dataset.capacityFormat && form.dataset.capacityFormat !== format.value && isSwap)
    teamSize.value = format.value === "doubles_swap" ? "2" : "1";
  form.dataset.capacityFormat = format.value;
  const maxCapacity = registrationLimit(format.value, teamSize.value);
  const minCapacity = registrationMinimum(format.value);
  form.elements.namedItem("entry_capacity").min = minCapacity;
  form.elements.namedItem("entry_capacity").max = maxCapacity;
  const seed = form.elements.namedItem("seeding_method");
  for (const option of seed.options) {
    option.disabled = isSwap ? option.value !== "qualification" : option.value === "qualification";
  }
  if (isSwap && seed.value !== "qualification") seed.value = "qualification";
  if (!isSwap && seed.value === "qualification") seed.value = "random";
  const formatHint = form.querySelector("[data-format-hint]");
  if (formatHint)
    formatHint.textContent = {
      singles: "Players enter individually and play head-to-head.",
      fixed_doubles: "Register intact two-player teams.",
      blind_draw_doubles: "Register individual players; draw partners before bracket play.",
      singles_swap: "Individual rounders followed by elimination play.",
      doubles_swap: "Rotating partners in rounders; form elimination entries from the results.",
    }[format.value];
  const capacityHint = form.querySelector("[data-capacity-hint]");
  if (capacityHint)
    capacityHint.textContent = `Capacity counts ${capacityUnit(format.value)}. Choose ${minCapacity}–${maxCapacity} ${capacityUnit(format.value)}; leave blank to use the maximum.`;
  const hint = form.querySelector("[data-seeding-hint]");
  if (hint)
    hint.textContent = {
      manual: "Director sets entry order before bracket generation.",
      random: "Entries will be randomized before bracket generation.",
      csr: "Rank entries by official CSR when available; seed preparation checks rating availability.",
      ppr: "Rank entries by verified PPR when available; seed preparation checks rating availability.",
      qualification:
        "Seed from Rounders standings. Choose elimination team size during setup and record or PPR ranking when starting Rounders.",
    }[seed.value];
  syncSetupSummary(form);
}

// Text-only values keep the preview safe and reflect the current unsaved form without a database write.
function syncSetupSummary(form) {
  const summary = form.querySelector("[data-setup-summary]");
  if (!summary) return;
  const value = (name) => form.elements.namedItem(name)?.value?.trim() || "";
  const selected = (name) =>
    form.elements.namedItem(name)?.selectedOptions?.[0]?.textContent || value(name);
  const checked = (name) => form.elements.namedItem(name)?.checked;
  const venueState = () =>
    form.dataset.competitionCommand === "edit_event"
      ? form.querySelector("[data-venue-picker]")?.dataset.state
      : value("state");
  const fee = (name) => (checked(name + "_enabled") ? "$" + (value(name) || "0.00") : "Not listed");
  const range = (name) =>
    value(name + "_min") || value(name + "_max")
      ? (value(name + "_min") || "Any") + " – " + (value(name + "_max") || "Any")
      : "Unrestricted";
  const date = (name) => value(name).replace("T", " ");
  const items = form.elements.namedItem("format")
    ? [
        ["Tournament", value("name") || "Unnamed Tournament"],
        ["Format", selected("format")],
        ["Bracket", selected("elimination")],
        ["Seeding", selected("seeding_method")],
        ...(["singles_swap", "doubles_swap"].includes(value("format"))
          ? [
              ["Rounders", value("qualification_rounds") || "Choose rounds"],
              ["Pairing", selected("pairing_method")],
              ["Elimination Teams", selected("rounders_elimination_team_size")],
            ]
          : []),
        [
          "Capacity",
          (value("entry_capacity") ||
            registrationLimit(value("format"), value("rounders_elimination_team_size"))) +
            (value("format") === "fixed_doubles" ? " teams" : " players"),
        ],
        ["Round Limit", value("round_limit") || "Not set"],
        ["Starts", date("starts_local") || "Event schedule"],
        ["Ends", date("ends_local") || "Event schedule"],
        ["Registration Opens", date("registration_opens_local") || "Event schedule"],
        ["Registration Closes", date("registration_closes_local") || "Event schedule"],
        ["Entry Fee", fee("entry_fee")],
        ["Official CSR", range("csr")],
        ["Official PPR", range("ppr")],
      ]
    : [
        ["Event", value("name") || "Unnamed Event"],
        ...(form.elements.namedItem("organization_id")
          ? [
              [
                "Organization",
                value("organization_id") ? selected("organization_id") : "Choose organization",
              ],
            ]
          : []),
        ["Level", selected("event_tier")],
        [
          "Venue",
          [value("venue"), value("city"), venueState()].filter(Boolean).join(" · ") ||
            "Choose venue",
        ],
        ["Starts", date("starts_local") || "Choose date and time"],
        ["Ends", date("ends_local") || "Not set"],
        ["Time Zone", selected("time_zone")],
        ["Registration Opens", date("registration_opens_local") || "Not set"],
        ["Registration Closes", date("registration_closes_local") || "Not set"],
        ["Capacity", value("participant_capacity") || "No cap set"],
        ["Door Fee", fee("door_fee")],
      ];
  summary.replaceChildren(
    ...items.map(([label, val]) => {
      const row = document.createElement("div"),
        dt = document.createElement("dt"),
        dd = document.createElement("dd");
      dt.textContent = label;
      dd.textContent = val;
      row.append(dt, dd);
      return row;
    })
  );
}
const panel = (heading, body) =>
  `<section class="admin-data-panel panel comp-section"><h2>${heading}</h2><div class="comp-section-body">${body}</div></section>`;
const pill = (value) => `<span class="director-status ${html(value)}">${html(title(value))}</span>`;
const dateText = (value, zone) => {
  if (!value) return "Not Set";
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: zone || "UTC",
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  } catch {
    return "Not Set";
  }
};
const hero = (name, subtitle, actions = "", statusValue = "") =>
  `<header class="comp-hero">${statusValue ? pill(statusValue) : ""}<h1>${html(name)}</h1>${subtitle ? `<p>${html(subtitle)}</p>` : ""}${actions ? `<div class="competition-actions">${actions}</div>` : ""}</header>`;
const stats = (items) =>
  `<div class="comp-stat-grid">${items.map(([label, value, accent]) => `<div class="comp-stat ${accent || ""}"><span>${html(label)}</span><strong>${html(value ?? "—")}</strong></div>`).join("")}</div>`;
const facts = (items) =>
  `<dl class="comp-facts">${items.map(([label, value]) => `<div><dt>${html(label)}</dt><dd>${html(value ?? "Not Set")}</dd></div>`).join("")}</dl>`;
const money = (cents) => (cents == null ? "Not Listed" : "$" + (Number(cents) / 100).toFixed(2));
const empty = (label) => `<p class="admin-empty">${label}</p>`;
const pageNav = (offset, length, count) =>
  `<nav class="director-pagination" aria-label="Result Pages">${offset ? '<button class="entry-button secondary" data-action="entrydirectoroffset:previous">Previous</button>' : ""}<span>${length ? offset + 1 + "–" + (offset + length) : "0 Results"}</span>${count == null ? (length === 25 ? '<button class="entry-button secondary" data-action="entrydirectoroffset:next">Next</button>' : "") : offset + length < count ? '<button class="entry-button secondary" data-action="entrydirectoroffset:next">Next</button>' : ""}</nav>`;
const eventStatuses = [
  ["all", "All Events", "events"],
  ["managed", "My Organization", "managed"],
  ["live", "Live", "live"],
  ["scheduled", "Upcoming", "scheduled"],
  ["draft", "Drafts", "drafts"],
  ["completed", "Completed", "completed"],
  ["cancelled", "Cancelled", null],
];
const eventFilterLink = (status, body, attributes = "") =>
  `<a href="${base}" data-action="entrydirectorfilter:${status}" ${attributes}>${body}</a>`;
export function eventStatusMetrics(counts = {}, active = null) {
  return `<div class="director-status-metrics" aria-label="Event counts in your director scope">${eventStatuses
    .filter(([status]) => ["live", "scheduled", "draft", "completed", "managed"].includes(status))
    .map(([status, label, key]) =>
      eventFilterLink(
        status,
        `<span>${label}</span><strong>${html(counts[key] ?? "—")}</strong>`,
        `class="director-status-metric ${status}"${active === status ? ' aria-current="true"' : ""}`
      )
    )
    .join("")}</div>`;
}
export function directorEventRow(r, compact = false) {
  const route = base + "/" + r.id,
    manageable = r.managed && uuid.test(r.id || "");
  const date = dateText(r.starts_at, r.time_zone);
  return `<article class="director-portfolio-row ${html(r.status)}">
    <div class="director-portfolio-identity"><div class="director-portfolio-meta">${pill(r.status)}<span>${html(r.organization || (r.managed ? "Your Organization" : "Oversight"))}</span>${r.event_tier ? `<span>· ${html(title(r.event_tier))}</span>` : ""}</div>
    <h3>${html(r.name)}</h3><p>${html([r.venue, r.city, r.state].filter(Boolean).join(" · "))}</p><p>${html(date)}</p></div>
    <dl class="director-portfolio-counts"><div><dt>Tournaments</dt><dd>${html(r.tournament_count ?? "—")}</dd></div><div><dt>Participants</dt><dd>${html(r.participant_count ?? "—")}</dd></div></dl>
    <div class="director-portfolio-actions">${manageable ? routeLink("Manage Event", route, "secondary") + (["live", "scheduled"].includes(r.status) ? routeLink("Board Control", route + "/boards", "primary") : "") : '<span class="competition-hint">Oversight Only</span>'}</div>
    ${
      !compact && r.tournaments?.length
        ? `<div class="director-tournament-preview" aria-label="Tournament Preview">${r.tournaments
            .slice(0, 3)
            .map((t) => `<span>${html(t.name)} · ${html(title(t.status))}</span>`)
            .join(
              ""
            )}${Number(r.tournament_count) > 3 ? `<span>+${html(Number(r.tournament_count) - 3)} More</span>` : ""}</div>`
        : ""
    }
    </article>`;
}
export function competitionDashboard(operations, filters, canCreate) {
  const rows = operations.events || [],
    c = operations.counts || {},
    active = filters.status || "all";
  return `${hero("Events and Tournaments", "Manage events across your authorized director scope.", canCreate ? routeLink("+ Create Event", base + "/new", "primary") : "")}
  ${eventStatusMetrics(c, active)}
  ${panel(
    "Event Operations",
    `
    <div class="director-portfolio-toolbar"><nav class="director-status-tabs" aria-label="Filter Events">${eventStatuses.map(([value, label]) => eventFilterLink(value, label, `class="director-status-tab"${value === active ? ' aria-current="page"' : ""}`)).join("")}</nav>
    <form id="directorFilterForm" class="comp-filter portfolio-search"><label>Search<input name="search" type="search" maxlength="80" value="${html(filters.search || "")}" placeholder="Event, venue, city or organization"></label><input type="hidden" name="status" value="${html(active)}"><button type="submit" class="entry-button primary">Search</button></form></div>
    <div class="director-portfolio-list">${rows.map((r) => directorEventRow(r)).join("") || empty("No events match your filters.")}</div>
    ${pageNav(filters.offset || 0, rows.length)}
  `
  )}
  `;
}
// Visibility and registration are independent. Absent fields mean the
// reviewed migration is not installed; do not offer an unsupported mutation.
export function spectatorPublicationControl(event, tournament = null) {
  const record = tournament || event;
  if (
    typeof event.spectator_published !== "boolean" ||
    typeof record.spectator_published !== "boolean"
  )
    return "";
  const eventEligible = ["scheduled", "live", "completed"].includes(event.status);
  const eligible =
    eventEligible &&
    (!tournament ||
      (event.spectator_published &&
        ["registration", "ready", "live", "completed"].includes(tournament.status)));
  const visible = eligible && record.spectator_published;
  const type = tournament ? "Tournament" : "Event";
  const canChange = record.spectator_published || eligible;
  const description = tournament
    ? "Publishing makes the tournament's confirmed scores, bracket and public player names available without an account. Private profiles and guest names remain masked. Registration settings and private spectator codes are unchanged."
    : "Publishing lists the event name, venue, location and schedule. Each eligible tournament must be published separately. Withdrawing this event also withdraws all its public tournaments; existing private spectator codes remain separate.";
  return panel(
    "Public Spectator Access",
    `<div class="director-player-registration"><div class="director-reg-summary"><span class="player-reg-status ${visible ? "open" : ""}">${visible ? "Published" : "Private"}</span></div><p>${description}</p>
    ${
      !canChange
        ? '<p class="competition-hint">' +
          (tournament
            ? "Publish the scheduled event and move the tournament beyond draft before enabling public access."
            : "Schedule the event before publishing.") +
          "</p>"
        : `<form data-spectator-publication data-event="${html(event.id)}" data-event-revision="${html(event.revision)}" data-event-publication-version="${html(event.spectator_publication_version)}" data-tournament="${html(tournament?.id || "")}" data-tournament-revision="${html(tournament?.revision ?? "")}" data-tournament-publication-version="${html(tournament?.spectator_publication_version ?? "")}" data-published="${!record.spectator_published}">
    <div class="competition-actions"><button class="entry-button ${record.spectator_published ? "secondary" : "primary"}" type="submit">${record.spectator_published ? "Withdraw Public" : "Publish"} ${type}${record.spectator_published ? "" : " Publicly"}</button></div><p class="registration-message" role="status"></p></form>`
    }
    <div class="competition-actions"><button type="button" class="entry-button secondary" data-spectator-publication-refresh>Refresh Publication Status</button></div></div>`
  );
}
export function competitionDetailView(detail, roles, offset = 0) {
  const e = detail.event,
    path = base + "/" + e.id,
    editable = ["draft", "scheduled"].includes(e.status),
    operationalStatus = e.operational_status || e.status,
    canEditEventDetails = editable && operationalStatus !== "live";
  const tournaments = detail.tournaments || [];
  const audit = (detail.audit || [])
    .map(
      (a) =>
        `<article class="admin-record"><div><strong>${html(title(a.action.replace(/^competition_/, "")))}</strong><small>${html(a.actor || "Unknown Actor")} · ${html(new Date(a.occurred_at).toLocaleString())}</small>${a.reason ? `<small>${html(a.reason)}</small>` : ""}</div></article>`
    )
    .join("");
  return `${back("All Events", base)}${hero(e.name, [e.venue, e.city, e.state].filter(Boolean).join(" · "), (editable ? routeLink("+ Create Tournament", path + "/tournaments/new", "primary") : "") + (canEditEventDetails ? routeLink("Edit Event", path + "/edit") : ""), operationalStatus)}
  ${stats([
    ["Tournaments", detail.tournament_count, "red"],
    ["Participants", detail.participant_count, "blue"],
    ["Boards", detail.board_count],
  ])}
  ${panel("Event Controls", `<div class="competition-actions">${routeLink("View Participants", path + "/participants")}${["scheduled", "live"].includes(e.status) ? routeLink("Board Control", path + "/boards", "primary") : ""}${editable && e.status === "draft" ? routeLink("Schedule Event", path + "/schedule", "primary") : ""}${canEditEventDetails ? routeLink("Cancel Event", path + "/cancel", "danger") : ""}</div>` + renderEventLifecycle(e, tournaments, detail.can_close))}
  ${spectatorPublicationControl(e)}
  ${panel(
    "Tournaments",
    `<div class="comp-card-grid">${
      tournaments
        .map(
          (t) =>
            `<article class="comp-record ${html(t.status)}"><div class="comp-record-top">${pill(t.status)}<span>${html(title(t.format))}</span></div><h3>${html(t.name)}</h3><p>${html(title(t.elimination))} Elimination</p>${facts(
              [
                [capacityLabel(t), capacityValue(t)],
                ["Entry Fee", t.entry_fee_enabled ? money(t.entry_fee_cents) : "Not Listed"],
                ["Seeding", title(t.seeding_method)],
              ]
            )}${routeLink("Manage Tournament", path + "/tournaments/" + t.id)}</article>`
        )
        .join("") || empty("No tournaments configured.")
    }</div>${pageNav(offset, tournaments.length, detail.tournament_count)}`
  )}
  ${panel(
    "Event Information",
    facts([
      ["Level", title(e.event_tier)],
      ["Starts", dateText(e.starts_at, e.time_zone)],
      ["Ends", dateText(e.ends_at, e.time_zone)],
      [
        "Venue Address",
        [e.venue_address, e.city, e.state, e.postal_code].filter(Boolean).join(", "),
      ],
      ["Time Zone", e.time_zone],
      ["Registration Opens", dateText(e.registration_opens_at, e.time_zone)],
      ["Registration Closes", dateText(e.registration_closes_at, e.time_zone)],
      ["Capacity", e.participant_capacity],
      ["Door Fee", money(e.door_fee_cents)],
    ]) + (e.description ? `<p class="comp-description">${html(e.description)}</p>` : "")
  )}
  ${panel("Recent Activity", audit || empty("No audit entries yet."))}`;
}
// A separate director control explains the published discovery scope without
// implying the full event or roster is public. The server decides eligibility.
export function playerRegistrationControl(event, tournament, detail = {}) {
  if (typeof tournament.player_registration_enabled !== "boolean")
    return '<p class="competition-hint">Player self-registration is not available on the current schema.</p>';
  const enabled = tournament.player_registration_enabled;
  const editable =
    registrationAvailable(event, tournament) &&
    !detail.bracket_generated &&
    !detail.seed_plan?.locked &&
    !detail.rounders_started &&
    !(usesPlayerPool(tournament) && Number(detail.entry_count) > 0);
  const opens = tournament.registration_opens_at || event.registration_opens_at;
  const closes = tournament.registration_closes_at || event.registration_closes_at;
  const future = opens && new Date(opens).getTime() > Date.now(),
    expired = closes && new Date(closes).getTime() < Date.now();
  const available = editable && !future && !expired;
  const count = usesPlayerPool(tournament) ? detail.pool_registration_count : detail.entry_count;
  const max = capacityValue(tournament);
  const full = count != null && Number(count) >= Number(max);
  const state = !enabled
    ? "Director Registration Only"
    : !editable
      ? "Enabled · Tournament Locked"
      : future
        ? "Enabled · Opens Later"
        : expired
          ? "Enabled · Window Closed"
          : full
            ? "Enabled · Full"
            : "Enabled · Registration Open";
  return `<div class="director-player-registration"><div class="director-reg-summary"><span class="player-reg-status ${enabled && available ? (full ? "full" : "open") : ""}">${html(state)}</span><strong>${html(count ?? "—")} / ${html(max)} ${title(capacityUnit(tournament.format))}</strong></div>
    <p>${enabled ? "Confirmed players can discover this opted-in tournament when registration is open. Disabling player access prevents new self-registration without withdrawing existing entries or changing director registration." : "Keep entries director-managed, or enable authenticated players to register themselves during the configured window. This does not publish the roster, collect money, or check players in."}</p>
    ${facts([
      ["Registration Opens", dateText(opens, event.time_zone)],
      ["Registration Closes", dateText(closes, event.time_zone)],
    ])}
    ${!enabled && !editable ? '<p class="competition-hint">Enable is unavailable until the event is scheduled and the tournament is editable and unseeded.</p>' : `<form data-player-reg-setting data-event="${html(event.id)}" data-tournament="${html(tournament.id)}" data-revision="${html(tournament.revision)}" data-enabled="${!enabled}"><div class="competition-actions"><button class="entry-button ${enabled ? "secondary" : "primary"}" type="submit">${enabled ? "Disable Player Registration" : "Enable Player Registration"}</button></div><p class="registration-message" role="status"></p></form>`}
    <div class="competition-actions">${routeLink("View Participants", base + "/" + event.id + "/tournaments/" + tournament.id + "/participants")}<button type="button" class="entry-button secondary" data-player-reg-director-refresh>Refresh Registration Status</button></div></div>`;
}
export function competitionPage(route, operations, workspace, states, roles, filters) {
  const { view, eventId, tournamentId, participantId } = route;
  const path = base + "/" + eventId,
    tp = path + "/tournaments/" + tournamentId;
  const detail = operations.eventDetail || operations.record,
    e = detail?.event,
    t = detail?.tournament;
  if (view === "dashboard")
    return competitionDashboard(
      operations,
      filters,
      Boolean(workspace?.organizations?.length && workspace?.stateCodes?.length)
    );
  if (view === "new_event")
    return `${back("All Events", base)}${hero("Create Event", "Configure the event, location and schedule.")}${
      workspace?.organizations?.length
        ? eventCreateForm(
            workspace.organizations,
            states.filter(([code]) => workspace.stateCodes.includes(code)),
            roles
          )
        : empty("Event creation requires an active organization membership.")
    }`;
  if (view === "history") return renderMatchHistory(eventId, tournamentId, operations.history);
  if (view === "bracket") return competitionBracketPage(tp, operations.bracket);
  if (view === "boards") return renderBoardFloor(eventId, operations.floor, operations.invite);
  if (view === "rounders") return renderRounders(eventId, tournamentId, operations.rounders);
  if (view === "repairs")
    return renderRepairWorkspace(eventId, tournamentId, operations.repairs, {
      candidates: operations.candidates,
      candidateError: operations.candidateError,
      search: filters.search,
    });
  if (!e) return empty("This event is unavailable.");
  if (view === "event") return competitionDetailView(detail, roles, filters.offset);
  const editable = ["draft", "scheduled"].includes(e.status);
  const tournamentEditable = editable && t?.status === "draft";
  if (view === "edit_event" && editable)
    return (
      back("Back to Event", path) + hero("Edit Event", e.name) + eventCreateForm([], [], roles, e)
    );
  if (view === "new_tournament" && editable)
    return back("Back to Event", path) + hero("Create Tournament", e.name) + tournamentForm(e);
  if (view === "edit_tournament" && tournamentEditable)
    return back("Back to Tournament", tp) + hero("Edit Tournament", t.name) + tournamentForm(e, t);
  if (view === "schedule_event" && e.status === "draft")
    return (
      back("Back to Event", path) +
      hero("Schedule Event", e.name) +
      transitionForm("schedule_event", e, null, "Schedule Event", path)
    );
  if (view === "cancel_event" && editable)
    return (
      back("Back to Event", path) +
      hero("Cancel Event", e.name) +
      transitionForm("cancel_event", e, null, "Cancel Event", path)
    );
  if (view === "cancel_tournament" && tournamentEditable)
    return (
      back("Back to Tournament", tp) +
      hero("Cancel Tournament", t.name) +
      transitionForm("cancel_tournament", e, t, "Cancel Tournament", tp)
    );
  if (view === "tournament" && t)
    return (
      back("Back to Event", path) +
      hero(
        t.name,
        e.name,
        tournamentEditable
          ? routeLink("Edit Tournament", tp + "/edit", "primary") +
              routeLink("Cancel Tournament", tp + "/cancel", "danger")
          : "",
        t.status
      ) +
      stats([
        [
          usesPlayerPool(t)
            ? "Registered Players"
            : t.format === "fixed_doubles"
              ? "Teams"
              : "Players",
          usesPlayerPool(t) ? detail.pool_registration_count : detail.entry_count,
          "red",
        ],
        [capacityLabel(t), capacityValue(t), "blue"],
        ["Event Boards", detail.board_count],
      ]) +
      panel("Player Registration", playerRegistrationControl(e, t, detail)) +
      spectatorPublicationControl(e, t) +
      panel(
        "Tournament Details",
        facts([
          ["Format", title(t.format)],
          ["Bracket", title(t.elimination) + " Elimination"],
          ["Minimum to Launch", `${registrationMinimum(t.format)} ${capacityUnit(t.format)}`],
          ["Seeding", title(t.seeding_method)],
          ["Venue", [e.venue, e.city, e.state].filter(Boolean).join(" · ")],
          ["Starts", dateText(t.starts_at || e.starts_at, e.time_zone)],
          ["Ends", dateText(t.ends_at || e.ends_at, e.time_zone)],
          [
            "Registration Opens",
            dateText(t.registration_opens_at || e.registration_opens_at, e.time_zone),
          ],
          [
            "Registration Closes",
            dateText(t.registration_closes_at || e.registration_closes_at, e.time_zone),
          ],
          ["Entry Fee", t.entry_fee_enabled ? money(t.entry_fee_cents) : "Not Listed"],
          ["Event Door Fee", money(e.door_fee_cents)],
        ]) + (t.description ? `<p class="comp-description">${html(t.description)}</p>` : "")
      ) +
      panel(
        "Player Eligibility",
        facts([
          ["Minimum CSR", t.csr_min ?? "Any"],
          ["Maximum CSR", t.csr_max ?? "Any"],
          ["Minimum PPR", t.ppr_min ?? "Any"],
          ["Maximum PPR", t.ppr_max ?? "Any"],
        ]) +
          (ratingRestricted(t)
            ? '<p class="competition-hint">Each player must satisfy every limit using official ratings in the relevant discipline, with at least 10 completed games. Unrated players cannot register for a restricted tournament.</p>'
            : '<p class="competition-hint">No rating restrictions. Unrated and provisional players may register.</p>')
      ) +
      (["ready", "live"].includes(t.status)
        ? panel(
            "Tournament Control",
            (t.frozen
              ? '<p class="competition-hint">Tournament paused. Tablets and new assignments are blocked.</p>'
              : "") +
              renderTournamentControl(e.id, t) +
              routeLink("Board Control", path + "/boards")
          )
        : "") +
      (detail.bracket_generated && ["ready", "live", "completed"].includes(t.status)
        ? panel("Disputed Results", routeLink("Repair Review", tp + "/repairs"))
        : "") +
      (typeof t.player_registration_enabled === "boolean"
        ? ""
        : panel("Participants", routeLink("View Participants", tp + "/participants", "primary"))) +
      (["singles_swap", "doubles_swap"].includes(t.format)
        ? panel(
            "Rounders",
            routeLink(
              detail.rounders_started ? "View Rounders" : "Configure Rounders",
              tp + "/rounders",
              "primary"
            ) +
              (detail.bracket_generated
                ? routeLink("View Elimination Bracket", tp + "/bracket")
                : "")
          )
        : seedPreparationPanel(e, t, detail.seed_plan, detail.bracket_generated))
    );
  const rosterPath = (tournamentId ? tp : path) + "/participants";
  const fixedDoubles = t?.format === "fixed_doubles";
  const playerPool = usesPlayerPool(t);
  const registration = registrationAvailable(e, t) && !(playerPool && detail.entry_count > 0);
  if (view === "add_participant" && registration) {
    const candidates = operations.candidates || [];
    const searched = (filters.search || "").length >= 2;
    const selection = fixedDoubles ? operations.teamSelection || [] : [];
    return (
      back("Back to Participants", rosterPath) +
      hero(fixedDoubles ? "Register a Team" : "Register a Player", t.name) +
      (fixedDoubles
        ? teamSelectionPanel(e, t, selection)
        : playerPool
          ? '<p class="competition-hint">Register players individually. Pairing takes place after check-in.</p>'
          : "") +
      panel(
        fixedDoubles ? "Find Teammates" : "Find a Player",
        `<form id="directorFilterForm" class="comp-filter roster-filter"><label>Player Name or Username<input type="search" name="search" minlength="2" maxlength="80" value="${html(filters.search || "")}" placeholder="Start typing a name" required></label><button class="entry-button primary">Search</button></form>
        <p class="competition-hint">Search confirmed players by name or username. Public profile visibility does not affect director registration.${ratingRestricted(t) ? " Only players meeting the official CSR/PPR restrictions are returned." : ""}</p>
        ${operations.candidateError ? empty("Unable to search players. Registration may be locked; refresh the tournament.") : candidates.map((r) => `<article class="admin-record comp-roster-row"><div><strong>${html(r.display_name)}</strong><small>${html([r.username ? "@" + r.username : "", r.city, r.state].filter(Boolean).join(" · "))}</small></div>${fixedDoubles ? `<button type="button" class="entry-button ${selection.some((p) => p.id === r.id) ? "secondary" : "primary"}" data-team-select="${html(r.id)}" ${selection.length >= 2 || selection.some((p) => p.id === r.id) ? "disabled" : ""}>${selection.some((p) => p.id === r.id) ? "Selected" : "Select Player"}</button>` : registrationAction("register", "Register", e, t, r.id, "primary")}</article>`).join("") || (searched ? empty(ratingRestricted(t) ? "No eligible players match your search. Official ratings are required." : "No available players match your search.") : "")}
        ${candidates.length === 25 ? '<p class="competition-hint">Showing 25 results. Refine your search to find another player.</p>' : ""}`
      )
    );
  }
  if (view === "participant") {
    const r = detail.roster?.find((x) => x.id === participantId && x.has_profile);
    return (
      back("Back to Participants", rosterPath) +
      (r
        ? hero(r.display_name, [r.city, r.state].filter(Boolean).join(", ")) +
          panel(
            "Competition Profile",
            facts([
              ["Entry", r.entry_name],
              ["Registration", r.status ? title(r.status) : null],
              ["Seed", r.seed],
              ["CSR", "Not Available"],
              ["PPR", "Not Available"],
            ]) +
              '<p class="competition-hint">Official ratings and statistics will appear when recorded competition results are available.</p>'
          )
        : empty("Player profile is unavailable."))
    );
  }
  if (view === "roster")
    return (
      back(tournamentId ? "Back to Tournament" : "Back to Event", tournamentId ? tp : path) +
      hero("Participants", t?.name || e.name) +
      (t
        ? stats([
            [
              fixedDoubles ? "Active Teams" : "Active Players",
              playerPool ? detail.pool_registration_count : detail.entry_count,
              "red",
            ],
            ...(playerPool ? [["Checked In", detail.pool_checked_in_count]] : []),
            [capacityLabel(t), capacityValue(t), "blue"],
          ])
        : "") +
      panel(
        fixedDoubles ? "Team Roster" : playerPool ? "Player Pool" : "Player Roster",
        `${registration ? `<div class="competition-actions">${routeLink(fixedDoubles ? "Register Team" : "Register Player", rosterPath + "/add", "primary")}</div>` : ""}
        ${t ? `<p class="competition-hint director-roster-guidance">${registration ? (fixedDoubles ? "Register and check in intact teams. Withdraw a team before bracket play if needed." : "Register players, confirm arrivals with Check In, and withdraw unavailable players before bracket play.") : "Registration and check-in changes are unavailable at this stage."}${playerPool ? " Players enter individually; teams and matches are formed later." : ""}</p>` : ""}
        <form id="directorFilterForm" class="comp-filter roster-filter"><label>Search Players<input name="search" maxlength="80" value="${html(filters.search || "")}" placeholder="Player or team name"></label><button class="entry-button primary">Search</button></form>
  ${fixedDoubles ? teamRoster(detail, e, t, rosterPath, registration, filters) : ((detail.roster || []).map((r) => `<article class="admin-record comp-roster-row"><div><strong>${html(r.display_name)}</strong><small>${html([r.entry_name, r.city, r.state].filter(Boolean).join(" · "))}</small></div>${r.status ? pill(r.status) : ""}<div class="comp-roster-actions">${r.has_profile ? routeLink("View Profile", rosterPath + "/" + r.id) : "<span>Guest</span>"}${registration && r.status === "registered" ? registrationAction("check_in", "Check In", e, t, r.id, "primary") : ""}${registration && ["registered", "checked_in"].includes(r.status) ? registrationAction("withdraw", "Withdraw", e, t, r.id, "danger") : ""}</div></article>`).join("") || empty("No participants have registered.")) + pageNav(filters.offset || 0, detail.roster?.length || 0, detail.roster_count)}`
      )
    );
  return (
    back("Back to Event", path) +
    empty("This action is unavailable for the current competition status.")
  );
}
function seedPreparationPanel(event, tournament, plan, generated) {
  const supported =
    ["singles", "fixed_doubles", "blind_draw_doubles"].includes(tournament.format) &&
    ["random", "csr", "ppr", "manual"].includes(tournament.seeding_method);
  if (!supported)
    return panel("Seeding", empty("Swap qualification is not available in staging yet."));
  const available =
    event.status === "scheduled" && tournament.status === "registration" && !tournament.frozen;
  const attrs = (command, planId = "") =>
    `data-seed-command="${command}" data-event="${html(event.id)}" data-tournament="${html(tournament.id)}" data-plan="${html(planId)}"`;
  const action = (command, label, planId = "") =>
    `<form class="comp-registration-action" ${attrs(command, planId)}><button type="submit" class="entry-button primary">${label}</button><p class="registration-message" role="status"></p></form>`;
  const entries = plan?.entries || [];
  const manual = available && plan && !plan.locked && tournament.seeding_method === "manual";
  const rows = entries
    .map(
      (entry) =>
        `<article class="admin-record comp-roster-row"><div><strong>Seed ${html(entry.seed)} · ${html(entry.display_name)}</strong>${entry.solo ? "<small>Solo Slot — One Real Player</small>" : ""}</div>${manual ? `<label class="comp-manual-seed">New Seed<input type="number" name="seed_${html(entry.seed)}" aria-label="New seed for ${html(entry.display_name)}" min="1" max="${entries.length}" value="${html(entry.seed)}" required></label>` : ""}</article>`
    )
    .join("");
  const path = base + "/" + event.id + "/tournaments/" + tournament.id + "/bracket";
  return panel(
    "Seeding",
    (plan?.locked
      ? '<p class="competition-hint">Seeds are locked. ' +
        (generated
          ? "The bracket has been generated. The list below is the original locked seeding; approved player replacements appear in Repair Review and the current bracket."
          : "Generate the bracket from these locked seeds.") +
        "</p>"
      : `<p class="competition-hint">At least ${registrationMinimum(tournament.format)} ${capacityUnit(tournament.format)} must be checked in. Check in or withdraw every active competitor, then prepare and review a seed preview. No matches are created until bracket generation.</p>`) +
      (rows
        ? `<div class="competition-actions">${pill(plan.locked ? "locked" : "prepared")}</div>${manual ? `<form class="comp-registration-action" ${attrs("reorder", plan.id)}><p class="competition-hint">Assign each seed number exactly once. Save the order before locking.</p>${rows}<button type="submit" class="entry-button primary">Save Manual Seed Order</button><p class="registration-message" role="status"></p></form>` : rows}`
        : "") +
      (available && !plan?.locked
        ? `<div class="competition-actions">${action("prepare", plan ? "Regenerate Preview" : "Prepare Seed Preview")}${plan ? action("lock", "Lock Seeds", plan.id) : ""}</div>`
        : "") +
      (generated
        ? routeLink("View Bracket", path, "primary")
        : plan?.locked &&
            event.status === "scheduled" &&
            tournament.status === "ready" &&
            !tournament.frozen
          ? action("generate", "Generate Bracket")
          : "")
  );
}
export function manualSeedOrder(formData) {
  const values = [...formData].map(([key, value]) => ({
    old: Number(key.slice(5)),
    next: Number(value),
  }));
  const n = values.length;
  if (
    !n ||
    values.some((x) => !Number.isInteger(x.next) || x.next < 1 || x.next > n) ||
    new Set(values.map((x) => x.next)).size !== n
  )
    throw Error("Assign each seed number from 1 to " + n + " exactly once.");
  return values.sort((a, b) => a.next - b.next).map((x) => x.old);
}
function competitionBracketPage(path, graph) {
  if (!graph?.generated) return back("Tournament", path) + empty("No bracket has been generated.");
  const matches = graph.matches || [],
    layout = bracketLayout(matches);
  const name = (player, source) =>
    html(
      player ||
        (source
          ? (source.outcome === "winner" ? "Winner" : "Loser") + " of Match " + source.matchNumber
          : "Bye")
    );
  const label = (m) =>
    m.forfeitWinner
      ? "Final — Forfeit"
      : m.resolution === "bye"
        ? "Bye — Advanced"
        : m.resolution === "empty"
          ? "Empty — Skipped"
          : m.resolution === "reset_not_needed"
            ? "Reset Not Needed"
            : m.conditionalReset && m.status === "pending"
              ? "If Needed"
              : m.status === "final"
                ? "Final"
                : m.status === "ready"
                  ? "Ready"
                  : m.status === "live"
                    ? "Live"
                    : "Pending";
  return (
    back("Tournament", path) +
    hero(graph.tournament_name, graph.event_name) +
    '<p data-live-status role="status" class="competition-hint"></p>' +
    panel(
      "Elimination Bracket",
      facts([
        ["Format", graph.elimination === "double" ? "Double Elimination" : "Single Elimination"],
        ["Competitors", graph.competitor_count],
        ["Bracket Size", graph.field_size],
      ]) +
        '<p class="competition-hint">Scroll or zoom to explore the bracket. Dashed connections show loser destinations. Conditional championship reset appears only if needed.</p>' +
        '<label class="comp-bracket-zoom">Zoom <input type="range" data-comp-bracket-zoom min="35" max="125" value="100" aria-label="Bracket zoom"></label>' +
        `<div class="comp-bracket-viewport" tabindex="0" aria-label="Scrollable elimination bracket"><div class="comp-bracket-extent" style="width:${layout.width}px;height:${layout.height}px" data-width="${layout.width}" data-height="${layout.height}"><div class="comp-bracket-map" style="width:${layout.width}px;height:${layout.height}px"><strong class="comp-bracket-heading" style="top:20px">Upper Bracket</strong>${graph.elimination === "double" ? `<strong class="comp-bracket-heading" style="top:${layout.losersTop - 48}px">Lower Bracket</strong><strong class="comp-bracket-heading" style="top:20px;left:${layout.finalX}px">Championship</strong>` : ""}<svg class="comp-bracket-edges" width="${layout.width}" height="${layout.height}" aria-hidden="true">${layout.lines.map((l) => `<polyline class="${l.outcome === "loser" ? "comp-loser-edge" : ""}" points="${l.points}"/>`).join("")}</svg>${matches
          .map((m) => {
            const pos = layout.positions.get(m.id);
            const scored = ["final", "live"].includes(m.status);
            return `<article class="comp-bracket-node" style="left:${pos.x}px;top:${pos.y}px;width:${layout.cardW}px;height:${layout.cardH}px"><small>Match ${html(m.matchNumber)} · ${label(m)}</small><div><span>${name(m.a, m.sourceA)}</span>${scored ? `<b>${html(m.forfeitWinner ? (m.forfeitWinner === "a" ? "W" : "F") : m.scoreA)}</b>` : ""}</div><div><span>${name(m.b, m.sourceB)}</span>${scored ? `<b>${html(m.forfeitWinner ? (m.forfeitWinner === "b" ? "W" : "F") : m.scoreB)}</b>` : ""}</div></article>`;
          })
          .join("")}</div></div></div>`
    )
  );
}
// Shared client-side visibility gate; Postgres is authoritative for permissions, dates and locks.
export function registrationAvailable(event, tournament) {
  return Boolean(
    event?.status === "scheduled" &&
      ["draft", "registration"].includes(tournament?.status) &&
      !tournament.frozen &&
      ["singles", "fixed_doubles", ...poolFormats].includes(tournament.format)
  );
}
export const singlesRegistrationAvailable = (event, tournament) =>
  tournament?.format === "singles" && registrationAvailable(event, tournament);
const teamAction = (
  command,
  label,
  event,
  tournament,
  { players = [], entry = "" },
  kind = "primary"
) =>
  `<form class="comp-registration-action" data-registration-command="${html(command)}" data-team="true" data-event="${html(event.id)}" data-tournament="${html(tournament.id)}" data-player-a="${html(players[0]?.id)}" data-player-b="${html(players[1]?.id)}" data-entry="${html(entry)}"><button type="submit" class="entry-button ${kind}">${label}</button><p role="status" class="registration-message"></p></form>`;

function teamSelectionPanel(event, tournament, selection) {
  return panel(
    "Team Members",
    `<div class="comp-team-selection">${[0, 1]
      .map((i) => {
        const player = selection[i];
        return `<div class="comp-team-slot"><div><small>Player ${i + 1}</small><strong>${player ? html(player.display_name) : "Select a Player"}</strong></div>${player ? `<button class="entry-button secondary" type="button" data-team-remove="${html(player.id)}">Remove</button>` : ""}</div>`;
      })
      .join(
        ""
      )}</div>${selection.length === 2 ? teamAction("register", "Register Team", event, tournament, { players: selection }) : '<p class="competition-hint">Select two different confirmed players to register a team.</p>'}`
  );
}
function teamRoster(detail, event, tournament, path, registration, filters) {
  const teams = detail.team_roster || [];
  return (
    (teams
      .map(
        (team) =>
          `<article class="admin-record comp-team-row"><div class="comp-team-members">${(team.members || []).map((member) => `<div class="comp-team-member"><strong>${html(member.display_name)}</strong><small>${html([member.city, member.state].filter(Boolean).join(", "))}</small>${member.has_profile ? routeLink("View Profile", path + "/" + member.id) : "<span>Guest</span>"}</div>`).join("") || `<strong>${html(team.display_name)}</strong>`}</div>${pill(team.status)}<div class="comp-roster-actions">${registration && team.status === "registered" ? teamAction("check_in", "Check In Team", event, tournament, { entry: team.id }) : ""}${registration && ["registered", "checked_in"].includes(team.status) ? teamAction("withdraw", "Withdraw Team", event, tournament, { entry: team.id }, "danger") : ""}</div></article>`
      )
      .join("") || empty("No teams have registered.")) +
    pageNav(filters.offset || 0, teams.length, detail.team_roster_count)
  );
}
const registrationAction = (command, label, event, tournament, player, kind) =>
  `<form class="comp-registration-action" data-registration-command="${html(command)}" data-event="${html(event.id)}" data-tournament="${html(tournament.id)}" data-player="${html(player)}"><button type="submit" class="entry-button ${kind}">${label}</button><p role="status" class="registration-message"></p></form>`;
const eventKeys = [
  "organization_id",
  "venue_id",
  "state",
  "name",
  "event_tier",
  "venue",
  "venue_address",
  "city",
  "postal_code",
  "time_zone",
  "starts_local",
  "ends_local",
  "registration_opens_local",
  "registration_closes_local",
  "participant_capacity",
  "description",
];
const tournamentKeys = [
  "name",
  "format",
  "elimination",
  "seeding_method",
  "entry_capacity",
  "qualification_rounds",
  "pairing_method",
  "rounders_elimination_team_size",
  "round_limit",
  "starts_local",
  "ends_local",
  "registration_opens_local",
  "registration_closes_local",
  "csr_min",
  "csr_max",
  "ppr_min",
  "ppr_max",
  "description",
];
/** Build only the supported RPC fields, preserving the value of fees in integer cents. */
export function competitionFields(command, values) {
  const fields = Object.fromEntries(
    (command.endsWith("_event") && ["create_event", "edit_event"].includes(command)
      ? eventKeys
      : ["create_tournament", "edit_tournament"].includes(command)
        ? tournamentKeys
        : command.startsWith("cancel_")
          ? ["reason"]
          : []
    )
      .filter((k) => values.has(k))
      .map((k) => [k, String(values.get(k))])
  );
  if (["create_event", "edit_event"].includes(command) && values.has("venue_id")) {
    fields.save_venue = values.has("save_venue");
    fields.door_fee_cents = values.has("door_fee_enabled")
      ? feeCents(values.get("door_fee"), "door")
      : null;
  }
  if (["create_tournament", "edit_tournament"].includes(command)) {
    const cap = Number(fields.entry_capacity);
    const minimum = registrationMinimum(fields.format);
    const maximum = registrationLimit(fields.format, fields.rounders_elimination_team_size);
    if (fields.entry_capacity && (!Number.isInteger(cap) || cap < minimum || cap > maximum))
      throw Error(
        `Entry capacity must be a whole number from ${minimum} to ${maximum} ${capacityUnit(fields.format)} for this format (launch limit).`
      );
    fields.entry_fee_enabled = values.has("entry_fee_enabled");
    fields.entry_fee_cents = fields.entry_fee_enabled
      ? feeCents(values.get("entry_fee"), "entry")
      : 0;
    for (const metric of ["csr", "ppr"]) {
      if (
        fields[metric + "_min"] &&
        fields[metric + "_max"] &&
        Number(fields[metric + "_min"]) > Number(fields[metric + "_max"])
      )
        throw Error("Minimum " + metric.toUpperCase() + " must not exceed maximum.");
    }
  }
  return fields;
}
function feeCents(value, label) {
  const fee = Number(value || 0);
  if (
    !Number.isFinite(fee) ||
    fee < 0 ||
    fee > 10000 ||
    Math.abs(fee * 100 - Math.round(fee * 100)) > 1e-6
  )
    throw Error("Enter a valid " + label + " fee.");
  return Math.round(fee * 100);
}
