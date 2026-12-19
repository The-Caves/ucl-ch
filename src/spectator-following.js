// Account-bound spectator preferences. Public match browsing stays on its
// separate anonymous client. Never retain private labels after scope changes.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[a-f0-9]{64}$/;
const esc = (value) =>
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
const validId = (id) => typeof id === "string" && UUID.test(id);
const validKey = (key) => typeof key === "string" && KEY.test(key);
const timestamp = (value) => typeof value === "string" && Number.isFinite(Date.parse(value));
const validKind = (kind) => ["player", "event"].includes(kind);
export const followingRoute = "#spectate/following";

async function rpc(client, name, args = {}) {
  const request = client.rpc(name, args);
  const result = await (typeof request?.abortSignal === "function"
    ? request.abortSignal(AbortSignal.timeout(12000))
    : request);
  if (result?.error) throw result.error;
  return result?.data;
}
export async function loadFollows(client) {
  const rows = await rpc(client, "my_spectator_follows");
  if (
    !Array.isArray(rows) ||
    rows.length > 100 ||
    new Set(rows.map((r) => r?.id)).size !== rows.length ||
    rows.some(
      (r) =>
        !validId(r?.id) ||
        !validKind(r.kind) ||
        typeof r.notifications !== "boolean" ||
        (r.label === null
          ? r.target_id !== null
          : !validId(r.target_id) || typeof r.label?.name !== "string")
    )
  )
    throw Error("Unable to verify follows");
  return rows;
}
export async function loadActivity(client, cursor = null) {
  if (cursor && (!timestamp(cursor.at) || !validKey(cursor.key)))
    throw Error("Invalid activity cursor");
  const data = await rpc(client, "my_spectator_activity", {
    p_before: cursor?.at ?? null,
    p_before_key: cursor?.key ?? null,
  });
  if (
    !Array.isArray(data?.items) ||
    data.items.length > 25 ||
    new Set(data.items.map((x) => x?.key)).size !== data.items.length ||
    data.items.some(
      (x) =>
        !validKey(x?.key) ||
        !validId(x.object_id) ||
        !timestamp(x.at) ||
        typeof x.read !== "boolean" ||
        !validId(x.event?.id) ||
        typeof x.event?.name !== "string" ||
        (x.kind === "match"
          ? !["ready", "live", "final"].includes(x.status) ||
            x.match?.id !== x.object_id ||
            x.match.event_id !== x.event.id ||
            !validId(x.tournament?.id) ||
            x.tournament.event_id !== x.event.id ||
            x.match.tournament_id !== x.tournament.id ||
            x.status !== x.match.status
          : x.kind !== "event" ||
            !["live", "completed"].includes(x.status) ||
            x.object_id !== x.event.id)
    ) ||
    (data.next_cursor !== null &&
      (data.items.length !== 25 ||
        data.next_cursor?.at !== data.items.at(-1).at ||
        data.next_cursor?.key !== data.items.at(-1).key))
  )
    throw Error("Unable to verify activity");
  return data;
}
export async function writeFollow(
  client,
  action,
  { kind = null, target = null, follow = null } = {}
) {
  if (
    action === "add"
      ? !validKind(kind) || !validId(target) || follow !== null
      : !["remove", "mute", "unmute"].includes(action) ||
        !validId(follow) ||
        kind !== null ||
        target !== null
  )
    throw Error("Invalid follow request");
  const data = await rpc(client, "write_spectator_follow", {
    p_action: action,
    p_kind: kind,
    p_target: target,
    p_follow: follow,
  });
  if (data?.ok !== true) throw Error("Follow change not confirmed");
}
export async function readNotice(client, object, key) {
  if (!validId(object) || !validKey(key)) throw Error("Invalid notification");
  if ((await rpc(client, "read_spectator_notice", { p_object: object, p_key: key }))?.ok !== true)
    throw Error("Notification change not confirmed");
}

