import { followButton } from "./spectator-following.js";
import {
  eventCreateForm,
  competitionPage,
  eventStatusMetrics,
  directorEventRow,
} from "./competition-management.js";
import { BRAND } from "./brand.js";
import { CSR_LABEL, OPPR_LABEL } from "./metric-labels.js";
import { renderPlayerAvatar } from "./favorites.js";
import { formatLeagueDate } from "./public-discovery-utils.js";
import { renderRegistrationWorkspace } from "./player-registration-workspace.js";
// UCL entry and authenticated workspace UI. All data interpolated into HTML is escaped.
// Browser-local tournament data is a separate preview; no official scores or roles are implied.
const escapeHtml = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
const action = (label, id, kind = "primary") =>
  '<button type="button" class="entry-button ' +
  kind +
  '" data-action="' +
  escapeHtml(id) +
  '">' +
  escapeHtml(label) +
  "</button>";
export const UCL_LOGO_PATH = BRAND.logoPath;
const mark = '<img src="' + UCL_LOGO_PATH + '" alt="" class="entry-mark" width="60" height="60">';
const strongBrand = '<span class="entry-brand-word">UNITED <span>CORNHOLE</span> LEAGUE</span>';
export const STATES = Object.freeze([
  ["AL", "Alabama"],
  ["AK", "Alaska"],
  ["AZ", "Arizona"],
  ["AR", "Arkansas"],
  ["CA", "California"],
  ["CO", "Colorado"],
  ["CT", "Connecticut"],
  ["DE", "Delaware"],
  ["DC", "District of Columbia"],
  ["FL", "Florida"],
  ["GA", "Georgia"],
  ["HI", "Hawaii"],
  ["ID", "Idaho"],
  ["IL", "Illinois"],
  ["IN", "Indiana"],
  ["IA", "Iowa"],
  ["KS", "Kansas"],
  ["KY", "Kentucky"],
  ["LA", "Louisiana"],
  ["ME", "Maine"],
  ["MD", "Maryland"],
  ["MA", "Massachusetts"],
  ["MI", "Michigan"],
  ["MN", "Minnesota"],
  ["MS", "Mississippi"],
  ["MO", "Missouri"],
  ["MT", "Montana"],
  ["NE", "Nebraska"],
  ["NV", "Nevada"],
  ["NH", "New Hampshire"],
  ["NJ", "New Jersey"],
  ["NM", "New Mexico"],
  ["NY", "New York"],
  ["NC", "North Carolina"],
  ["ND", "North Dakota"],
  ["OH", "Ohio"],
  ["OK", "Oklahoma"],
  ["OR", "Oregon"],
  ["PA", "Pennsylvania"],
  ["RI", "Rhode Island"],
  ["SC", "South Carolina"],
  ["SD", "South Dakota"],
  ["TN", "Tennessee"],
  ["TX", "Texas"],
  ["UT", "Utah"],
  ["VT", "Vermont"],
  ["VA", "Virginia"],
  ["WA", "Washington"],
  ["WV", "West Virginia"],
  ["WI", "Wisconsin"],
  ["WY", "Wyoming"],
]);
const options = STATES.map(
  ([code, name]) => '<option value="' + code + '">' + name + "</option>"
).join("");
function center(content) {
  return (
    '<div class="entry-root"><div class="entry-ambient one"></div><div class="entry-ambient two"></div>' +
    content +
    "</div>"
  );
}
function compactHeader(label) {
  return (
    '<div class="entry-auth-brand">' +
    mark +
    "<div>" +
    strongBrand +
    '<span class="entry-overline">' +
    escapeHtml(label) +
    "</span></div></div>"
  );
}
// The logo path above is the replacement point for the final league logo.
const eyeIcon =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/></svg>';
function passwordField({
  name = "password",
  label = "Password",
  newPassword = false,
  requirements = false,
} = {}) {
  const id = "ucl-" + name;
  return (
    '<div class="entry-password-field"><label for="' +
    id +
    '">' +
    label +
    '</label><div class="entry-password-wrap"><input id="' +
    id +
    '" name="' +
    name +
    '" type="password" required minlength="' +
    (newPassword ? 12 : 1) +
    '" maxlength="256" autocomplete="' +
    (newPassword ? "new-password" : "current-password") +
    '" placeholder="' +
    (newPassword ? "At least 12 characters" : "Enter your password") +
    '"' +
    (requirements ? ' aria-describedby="ucl-password-help"' : "") +
    '><button type="button" class="entry-password-toggle" data-password-toggle="' +
    id +
    '" aria-label="Show ' +
    label.toLowerCase() +
    '" aria-pressed="false">' +
    eyeIcon +
    "</button></div>" +
    (requirements
      ? '<p id="ucl-password-help" class="entry-password-help">Use 12–256 characters. Choose a unique password or passphrase.</p>'
      : "") +
    "</div>"
  );
}
export function bindPasswordToggles(root) {
  for (const button of root.querySelectorAll("[data-password-toggle]")) {
    button.addEventListener("click", () => {
      const input = root.querySelector("#" + button.dataset.passwordToggle);
      if (!input) return;
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      button.setAttribute("aria-pressed", String(show));
      const label = button.getAttribute("aria-label").replace(/^(Show|Hide) /, "");
      button.setAttribute("aria-label", (show ? "Hide " : "Show ") + label);
    });
  }
}
export function entryView(mode = "landing", notice = "", directorIntent = false) {
  const message = notice
    ? '<div class="entry-message" role="status">' + escapeHtml(notice) + "</div>"
    : "";
  if (mode === "landing")
    return center(
      '<div class="entry-hero"><div class="entry-intro"><div class="entry-eyebrow">' +
        mark +
        ' <span>THE HOME OF CORNHOLE</span></div><h1>United Cornhole <em>League</em></h1><p class="entry-lead">Discover Tournaments and Follow Competitors.</p></div><div class="entry-options"><div class="entry-option"><span class="entry-option-kicker">YOUR PLAYER HUB</span><h2>Player Hub</h2><p>Access your profile, tournaments and performance.</p>' +
        action("Sign In", "entrylogin") +
        action("Create Account", "entryregister", "secondary") +
        '</div><div class="entry-option visitor"><span class="entry-option-kicker">NO ACCOUNT NEEDED</span><h2>Spectator Access</h2><p>Browse tournaments, brackets, scores and player profiles.</p>' +
        action("Continue as Spectator", "entryspectate", "ghost-light") +
        '</div></div><div class="entry-footer"><div class="entry-lower"><span>Running an event?</span> ' +
        action("Director Access and Applications", "entrydirector", "link") +
        '</div><p class="entry-disclaimer">UCL Staging · ' +
        action("Sample Competition", "entrypreview", "link") +
        action("Interactive QA Demo", "entrydemo", "link") +
        '</p></div></div><div class="entry-aside"><div class="entry-pitch-card"><span class="entry-card-kicker">BUILT FOR EVERY LEVEL</span><div class="entry-pitch-line"><strong>LOCAL</strong><span>Community Play</span></div><div class="entry-pitch-line"><strong>STATE</strong><span>Regional Competition</span></div><div class="entry-pitch-line"><strong>NATIONAL</strong><span>The Big Stage</span></div><div class="entry-pitch-foot">One place for players, directors and spectators.</div></div></div>'
    );
  if (mode === "confirmemail")
    return center(
      '<div class="entry-auth-layout"><div class="entry-auth-box confirmation-screen">' +
        compactHeader("EMAIL CONFIRMATION") +
        '<h1>Confirm Your Email</h1><p class="entry-auth-copy">Open the link in your confirmation email to activate your account. Once confirmed, return here and sign in.</p>' +
        (directorIntent
          ? "<p>Your director application will be submitted after your email is confirmed.</p>"
          : "") +
        message +
        '<div class="entry-director-actions">' +
        action("Continue to Sign In", directorIntent ? "entrydirectorlogin" : "entrylogin") +
        action("Resend Confirmation Email", "entryresend", "secondary") +
        '</div><div class="entry-auth-back">' +
        action("Back to UCL Home", "entrywelcome", "link") +
        "</div></div></div>"
    );
  const director = mode === "director",
    register = mode === "register",
    forgot = mode === "forgot",
    recover = mode === "updatepassword";
  const directorForm = directorIntent && !director && !recover;
  const heading = director
    ? "Director Access"
    : register
      ? directorForm
        ? "Create a Director Account"
        : "Create a Player Account"
      : forgot
        ? "Reset Your Password"
        : recover
          ? "Choose a New Password"
          : directorForm
            ? "Director Sign In"
            : "Sign In to UCL";
  const overline = director
    ? "DIRECTOR ACCESS"
    : register
      ? directorForm
        ? "DIRECTOR REGISTRATION"
        : "PLAYER REGISTRATION"
      : forgot
        ? "ACCOUNT RECOVERY"
        : recover
          ? "NEW PASSWORD"
          : directorForm
            ? "DIRECTOR ACCESS"
            : "WELCOME BACK";
  const copy = director
    ? "Apply for a local or state director role."
    : register
      ? directorForm
        ? "Create your account and submit your director application."
        : "Create an account to build your player profile and track your performance."
      : forgot
        ? "Enter your email address to receive a password reset link."
        : recover
          ? "Choose a new password for your UCL account."
          : "";
  const nameFields =
    '<div class="entry-name-grid"><label>First Name<input type="text" name="firstName" required maxlength="39" autocomplete="given-name" placeholder="First Name"></label><label>Last Name<input type="text" name="lastName" required maxlength="40" autocomplete="family-name" placeholder="Last Name"></label></div><div class="entry-name-grid"><label>State<select name="state" required autocomplete="address-level1"><option value="">Select State</option>' +
    options +
    '</select></label><label>City<input name="city" required maxlength="100" autocomplete="address-level2" placeholder="City"></label></div>';
  const directorFields =
    directorForm && register
      ? '<label>Requested Director Role<select name="requestedRole" required><option value="">Choose Role</option><option value="local">Local Director</option><option value="state">State Director</option></select></label><label>Tournament Experience<textarea name="directorStatement" required minlength="15" maxlength="1200" rows="3" placeholder="Describe Your Experience and Plans"></textarea></label><p class="entry-password-help">Your selected state is the state you are applying to direct. National appointments are managed by league administration.</p>'
      : "";
  const email =
    '<label>Email Address<input type="email" name="email" required maxlength="254" autocomplete="email" placeholder="you@example.com"></label>';
  const loginAction = directorForm ? "entrydirectorlogin" : "entrylogin",
    registerAction = directorForm ? "entrydirectorregister" : "entryregister";
  const guidance =
    register && directorForm
      ? '<section class="entry-director-guidance"><h2>After Creating Your Account</h2><ol><li>Confirm your email to submit your application.</li><li>Local roles are reviewed by state directors; state roles by national directors.</li><li>Receive approval before directing league events.</li></ol></section>'
      : "";
  const body = director
    ? '<div class="entry-director-actions">' +
      action("Sign In", "entrydirectorlogin") +
      action("Create Account to Apply", "entrydirectorregister", "secondary") +
      "</div>"
    : recover
      ? '<form id="uclUpdatePasswordForm" class="entry-form">' +
        passwordField({ label: "New Password", newPassword: true, requirements: true }) +
        passwordField({
          name: "confirmPassword",
          label: "Confirm New Password",
          newPassword: true,
        }) +
        '<button class="entry-button primary" type="submit">Update Password</button></form>'
      : forgot
        ? '<form id="uclResetForm" class="entry-form">' +
          email +
          '<button class="entry-button primary" type="submit">Send Reset Link</button></form>'
        : '<form id="uclAuthForm" class="entry-form" data-mode="' +
          (register ? "register" : "login") +
          '" data-audience="' +
          (directorForm ? "director" : "player") +
          '">' +
          (register ? nameFields : "") +
          directorFields +
          email +
          passwordField({ newPassword: register, requirements: register }) +
          (register
            ? passwordField({
                name: "confirmPassword",
                label: "Confirm Password",
                newPassword: true,
              })
            : "") +
          '<button class="entry-button primary" type="submit" id="uclAuthSubmit">' +
          (register ? "Create Account" : "Sign In") +
          "</button></form>";
  const links =
    director || recover
      ? ""
      : register
        ? action("Already Have an Account? Sign In", loginAction, "link")
        : forgot
          ? action("Back to Sign In", loginAction, "link")
          : action("Create an Account", registerAction, "link") +
            action("Forgot Password?", "entryforgot", "link");
  return center(
    '<div class="entry-auth-layout"><div class="entry-auth-box">' +
      compactHeader(overline) +
      "<h1>" +
      escapeHtml(heading) +
      "</h1>" +
      (copy ? '<p class="entry-auth-copy">' + escapeHtml(copy) + "</p>" : "") +
      message +
      body +
      guidance +
      (links ? '<div class="entry-auth-links">' + links + "</div>" : "") +
      '<div class="entry-auth-back">' +
      (directorForm ? action("← Back to Director Access", "entrydirector", "link") : "") +
      action("← Back to UCL Home", "entrywelcome", "link") +
      "</div></div></div>"
  );
}
export function leagueEventDraftView(workspace, roles = [], showDraftList = true) {
  if (!workspace) return "";
  const { organizations = [], stateCodes = [], drafts = [], error = "" } = workspace;
  const heading =
    '<section class="admin-data-panel panel entry-league-drafts competition-panel"><h2>Manage League Events</h2><p>Save private event drafts in UCL staging. Drafts are not published. Configure tournaments and scheduling here before registration and scoring are enabled.</p>';
  if (error)
    return (
      heading +
      '<p role="alert" class="entry-message">' +
      escapeHtml(error) +
      "</p>" +
      action("Refresh Account", "entryrefresh", "secondary") +
      "</section>"
    );
  if (!organizations.length || !stateCodes.length)
    return (
      heading +
      '<p class="entry-empty">An active organization owner or director membership and a valid league appointment are both required to create events. Contact UCL administration to finish access setup.</p>' +
      action("Refresh Account", "entryrefresh", "secondary") +
      "</section>"
    );
  const rows = drafts
    .map(
      (d) =>
        '<article class="entry-application-item"><div><strong>' +
        escapeHtml(d.name) +
        "</strong><small>" +
        escapeHtml([d.venue, d.city, d.state].filter(Boolean).join(" · ")) +
        "</small><small>" +
        escapeHtml(new Date(d.starts_at).toLocaleString()) +
        "</small></div>" +
        (d.id
          ? action("Manage Event", "entrydirectorevent:" + d.id, "secondary")
          : '<span class="entry-pill">Draft</span>') +
        "</article>"
    )
    .join("");
  return (
    heading +
    '<details class="competition-create"><summary>Create an Event Draft</summary>' +
    eventCreateForm(
      organizations,
      STATES.filter(([code]) => stateCodes.includes(code)),
      roles
    ) +
    "</details>" +
    (showDraftList
      ? '<div class="competition-saved"><h3>Saved Drafts</h3>' +
        (rows ||
          '<p class="entry-empty">No drafts in your authorized organizations and states yet.</p>') +
        "</div>"
      : "") +
    "</section>"
  );
}
export function accountView({
  profile,
  roles = [],
  applications = [],
  message = "",
  loading = false,
  draftWorkspace = null,
  adminOverview = null,
  isAdmin = false,
  qaSetup = null,
  adminPage = "overview",
  directorPage = "overview",
  directorDirectory = null,
  playerMode = false,
  playerCompetition = null,
  registrationWorkspace = undefined,
  playerStagingStats = null,
  playerRatingCandidate = null,
  playerPage = "home",
  playerDirectory = {},
  favoritesHtml = "",
  operations = null,
  directorFilters = {},
} = {}) {
  const queue = applications.filter((x) => !x.mine && x.status === "pending").slice(0, 35);
  const approvalQueue =
    '<section class="admin-data-panel panel" id="director-approvals"><h2>Director Applications</h2>' +
    (queue.length
      ? queue
          .map(
            (x) =>
              `<article class="admin-record"><div><strong>${escapeHtml(x.applicant_name || "Director Applicant")}</strong><small>${escapeHtml(roleTitle(x.requested_role))} · ${escapeHtml(x.state_code)} · Pending</small></div>${action("Review Application", "entryreview:" + x.id, "secondary")}</article>`
          )
          .join("")
      : '<p class="admin-empty">No pending applications in your approval scope.</p>') +
    "</section>";
  if (isAdmin)
    return adminWorkspaceView({
      profile,
      overview: adminOverview,
      queue: approvalQueue,
      message,
      qaSetup,
      page: adminPage,
    });
  if (roles.length && !playerMode)
    return directorWorkspaceView({
      profile,
      roles,
      operations,
      filters: directorFilters,
      draftWorkspace,
      page: directorPage,
      message,
    });
  return playerWorkspaceView({
    profile,
    roles,
    applications,
    message,
    playerCompetition,
    registrationWorkspace,
    playerStagingStats,
    playerRatingCandidate,
    page: playerPage,
    directory: playerDirectory,
    favoritesHtml,
  });
}

