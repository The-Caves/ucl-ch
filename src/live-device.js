import { getUclAuth } from "./ucl-auth-client.js";
import {
  buildRoundRequest,
  liveMatchDisplay,
  renderRoundForm,
  renderSpectator,
  escapeLive as h,
} from "./live-competition.js";
import {
  createLiveRefresh,
  definitiveScoreError,
  pendingRoundStore,
  scoreFormChanged,
  subscribeLiveSignals,
} from "./live-refresh.js";

const mode =
  new URLSearchParams(location.search).get("mode") === "spectator" ? "spectator" : "tablet";
const key = "ucl-private-" + mode + "-v1";
const root = document.querySelector("#liveContent"),
  connection = document.querySelector("#liveConnection"),
  refreshButton = document.querySelector("#liveRefresh"),
  disconnect = document.querySelector("#liveDisconnect"),
  pendingPanel = document.querySelector("#livePending"),
  notice = document.querySelector("#liveNotice");
let storage = null;
try {
  storage = sessionStorage;
} catch {
  /* optional browser storage */
}
const outbox = pendingRoundStore(storage, key + "-pending");
let token = null,
  selected = null,
  current = null,
  busy = false,
  dirty = false,
  conflict = false,
  heartbeatAt = 0,
  revision = 0,
  forceNext = false,
  lastConfirmed = 0,
  lastAttempt = 0,
  retryReady = false,
  transport = "polling",
  subscriptionSession = null,
  subscriptionStop = null,
  subscriptionAttempt = 0;