const initial = () => ({
  scope: null,
  active: false,
  following: false,
  loaded: false,
  loading: false,
  busy: false,
  follows: [],
  items: [],
  cursor: null,
  next: null,
  previous: [],
  error: "",
  message: "",
});
export function createFollowingWorkspace({
  getClient,
  current,
  onChange = () => {},
  now = Date.now,
}) {
  let s = initial(),
    generation = 0,
    last = 0;
  const notify = () => onChange(s);
  const valid = (scope, seq) => s.scope === scope && current(scope) && generation === seq;
  const clear = () => {
    ++generation;
    s = initial();
    last = 0;
    notify();
  };
  async function refresh({ cursor = s.cursor, previous = s.previous, background = false } = {}) {
    if (!s.scope || s.loading || s.busy || !current(s.scope)) return;
    const scope = s.scope,
      seq = generation,
      following = s.following;
    s = { ...s, loading: true, error: "", ...(background ? {} : { message: "" }) };
    notify();
    try {
      const client = await getClient(scope);
      if (!valid(scope, seq)) return;
      const [follows, activity] = await Promise.all([
        loadFollows(client),
        following ? loadActivity(client, cursor) : null,
      ]);
      if (!valid(scope, seq)) return;
      s = {
        ...s,
        loaded: true,
        follows,
        items: activity?.items || [],
        next: activity?.next_cursor || null,
        cursor,
        previous,
        error: "",
      };
    } catch {
      if (!valid(scope, seq)) return;
      s = {
        ...s,
        loaded: false,
        follows: [],
        items: [],
        next: null,
        error: "Unable to refresh your follows. Try again.",
      };
    } finally {
      if (valid(scope, seq)) {
        last = now();
        s = { ...s, loading: false };
        notify();
      }
    }
  }
  function sync(scope, following) {
    if (!scope || !current(scope)) {
      if (s.scope) clear();
      return;
    }
    if (s.scope === scope && s.following === following) return;
    const retained = s.scope === scope && s.loaded ? s.follows : [];
    ++generation;
    s = { ...initial(), scope, active: true, following, follows: retained, loaded: false };
    last = 0;
    // Only update the focused workspace, not the entire application.
    void refresh();
  }
  async function mutate(scope, action, value) {
    if (!scope || s.scope !== scope || !current(scope) || !s.loaded || s.busy || s.loading) return;
    const seq = generation;
    s = { ...s, busy: true, error: "", message: "" };
    notify();
    try {
      const client = await getClient(scope);
      if (!valid(scope, seq)) return;
      if (action === "read") await readNotice(client, value.object, value.key);
      else await writeFollow(client, action, value);
      if (!valid(scope, seq)) return;
      s = {
        ...s,
        message:
          action === "add"
            ? "Following. New activity will appear in Following."
            : action === "remove"
              ? "Unfollowed."
              : action === "mute"
                ? "Notifications muted."
                : action === "unmute"
                  ? "Notifications enabled."
                  : "Marked as read.",
      };
    } catch (error) {
      if (!valid(scope, seq)) return;
      s = {
        ...s,
        error:
          error?.code === "22023" && action === "add"
            ? "Follow limit reached (100)."
            : "Change not confirmed. Refresh before trying again.",
        loaded: false,
        follows: [],
        items: [],
        next: null,
      };
      return;
    } finally {
      if (valid(scope, seq)) {
        s = { ...s, busy: false };
        notify();
      }
    }
    if (valid(scope, seq)) await refresh({ background: true });
  }
  return {
    state: () => s,
    clear,
    sync,
    refresh,
    mutate,
    revalidate({ visible, online, immediate = false }) {
      if (visible && online && s.scope && (immediate || now() - last >= 20000))
        void refresh({ background: true });
    },
    disconnected() {
      if (!s.scope) return;
      ++generation;
      s = {
        ...initial(),
        scope: s.scope,
        active: true,
        following: s.following,
        error: "Offline. Reconnect to refresh your follows.",
      };
      notify();
    },
    page(direction) {
      if (direction === "next" && s.next)
        void refresh({ cursor: s.next, previous: [...s.previous, s.cursor] });
      if (direction === "previous" && s.previous.length)
        void refresh({ cursor: s.previous.at(-1), previous: s.previous.slice(0, -1) });
    },
  };
}
const targetHref = (kind, id) =>
  validId(id) && validKind(kind) ? "#spectate/" + kind + "/" + id : "";
export function followButton(kind, id) {
  if (!validKind(kind) || !validId(id)) return "";
  return (
    '<button type="button" class="entry-button secondary spectator-follow-control" data-follow-kind="' +
    kind +
    '" data-follow-target="' +
    esc(id) +
    '">Follow</button>'
  );
}
export function hydrateFollowButtons(root, s, signedIn, restoring = false) {
  for (const button of root.querySelectorAll("[data-follow-target]")) {
    const follow = s.follows.find(
      (f) => f.target_id === button.dataset.followTarget && f.kind === button.dataset.followKind
    );
    button.textContent = follow && s.loaded ? "Following" : "Follow";
    button.setAttribute("aria-pressed", String(Boolean(follow && s.loaded)));
    button.disabled = restoring || (signedIn && (!s.loaded || s.loading || s.busy));
  }
  const message = root.querySelector("[data-follow-feedback]");
  if (message) {
    message.textContent = s.error || s.message || "";
    message.setAttribute("role", s.error ? "alert" : "status");
  }
}
const cmd = (action, id, text, disabled = false) =>
  '<button type="button" class="entry-button secondary" data-follow-action="' +
  action +
  '" data-follow-id="' +
  esc(id) +
  '"' +
  (disabled ? " disabled" : "") +
  ">" +
  esc(text) +
  "</button>";
const names = (entry) =>
  entry?.players?.map((p) => p.name || "Private Player").join(" & ") || "To Be Determined";