export const PLAYER_PAGES = ["home", "events", "players", "stats", "favorites", "profile"];
export function playerHeaderNav(current) {
  return (
    [
      ["home", "Dashboard"],
      ["events", "Tournaments"],
      ["players", "Players"],
      ["stats", "Statistics"],
      ["favorites", "Favorites"],
    ]
      .map(
        ([id, label]) =>
          `<button type="button" data-action="entryplayer:${id}"${current === id ? ' class="active" aria-current="page"' : ""}>${label}</button>`
      )
      .join("") + '<button type="button" data-action="entryfollowing">Following</button>'
  );
}

// Candidate history is owner-only and never used for official eligibility.
export function renderRatingCandidate(data) {
  if (data?.status === "reconciliation_required")
    return '<p class="admin-empty">Rating preview paused pending score reconciliation.</p>';
  if (!data?.ratings?.length)
    return '<p class="admin-empty">No candidate ratings yet. Completed tournaments with verified throws are processed separately from live scoring.</p>';
  const signed = (n) =>
    Number.isFinite(Number(n)) ? (Number(n) > 0 ? "+" : "") + Number(n).toFixed(2) : "—";
  const discipline = (d) => (d === "doubles" ? "Doubles" : "Singles");
  return (
    '<p class="competition-hint">Private staging preview · not official CSR or tournament eligibility. Candidate v1.</p>' +
    data.ratings
      .map(
        (r) =>
          `<article class="member-registration"><div><h3>${escapeHtml(discipline(r.discipline))} CSR ${escapeHtml(r.csr)}</h3><p>${escapeHtml(r.games)} rated games${r.provisional ? " · Provisional (under 10 games)" : ""}</p></div></article>`
      )
      .join("") +
    (data.tournaments || [])
      .map(
        (t) =>
          `<details class="live-rounder-wave"><summary>${escapeHtml(t.tournament_name)} · ${escapeHtml(discipline(t.discipline))} · ${escapeHtml(t.before_csr)} → ${escapeHtml(t.after_csr)}</summary><p>Team result: ${escapeHtml(signed(t.team_delta))} · Individual performance: ${escapeHtml(signed(t.individual_delta))}</p><div class="live-table-scroll"><table><thead><tr><th>Match</th><th>Result</th><th>Your PPR</th><th>Opponent PPR</th><th>Team</th><th>Individual</th></tr></thead><tbody>${(
            data.matches || []
          )
            .filter((m) => m.job_id === t.job_id && m.discipline === t.discipline)
            .map(
              (m) =>
                `<tr><td>${escapeHtml(m.match_number)}</td><td>${m.won ? "Win" : "Loss"}</td><td>${escapeHtml(m.ppr)}</td><td>${escapeHtml(m.opponent_ppr)}</td><td>${escapeHtml(signed(m.team_delta))}</td><td>${escapeHtml(signed(m.individual_delta))}</td></tr>`
            )
            .join("")}</tbody></table></div></details>`
      )
      .join("")
  );
}
// Authenticated competition records are intentionally never taken from the local simulator.
export function playerWorkspaceView({
  profile,
  roles = [],
  applications = [],
  message = "",
  playerCompetition = null,
  registrationWorkspace = undefined,
  playerStagingStats = null,
  playerRatingCandidate = null,
  page = "home",
  directory = {},
  favoritesHtml = "",
} = {}) {
  const name = escapeHtml(profile?.display_name || "UCL Member"),
    location = escapeHtml([profile?.city, profile?.state].filter(Boolean).join(", ")),
    jump = (label, id, kind = "primary") =>
      `<button class="public-link ${kind}" type="button" data-action="entryplayer:${id}">${label}</button>`,
    heading = (title, subtitle = "") =>
      `<header class="discovery-heading member-heading"><h1>${title}</h1>${subtitle ? `<p>${subtitle}</p>` : ""}</header>`,
    panel = (title, body) =>
      `<section class="panel member-panel"><h2>${title}</h2>${body}</section>`,
    empty = (copy) => `<p class="hub-empty member-empty">${copy}</p>`,
    identity = `<div class="member-person">${renderPlayerAvatar({ name: profile?.display_name })}<div><strong>${name}</strong><p>${location}</p></div></div>`;
  const rows = (playerCompetition || []).filter((r) => r.registration_status !== "withdrawn");
  const registrations = (items) =>
    items
      .map(
        (r) =>
          `<article class="member-registration"><div><h3>${escapeHtml(r.tournament_name)}</h3><p>${escapeHtml(r.event_name)}${r.partner_name ? " · Partner: " + escapeHtml(r.partner_name) : ""}</p><p>${escapeHtml(formatLeagueDate(String(r.starts_at || "").slice(0, 10)))}</p></div><span class="member-status">${escapeHtml(String(r.registration_status || "").replaceAll("_", " "))}</span></article>`
      )
      .join("");
  const myEvents = (items) =>
    playerCompetition === null
      ? empty("Unable to load your registrations. Refresh to retry.")
      : registrations(items) || empty("No tournament registrations yet.");
  const metrics = (labels) =>
    `<div class="stats3 member-stat-grid">${labels.map((label) => `<button class="statfeature" data-action="entryplayer:stats"><span class="statlabel">${label}</span><strong>—</strong></button>`).join("")}</div>`;
  const myApplications = applications.filter((x) => x.mine).slice(0, 5);
  const directorAccess =
    !roles.length && myApplications.length
      ? panel(
          "Director Applications",
          myApplications
            .map(
              (x) =>
                `<p class="member-application">${escapeHtml(roleTitle(x.requested_role))} · ${escapeHtml(x.state_code)} <strong>${escapeHtml(x.status)}</strong></p>`
            )
            .join("")
        )
      : "";
  let body;
  if (page === "players") {
    body = heading("Find Players") + renderStagingPlayers(directory);
  } else if (page === "events") {
    body = heading("Tournaments") + renderRegistrationWorkspace(registrationWorkspace);
  } else if (page === "stats") {
    body =
      heading("My Statistics", name) +
      metrics(["PPR", CSR_LABEL, "Win %"]) +
      panel(
        "Competition Performance",
        `<div class="member-metrics">${["Singles " + CSR_LABEL, "Doubles " + CSR_LABEL, OPPR_LABEL, "DPR", "Wins", "Losses", "Rounds", "4-Bagger %"].map((label) => `<div><span>${label}</span><strong>—</strong></div>`).join("")}</div>` +
          empty("Official league ratings are not published from private staging scores.")
      ) +
      panel(
        "Recorded Staging Results",
        playerStagingStats?.length
          ? playerStagingStats
              .map(
                (r) =>
                  `<article class="member-registration"><div><h3>${escapeHtml(r.discipline === "doubles" ? "Doubles" : "Singles")}</h3><p>${escapeHtml(r.games)} Games · ${escapeHtml(r.wins)} Wins · ${escapeHtml(r.losses)} Losses</p><p>${escapeHtml(r.recorded_rounds)} Scored Rounds · PPR ${r.ppr == null ? "—" : Number(r.ppr).toFixed(2)}</p></div></article>`
              )
              .join("")
          : empty("No recorded staging results yet.")
      ) +
      panel("Candidate CSR History", renderRatingCandidate(playerRatingCandidate)) +
      panel("Match History", empty("No official match history is connected to this account yet."));
  } else if (page === "favorites") {
    body =
      `<p class="member-preview-notice">QA preview favorites only. Official competition favorites are not connected yet.</p>` +
      favoritesHtml +
      `<div class="member-panel-actions">${action("Browse QA Preview", "entrymemberpreview", "secondary")}</div>`;
  } else if (page === "profile") {
    body =
      heading("My Profile") +
      panel(
        "Player Profile",
        identity + `<div class="member-panel-actions">${jump("View Statistics", "stats")}</div>`
      ) +
      panel(
        "Profile Visibility",
        empty(
          profile?.discoverable
            ? "Your name and state are visible in the public player directory. City visibility is restricted to authorized directors."
            : "Your profile is hidden from public player search."
        ) +
          `<div class="member-panel-actions">${action(profile?.discoverable ? "Hide My Public Profile" : "Show My Public Profile", "entrydiscoverability", "secondary")}</div>`
      ) +
      directorAccess +
      (!roles.length
        ? panel(
            "Director Access",
            `<div class="member-panel-actions">${action("Apply to Direct", "entryapply", "secondary")}</div>`
          )
        : "") +
      panel(
        "Account",
        `<div class="member-panel-actions">${action("Settings", "settings", "secondary")}${action("Sign Out", "entrysignout", "secondary")}</div>`
      );
  } else {
    body =
      heading("Welcome, " + name + ".", "Player Dashboard") +
      metrics(["PPR", CSR_LABEL, "Win %"]) +
      panel("Active Games", empty("No active games.")) +
      panel(
        "My Tournaments",
        myEvents(rows.slice(0, 3)) +
          `<div class="member-panel-actions">${jump("View All Tournaments", "events")}</div>`
      ) +
      `<div class="member-home-grid">${panel("Recent Performance", empty("No official results connected yet.") + `<div class="member-panel-actions">${jump("My Statistics", "stats")}</div>`)}${panel("Find Players", empty("Search the UCL player directory.") + `<div class="member-panel-actions">${jump("Find Players", "players")}</div>`)}${panel("Favorites", `<div class="member-panel-actions"><button class="public-link primary" data-action="page:favorites">Open Favorites</button></div>`)}${panel("My Profile", identity + `<div class="member-panel-actions">${jump("View Profile", "profile")}</div>`)}</div>` +
      directorAccess;
  }
  return `<main class="member-workspace"><div class="member-context"><span>Player Hub</span>${roles.length ? action("Switch to Director View", "entryswitch:director", "secondary") : ""}</div>${message ? `<p role="status" class="entry-message">${escapeHtml(message)}</p>` : ""}${body}</main>`;
}

