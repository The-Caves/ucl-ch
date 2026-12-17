import { getUclAuth } from "./ucl-auth-client.js";
import {
  buildRoundRequest,
  liveMatchDisplay,
  renderRoundForm,
  renderSpectator,
  escapeLive as h,
} from "./live-competition.js";
const mode =
  new URLSearchParams(location.search).get("mode") === "spectator" ? "spectator" : "tablet";
const key = "ucl-private-" + mode + "-v1";
const root = document.querySelector("#liveContent"),
  connection = document.querySelector("#liveConnection"),
  refreshButton = document.querySelector("#liveRefresh"),
  disconnect = document.querySelector("#liveDisconnect");
let token = null,
  selected = null,
  current = null,
  busy = false,
  loading = false,
  dirty = false,
  heartbeatAt = 0,
  revision = 0;
try {
  token = sessionStorage.getItem(key);
} catch {
  /* browser storage optional */
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function clearSession() {
  revision++;
  token = null;
  selected = null;
  current = null;
  dirty = false;
  heartbeatAt = 0;
  try {
    sessionStorage.removeItem(key);
  } catch {
    /* storage optional */
  }
  showConnect();
}
function showConnect() {
  refreshButton.hidden = true;
  disconnect.hidden = true;
  connection.textContent = "Private Staging";
  root.innerHTML = `<section class="live-connect"><h1>${mode === "tablet" ? "Pair Scoring Tablet" : "Watch Live Scores"}</h1><p>Enter the ${mode === "tablet" ? "one-time pairing" : "spectator"} code provided by your tournament director.</p><form id="liveConnectForm"><label>Access Code<input name="code" required maxlength="36" autocomplete="off" spellcheck="false"></label><button class="entry-button primary" type="submit">${mode === "tablet" ? "Pair Tablet" : "Watch Tournament"}</button><p class="registration-message" role="status"></p></form><a href="live.html?mode=${mode === "tablet" ? "spectator" : "tablet"}">${mode === "tablet" ? "Watch live scores instead" : "Pair a scoring tablet instead"}</a></section>`;
  root.querySelector("form").addEventListener("submit", connect);
}
async function connect(event) {
  event.preventDefault();
  if (busy) return;
  const form = event.currentTarget,
    status = form.querySelector(".registration-message"),
    button = form.querySelector("button"),
    code = String(new FormData(form).get("code") || "").trim();
  if (!uuid.test(code)) {
    status.textContent = "Enter the full code provided by your director.";
    return;
  }
  busy = true;
  button.disabled = true;
  status.textContent = "Connecting…";
  let success = false;
  try {
    const { client } = await getUclAuth();
    const r =
      mode === "tablet"
        ? await client.rpc("competition_tablet_pair", { p_code: code })
        : await client.rpc("competition_spectator_read", { p_code: code, p_tournament: null });
    if (r.error || !r.data) throw Error(r.error?.message || "Unable to connect.");
    token = mode === "tablet" ? r.data.session_key : code;
    if (!uuid.test(token || "")) throw Error("No valid session was returned.");
    try {
      sessionStorage.setItem(key, token);
    } catch {
      /* storage optional */
    }
    current = null;
    success = true;
  } catch (error) {
    status.textContent = error.message || "Unable to connect.";
  } finally {
    busy = false;
    button.disabled = false;
  }
  if (success) void sync(true);
}
async function reportBattery(client, session) {
  if (Date.now() - heartbeatAt < 60000) return;
  heartbeatAt = Date.now();
  let supported = false,
    percent = null,
    charging = null;
  try {
    if (typeof navigator.getBattery === "function") {
      const battery = await navigator.getBattery();
      if (
        Number.isFinite(battery.level) &&
        battery.level >= 0 &&
        battery.level <= 1 &&
        typeof battery.charging === "boolean"
      ) {
        supported = true;
        percent = Math.round(100 * battery.level);
        charging = battery.charging;
      }
    }
  } catch {
    /* unsupported */
  }
  if (session !== token) return;
  try {
    await client.rpc("competition_tablet_heartbeat", {
      p_token: session,
      p_supported: supported,
      p_percent: percent,
      p_charging: charging,
    });
  } catch {
    /* telemetry never blocks scoring */
  }
}
function display(data) {
  refreshButton.hidden = false;
  disconnect.hidden = false;
  if (mode === "spectator") {
    selected = data.selected;
    root.innerHTML = renderSpectator(data);
    root.querySelector("#liveSpectatorTournament")?.addEventListener("change", (event) => {
      selected = event.target.value;
      current = null;
      void sync(true);
    });
    return;
  }
  const m = data.match;
  root.innerHTML = `<header class="live-page-top"><h1>${h(data.board_label)}</h1><span class="live-battery">Paired Tablet</span></header>${m ? liveMatchDisplay(m) + renderRoundForm(m, { tablet: true }) : '<section class="live-connect"><h2>Waiting for a Match</h2><p>Your director assigns the next match to this board.</p></section>'}`;
  const form = root.querySelector("form[data-live-score]");
  if (form) {
    form.addEventListener("input", () => {
      dirty = true;
    });
    form.addEventListener("submit", save);
  }
}
async function sync(force = false) {
  if (!token || loading || busy || (!force && (dirty || document.hidden))) return;
  loading = true;
  const session = token,
    rev = revision;
  try {
    const { client } = await getUclAuth();
    const r =
      mode === "tablet"
        ? await client.rpc("competition_tablet_read", { p_token: session })
        : await client.rpc("competition_spectator_read", {
            p_code: session,
            p_tournament: selected,
          });
    if (session !== token || rev !== revision) return;
    if (r.error || !r.data) {
      if (r.error?.code === "42501") {
        clearSession();
        connection.textContent = "Access expired or revoked. Request a new code.";
        return;
      }
      throw Error(r.error?.message || "Could not refresh.");
    }
    connection.textContent = "Connected · Last confirmed " + new Date().toLocaleTimeString();
    if (force || JSON.stringify(r.data) !== JSON.stringify(current)) {
      if (dirty && !force) return;
      current = r.data;
      dirty = false;
      display(current);
    }
    if (mode === "tablet") void reportBattery(client, session);
  } catch {
    if (session === token)
      connection.textContent =
        "Connection interrupted · Last confirmed score shown. Refresh before submitting.";
  } finally {
    loading = false;
  }
}
async function save(event) {
  event.preventDefault();
  if (busy || !token) return;
  const form = event.currentTarget,
    status = form.querySelector(".registration-message"),
    button = form.querySelector("button"),
    session = token;
  busy = true;
  button.disabled = true;
  status.textContent = "Saving round…";
  let saved = false;
  try {
    const request = buildRoundRequest(form, form.dataset.request || crypto.randomUUID());
    const signature = JSON.stringify(request);
    if (form.dataset.sent && form.dataset.sent !== signature)
      throw Error("Earlier save could not be confirmed. Refresh before changing this round.");
    form.dataset.request = request.p_request;
    form.dataset.sent = signature;
    const { client } = await getUclAuth();
    const r = await client.rpc("competition_tablet_round", { ...request, p_token: session });
    if (session !== token) return;
    if (r.error || !r.data?.match) {
      if (r.error?.code) {
        delete form.dataset.request;
        delete form.dataset.sent;
      }
      throw Error(
        r.error?.message || "Round confirmation unavailable. Retry unchanged or refresh."
      );
    }
    connection.textContent =
      "Round " + request.p_round + " saved · " + r.data.match.score_a + "–" + r.data.match.score_b;
    dirty = false;
    current = null;
    saved = true;
  } catch (error) {
    status.textContent = error.message || "Round not confirmed. Retry unchanged or refresh.";
  } finally {
    busy = false;
    button.disabled = false;
  }
  if (saved) void sync(true);
}
refreshButton.addEventListener("click", () => {
  if (!busy && (!dirty || confirm("Refresh and discard unsaved round inputs?"))) {
    dirty = false;
    current = null;
    void sync(true);
  }
});
disconnect.addEventListener("click", () => {
  if (!busy && confirm("Disconnect this device from the private event?")) clearSession();
});
setInterval(() => void sync(), 4000);
setInterval(async () => {
  if (mode === "tablet" && token) {
    try {
      const { client } = await getUclAuth();
      void reportBattery(client, token);
    } catch {
      /* telemetry optional */
    }
  }
}, 60000);
if (token && uuid.test(token)) {
  connection.textContent = "Reconnecting…";
  refreshButton.hidden = false;
  disconnect.hidden = false;
  void sync(true);
} else showConnect();
