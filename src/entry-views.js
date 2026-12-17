import { BRAND } from "./brand.js";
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
export function leagueEventDraftView(workspace) {
  if (!workspace) return "";
  const { organizations = [], stateCodes = [], drafts = [], error = "" } = workspace;
  const heading =
    '<section class="panel entry-account-panel entry-league-drafts"><h2>Manage League Events</h2><p>Save private event drafts in UCL staging. Drafts are not published and do not yet support registration, brackets or live scoring.</p>';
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
  const orgOptions = organizations
    .map((o) => '<option value="' + escapeHtml(o.id) + '">' + escapeHtml(o.name) + "</option>")
    .join("");
  const stateOptions = STATES.filter(([code]) => stateCodes.includes(code))
    .map(([code, label]) => '<option value="' + code + '">' + label + "</option>")
    .join("");
  const rows = drafts
    .map(
      (d) =>
        '<article class="entry-application-item"><div><strong>' +
        escapeHtml(d.name) +
        "</strong><small>" +
        escapeHtml([d.venue, d.city, d.state].filter(Boolean).join(" · ")) +
        "</small><small>" +
        escapeHtml(new Date(d.starts_at).toLocaleString()) +
        '</small></div><span class="entry-pill">Draft</span></article>'
    )
    .join("");
  return (
    heading +
    '<div class="entry-workspace-grid"><div><h3>Create an Event Draft</h3><form id="uclEventDraftForm" class="entry-form"><label>Organization<select name="organizationId" required><option value="">Choose organization</option>' +
    orgOptions +
    '</select></label><label>Event name<input name="name" required minlength="2" maxlength="120" placeholder="Saturday Cornhole"></label><label>Venue<input name="venue" required maxlength="160"></label><label>City<input name="city" required maxlength="100"></label><label>State<select name="stateCode" required><option value="">Choose state</option>' +
    stateOptions +
    '</select></label><label>Start date and time (device local time)<input type="datetime-local" name="startsAt" required></label><p id="uclEventDraftStatus" role="status" class="entry-empty"></p><button type="submit" class="entry-button primary">Save Event Draft</button></form></div><div><h3>Saved Drafts</h3>' +
    (rows ||
      '<p class="entry-empty">No drafts in your authorized organizations and states yet.</p>') +
    action("Refresh Account", "entryrefresh", "secondary") +
    "</div></div></section>"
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
} = {}) {
  const name = escapeHtml(profile?.display_name || "UCL Member");
  const allRoles = roles
    .map(
      (x) =>
        '<span class="entry-role-chip">' +
        escapeHtml(x.role) +
        (x.state_code ? " · " + escapeHtml(x.state_code) : "") +
        "</span>"
    )
    .join("");
  const myApps = applications.filter((x) => x.mine).slice(0, 15);
  const queue = applications.filter((x) => !x.mine && x.status === "pending").slice(0, 35);
  const appLine = (x) =>
    '<article class="entry-application-item"><div><strong>' +
    escapeHtml(x.requested_role === "state" ? "State Director" : "Local Director") +
    " · " +
    escapeHtml(x.state_code) +
    "</strong><small>Submitted " +
    escapeHtml(new Date(x.created_at).toLocaleDateString()) +
    '</small></div><span class="entry-pill">' +
    escapeHtml(x.status) +
    "</span></article>";
  const approvalQueue = queue.length
    ? '<section class="panel entry-account-panel' +
      (isAdmin ? " admin-data-panel admin-approval-panel" : "") +
      '"' +
      (isAdmin ? ' id="admin-access"' : "") +
      "><h2>" +
      (isAdmin ? "Access and Approvals" : "Director Approval Queue") +
      "</h2><p>Review applications within your authorized jurisdiction.</p>" +
      queue
        .map(
          (x) =>
            '<div class="entry-application-item"><div><strong>' +
            escapeHtml(x.requested_role === "state" ? "State Director" : "Local Director") +
            " · " +
            escapeHtml(x.state_code) +
            "</strong><small>" +
            escapeHtml(x.statement) +
            "</small><small>Application ID: " +
            escapeHtml(x.id) +
            "</small>" +
            ([x.business_name, x.venue_address, x.venue_city, x.venue_postal_code].some(Boolean)
              ? "<small>" +
                escapeHtml(
                  [x.business_name, x.venue_address, x.venue_city, x.venue_postal_code]
                    .filter(Boolean)
                    .join(" · ")
                ) +
                "</small>"
              : "") +
            '</div><div class="entry-inline-actions">' +
            action("Approve", "entryreview:" + x.id + ":approved", "secondary") +
            action("Reject", "entryreview:" + x.id + ":rejected", "secondary") +
            "</div></div>"
        )
        .join("") +
      "</section>"
    : "";
  if (isAdmin)
    return adminWorkspaceView({
      profile,
      overview: adminOverview,
      queue: approvalQueue,
      message,
      qaSetup,
    });
  return (
    '<div class="entry-workspace"><div class="entry-workspace-head"><span class="entry-option-kicker">YOUR ACCOUNT</span><h1>Welcome, ' +
    name +
    ".</h1><p>Your UCL account is connected to the staging database.</p>" +
    (message ? '<div role="status" class="entry-message">' + escapeHtml(message) + "</div>" : "") +
    '</div><div class="entry-workspace-grid"><section class="panel entry-account-panel"><h2>Account status</h2><p>Account connected to UCL staging.</p><div class="entry-account-role">' +
    (allRoles || '<span class="entry-role-chip">Player · No director privileges</span>') +
    "</div>" +
    action("QA Preview Favorites", "page:favorites", "secondary") +
    action("My Statistics", "entrymystats") +
    action("Browse Tournaments", "entrystaging:events", "secondary") +
    action("Find Players", "entrystaging:players", "secondary") +
    action(
      profile?.discoverable ? "Hide My Public Profile" : "Show My Public Profile",
      "entrydiscoverability",
      "secondary"
    ) +
    '<p class="entry-empty">Account ID: <span class="account-reference">' +
    escapeHtml(profile?.id || "") +
    "</span></p>" +
    action("Apply to Direct", "entryapply", "secondary") +
    action("Sign Out", "entrysignout", "link") +
    action("UCL Home", "entrywelcome", "link") +
    '</section><section class="panel entry-account-panel"><h2>My Director Applications</h2><p>Applications do not grant tournament-management privileges until approved.</p>' +
    (myApps.length
      ? myApps.map(appLine).join("")
      : '<p class="entry-empty">You have no director applications yet.</p>') +
    "</section></div>" +
    leagueEventDraftView(draftWorkspace) +
    approvalQueue +
    (loading ? "<p>Refreshing account…</p>" : "") +
    "</div>"
  );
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

/** Records are supplied only by the authorized staging API, never by the demo simulator. */
export function adminWorkspaceView({
  profile,
  overview,
  queue = "",
  message = "",
  qaSetup = null,
} = {}) {
  const counts = overview?.counts;
  const metrics = [
    ["accounts", "Accounts", "Registered Identities"],
    ["directors", "Directors", "Active Appointments"],
    ["organizations", "Organizations", "League Operators"],
    ["tournaments", "Tournaments", "Across All Events"],
    ["matches", "Matches", "Competition Records"],
  ];
  const line = (name, detail, status = "", tone = "") => `
    <article class="admin-record"><div><strong>${escapeHtml(name)}</strong>
    ${detail ? `<small>${escapeHtml(detail)}</small>` : ""}</div>
    ${status ? `<span class="admin-status ${tone}">${escapeHtml(status)}</span>` : ""}</article>`;
  const group = (id, name, description, records, empty) => `
    <section id="${id}" class="admin-data-panel panel">
      <h2>${name}</h2><p class="admin-panel-description">${description}</p>
      ${records.length ? records.join("") : `<p class="admin-empty">${empty}</p>`}
    </section>`;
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
  const attention = (label, value, description) =>
    `<article class="admin-attention-card"><span>${label}</span><strong>${escapeHtml(value ?? "—")}</strong><p>${description}</p></article>`;
  const qa = qaSetup
    ? `<p role="status" class="admin-panel-description">${escapeHtml(qaSetup.processed ?? 0)} of 41 Processed · ${escapeHtml(qaSetup.created ?? 0)} Created · ${escapeHtml(qaSetup.failed ?? 0)} Not Created</p>
      ${qaSetup.error ? `<p role="alert" class="entry-message">${escapeHtml(qaSetup.error)}</p>` : ""}
      ${qaSetup.busy ? '<progress max="41" value="' + Number(qaSetup.processed || 0) + '" aria-label="QA account creation progress"></progress>' : ""}
      ${qaSetup.hasCredentials && !qaSetup.busy ? `<p class="admin-panel-description">Download the newly generated credentials, import them into a password manager and delete the local CSV. They are not saved by UCL; do not refresh or sign out until saved.</p><div class="admin-actions">${action("Download QA Credentials", "entryqadownload", "primary")}${action("Clear From This Tab", "entryqaclear", "secondary")}</div>` : ""}`
    : "";
  return `<div class="admin-surface"><main class="entry-workspace admin-workspace">
    <header class="admin-command-header">
      <div class="admin-header-title"><span class="admin-brand">UCL Administration</span><h1>Operations Center</h1></div>
      <div class="admin-identity"><span class="admin-avatar" aria-hidden="true">${escapeHtml(initials)}</span><div><strong>${escapeHtml(name)}</strong><small>Platform Administrator</small></div></div>
    </header>
    <div class="admin-toolbar"><span class="admin-environment"><i aria-hidden="true"></i> Staging Environment</span><div class="admin-actions">
      ${action("Refresh Data", "entryrefresh", "secondary")}
      ${action("View Public Site", "entrystaging:players", "secondary")}
      ${action("Settings", "settings", "secondary")}
      ${action("Sign Out", "entrysignout", "secondary")}
    </div></div>
    ${message ? `<p role="status" class="entry-message">${escapeHtml(message)}</p>` : ""}
    <div class="admin-dashboard-layout">
      <aside class="admin-sidebar" aria-label="Administration Sections"><strong>Workspace</strong><nav>
        <a href="#admin-overview">Overview</a><a href="#admin-access">Access and Approvals</a>
        ${counts ? '<a href="#admin-accounts">Account Support</a><a href="#admin-competition">Competition Operations</a>' : ""}
        <a href="#admin-system">System and Audit</a>
      </nav></aside>
      <div class="admin-dashboard-main">
        <section id="admin-overview"><div class="admin-section-heading"><h2>Platform Status</h2><p>League activity and items that may need attention.</p></div>
        ${
          counts
            ? `<div class="admin-attention-grid">
          ${attention("Director Applications", counts.pending, "Awaiting Review")}
          ${attention("Email Confirmation", unconfirmed, "Unconfirmed Accounts")}
          ${attention("Events", counts.events, "All Event Records")}
        </div><div class="admin-metrics">${metrics.map(([key, label, detail]) => `<article class="admin-metric panel"><span>${label}</span><strong>${escapeHtml(counts[key] ?? "—")}</strong><small>${detail}</small></article>`).join("")}</div>`
            : '<p role="alert" class="entry-message">Unable to load the admin overview. Refresh to retry.</p>'
        }</section>
        <div class="admin-content-grid">
          ${queue || group("admin-access", "Access and Approvals", "Review director applications and league access.", [], counts?.pending === 0 ? "No pending director applications." : "No applications available to review. Refresh to retry.")}
          ${
            counts
              ? group(
                  "admin-accounts",
                  "Account Support",
                  "Recent accounts and email confirmation status.",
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
              : ""
          }
          ${
            counts
              ? group(
                  "admin-directors",
                  "Director Appointments",
                  "Recent active league appointments.",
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
              : ""
          }
          ${
            counts
              ? group(
                  "admin-competition",
                  "Competition Operations",
                  "Recent event and tournament activity.",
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
              : ""
          }
          <section id="admin-system" class="admin-data-panel panel admin-system-panel"><h2>System and Audit</h2>
            <div class="admin-system-row"><strong>Authorization</strong><span>Server-verified administrator access</span></div>
            <div class="admin-system-row"><strong>Audit Trail</strong><span>Privileged role changes are recorded</span></div>
            <div class="admin-system-row"><strong>QA Utilities</strong><span>Isolated competition preview</span>${action("Open QA Preview", "entrypreview", "secondary")}</div>
            <div class="admin-system-row"><strong>Staging Test Accounts</strong><span>41 private synthetic identities. No existing accounts will be modified.</span>${qaSetup?.busy || qaSetup?.hasCredentials ? "" : action("Initialize QA Accounts", "entryqaprovision", "secondary")}</div>
            ${qa}
          </section>
        </div>
      </div>
    </div></main></div>`;
}

export function stagingDirectoryView({
  tab = "players",
  players = [],
  search = "",
  loading = false,
  error = "",
  signedIn = false,
} = {}) {
  const rows = players
    .map(
      (p) =>
        '<article class="entry-application-item"><div><strong>' +
        escapeHtml(p.display_name) +
        "</strong><small>" +
        escapeHtml([p.city, p.state].filter(Boolean).join(", ")) +
        "</small></div></article>"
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
    "</div>" +
    '<section class="panel entry-account-panel admin-list">' +
    (tab === "events"
      ? '<h2>Events</h2><p class="entry-empty">No published events yet. Private event drafts are not visible to spectators.</p>'
      : '<h2>Players</h2><form class="entry-form" id="uclStagingSearch"><label>Player Name<input maxlength="80" name="search" value="' +
        escapeHtml(search) +
        '" placeholder="Search By Name"></label><button class="entry-button primary" type="submit">Search</button></form>' +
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