function renderStagingPlayers({ players = [], search = "", loading = false, error = "" } = {}) {
  const rows = players
    .map(
      (p) =>
        `<article class="member-player-card"><div class="member-person">${renderPlayerAvatar({ name: p.display_name })}<div><strong>${escapeHtml(p.display_name)}</strong><p>${escapeHtml(p.state || "State not provided")}</p></div></div></article>`
    )
    .join("");
  return `<section class="panel member-panel"><h2>Search Players</h2><form id="uclStagingSearch" class="member-search"><label>Player Name or State<input class="field" name="search" maxlength="80" value="${escapeHtml(search)}" placeholder="Name or State"></label><button class="public-link primary" type="submit">Search</button></form></section><section class="panel member-panel"><h2>Players</h2>${loading ? '<p role="status">Loading players…</p>' : error ? `<p role="alert">${escapeHtml(error)}</p>` : rows || '<p class="hub-empty">No discoverable players found.</p>'}${players.length === 25 ? '<p class="hub-empty">Showing 25 results. Search to narrow your results.</p>' : ""}</section>`;
}
export function directorApplicationView(message = "", roles = []) {
  const rolesLabel = roles.length
    ? '<p class="entry-message">Current roles: ' +
      escapeHtml(
        roles.map((x) => x.role + (x.state_code ? " (" + x.state_code + ")" : "")).join(", ")
      ) +
      "</p>"
    : "";
  return (
    '<section class="entry-apply-page panel"><span class="entry-option-kicker">DIRECTOR APPLICATION</span><h1>Apply to lead.</h1><p>Local director applications go to the state director for approval. State director applications go to national directors. National director appointments are made by trusted league administration.</p>' +
    rolesLabel +
    (message ? '<p class="entry-message" role="status">' + escapeHtml(message) + "</p>" : "") +
    '<form id="uclDirectorApplyForm" class="entry-form"><label>Requested position<select name="requestedRole" required><option value="local">Local Director</option><option value="state">State Director</option></select></label><label>State<select name="stateCode" required><option value="">Choose a state</option>' +
    options +
    '</select></label><h2>Business or Venue Details</h2><p class="small">Optional if you do not yet have a venue. These details are visible only to you and authorized application reviewers. Use a business or venue address, not a home address.</p><label>Business or Venue Name<input name="businessName" maxlength="160" autocomplete="organization"></label><label>Venue Street Address<input name="venueAddress" maxlength="200" autocomplete="street-address"></label><div class="entry-name-grid"><label>Venue City<input name="venueCity" maxlength="100" autocomplete="address-level2"></label><label>ZIP Code<input name="venuePostal" maxlength="20" autocomplete="postal-code"></label></div><label>Tell us about your tournament experience<textarea name="statement" rows="5" required minlength="15" maxlength="1200" placeholder="Where you would like to host events, your experience and why you want to direct."></textarea></label><p class="small">Your application remains pending until an authorized director reviews it. This is not automatic authorization.</p><button class="entry-button primary" type="submit">Submit Application</button></form><div class="entry-auth-back">' +
    action("← Return to Account", "page:account", "link") +
    "</div></section>"
  );
}
export function publicNotice(authenticated = false) {
  return '<footer class="public-preview-note public-demo-footer" role="note">Demonstration Data · Event and Player Records Are Fictional.</footer>';
}
export const PUBLIC_PAGES = new Set([
  "spectatorhome",
  "events",
  "eventgroup",
  "event",
  "players",
  "publicplayer",
  "publicplayerhistory",
  "leaderboard",
  "match",
  "equipmentbags",
  "equipmentboards",
  "favorites",
]);
export const PUBLIC_ACTIONS = new Set([
  "entryaccount",
  "page",
  "eventgroup",
  "eventgroupscores",
  "spectatorfilter",
  "spectatortab",
  "spectatorplayerpage",
  "spectatoreventpage",
  "leaderboardmore",
  "statsformat",
  "statschoose",
  "statszoom",
  "historyreset",
  "statsreset",
  "statsgrouppage",
  "statsopponent",
  "statsdrill",
  "statsprofile",
  "statsback",
  "savefavorite",
  "favoritefilter",
  "favoriteretry",
  "playerhistory",
  "playerhistorypage",
  "leaderboardmetric",
  "equipmentcompany",
  "eventgrouptab",
  "playerstab",
  "playerdetail",
  "leaderboardformat",
  "leaderboardclear",
  "directorypage",
  "directorystatus",
  "directoryadvanced",
  "directoryclear",
  "sort",
  "event",
  "follow",
  "zoom",
  "scorefilter",
  "tournamenttab",
  "match",
  "player",
  "path",
  "bracket",
  "clear",
]);

