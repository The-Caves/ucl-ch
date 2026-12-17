// The explicit local demo has a browser-only store. Signed-in accounts use the isolated staging preview store.
const KINDS = ["player", "event", "tournament"];
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
const valid = (kind, id) =>
  KINDS.includes(kind) && typeof id === "string" && id.length > 0 && id.length <= 160;
const key = (owner) => "ucl-preview-favorites-v1:" + encodeURIComponent(owner);
export function readFavorites(storage, owner) {
  if (!owner) return [];
  try {
    const data = JSON.parse(storage.getItem(key(owner)) || "[]");
    return Array.isArray(data) ? data.filter((r) => r && valid(r.kind, r.id)).slice(0, 1000) : [];
  } catch {
    return [];
  }
}
export function isFavorite(rows, kind, id) {
  return rows.some((r) => r.kind === kind && r.id === String(id));
}
export function toggleFavorite(storage, owner, kind, id) {
  id = String(id);
  if (!owner || !valid(kind, id)) throw Error("Sign in to save favorites.");
  const current = readFavorites(storage, owner),
    saved = !isFavorite(current, kind, id);
  if (saved && current.length >= 1000) throw Error("Your preview favorites list is full.");
  const next = saved
    ? [{ kind, id }, ...current]
    : current.filter((r) => !(r.kind === kind && r.id === id));
  storage.setItem(key(owner), JSON.stringify(next));
  return { saved, rows: next };
}
export function favoriteButton(kind, id, name, saved = false) {
  if (!valid(kind, String(id))) return "";
  return (
    '<button type="button" class="favorite-heart' +
    (saved ? " is-saved" : "") +
    '" data-action="savefavorite:' +
    esc(kind) +
    ":" +
    esc(id) +
    '" data-favorite-name="' +
    esc(name) +
    '" aria-pressed="' +
    saved +
    '" aria-label="' +
    esc((saved ? "Remove " : "Save ") + name + (saved ? " from Favorites" : " to Favorites")) +
    '"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M20.8 4.8a5.5 5.5 0 0 0-7.8 0l-1 1-1-1a5.5 5.5 0 0 0-7.8 7.8l8.8 8.4 8.8-8.4a5.5 5.5 0 0 0 0-7.8Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>'
  );
}
export function renderPlayerAvatar(player, cls = "") {
  const initials = String(player?.name || "Player")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((v) => v[0] || "")
    .join("")
    .toUpperCase();
  const photo = String(player?.avatar_url || player?.avatarUrl || "");
  return (
    '<span class="league-player-avatar ' +
    esc(cls) +
    '" aria-hidden="true"><span>' +
    esc(initials) +
    "</span>" +
    (/^https:\/\/[^\s]+$/i.test(photo)
      ? '<img src="' + esc(photo) + '" alt="" loading="lazy" referrerpolicy="no-referrer">'
      : "") +
    "</span>"
  );
}
export function renderFavorites(rows, tab = "all") {
  const tabs = [
    ["all", "All"],
    ["player", "Players"],
    ["event", "Events"],
    ["tournament", "Tournaments"],
  ];
  const filtered = tab === "all" ? rows : rows.filter((r) => r.kind === tab);
  return (
    '<div class="spectator-shell favorites-page"><header class="discovery-heading favorites-heading"><h1>Favorites</h1></header><div class="favorite-tabs" role="group" aria-label="Favorite Types">' +
    tabs
      .map(
        ([k, l]) =>
          '<button type="button" data-action="favoritefilter:' +
          k +
          '" aria-pressed="' +
          (k === tab) +
          '">' +
          l +
          "</button>"
      )
      .join("") +
    '</div><div class="favorites-list">' +
    (filtered.length
      ? filtered
          .map(
            (r) =>
              '<article class="favorite-card">' +
              (r.kind === "player"
                ? renderPlayerAvatar(r)
                : '<span class="favorite-category-icon" aria-hidden="true">' +
                  (r.kind === "event" ? "Event" : "Tournament") +
                  "</span>") +
              '<div class="favorite-card-title"><h2>' +
              esc(r.name) +
              "</h2>" +
              (r.detail ? "<p>" + esc(r.detail) + "</p>" : "") +
              '</div><button type="button" class="public-link primary" data-action="' +
              esc(r.route) +
              '">View</button>' +
              favoriteButton(r.kind, r.id, r.name, true) +
              "</article>"
          )
          .join("")
      : '<div class="public-empty favorite-empty"><h2>No Favorites Yet</h2><p>Tap the heart on a player profile, event or tournament to save it here.</p><button class="public-link primary" data-action="page:players">Find Players</button> <button class="public-link" data-action="page:events">Find Events</button></div>') +
    "</div></div>"
  );
}

// Real accounts use the staging Data API. Preview targets never become real player IDs.
export function createAccountFavorites(client) {
  return {
    async load(userId) {
      if (!userId) throw Error("Sign in to save favorites.");
      const { data, error } = await client
        .from("preview_favorites")
        .select("kind,target_key")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(1000);
      if (error) throw Error("Unable to load your Favorites. Please try again.");
      return (data || [])
        .map((r) => ({ kind: r.kind, id: r.target_key }))
        .filter((r) => valid(r.kind, r.id));
    },
    async save(userId, kind, id, saved) {
      id = String(id);
      if (!userId || !valid(kind, id)) throw Error("Sign in to save favorites.");
      const table = client.from("preview_favorites");
      const result = saved
        ? await table.insert({ user_id: userId, kind, target_key: id })
        : await table.delete().eq("user_id", userId).eq("kind", kind).eq("target_key", id);
      // A duplicate save from another device is idempotent.
      if (result.error && !(saved && result.error.code === "23505"))
        throw Error("Unable to update your Favorites. Please try again.");
    },
  };
}
