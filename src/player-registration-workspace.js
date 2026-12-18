import {
  loadPlayerRegistrationOptions,
  loadMyPlayerRegistrations,
  loadMyRegistrationNotices,
  registerAsPlayer,
  markRegistrationNoticeRead,
} from "./player-registration-service.js";

const PAGE_SIZE = 25;
const tabs = [
  ["find", "Find Tournaments"],
  ["mine", "My Tournaments"],
  ["notices", "Notifications"],
];
const formats = {
  singles: "Singles",
  fixed_doubles: "Fixed Doubles",
  blind_draw_doubles: "Blind Draw Doubles",
  singles_swap: "Singles Swap",
  doubles_swap: "Doubles Swap",
};
const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c]
  );
const title = (value) =>
  String(value || "")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
const money = (cents) =>
  cents == null
    ? "Not Listed"
    : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
        Number(cents) / 100
      );
const date = (value, zone) => {
  if (!value) return "Not Set";
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: zone || "UTC",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(new Date(value));
  } catch {
    return "Date Unavailable";
  }
};
const disabled = (state) => (state ? " disabled" : "");
const btn = (label, action, value = "", kind = "secondary", inactive = false) =>
  `<button type="button" class="public-link ${kind}" data-player-reg-action="${action}" data-value="${escape(value)}"${disabled(inactive)}>${escape(label)}</button>`;
const facts = (pairs) =>
  `<dl class="player-reg-facts">${pairs
    .map(([label, value]) => `<div><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`)
    .join("")}</dl>`;
const range = (min, max) =>
  min == null && max == null
    ? "Any"
    : min == null
      ? `Up to ${max}`
      : max == null
        ? `${min}+`
        : `${min}–${max}`;
const unit = (r) => (r.format === "fixed_doubles" ? "Teams" : "Players");
const freeSlots = (r) => Math.max(0, Number(r.entry_capacity) - Number(r.registered_count));
const eligibility = (r) => [r.csr_min, r.csr_max, r.ppr_min, r.ppr_max].some((v) => v != null);
const stateLabel = (r) =>
  r.already_registered ? "Registered" : freeSlots(r) === 0 ? "Full" : "Open";
const capacity = (r) => {
  const count = Number(r.registered_count),
    max = Number(r.entry_capacity);
  const pct = Number.isFinite(count / max) ? Math.max(0, Math.min(100, (100 * count) / max)) : 0;
  return `<div class="player-reg-capacity"><div><strong>${escape(count)} / ${escape(max)} ${unit(r)}</strong><span>${escape(freeSlots(r))} Available</span></div><progress value="${pct}" max="100" aria-label="Registration capacity"></progress></div>`;
};
const panel = (label, content) =>
  `<section class="panel member-panel player-reg-panel"><h2>${label}</h2>${content}</section>`;
const message = (copy, kind = "info") =>
  copy
    ? `<p class="player-reg-message ${kind}" role="${kind === "error" ? "alert" : "status"}">${escape(copy)}</p>`
    : "";