export function directorPendingView({ applications = [], message = "" } = {}) {
  const mine = applications.filter((x) => x.mine),
    request = mine[0],
    status = request?.status || "pending";
  const heading =
    status === "rejected"
      ? "Director Application Not Approved"
      : status === "approved"
        ? "Director Access Unavailable"
        : "Director Approval Pending";
  const explanation =
    status === "rejected"
      ? "Your application was not approved. Contact league administration if you have questions."
      : status === "approved"
        ? "Your appointment is not currently active. Contact league administration for assistance."
        : "Your director access is awaiting review. You will be able to manage events once an authorized director approves your application.";
  const details = request
    ? '<dl class="pending-details"><div><dt>Requested Role</dt><dd>' +
      escapeHtml(request.requested_role === "state" ? "State Director" : "Local Director") +
      "</dd></div><div><dt>State</dt><dd>" +
      escapeHtml(request.state_code) +
      "</dd></div><div><dt>Status</dt><dd>" +
      escapeHtml(status[0].toUpperCase() + status.slice(1)) +
      '</dd></div><div><dt>Application Reference</dt><dd class="application-reference">' +
      escapeHtml(request.id) +
      "</dd></div></dl>"
    : '<p class="entry-message">No application reference is available yet. Confirm your email, then refresh this page.</p>';
  return center(
    '<div class="entry-auth-layout"><div class="entry-auth-box director-pending">' +
      compactHeader("DIRECTOR ACCESS") +
      "<h1>" +
      heading +
      '</h1><p class="entry-auth-copy">' +
      explanation +
      "</p>" +
      details +
      (message ? '<p class="entry-message" role="status">' + escapeHtml(message) + "</p>" : "") +
      '<p class="entry-password-help">Use your application reference when contacting UCL administration.</p><div class="entry-director-actions">' +
      action("Refresh Status", "entryrefresh", "primary") +
      action("Sign Out", "entrysignout", "secondary") +
      "</div></div></div>"
  );
}

