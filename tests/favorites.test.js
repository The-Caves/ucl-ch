import test from "node:test";
import assert from "node:assert/strict";
import {
  readFavorites,
  toggleFavorite,
  isFavorite,
  favoriteButton,
  renderFavorites,
  renderPlayerAvatar,
} from "../src/favorites.js";
const store = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k), setItem: (k, v) => data.set(k, v) };
};
test("favorites are typed, account-scoped, persistent and unavailable to guests", () => {
  const s = store();
  assert.throws(() => toggleFavorite(s, null, "player", "1"));
  assert.throws(() => toggleFavorite(s, "a", "invalid", "1"));
  assert.equal(toggleFavorite(s, "a", "player", 1).saved, true);
  toggleFavorite(s, "a", "event", "1");
  toggleFavorite(s, "a", "tournament", "1");
  assert.equal(readFavorites(s, "a").length, 3);
  assert.equal(readFavorites(s, "b").length, 0);
  assert.deepEqual(readFavorites(s, null), []);
  assert.equal(toggleFavorite(s, "a", "player", "1").saved, false);
  assert.equal(isFavorite(readFavorites(s, "a"), "event", "1"), true);
  toggleFavorite(s, "b", "player", "1");
  assert.equal(readFavorites(s, "b").length, 1);
  assert.equal(readFavorites(s, "a").length, 2);
});
test("favorites hearts are accessible and cards filter by type with safe identity rendering", () => {
  assert.match(favoriteButton("player", "1", "Taylor Brooks", true), /aria-pressed="true"/);
  assert.match(favoriteButton("event", "1", "<Event>"), /Save &lt;Event&gt; to Favorites/);
  const html = renderFavorites(
    [
      { kind: "player", id: "1", name: "Taylor Brooks", route: "playerdetail:1" },
      { kind: "event", id: "1", name: "Event One", route: "eventgroup:1" },
    ],
    "player"
  );
  assert.match(html, /Taylor Brooks/);
  assert.match(html, />TB</);
  assert.doesNotMatch(html, /Event One/);
  assert.match(
    renderPlayerAvatar({ name: "Taylor Brooks", avatar_url: "https://example.invalid/photo.jpg" }),
    /<img /
  );
  assert.doesNotMatch(
    renderPlayerAvatar({ name: "Taylor Brooks", avatar_url: "javascript:alert(1)" }),
    /<img /
  );
});

test("account favorites service issues bounded owner-scoped requests only on explicit load or mutation", async () => {
  const { createAccountFavorites } = await import("../src/favorites.js");
  const calls = [];
  const client = {
    from(table) {
      assert.equal(table, "preview_favorites");
      return {
        select(columns) {
          assert.equal(columns, "kind,target_key");
          return {
            eq(key, owner) {
              assert.equal(key, "user_id");
              return {
                order() {
                  return {
                    limit(n) {
                      calls.push(["load", owner, n]);
                      return Promise.resolve({ data: [{ kind: "player", target_key: "1" }] });
                    },
                  };
                },
              };
            },
          };
        },
        insert(row) {
          calls.push(["insert", row]);
          return Promise.resolve({ error: null });
        },
        delete() {
          return {
            eq(k1, owner) {
              assert.equal(k1, "user_id");
              return {
                eq(k2, kind) {
                  assert.equal(k2, "kind");
                  return {
                    eq(k3, id) {
                      assert.equal(k3, "target_key");
                      calls.push(["delete", owner, kind, id]);
                      return Promise.resolve({ error: null });
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  const service = createAccountFavorites(client);
  assert.deepEqual(await service.load("owner-a"), [{ kind: "player", id: "1" }]);
  await service.save("owner-a", "player", "1", true);
  await service.save("owner-a", "player", "1", false);
  assert.deepEqual(calls, [
    ["load", "owner-a", 1000],
    ["insert", { user_id: "owner-a", kind: "player", target_key: "1" }],
    ["delete", "owner-a", "player", "1"],
  ]);
  await assert.rejects(service.load(null));
  await assert.rejects(service.save("owner-a", "bad", "1", true));
  assert.equal(calls.length, 3);
});
test("actual staging migration separates the fixture catalog from account-owned rows", async () => {
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(
    new URL(
      "../supabase/migrations/20261217042302_account_owned_preview_favorites.sql",
      import.meta.url
    ),
    "utf8"
  );
  assert.match(sql, /references public\.profiles\(id\) on delete cascade/i);
  assert.match(sql, /references app_private\.preview_favorite_targets/i);
  assert.match(sql, /primary key \(user_id, kind, target_key\)/i);
  assert.match(sql, /revoke all on public\.preview_favorites from public, anon, authenticated/i);
  assert.equal((sql.match(/\(select auth\.uid\(\)\) = user_id/g) || []).length, 3);
  assert.doesNotMatch(sql, /grant update|grant.*to anon/i);
});