const statusName = {
  ready: "Upcoming Match",
  live: "Live Match",
  final: "Final Result",
  completed: "Event Completed",
};
function noticeCard(item, disabled) {
  const m = item.match;
  const title =
    item.kind === "event"
      ? item.status === "live"
        ? "Event Live"
        : "Event Completed"
      : statusName[item.status];
  const href =
    item.kind === "event"
      ? targetHref("event", item.event.id)
      : targetHref("event", item.event.id) + "/tournament/" + item.tournament.id + "/match/" + m.id;
  const match =
    item.kind === "match"
      ? "<p>" +
        esc(item.tournament.name) +
        '</p><p class="following-score">' +
        esc(names(m.a)) +
        " <strong>" +
        esc(m.score_a) +
        " – " +
        esc(m.score_b) +
        "</strong> " +
        esc(names(m.b)) +
        "</p>" +
        (m.status === "live" && m.board ? "<p>Board: " + esc(m.board) + "</p>" : "") +
        (m.status === "final"
          ? "<p>" +
            esc(m.result_type === "forfeit" ? "Forfeit · " : "") +
            esc(
              m.winner_entry_id === m.a?.id
                ? names(m.a)
                : m.winner_entry_id === m.b?.id
                  ? names(m.b)
                  : "Winner Unavailable"
            ) +
            " Won</p>"
          : "")
      : "";
  return (
    '<article class="following-card"><div class="following-heading"><strong>' +
    esc(title) +
    '</strong><span class="following-tag' +
    (item.read ? "" : " unread") +
    '">' +
    (item.read ? "Read" : "New") +
    "</span></div>" +
    "<h3>" +
    esc(item.event.name) +
    "</h3>" +
    match +
    '<p class="following-time">' +
    esc(new Date(item.at).toLocaleString()) +
    '</p><div class="following-actions"><a class="entry-button secondary" href="' +
    esc(href) +
    '">View ' +
    (item.kind === "match" ? "Match" : "Event") +
    "</a>" +
    (item.read
      ? ""
      : '<button type="button" class="entry-button secondary" data-follow-action="read" data-follow-id="' +
        esc(item.key) +
        '" data-follow-object="' +
        esc(item.object_id) +
        '"' +
        (disabled ? " disabled" : "") +
        ">Mark as Read</button>") +
    "</div></article>"
  );
}
export function renderFollowing(s, signedIn, restoring = false) {
  if (restoring) return '<h2>Following</h2><p role="status">Restoring your account…</p>';
  if (!signedIn)
    return '<h2>Following</h2><p>Sign in to follow players and events and receive in-app match and result notifications.</p><button type="button" class="entry-button primary" data-follow-action="signin">Sign In to Follow</button>';
  const disabled = s.busy || s.loading || !s.loaded;
  return (
    '<div class="following-heading"><h2>Following</h2>' +
    cmd("refresh", "", "Refresh", s.loading || s.busy) +
    "</div>" +
    '<div class="following-feedback" role="' +
    (s.error ? "alert" : "status") +
    '">' +
    esc(s.error || s.message || (s.loading ? "Loading follows…" : "")) +
    "</div>" +
    (s.loaded
      ? '<div class="following-summary"><strong>' +
        s.follows.length +
        " / 100</strong> Followed Players & Events</div>" +
        '<div class="following-grid"><section><h2>My Follows</h2>' +
        (s.follows.length
          ? s.follows
              .map(
                (f) =>
                  '<article class="following-card"><div class="following-heading"><span class="following-tag">' +
                  (f.kind === "player" ? "Player" : "Event") +
                  "</span>" +
                  '<span class="following-tag">' +
                  (f.notifications ? "Notifications On" : "Muted") +
                  "</span></div><h3>" +
                  esc(
                    f.label?.name || "Unavailable " + (f.kind === "player" ? "Player" : "Event")
                  ) +
                  "</h3>" +
                  (f.label?.state ? "<p>" + esc(f.label.state) + "</p>" : "") +
                  '<div class="following-actions">' +
                  (f.label
                    ? '<a class="entry-button secondary" href="' +
                      esc(targetHref(f.kind, f.target_id)) +
                      '">View ' +
                      (f.kind === "player" ? "Player" : "Event") +
                      "</a>"
                    : "") +
                  (f.label || f.notifications
                    ? cmd(
                        f.notifications ? "mute" : "unmute",
                        f.id,
                        f.notifications ? "Mute" : "Unmute",
                        disabled
                      )
                    : "") +
                  cmd("remove", f.id, "Unfollow", disabled) +
                  "</div></article>"
              )
              .join("")
          : '<p class="entry-empty">No follows yet. Browse Players or Events to get started.</p>') +
        '</section><section><h2>Recent Activity</h2><p class="following-time">Confirmed match and event updates from the last 30 days.</p>' +
        (s.items.length
          ? s.items.map((i) => noticeCard(i, disabled)).join("")
          : '<p class="entry-empty">No recent activity from your follows.</p>') +
        (s.previous.length || s.next
          ? '<nav class="following-actions" aria-label="Activity Pages">' +
            cmd("previous", "", "Previous", disabled || !s.previous.length) +
            cmd("next", "", "Next", disabled || !s.next) +
            "</nav>"
          : "") +
        "</section></div>"
      : "")
  );
}