/** Admin sections are real SPA routes. No admin navigation is exposed to other roles. */
export const ADMIN_PAGES = Object.freeze(
  [
    ["overview", "Overview"],
    ["work", "Work Queue"],
    ["access", "Access and Approvals"],
    ["accounts", "Account Support"],
    ["directors", "Director Appointments"],
    ["competition", "Competition Operations"],
    ["equipment", "Equipment and Content"],
    ["system", "System and Audit"],
  ].map(([id, label]) => Object.freeze({ id, label }))
);

const adminLink = (id, label, currentPage, additionalClass = "") =>
  `<a class="admin-nav-link ${additionalClass}" href="#admin/${escapeHtml(id)}" data-action="entryadmin:${escapeHtml(id)}"${id === currentPage ? ' aria-current="page"' : ""}>${escapeHtml(label)}</a>`;

const adminGear =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2l2.1 3.1 3.7-.6.8 3.7L22 10v4l-3.4 1.8-.8 3.7-3.7-.6L12 22l-2.1-3.1-3.7.6-.8-3.7L2 14v-4l3.4-1.8.8-3.7 3.7.6L12 2Z"/><circle cx="12" cy="12" r="3.2"/></svg>';

const roleTitle = (role) =>
  ({ national: "National Director", state: "State Director", local: "Local Director" })[role] ||
  "Director";
const initialsFor = (name) =>
  String(name || "UCL")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0]?.toUpperCase())
    .join("");
export const DIRECTOR_PAGES = [
  { id: "overview", label: "Director Hub" },
  { id: "competition", label: "Events and Tournaments" },
  { id: "directory", label: "Directors" },
  { id: "approvals", label: "Approvals" },
  { id: "profile", label: "Director Profile" },
];

