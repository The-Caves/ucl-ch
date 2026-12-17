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
const seedMethods = [
  ["random", "Random"],
  ["manual", "Manual"],
  ["csr", "CSR"],
  ["ppr", "PPR"],
  ["qualification", "Qualification Standings"],
];
const pairs = [
  ["", "Not Applicable"],
  ["random", "Random"],
  ["top_bottom", "Top / Bottom"],
  ["top_middle", "Top / Middle"],
  ["top_bottom_random", "Top / Bottom Random"],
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
  return `${editing ? "" : select("Organization", "organization_id", [["", "Choose Organization"], ...organizations.map((o) => [o.id, o.name])], "")}
  ${input("Event Name", "name", event.name, 'required minlength="2" maxlength="120"')}
  ${select("Event Level", "event_tier", levelOptions, event.event_tier || "local")}
  ${input("Venue", "venue", event.venue, 'required maxlength="160"')}
  ${input("Street Address", "venue_address", event.venue_address, 'maxlength="200"')}
  ${input("City", "city", event.city, 'required maxlength="100"')}
  ${editing ? `<label>State<input value="${html(event.state)}" disabled></label>` : select("State", "state", [["", "Choose State"], ...states], "")}
  ${input("ZIP Code", "postal_code", event.postal_code, 'maxlength="12"')}
  ${select("Venue Time Zone", "time_zone", zones, zone)}
  ${input("Start Date and Time", "starts_local", localDate(event.starts_at, zone), 'type="datetime-local" required')}
  ${input("End Date and Time", "ends_local", localDate(event.ends_at, zone), 'type="datetime-local"')}
  ${input("Registration Opens", "registration_opens_local", localDate(event.registration_opens_at, zone), 'type="datetime-local"')}
  ${input("Registration Closes", "registration_closes_local", localDate(event.registration_closes_at, zone), 'type="datetime-local"')}
  ${input("Player Capacity", "participant_capacity", event.participant_capacity, 'type="number" min="2" max="10000"')}
  ${description(event.description)}`;
};
export function eventCreateForm(organizations, states, roles) {
  return `<form id="uclEventDraftForm" class="entry-form competition-form" data-competition-command="create_event">${eventFields({}, organizations, states, roles)}${status()}${button("Save Event Draft")}</form>`;
}
const transition = (command, event, tournament, caption, reason = false) =>
  `<details class="competition-transition"><summary>${caption}</summary><form class="entry-form competition-form" data-competition-command="${command}" data-event="${html(event.id)}" data-tournament="${html(tournament?.id)}" data-revision="${html(tournament?.revision ?? event.revision)}">${reason ? '<label class="competition-wide">Reason<textarea name="reason" minlength="3" maxlength="1000" required rows="2"></textarea></label>' : '<p class="competition-wide">Scheduling is private. It does not publish the event or open registration.</p>'}${status()}${button(caption)}</form></details>`;