try {
  token = storage?.getItem(key);
} catch {
  /* browser storage optional */
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refresh = createLiveRefresh({
  read: sync,
  eligible: () => Boolean(token && !busy && !document.hidden),
});
function requestSync(force = false) {
  forceNext ||= force;
  refresh.request();
}
function stopSubscription() {
  subscriptionStop?.();
  subscriptionStop = null;
  subscriptionSession = null;
  subscriptionAttempt = 0;
  transport = "polling";
}
function connectionStatus() {
  connection.textContent =
    (transport === "realtime" ? "Live updates" : "Connected · Polling") +
    " · Last confirmed " +
    new Date(lastConfirmed).toLocaleTimeString();
}
function clearSession(message = "") {
  revision++;
  stopSubscription();
  token = null;
  selected = null;
  current = null;
  dirty = false;
  conflict = false;
  retryReady = false;
  heartbeatAt = 0;
  lastConfirmed = 0;
  lastAttempt = 0;
  forceNext = false;
  const uncertain = mode === "tablet" && Boolean(outbox.read());
  outbox.clear();
  try {
    storage?.removeItem(key);
  } catch {
    /* storage optional */
  }
  showConnect();
  if (message) connection.textContent = message;
  notice.textContent = uncertain
    ? "A round was unconfirmed when access ended. Ask your director to inspect the recorded round before re-entering it."
    : "";
}
function showConnect() {
  refreshButton.hidden = true;
  disconnect.hidden = true;
  pendingPanel.hidden = true;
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
    const nextToken = mode === "tablet" ? r.data.session_key : code;
    if (!uuid.test(nextToken || "")) throw Error("No valid session was returned.");
    outbox.clear();
    notice.textContent = "";
    token = nextToken;
    revision++;
    try {
      storage?.setItem(key, token);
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
  if (success) requestSync(true);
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
    const r = await client.rpc("competition_tablet_heartbeat", {
      p_token: session,
      p_supported: supported,
      p_percent: percent,
      p_charging: charging,
    });
    if (r.error && session === token) heartbeatAt = 0;
  } catch {
    if (session === token) heartbeatAt = 0;
  }
}
async function ensureSubscription(client, session) {
  if (
    typeof client.channel !== "function" ||
    subscriptionSession === session ||
    Date.now() - subscriptionAttempt < 60000
  )
    return;
  subscriptionAttempt = Date.now();
  try {
    const r = await client.rpc("competition_live_topic", { p_kind: mode, p_token: session });
    if (session !== token || r.error || !r.data) return;
    subscriptionSession = session;
    subscriptionStop = subscribeLiveSignals(
      client,
      r.data,
      () => requestSync(),
      (state) => {
        if (session !== token) return;
        transport = state;
        if (lastConfirmed && navigator.onLine !== false) connectionStatus();
      }
    );
  } catch {
    /* optional socket; polling continues */
  }
}
function updatePendingPanel() {
  const request = mode === "tablet" ? outbox.read() : null;
  pendingPanel.hidden = !request;
  const form = root.querySelector("form[data-live-score]");
  if (form) {
    form.querySelectorAll("select,button").forEach((el) => {
      el.disabled = Boolean(request || conflict || busy);
    });
  }
  if (!request) return;
  pendingPanel.innerHTML = `<strong>Round ${h(request.p_round)} awaiting confirmation</strong><p>New score entry is paused. Retry the same round to retrieve its receipt; it cannot create a second committed round.</p><button type="button" class="entry-button secondary" ${busy || !retryReady ? "disabled" : ""}>Retry Round Confirmation</button>`;
  pendingPanel.querySelector("button").addEventListener("click", () => void sendPending());
}
function display(data) {
  refreshButton.hidden = false;
  disconnect.hidden = false;
  if (mode === "spectator") {
    selected = data.selected;
    root.innerHTML = renderSpectator(data);
    root.querySelector("#liveSpectatorTournament")?.addEventListener("change", (event) => {
      selected = event.target.value;
      revision++;
      current = null;
      requestSync(true);
    });
    return;
  }
  const m = data.match;
  root.innerHTML = `<header class="live-page-top"><h1>${h(data.board_label)}</h1><span class="live-battery">Paired Tablet</span></header>${m ? liveMatchDisplay(m) + renderRoundForm(m, { tablet: true }) : '<section class="live-connect"><h2>Waiting for a Match</h2><p>Your director assigns the next match to this board.</p></section>'}`;
  const form = root.querySelector("form[data-live-score]");
  if (form) {
    form.addEventListener("input", () => {
      dirty = true;
      notice.textContent = "";
    });
    form.addEventListener("submit", save);
  }
  updatePendingPanel();
}
async function sync() {
  if (!token || busy) return;
  const force = forceNext;
  forceNext = false;
  const session = token,
    rev = revision;
  lastAttempt = Date.now();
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
        clearSession("Access expired or revoked. Request a new code.");
        return;
      }
      throw Error(r.error?.message || "Could not refresh.");
    }
    lastConfirmed = Date.now();
    retryReady = true;
    connectionStatus();
    if (dirty && !force && scoreFormChanged(current, r.data)) {
      conflict = true;
      notice.textContent =
        "Match changed while entering scores. Refresh to review the latest confirmed assignment before saving.";
      connection.textContent = "Match changed · Previously confirmed score shown";
    } else if (force || (!dirty && JSON.stringify(r.data) !== JSON.stringify(current))) {
      current = r.data;
      dirty = false;
      conflict = false;
      display(current);
    }
    updatePendingPanel();
    if (mode === "tablet") void reportBattery(client, session);
    void ensureSubscription(client, session);
  } catch {
    if (session === token && rev === revision) {
      retryReady = false;
      updatePendingPanel();
      connection.textContent =
        "Connection interrupted · Last confirmed score shown. Refresh before submitting.";
    }
  }
}
async function save(event) {
  event.preventDefault();
  if (busy || !token || conflict || outbox.read()) return;
  const form = event.currentTarget,
    status = form.querySelector(".registration-message");
  try {
    const request = buildRoundRequest(form, crypto.randomUUID());
    const durable = outbox.save(request);
    notice.textContent = durable
      ? ""
      : "Browser storage unavailable. Keep this tab open until the round is confirmed.";
    dirty = false;
    retryReady = true;
    await sendPending();
  } catch (error) {
    status.textContent = error.message || "Enter valid round scores.";
  }
}
async function sendPending() {
  const request = outbox.read();
  if (busy || !token || !request || !retryReady) return;
  const session = token;
  revision++; // invalidate an in-flight pre-submit read
  busy = true;
  retryReady = false;
  updatePendingPanel();
  connection.textContent = "Saving round…";
  let saved = false;
  try {
    const { client } = await getUclAuth();
    const r = await client.rpc("competition_tablet_round", { ...request, p_token: session });
    if (session !== token) return;
    if (r.error || !r.data?.match) {
      if (definitiveScoreError(r.error?.code)) {
        outbox.clear();
        conflict = false;
        notice.textContent = r.error?.message || "Round was rejected. Review the current match.";
      } else {
        notice.textContent = "Round not confirmed. Reconnect and retry this exact round.";
      }
    } else {
      outbox.clear();
      saved = true;
      notice.textContent =
        "Round " +
        request.p_round +
        " saved · " +
        r.data.match.score_a +
        "–" +
        r.data.match.score_b;
    }
  } catch {
    notice.textContent = "Round not confirmed. Reconnect and retry this exact round.";
  } finally {
    busy = false;
    if (session === token) {
      dirty = false;
      current = null;
      conflict = true; // no new entry until the next authoritative snapshot
      updatePendingPanel();
      if (!saved && outbox.read()) connection.textContent = "Round awaiting server confirmation";
      requestSync(true);
    }
  }
}
refreshButton.addEventListener("click", () => {
  if (!busy && (!dirty || confirm("Refresh and discard unsaved round inputs?"))) {
    dirty = false;
    conflict = false;
    current = null;
    revision++;
    requestSync(true);
  }
});
disconnect.addEventListener("click", () => {
  if (
    !busy &&
    confirm(
      outbox.read()
        ? "A round is unconfirmed. Disconnect and ask your director to verify it?"
        : "Disconnect this device from the private event?"
    )
  )
    clearSession();
});
setInterval(() => {
  if (Date.now() - lastAttempt >= (transport === "realtime" ? 12000 : 4000)) requestSync();
}, 1000);
window.addEventListener("online", () => {
  heartbeatAt = 0;
  requestSync();
});
window.addEventListener("offline", () => {
  retryReady = false;
  updatePendingPanel();
  if (token) connection.textContent = "Offline · Last confirmed score shown";
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) requestSync();
});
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
  updatePendingPanel();
  requestSync(true);
} else {
  token = null;
  outbox.clear();
  showConnect();
}