export function directorWorkspaceView({
  profile,
  roles,
  operations,
  filters = {},
  draftWorkspace,
  page = "overview",
  message = "",
}) {
  const canReview = roles.some((r) => ["national", "state"].includes(r.role));
  const pages = DIRECTOR_PAGES.filter(
    (x) => x.id !== "profile" && (x.id !== "approvals" || canReview)
  );
  const selected =
    DIRECTOR_PAGES.find((x) => x.id === page && (x.id !== "approvals" || canReview)) || pages[0];
  const name = profile?.display_name || "UCL Director";
  const scope = roles
    .map((r) => roleTitle(r.role) + (r.state_code ? " · " + r.state_code : ""))
    .join(" / ");
  const nav = pages
    .map(
      (x) =>
        `<a class="admin-nav-link" href="#director/${x.id}" data-action="entrydirectorpage:${x.id}"${x.id === selected.id || (x.id === "directory" && page === "profile") ? ' aria-current="page"' : ""}>${x.label}</a>`
    )
    .join("");
  const panel = (title, body) =>
    `<section class="admin-data-panel panel"><h2>${title}</h2>${body}</section>`;
  const link = (label, id) =>
    `<a class="director-inline-link" href="#director/${id}" data-action="entrydirectorpage:${id}">${label} <span aria-hidden="true">→</span></a>`;
  const empty = (text) => `<p class="admin-empty">${text}</p>`;
  const counts = operations?.counts || {};
  const directors = operations?.directors || [];
  const approvals = operations?.applications || [];
  const events = operations?.events || [];
  const metric = (id, n, label) =>
    `<a class="admin-metric panel" href="#director/${id}" data-action="entrydirectorpage:${id}"><span>${label}</span><strong>${n ?? "—"}</strong></a>`;
  const identity = (r) =>
    `<div class="director-identity"><span class="admin-avatar">${escapeHtml(initialsFor(r.display_name))}</span><div><strong>${escapeHtml(r.display_name)}</strong><small>${escapeHtml([r.city, r.state].filter(Boolean).join(", "))}</small><small>${escapeHtml(roleTitle(r.role))}${r.state_code ? " · " + escapeHtml(r.state_code) : ""}</small></div></div>`;
  const directorRecord = (r) =>
    `<article class="admin-record director-directory-record">${identity(r)}${action("View Director", "entrydirectorprofile:" + r.id, "secondary")}</article>`;
  const approvalRecord = (r) =>
    `<article class="admin-record director-approval-record"><div><strong>${escapeHtml(r.applicant_name || "Director Applicant")}</strong><small>${escapeHtml(roleTitle(r.requested_role))} · ${escapeHtml(r.state_code)} · ${escapeHtml(new Date(r.created_at).toLocaleDateString())}</small>${r.reviewer_name ? `<small>Reviewed by ${escapeHtml(r.reviewer_name)}</small>` : ""}</div><span class="director-status ${escapeHtml(r.status)}">${escapeHtml(r.status)}</span>${action(r.status === "pending" ? "Review Application" : "View Decision", "entryreview:" + r.id, "secondary")}</article>`;
  const eventRecord = (r, expanded = false) =>
    `<article class="director-event-record"><div class="director-event-title"><div><strong>${escapeHtml(r.name)}</strong><small>${escapeHtml([r.venue, r.city, r.state].filter(Boolean).join(" · "))}</small><small>${escapeHtml(new Date(r.starts_at).toLocaleDateString())} · ${escapeHtml(r.organization)}</small></div><span class="director-status ${escapeHtml(r.status)}">${escapeHtml(r.status)}</span></div><div class="director-event-counts"><span><b>${Number(r.tournament_count) || 0}</b> Tournaments</span><span><b>${Number(r.participant_count) || 0}</b> Participants</span></div>${r.managed && r.id ? action("Manage Event", "entrydirectorevent:" + r.id, "secondary") : ""}${expanded ? `<details><summary>Competition Details</summary>${r.tournaments?.length ? r.tournaments.map((t) => `<div class="admin-record"><div><strong>${escapeHtml(t.name)}</strong><small>${escapeHtml(String(t.format || "").replaceAll("_", " "))}</small></div><span class="admin-status">${escapeHtml(t.status)}</span></div>`).join("") : empty("No tournaments created for this event yet.")}${page === "profile" && r.participants?.length ? `<h3>Event Participants</h3><ul>${r.participants.map((p) => `<li>${escapeHtml(p.display_name)}</li>`).join("")}</ul>` : ""}</details>` : ""}</article>`;
  const options = (values, value) =>
    values
      .map(([v, l]) => `<option value="${v}"${v === value ? " selected" : ""}>${l}</option>`)
      .join("");
  const filter = (statuses, placeholder, sort = false) =>
    `<form id="directorFilterForm" class="director-filter-form"><label>Search<input name="search" maxlength="80" value="${escapeHtml(filters.search || "")}" placeholder="${placeholder}"></label><label>${page === "directory" ? "Director Level" : "Status"}<select name="status">${options(statuses, filters.status || "all")}</select></label>${
      sort
        ? `<label>Sort By<select name="sort">${options(
            [
              ["newest", "Newest First"],
              ["oldest", "Oldest First"],
              ["reviewed", "Last Reviewed"],
            ],
            filters.sort || "newest"
          )}</select></label>`
        : ""
    }<button type="submit" class="entry-button primary">Apply Filters</button></form>`;
  const pagination = (rows) =>
    `<nav class="director-pagination" aria-label="Result Pages">${filters.offset ? action("Previous", "entrydirectoroffset:previous", "secondary") : ""}<span>${rows.length ? "Showing " + ((filters.offset || 0) + 1) + "–" + ((filters.offset || 0) + rows.length) : "No Results"}</span>${rows.length === 25 ? action("Next", "entrydirectoroffset:next", "secondary") : ""}</nav>`;
  let content;
  if (!operations || operations.loading)
    content = panel("Loading Workspace", '<p role="status">Loading your authorized records…</p>');
  else if (operations.error)
    content = panel(
      "Workspace Unavailable",
      `<p role="alert">${escapeHtml(operations.error)}</p>` +
        action("Refresh", "entryrefresh", "secondary")
    );
  else if (selected.id === "approvals")
    content =
      `<div class="director-metrics">${metric("approvals", counts.pending, "Pending Approvals")}${metric("approvals", counts.approved, "Approved")}${metric("approvals", counts.rejected, "Rejected")}</div>` +
      panel(
        "Application History",
        filter(
          [
            ["all", "All Statuses"],
            ["pending", "Pending"],
            ["approved", "Approved"],
            ["rejected", "Rejected"],
          ],
          "Applicant, State or Reviewer",
          true
        ) +
          (approvals.map(approvalRecord).join("") || empty("No applications match your filters.")) +
          pagination(approvals)
      );
  else if (selected.id === "directory")
    content = panel(
      "Director Directory",
      filter(
        [
          ["all", "All Levels"],
          ["national", "National"],
          ["state", "State"],
          ["local", "Local"],
        ],
        "Name, City or State"
      ) +
        (directors.map(directorRecord).join("") || empty("No directors match your filters.")) +
        pagination(directors)
    );
  else if (selected.id === "profile")
    content = operations.profile
      ? `${link("Back to Directors", "directory")}${panel("Director Profile", `<div class="director-profile-identity">${identity(operations.profile)}</div><div class="director-event-counts"><span>Appointed <b>${escapeHtml(new Date(operations.profile.granted_at).toLocaleDateString())}</b></span><span><b>${counts.events ?? 0}</b> Events Created</span></div>`)}${panel(
          "Events, Tournaments and Participants",
          empty("Events created by this director within your oversight scope.") +
            filter(
              [
                ["all", "All Statuses"],
                ["draft", "Draft"],
                ["scheduled", "Scheduled"],
                ["live", "Live"],
                ["completed", "Completed"],
                ["cancelled", "Cancelled"],
              ],
              "Event, Venue or City"
            ) +
            (events.map((r) => eventRecord(r, true)).join("") ||
              empty("No events are linked to this director yet.")) +
            pagination(events)
        )}`
      : panel(
          "Director Profile",
          empty("This director is not available in your scope.") +
            link("Back to Directors", "directory")
        );
  else if (selected.id === "competition")
    content = competitionPage(
      operations.route || { view: "dashboard" },
      operations,
      draftWorkspace,
      STATES,
      roles,
      filters
    );
  else
    content = `<div class="director-hub">
      <section class="director-hub-actions"><div><h2>Competition Operations</h2><p>${escapeHtml(scope)} · ${escapeHtml(counts.events ?? "—")} ${counts.events === 1 ? "Event" : "Events"} in Scope</p></div><div class="director-hub-buttons"><a class="entry-button secondary comp-link" href="#director/competition" data-action="entrydirectorpage:competition">Manage Events</a>${draftWorkspace?.organizations?.length && draftWorkspace?.stateCodes?.length ? '<a class="entry-button primary comp-link" href="#director/competition/new" data-action="entrycompetition:/new">+ Create Event</a>' : ""}</div></section>
      ${eventStatusMetrics(counts)}
      <div class="director-hub-grid">
        <section class="admin-data-panel panel director-hub-events"><h2>Competition Activity</h2><div class="director-portfolio-list">${
          events
            .slice(0, 3)
            .map((r) => directorEventRow(r, true))
            .join("") || empty("No events in your scope yet. Create an event draft to get started.")
        }</div>${link("View All Events", "competition")}</section>
        <div class="director-hub-side">
          ${canReview ? panel("Your Approval Queue", `<a class="director-hub-total" href="#director/approvals" data-action="entrydirectorpage:approvals"><strong>${escapeHtml(counts.pending ?? "—")}</strong><span>Pending Approvals</span></a>` + (approvals.slice(0, 2).map(approvalRecord).join("") || empty("No pending applications in your approval scope.")) + link("View All Approvals", "approvals")) : ""}
          ${panel("Director Network", `<a class="director-hub-total" href="#director/directory" data-action="entrydirectorpage:directory"><strong>${escapeHtml(counts.directors ?? "—")}</strong><span>Directors in Scope</span></a>` + (directors.slice(0, 2).map(directorRecord).join("") || empty("No active director appointments in your scope.")) + link("Open Director Directory", "directory"))}
        </div>
      </div>
    </div>`;
  return `<div class="admin-surface director-surface"><header class="admin-command-header"><div class="admin-header-title"><span class="admin-wordmark">UCL</span><div><strong>Director Hub</strong><small>${escapeHtml(scope)}</small></div></div><div class="admin-header-tools"><button class="admin-header-link" data-action="entryrefresh">Refresh</button><button class="admin-header-link director-switch" data-action="entryswitch:player">Player View</button><button class="admin-header-link admin-settings-icon" aria-label="Settings" data-action="settings">${adminGear}</button><button class="admin-header-link admin-signout" data-action="entrysignout">Sign Out</button></div></header><div class="director-top-nav" aria-label="Director Navigation">${nav}</div><details class="admin-mobile-nav director-mobile-nav"><summary>Menu <strong>${selected.label}</strong></summary><nav aria-label="Mobile Director Navigation">${nav}</nav></details><div class="admin-workspace"><main class="admin-dashboard-main" id="director-page" tabindex="-1">${selected.id === "competition" && operations && !operations.loading && !operations.error ? "" : `<header class="admin-page-heading"><h1>${selected.id === "overview" ? "Director Dashboard" : selected.label}</h1>${selected.id === "overview" ? `<p class="director-welcome-name">Welcome, ${escapeHtml(name)}.</p>` : ""}</header>`}${message ? `<p role="status" class="entry-message">${escapeHtml(message)}</p>` : ""}${content}</main></div></div>`;
}