function optionCard(r) {
  const status = stateLabel(r);
  return `<article class="player-reg-card"><div class="player-reg-card-top"><span class="player-reg-format">${escape(formats[r.format] || title(r.format))}</span><span class="player-reg-status ${status.toLowerCase()}">${status}</span></div>
    <h3>${escape(r.tournament_name)}</h3><p class="player-reg-event">${escape(r.event_name)}</p>
    <p>${escape([r.event_city, r.state].filter(Boolean).join(", "))}</p>
    <p class="player-reg-date">${escape(date(r.starts_at, r.time_zone))}</p>
    ${facts([
      ["Entry Fee", r.entry_fee_enabled ? money(r.entry_fee_cents) : "Not Listed"],
      ["Door Fee", money(r.door_fee_cents)],
    ])}
    ${capacity(r)}
    ${btn(status === "Registered" ? "View My Tournaments" : status === "Full" ? "View Details" : "Review & Register", status === "Registered" ? "tab" : "review", status === "Registered" ? "mine" : r.tournament_id, status === "Open" ? "primary" : "secondary")}
  </article>`;
}
function pagination(s) {
  if (s.offset === 0 && s.items.length < PAGE_SIZE) return "";
  const count = s.items.length;
  return `<div class="player-reg-page">${btn("Previous", "page", -1, "secondary", s.offset === 0 || s.loading)}<span>${count ? `Showing ${s.offset + 1}–${s.offset + count}` : "No Results on This Page"}</span>${btn("Next", "page", 1, "secondary", count < PAGE_SIZE || s.loading)}</div>`;
}
function review(s) {
  const r = s.review,
    partner = s.partner,
    isDoubles = r.format === "fixed_doubles";
  const change =
    !s.uncertain && (s.blocked || freeSlots(r) === 0)
      ? btn("Refresh Tournament Details", "refresh", "", "primary", s.busy)
      : "";
  const partnerUI = isDoubles
    ? panel(
        "Doubles Partner",
        `
    <p>Choose a different discoverable player by name or state. Registering creates a team for both of you and sends your partner an in-app notification. Both players must meet the eligibility requirements.</p>
    ${
      partner
        ? `<div class="player-reg-selected"><div><strong>${escape(partner.display_name)}</strong><span>${escape(partner.state || "State Not Listed")}</span></div>${btn("Change Partner", "clear-partner", "", "secondary", s.busy || s.blocked)}</div>`
        : `
    <form class="member-search player-reg-search" data-player-reg-search="partner"><label>Partner Name or State<input class="field" name="search" type="search" minlength="2" maxlength="80" value="${escape(s.partnerSearch)}" required placeholder="Search by name or state"${disabled(s.busy || s.blocked)}></label><button type="submit" class="public-link primary"${disabled(s.partnerLoading || s.busy || s.blocked)}>Search</button></form>
    ${s.partnerLoading ? message("Searching players…") : s.partnerError ? message(s.partnerError, "error") : s.partnerSearched ? (s.partners.length ? `<div class="player-reg-partners">${s.partners.map((p) => `<div class="player-reg-selected"><div><strong>${escape(p.display_name)}</strong><span>${escape(p.state || "State Not Listed")}</span></div>${btn("Select " + p.display_name, "partner", p.id, "secondary", s.busy || s.blocked)}</div>`).join("")}</div>` : message("No discoverable players match your search.")) : ""}`
    }
  `
      )
    : "";
  return `<div class="player-reg-review"><div class="player-reg-back">${btn("Back to Tournaments", "back", "", "secondary", s.busy)}</div>
    ${panel(
      "Review Registration",
      `<div class="player-reg-review-heading"><span class="player-reg-format">${escape(formats[r.format] || title(r.format))}</span><h3>${escape(r.tournament_name)}</h3><p>${escape(r.event_name)} · ${escape([r.event_city, r.state].filter(Boolean).join(", "))}</p></div>
      ${facts([
        ["Starts", date(r.starts_at, r.time_zone)],
        ["Ends", date(r.ends_at, r.time_zone)],
        ["Registration Opens", date(r.opens_at, r.time_zone)],
        ["Registration Closes", date(r.closes_at, r.time_zone)],
        ["Bracket", title(r.elimination) + " Elimination"],
        ["Entry Fee", r.entry_fee_enabled ? money(r.entry_fee_cents) : "Not Listed"],
        ["Event Door Fee", money(r.door_fee_cents)],
        ["CSR Range", range(r.csr_min, r.csr_max)],
        ["PPR Range", range(r.ppr_min, r.ppr_max)],
        ...(r.round_limit != null ? [["Round Limit", r.round_limit]] : []),
        ...(r.qualification_rounds != null
          ? [
              ["Qualification Rounds", r.qualification_rounds],
              ["Pairing", title(r.pairing_method)],
              ["Elimination Team Size", r.rounders_elimination_team_size],
            ]
          : []),
        ["Seeding", title(r.seeding_method)],
      ])}${capacity(r)}
      <p class="player-reg-note">${eligibility(r) ? "Official ratings and at least 10 completed games in the relevant discipline are required. Both doubles partners must qualify." : "No rating restrictions listed."} ${isDoubles ? "One registration reserves one team." : "Register as an individual."} Fees are informational; payment and check-in are not completed here.</p>`
    )}
    ${partnerUI}
    ${panel(
      "Confirm Registration",
      `${message(s.error, "error")}${change}<p>${s.uncertain ? "Check My Tournaments to verify the outcome before starting a new registration." : s.blocked ? "Review the refreshed details and explicitly confirm again. Nothing will be submitted automatically." : freeSlots(r) === 0 ? "This tournament is full. Refresh to check availability." : "Confirm only after reviewing the tournament details above."}</p>
    ${btn(s.busy ? "Submitting…" : isDoubles ? "Confirm Team Registration" : "Confirm Registration", "confirm", "", "primary", s.busy || s.blocked || freeSlots(r) === 0 || (isDoubles && !partner))}
    ${s.uncertain ? btn("Check My Tournaments", "tab", "mine", "secondary", s.busy) : ""}`
    )}
  </div>`;
}
export function renderRegistrationWorkspace(s = initialState()) {
  const navigation = `<nav class="player-reg-tabs" aria-label="Tournament registration">${tabs.map(([id, label]) => `<button type="button" class="${s.tab === id ? "active" : ""}" aria-pressed="${s.tab === id}" data-player-reg-action="tab" data-value="${id}"${disabled(s.busy)}>${label}</button>`).join("")}</nav>`;
  if (s.review) return navigation + review(s);
  let content;
  if (s.loading)
    content = message("Loading " + (s.tab === "notices" ? "notifications" : "tournaments") + "…");
  else if (s.error) content = message(s.error, "error") + btn("Retry", "refresh");
  else if (s.tab === "find")
    content = s.items.length
      ? `<div class="player-reg-card-grid">${s.items.map(optionCard).join("")}</div>`
      : message(
          s.search
            ? "No open tournaments match your search."
            : "No tournaments are currently available for player registration."
        );
  else if (s.tab === "mine")
    content = s.items.length
      ? `<div class="player-reg-history">${s.items.map((r) => `<article class="player-reg-card"><div class="player-reg-card-top"><span class="player-reg-format">${escape(formats[r.format] || title(r.format))}</span><span class="player-reg-status ${r.registration_status === "withdrawn" ? "full" : "registered"}">${escape(title(r.registration_status))}</span></div><h3>${escape(r.tournament_name)}</h3><p class="player-reg-event">${escape(r.event_name)}</p><p>${escape(date(r.starts_at, r.time_zone))}</p>${r.partner_name ? `<p>Partner: <strong>${escape(r.partner_name)}</strong></p>` : ""}<p>Tournament: ${escape(title(r.tournament_status))}</p></article>`).join("")}</div>`
      : message("You have no tournament registrations yet.") +
        btn("Find Tournaments", "tab", "find", "primary");
  else
    content = s.items.length
      ? `<div class="player-reg-notices">${s.items.map((n) => `<article class="player-reg-card ${n.read_at ? "" : "unread"}"><div class="player-reg-card-top"><span class="player-reg-status ${n.read_at ? "" : "registered"}">${n.read_at ? "Read" : "Unread"}</span><span>${escape(date(n.created_at, "UTC"))}</span></div><h3>Doubles Team Registration</h3><p><strong>${escape(n.actor_name)}</strong> registered you as a partner for <strong>${escape(n.tournament_name)}</strong> at ${escape(n.event_name)}.</p>${n.read_at ? "" : btn("Mark as Read", "read", n.id, "secondary", s.busy)}${btn("View My Tournaments", "tab", "mine", "secondary", s.busy)}</article>`).join("")}</div>`
      : message("No partner registration notifications yet.");
  const search =
    s.tab === "find"
      ? `<form class="member-search player-reg-search" data-player-reg-search="tournaments"><label>Search Tournaments<input class="field" name="search" type="search" maxlength="80" value="${escape(s.search)}" placeholder="Event, tournament or state"></label><button class="public-link primary" type="submit"${disabled(s.loading)}>Search</button></form>`
      : "";
  return (
    navigation +
    message(s.message, s.messageKind) +
    panel(
      tabs.find(([id]) => id === s.tab)?.[1] || "Tournaments",
      search +
        content +
        pagination(s) +
        `<div class="player-reg-refresh">${btn("Refresh", "refresh", "", "secondary", s.loading || s.busy)}</div>`
    )
  );
}