const tournamentForm = (
  event,
  t = {}
) => `<form class="entry-form competition-form" data-competition-command="${t.id ? "edit_tournament" : "create_tournament"}" data-event="${html(event.id)}" data-tournament="${html(t.id)}" data-revision="${html(t.revision)}">
${input("Tournament Name", "name", t.name, 'required minlength="2" maxlength="120"')}
${select("Format", "format", formats, t.format || "singles")}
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
${input("Entry Capacity", "entry_capacity", t.entry_capacity, 'type="number" min="2" max="10000"')}
${input("Entry Fee ($)", "entry_fee", t.entry_fee_cents == null ? "0.00" : (t.entry_fee_cents / 100).toFixed(2), 'type="number" min="0" max="10000" step=".01" required')}
${input("Round Limit (Optional)", "round_limit", t.round_limit, 'type="number" min="1" max="100"')}
<div class="competition-wide competition-swap" ${["singles_swap", "doubles_swap"].includes(t.format) ? "" : "hidden"}>
${input("Qualification Rounds", "qualification_rounds", t.qualification_rounds, 'type="number" min="1" max="20"')}
${select("Pairing Method", "pairing_method", pairs, t.pairing_method || "", false)}</div>
${description(t.description)}${status()}${button(t.id ? "Save Tournament" : "Add Tournament")}</form>`;
export function syncCompetitionForm(form) {
  const format = form.elements.namedItem("format");
  if (!format) return;
  const isSwap = ["singles_swap", "doubles_swap"].includes(format.value);
  const swap = form.querySelector(".competition-swap");
  swap.hidden = !isSwap;
  for (const name of ["qualification_rounds", "pairing_method"]) {
    const field = form.elements.namedItem(name);
    field.disabled = !isSwap;
    field.required = isSwap;
  }
  const seed = form.elements.namedItem("seeding_method");
  seed.querySelector('option[value="qualification"]').disabled = !isSwap;
  if (!isSwap && seed.value === "qualification") seed.value = "random";
}
export function competitionDetailView(detail, roles, offset = 0) {
  const e = detail.event,
    editable = ["draft", "scheduled"].includes(e.status);
  const panel = (heading, body) =>
    `<section class="admin-data-panel panel competition-panel"><h2>${heading}</h2>${body}</section>`;
  const tournaments = (detail.tournaments || [])
    .map(
      (
        t
      ) => `<article class="director-event-record"><div class="director-event-title"><div><strong>${html(t.name)}</strong><small>${html(title(t.format))} · ${html(title(t.elimination))} Elimination</small></div><span class="director-status ${html(t.status)}">${html(t.status)}</span></div>
  <div class="director-event-counts"><span><b>${html(t.entry_capacity ?? "—")}</b>Entry Capacity</span><span><b>$${(Number(t.entry_fee_cents || 0) / 100).toFixed(2)}</b>Entry Fee</span><span><b>${html(title(t.seeding_method))}</b>Seeding</span></div>
  ${editable && t.status === "draft" ? `<details><summary>Edit Tournament</summary>${tournamentForm(e, t)}</details>${transition("cancel_tournament", e, t, "Cancel Tournament", true)}` : ""}</article>`
    )
    .join("");
  const audit = (detail.audit || [])
    .map(
      (a) =>
        `<article class="admin-record"><div><strong>${html(title(a.action.replace(/^competition_/, "")))}</strong><small>${html(a.actor || "Unknown Actor")} · ${html(new Date(a.occurred_at).toLocaleString())}</small>${a.reason ? `<small>${html(a.reason)}</small>` : ""}</div></article>`
    )
    .join("");
  return `<a class="director-inline-link" href="#director/competition" data-action="entrydirectorpage:competition">← All Events</a>
  <section class="admin-data-panel panel competition-panel"><h2>${html(e.name)}</h2><div class="competition-summary"><span class="director-status ${html(e.status)}">${html(e.status)}</span><span>${html([e.venue, e.city, e.state].filter(Boolean).join(" · "))}</span><span>Private Staging</span></div><div class="director-event-counts"><span><b>${detail.tournament_count}</b>Tournaments</span><span><b>${detail.participant_count}</b>Participants</span><span><b>${detail.board_count}</b>Boards</span></div>
  ${editable ? `<details><summary>Edit Event Information</summary><form class="entry-form competition-form" data-competition-command="edit_event" data-event="${html(e.id)}" data-revision="${html(e.revision)}">${eventFields(e, [], [], roles)}${status()}${button("Save Event")}</form></details>${e.status === "draft" ? transition("schedule_event", e, null, "Schedule Event") : ""}${transition("cancel_event", e, null, "Cancel Event", true)}` : ""}</section>
  ${panel("Tournaments", `${editable ? `<details><summary>Add Tournament</summary>${tournamentForm(e)}</details>` : ""}${tournaments || '<p class="admin-empty">No tournaments configured.</p>'}<nav class="director-pagination">${offset ? '<button class="entry-button secondary" data-action="entrydirectoroffset:previous">Previous</button>' : ""}${offset + (detail.tournaments || []).length < detail.tournament_count ? '<button class="entry-button secondary" data-action="entrydirectoroffset:next">Next</button>' : ""}</nav>`)}
  ${panel("Recent Activity", audit || '<p class="admin-empty">No audit entries yet.</p>')}`;
}
const eventKeys = [
  "organization_id",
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
  "round_limit",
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
  if (["create_tournament", "edit_tournament"].includes(command)) {
    const fee = Number(values.get("entry_fee") || 0);
    if (
      !Number.isFinite(fee) ||
      fee < 0 ||
      fee > 10000 ||
      Math.abs(fee * 100 - Math.round(fee * 100)) > 1e-6
    )
      throw Error("Enter a valid entry fee.");
    fields.entry_fee_cents = Math.round(fee * 100);
  }
  return fields;
}