export function directorReviewView(r) {
  const pending = r.status === "pending";
  const audit = (r.audit || [])
    .map(
      (x) =>
        `<article class="director-audit-item"><strong>${escapeHtml(x.decision)} · ${escapeHtml(new Date(x.recorded_at).toLocaleString())}</strong><small>${escapeHtml(x.reviewer_name || "Reviewer")}</small><p>${escapeHtml(x.note || "No reason recorded.")}</p></article>`
    )
    .join("");
  const field = (label, value) =>
    `<div><dt>${label}</dt><dd>${escapeHtml(value || "Not provided")}</dd></div>`;
  return `<dialog id="uclDirectorReview" class="director-review admin-surface" aria-labelledby="director-review-title"><form id="uclDirectorReviewForm"><header><h2 id="director-review-title">${pending ? "Review Director Application" : "Application Decision History"}</h2><button type="button" id="directorReviewClose" aria-label="Close review">×</button></header><div class="director-review-body"><h3>${escapeHtml(r.applicant_name || "Director Applicant")}</h3><dl>${field("Requested Role", roleTitle(r.requested_role))}${field("State", r.state_code)}${field("Applicant City and State", [r.applicant_city, r.applicant_state].filter(Boolean).join(", "))}${field("Business", r.business_name)}${field("Venue Address", [r.venue_address, r.venue_city, r.venue_postal_code].filter(Boolean).join(", "))}${field("Application Reference", r.id)}${field("Submitted", r.created_at ? new Date(r.created_at).toLocaleDateString() : "")}</dl><h3>Experience and Statement</h3><p class="director-statement">${escapeHtml(r.statement || "Not provided")}</p>${pending ? '<label>Decision Reason<textarea name="note" maxlength="1000" required rows="4" placeholder="Record the reason for your decision"></textarea></label>' : `<h3>Audit History</h3>${audit || "<p>No recorded decision audit is available.</p>"}`}<p role="status" id="directorReviewStatus"></p></div><footer><button type="button" class="entry-button secondary" id="directorReviewCancel">${pending ? "Cancel" : "Close"}</button>${pending ? '<button type="submit" class="entry-button secondary" name="decision" value="rejected">Reject</button><button type="submit" class="entry-button primary" name="decision" value="approved">Approve</button>' : ""}</footer></form></dialog>`;
}

/** Records are supplied only by the authorized staging API, never by the demo simulator. */
export function adminWorkspaceView({
  profile,
  overview,
  queue = "",
  message = "",
  qaSetup = null,
  page = "overview",
} = {}) {
  const selected = ADMIN_PAGES.find((item) => item.id === page) || ADMIN_PAGES[0];
  const counts = overview?.counts;
  const rows = overview || {};
  const name = String(profile?.display_name || "Administrator");
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || "")
    .join("")
    .toUpperCase();
  const unconfirmed =
    counts?.accounts != null && counts?.confirmed != null
      ? Math.max(0, Number(counts.accounts) - Number(counts.confirmed))
      : "—";
  const title = selected.id === "overview" ? "Operations Center" : selected.label;
  const metrics = [
    ["accounts", "Accounts", "Registered Identities", "accounts"],
    ["directors", "Directors", "Active Appointments", "directors"],
    ["organizations", "Organizations", "League Operators", "competition"],
    ["tournaments", "Tournaments", "Across All Events", "competition"],
    ["matches", "Matches", "Competition Records", "competition"],
  ];
  const line = (name, detail, status = "", tone = "") => `
    <article class="admin-record"><div><strong>${escapeHtml(name)}</strong>
    ${detail ? `<small>${escapeHtml(detail)}</small>` : ""}</div>
    ${status ? `<span class="admin-status ${tone}">${escapeHtml(status)}</span>` : ""}</article>`;
  const group = (id, name, description, records, empty) => `
    <section id="${id}" class="admin-data-panel panel">
      <h2>${name}</h2>${description ? `<p class="admin-panel-description">${description}</p>` : ""}
      ${records.length ? records.join("") : `<p class="admin-empty">${empty}</p>`}
    </section>`;
  const unavailable =
    '<p role="alert" class="entry-message">Unable to load the admin overview. Refresh to retry.</p>';
  const nav = ADMIN_PAGES.map(({ id, label }) => adminLink(id, label, selected.id)).join("");
  const panelHeading = (title, desc) =>
    `<div class="admin-section-heading"><h2>${title}</h2>${desc ? `<p>${desc}</p>` : ""}</div>`;
  const qaIssue =
    Boolean(qaSetup?.error) || (qaSetup?.finished && qaSetup.failed > (qaSetup.existing ?? 0));
  const hasEscalations = Array.isArray(rows.escalations);
  const escalationCount = hasEscalations
    ? Number(counts?.escalations ?? rows.escalations.length)
    : null;
  const qa = qaSetup
    ? `<div class="admin-qa-result"><p role="status">${escapeHtml(qaSetup.processed ?? 0)} of 41 Processed · ${escapeHtml(qaSetup.created ?? 0)} Created · ${escapeHtml(qaSetup.failed ?? 0)} Not Created</p>
      ${qaSetup.error ? `<p role="alert" class="entry-message">${escapeHtml(qaSetup.error)}</p>` : ""}
      ${qaSetup.failureSummary ? `<p class="admin-qa-warning">${escapeHtml(qaSetup.failureSummary)}</p>` : ""}
      ${qaSetup.busy ? '<progress max="41" value="' + Number(qaSetup.processed || 0) + '" aria-label="QA account creation progress"></progress>' : ""}
      ${qaSetup.hasCredentials && !qaSetup.busy ? `<p>Download your new test credentials as a CSV. You can open it privately in Excel or Numbers; no password manager is required. Save it in a protected location. Do not refresh or sign out before saving it.</p><div class="admin-actions">${action("Download QA Credentials", "entryqadownload", "primary")}${action("Clear From This Tab", "entryqaclear", "secondary")}</div>` : ""}</div>`
    : "";
  const workItems = [
    ...(qaIssue
      ? [
          `<article class="admin-work-item"><div><span class="admin-status attention">Needs Attention</span><strong>Staging QA Account Setup</strong><small>Review the failure details and retry only after checking staging records.</small></div>${adminLink("system", "Resolve", selected.id, "admin-inline-link")}</article>`,
        ]
      : []),
    ...(!overview
      ? [
          `<article class="admin-work-item"><div><span class="admin-status attention">Needs Attention</span><strong>Platform Overview Unavailable</strong><small>Refresh data to confirm the status of the database.</small></div>${action("Refresh Data", "entryrefresh", "secondary")}</article>`,
        ]
      : []),
    ...(rows.escalations || []).map(
      (r) =>
        `<article class="admin-work-item"><div><span class="admin-status attention">Escalated Approval</span><strong>${escapeHtml(r.requested_role === "state" ? "State Director" : "Local Director")} · ${escapeHtml(r.state_code)}</strong><small>${escapeHtml(r.requested_role === "state" ? "No eligible national director" : "No eligible state director")} · Application ${escapeHtml(r.id)}</small></div><div class="admin-work-actions">${action("Review Application", "entryreview:" + r.id, "secondary")}</div></article>`
    ),
  ];
  const workQueue = group(
    "admin-work",
    "Administrator Action Items",
    "Director applications normally follow the director approval hierarchy. Only unroutable requests and system issues appear here.",
    workItems,
    hasEscalations
      ? "No escalations or current session issues require attention."
      : "Escalation status unavailable. Refresh data to retry."
  );
  let content;
  switch (selected.id) {
    case "work":
      content = workQueue;
      if (escalationCount > (rows.escalations || []).length)
        content +=
          '<p class="admin-panel-description">Showing the first 25 escalations. Resolve items and refresh for more.</p>';
      break;
    case "access":
      content =
        `<section class="admin-route-note"><strong>Approval Routing</strong><p>Local requests go to the state director; state requests go to national directors. Use the Work Queue for escalations. Administrator review below is an exceptional override, not the normal approval process.</p>${adminLink("work", "Open Work Queue", selected.id, "admin-inline-link")}</section>` +
        (queue ||
          group(
            "admin-access",
            "Director Approval Requests",
            "Pending requests visible to the administrator.",
            [],
            counts?.pending === 0
              ? "No pending director applications."
              : "No applications available to review. Refresh to retry."
          ));
      break;
    case "accounts":
      content = counts
        ? group(
            "admin-accounts",
            "Recent Accounts",
            "Latest 25 accounts · email confirmation and account type.",
            (rows.profiles || []).map((p) =>
              line(
                p.display_name,
                [p.city, p.state, p.admin ? "Administrator" : p.account_kind]
                  .filter(Boolean)
                  .join(" · "),
                p.confirmed ? "Confirmed" : "Unverified",
                p.confirmed ? "positive" : "attention"
              )
            ),
            "No accounts."
          )
        : unavailable;
      break;
    case "directors":
      content = counts
        ? group(
            "admin-directors",
            "Active Appointments",
            "Latest 25 active appointments.",
            (rows.directors || []).map((d) =>
              line(
                d.display_name,
                [d.role, d.state_code].filter(Boolean).join(" · "),
                "Active",
                "positive"
              )
            ),
            "No active appointments."
          )
        : unavailable;
      break;
    case "competition":
      content = counts
        ? group(
            "admin-competition",
            "Recent Events",
            "Latest 25 event records across all organizations.",
            (rows.events || []).map((e) =>
              line(
                e.name,
                [e.organization, e.city, e.state, e.tournament_count + " Tournaments"]
                  .filter(Boolean)
                  .join(" · "),
                e.status
              )
            ),
            "No events."
          )
        : unavailable;
      break;
    case "equipment":
      content =
        group(
          "admin-equipment",
          "Equipment Catalog",
          "The current catalog is still a demonstration. Database-backed editing and publishing will be enabled after the content management foundation is implemented.",
          [
            line(
              "Approved Bags",
              "Companies, bag names, images, speeds and materials",
              "Read Only"
            ),
            line(
              "Boards",
              "Board specifications, photos and informational page content",
              "Read Only"
            ),
          ],
          ""
        ) +
        `<div class="admin-open-public">${action("View Public Site", "entrystaging:players", "secondary")}</div>`;
      break;
    case "system":
      content = `<section id="admin-system" class="admin-data-panel panel admin-system-panel"><h2>Staging and Audit</h2>
        <div class="admin-system-row"><div><strong>Authorization</strong><small>Server-verified platform administrator access</small></div><span class="admin-status positive">Verified</span></div>
        <div class="admin-system-row"><div><strong>Audit Trail</strong><small>Privileged role changes are recorded in the database.</small></div></div>
        <div class="admin-system-row"><div><strong>QA Preview</strong><small>Isolated browser-local competition preview</small></div>${action("Open QA Preview", "entrypreview", "secondary")}</div>
        <div class="admin-system-row"><div><strong>Staging Test Accounts</strong><small>41 private synthetic identities. Existing accounts will not be modified.</small></div>${qaSetup?.busy || qaSetup?.hasCredentials ? "" : action("Initialize QA Accounts", "entryqaprovision", "primary")}</div>
        ${qa}</section>`;
      break;
    default:
      content =
        panelHeading("Platform Status", "") +
        (counts
          ? `<div class="admin-metrics">${metrics.map(([key, label, detail, target]) => `<a href="#admin/${target}" data-action="entryadmin:${target}" class="admin-metric panel"><span>${label}</span><strong>${escapeHtml(counts[key] ?? "—")}</strong><small>${detail}</small></a>`).join("")}</div>
          <div class="admin-overview-grid">
            <section class="admin-data-panel panel admin-summary-panel"><h2>Work Queue</h2><div class="admin-summary-number">${escapeHtml(escalationCount == null ? "—" : escalationCount + (qaIssue ? 1 : 0))}</div><p class="admin-panel-description">Escalated approvals and current setup issues</p>${adminLink("work", "View Action Items", selected.id, "admin-inline-link")}</section>
            <section class="admin-data-panel panel admin-summary-panel"><h2>Director Approvals</h2><div class="admin-summary-number">${escapeHtml(counts.pending ?? "—")}</div><p class="admin-panel-description">All Pending Applications</p>${adminLink("access", "View Approvals", selected.id, "admin-inline-link")}</section>
            <section class="admin-data-panel panel admin-summary-panel"><h2>Account Support</h2><div class="admin-summary-number">${escapeHtml(unconfirmed)}</div><p class="admin-panel-description">Unconfirmed Accounts</p>${adminLink("accounts", "View Accounts", selected.id, "admin-inline-link")}</section>
            <section class="admin-data-panel panel admin-summary-panel"><h2>Competition Activity</h2><div class="admin-summary-number">${escapeHtml(counts.events ?? "—")}</div><p class="admin-panel-description">Events</p>${adminLink("competition", "View Events", selected.id, "admin-inline-link")}</section>
          </div>`
          : unavailable);
  }
  return `<div class="admin-surface">
    <header class="admin-command-header">
      <div class="admin-header-title"><span class="admin-wordmark">UCL</span><div><strong>Administration</strong><small>Operations Center</small></div></div>
      <div class="admin-header-tools"><span class="admin-environment"><i aria-hidden="true"></i> Staging</span>
        <button type="button" class="admin-header-link" data-action="entryrefresh">Refresh Data</button>
        <button type="button" class="admin-header-link" data-action="entrystaging:players">Public Site</button>
        <button type="button" class="admin-header-link admin-settings-icon" title="Settings" aria-label="Settings" data-action="settings">${adminGear}</button>
        <div class="admin-identity"><span class="admin-avatar" aria-hidden="true">${escapeHtml(initials)}</span><div><strong>${escapeHtml(name)}</strong><small>Platform Administrator</small></div></div>
        <button type="button" class="admin-header-link admin-signout" data-action="entrysignout">Sign Out</button>
      </div>
    </header>
    <div class="admin-workspace">
      <div class="admin-dashboard-layout">
        <aside class="admin-sidebar"><nav aria-label="Administration Navigation">${nav}</nav></aside>
        <details class="admin-mobile-nav"><summary>Menu <strong>${escapeHtml(selected.label)}</strong></summary><nav aria-label="Mobile Administration Navigation">${nav}</nav></details>
        <main class="admin-dashboard-main" id="admin-page" tabindex="-1">
          <header class="admin-page-heading"><h1>${escapeHtml(title)}</h1></header>
          ${message ? `<p role="status" class="entry-message">${escapeHtml(message)}</p>` : ""}
          ${content}
        </main>
      </div></div></div>`;
}