function initialState() {
  return {
    tab: "find",
    search: "",
    offset: 0,
    items: [],
    loading: true,
    error: "",
    message: "",
    messageKind: "info",
    review: null,
    partner: null,
    partners: [],
    partnerSearch: "",
    partnerSearched: false,
    partnerLoading: false,
    partnerError: "",
    blocked: false,
    uncertain: false,
    busy: false,
  };
}

// The workspace holds only transient, actor-scoped server reads. A review is
// a frozen snapshot; background reads can never replace its confirmation token.
export function createRegistrationWorkspace({ getClient, onChange, onRegistered = () => {} }) {
  let actor = null,
    generation = 0,
    request = 0,
    s = initialState();
  const current = (g, a) => g === generation && a === actor && Boolean(actor);
  const emit = () => onChange();
  async function load({ tab = s.tab, offset = s.offset, search = s.search, feedback = "" } = {}) {
    if (!actor || s.busy) return;
    const g = generation,
      a = actor,
      seq = ++request;
    Object.assign(s, {
      tab,
      offset,
      search,
      items: [],
      loading: true,
      review: null,
      partner: null,
      error: "",
      message: feedback,
      messageKind: "info",
      blocked: false,
      uncertain: false,
    });
    emit();
    try {
      const client = await getClient(a);
      if (!current(g, a) || seq !== request) return;
      const rows =
        tab === "find"
          ? await loadPlayerRegistrationOptions(client, { search, offset })
          : tab === "mine"
            ? await loadMyPlayerRegistrations(client, offset)
            : await loadMyRegistrationNotices(client, offset);
      if (current(g, a) && seq === request) s.items = rows;
    } catch {
      if (current(g, a) && seq === request)
        s.error = "Unable to load registration information. Please refresh.";
    } finally {
      if (current(g, a) && seq === request) {
        s.loading = false;
        emit();
      }
    }
  }
  function sync(id) {
    if (id === actor) return;
    actor = id;
    generation++;
    request++;
    s = initialState();
    if (id) {
      const g = generation;
      queueMicrotask(() => {
        if (current(g, id)) void load();
      });
    }
  }
  async function searchPartners(term) {
    if (!actor || !s.review || s.review.format !== "fixed_doubles" || s.busy || s.blocked) return;
    const search = String(term).trim().slice(0, 80);
    if (search.length < 2) return;
    const g = generation,
      a = actor,
      seq = ++request;
    Object.assign(s, {
      partnerSearch: search,
      partners: [],
      partnerLoading: true,
      partnerSearched: true,
      partnerError: "",
      partner: null,
    });
    emit();
    try {
      const client = await getClient(a);
      if (!current(g, a) || seq !== request) return;
      const result = await client.rpc("public_player_directory", { p_search: search });
      if (result.error || !Array.isArray(result.data)) throw Error("Unavailable");
      if (current(g, a) && seq === request)
        s.partners = result.data
          .filter(
            (p) => p.id !== a && /^[0-9a-f-]{36}$/i.test(p.id) && typeof p.display_name === "string"
          )
          .slice(0, 25)
          .map(({ id, display_name, state }) => ({ id, display_name, state }));
    } catch {
      if (current(g, a) && seq === request) s.partnerError = "Unable to search players. Try again.";
    } finally {
      if (current(g, a) && seq === request) {
        s.partnerLoading = false;
        emit();
      }
    }
  }
  async function confirm() {
    if (
      !actor ||
      s.busy ||
      !s.review ||
      s.blocked ||
      freeSlots(s.review) === 0 ||
      (s.review.format === "fixed_doubles" && !s.partner)
    )
      return;
    const g = generation,
      a = actor,
      r = s.review,
      partnerId = r.format === "fixed_doubles" ? s.partner.id : null;
    s.busy = true;
    s.error = "";
    emit();
    try {
      const client = await getClient(a);
      if (!current(g, a)) return;
      const receipt = await registerAsPlayer(client, {
        eventId: r.event_id,
        tournamentId: r.tournament_id,
        configurationToken: r.configuration_token,
        partnerId,
      });
      if (!current(g, a)) return;
      s.busy = false;
      void onRegistered(client, a);
      await load({
        tab: "mine",
        offset: 0,
        feedback: receipt.changed
          ? "Registration confirmed by UCL."
          : "You are already registered for this tournament.",
      });
    } catch (error) {
      if (!current(g, a)) return;
      s.busy = false;
      const msg = String(error?.message || "");
      if (error?.code === "40001") {
        s.blocked = true;
        s.error =
          "Registration details changed. Refresh and review the updated tournament before confirming again.";
      } else if (
        error?.code === "22023" &&
        /rating requirements|already registered on another team|distinct doubles partner/i.test(msg)
      ) {
        s.error = /rating requirements/i.test(msg)
          ? "A player does not meet the official rating requirements. Check eligibility before registering."
          : "This partner is already registered or unavailable. Choose another player.";
      } else if (error?.code === "42501" && /partner unavailable/i.test(msg)) {
        s.error = "This partner is unavailable. Choose another player.";
      } else if (["22023", "42501"].includes(error?.code)) {
        s.blocked = true;
        s.error = /capacity/i.test(msg)
          ? "Registration capacity has been reached. Refresh to check availability."
          : "Registration is no longer available. Refresh the tournament details.";
      } else {
        s.blocked = true;
        s.uncertain = true;
        s.error = "Unable to confirm the outcome. Check My Tournaments before trying again.";
      }
      emit();
    }
  }
  async function markRead(id) {
    if (!actor || s.busy || s.tab !== "notices" || !s.items.some((n) => n.id === id && !n.read_at))
      return;
    const g = generation,
      a = actor;
    s.busy = true;
    s.message = "";
    emit();
    try {
      const client = await getClient(a);
      if (!current(g, a)) return;
      const receipt = await markRegistrationNoticeRead(client, id);
      if (current(g, a))
        s.items = s.items.map((n) => (n.id === id ? { ...n, read_at: receipt.read_at } : n));
    } catch {
      if (current(g, a)) {
        s.message = "Unable to mark notification as read. Try again.";
        s.messageKind = "error";
      }
    } finally {
      if (current(g, a)) {
        s.busy = false;
        emit();
      }
    }
  }
  function act(action, value) {
    if (!actor || s.busy) return;
    if (action === "tab" && tabs.some(([id]) => id === value))
      return load({ tab: value, offset: 0 });
    if (action === "page" && !s.review && !s.loading)
      return load({ offset: Math.max(0, s.offset + Number(value) * PAGE_SIZE) });
    if (action === "refresh")
      return load({
        offset: s.review ? 0 : s.offset,
        feedback: s.review ? "Review the updated tournament details before confirming again." : "",
      });
    if (action === "back") {
      // Never reopen a known stale card from the prior discovery snapshot.
      // A possibly committed network request is resolved through own history.
      if (s.uncertain)
        return load({
          tab: "mine",
          offset: 0,
          feedback: "Check your registrations before trying again.",
        });
      if (s.blocked)
        return load({
          tab: "find",
          offset: 0,
          feedback: "Review the refreshed tournament details before confirming again.",
        });
      ++request;
      s.review = null;
      s.error = "";
      emit();
      return;
    }
    if (action === "review" && s.tab === "find" && !s.loading) {
      const selected = s.items.find((x) => x.tournament_id === value && !x.already_registered);
      if (!selected) return;
      Object.assign(s, {
        review: Object.freeze({ ...selected }),
        partner: null,
        partners: [],
        partnerSearch: "",
        partnerLoading: false,
        partnerSearched: false,
        partnerError: "",
        blocked: false,
        uncertain: false,
        error: "",
      });
      emit();
      return;
    }
    if (action === "partner" && s.review && !s.blocked) {
      const selected = s.partners.find((p) => p.id === value);
      if (selected) {
        s.partner = selected;
        s.error = "";
        emit();
      }
      return;
    }
    if (action === "clear-partner" && !s.blocked) {
      s.partner = null;
      s.error = "";
      emit();
      return;
    }
    if (action === "confirm") return confirm();
    if (action === "read") return markRead(value);
  }
  function bind(root) {
    const g = generation,
      a = actor;
    const focus = (selector) => {
      const node = root.querySelector(selector);
      if (!node) return;
      if (!node.matches("button,input,select,a")) node.tabIndex = -1;
      node.focus();
    };
    root.querySelectorAll("[data-player-reg-action]").forEach((button) =>
      button.addEventListener("click", async () => {
        if (!current(g, a) || !button.isConnected) return;
        const { playerRegAction: action, value } = button.dataset;
        await act(action, value);
        if (!current(g, a)) return;
        if (action === "confirm")
          focus(s.error ? ".player-reg-message.error" : ".player-reg-message.info");
        else if (action === "tab") focus(".player-reg-tabs button.active");
        else if (action === "partner") focus('[data-player-reg-action="confirm"]');
        else if (action === "clear-partner") focus('[data-player-reg-search="partner"] input');
        else if (["review", "back", "refresh", "page"].includes(action))
          focus(".player-reg-panel h2");
        else if (action === "read")
          focus(s.message ? ".player-reg-message" : ".player-reg-notices .player-reg-card h3");
      })
    );
    root.querySelectorAll("[data-player-reg-search]").forEach((form) =>
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!current(g, a) || !form.isConnected) return;
        const term = String(new FormData(form).get("search") || "")
          .trim()
          .slice(0, 80);
        if (form.dataset.playerRegSearch === "partner") {
          await searchPartners(term);
          if (!current(g, a)) return;
          focus(
            s.partners.length
              ? '[data-player-reg-action="partner"]'
              : '[data-player-reg-search="partner"] input'
          );
        } else if (!s.busy && !s.review) {
          await load({ tab: "find", offset: 0, search: term });
          if (!current(g, a)) return;
          focus(".player-reg-panel h2");
        }
      })
    );
  }
  return { sync, bind, act, load, searchPartners, state: () => s };
}