export function stagingDirectoryView({
  tab = "players",
  players = [],
  search = "",
  loading = false,
  error = "",
  signedIn = false,
  eventsHtml = null,
  followingHtml = null,
} = {}) {
  const rows = players
    .map(
      (p) =>
        '<article class="entry-application-item"><div><strong>' +
        escapeHtml(p.display_name) +
        "</strong><small>" +
        escapeHtml(p.state || "State not provided") +
        "</small></div>" +
        (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.id || "")
          ? '<a class="entry-button secondary" href="#spectate/player/' +
            escapeHtml(p.id) +
            '">Live Matches</a>' +
            followButton("player", p.id)
          : "") +
        "</article>"
    )
    .join("");
  return (
    '<main class="entry-workspace staging-directory"><header class="entry-workspace-head admin-heading"><h1>Spectator Home</h1><div class="admin-actions">' +
    action("UCL Home", "entrywelcome", "secondary") +
    action(signedIn ? "My Account" : "Sign In", "entryaccount", "secondary") +
    action("Settings", "settings", "secondary") +
    '</div></header><div class="staging-tabs">' +
    action("Players", "entrystaging:players", tab === "players" ? "primary" : "secondary") +
    action("Events", "entrystaging:events", tab === "events" ? "primary" : "secondary") +
    '<a class="entry-button ' +
    (tab === "following" ? "primary" : "secondary") +
    '" href="#spectate/following">Following</a>' +
    '</div><p data-follow-feedback role="status"></p>' +
    '<section class="panel entry-account-panel admin-list">' +
    (followingHtml !== null
      ? "<div data-following-workspace>" + followingHtml + "</div>"
      : eventsHtml !== null
        ? eventsHtml
        : tab === "events"
          ? '<h2>Events</h2><p class="entry-empty">No published events yet. Private event drafts are not visible to spectators.</p>'
          : '<h2>Players</h2><form class="entry-form" id="uclStagingSearch"><label>Player Name or State<input maxlength="80" name="search" value="' +
            escapeHtml(search) +
            '" placeholder="Name or State"></label><button class="entry-button primary" type="submit">Search</button></form>' +
            (loading
              ? '<p role="status">Loading players…</p>'
              : error
                ? '<p role="alert" class="entry-message">' + escapeHtml(error) + "</p>"
                : rows || '<p class="entry-empty">No discoverable players found.</p>') +
            (players.length === 25
              ? '<p class="entry-empty">Showing 25 results. Search to narrow your results.</p>'
              : "")) +
    "</section></main>"
  );
}
