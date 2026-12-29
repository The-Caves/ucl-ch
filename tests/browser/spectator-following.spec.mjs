import { test, expect } from "@playwright/test";
const ids = {
  a: "a1111111-1111-4111-8111-111111111111",
  b: "a2222222-2222-4222-8222-222222222222",
  event: "a3333333-3333-4333-8333-333333333333",
  player: "a4444444-4444-4444-8444-444444444444",
  tournament: "a5555555-5555-4555-8555-555555555555",
  match: "a6666666-6666-4666-8666-666666666666",
  followPlayer: "a7777777-7777-4777-8777-777777777777",
  followEvent: "a8888888-8888-4888-8888-888888888888",
};
const at = "2026-12-19T12:00:00Z",
  key = "a".repeat(64);
const event = {
  id: ids.event,
  name: "Published Winter Open",
  state: "NC",
  status: "live",
  starts_at: at,
  time_zone: "UTC",
};
const player = { id: ids.player, name: "Public Player", state: "NC" };
const tournament = {
  id: ids.tournament,
  event_id: ids.event,
  name: "Open Singles",
  status: "live",
  format: "singles",
  elimination: "single",
  starts_at: at,
};
const match = {
  id: ids.match,
  event_id: ids.event,
  tournament_id: ids.tournament,
  match_number: 1,
  status: "live",
  score_a: 4,
  score_b: 2,
  board: "Board 7",
  a: { id: "a", players: [{ name: "Public Player" }] },
  b: { id: "b", players: [{ name: "Private Player" }] },
};
const envelope = (data) => ({
  schema_version: 1,
  version: "a".repeat(64),
  observed_at: at,
  ...data,
});
function backend() {
  const records = new Map(),
    read = new Set(),
    calls = [];
  let withdraw = false,
    hold = null,
    release;
  function list(actor) {
    if (!records.has(actor)) records.set(actor, []);
    return records.get(actor);
  }
  return {
    calls,
    list,
    withdraw() {
      withdraw = true;
    },
    holdNext() {
      hold = true;
    },
    release() {
      release?.();
    },
    held() {
      return typeof release === "function";
    },
    async rpc(actor, name, args, version) {
      calls.push({ actor, name, args, version });
      if (name === "get_my_access") return { data: { user_id: actor } };
      if (name === "public_player_directory")
        return { data: [{ id: ids.player, display_name: player.name, state: "NC" }] };
      if (name === "my_spectator_follows")
        return {
          data: list(actor).map((f) =>
            withdraw && f.kind === "event" ? { ...f, label: null, target_id: null } : f
          ),
        };
      if (name === "my_spectator_activity") {
        const data = {
          items:
            list(actor).some((f) => f.notifications && !(withdraw && f.kind === "event")) &&
            !withdraw
              ? [
                  {
                    key,
                    kind: "match",
                    object_id: ids.match,
                    at,
                    status: "live",
                    read: read.has(actor),
                    event,
                    tournament,
                    match,
                  },
                ]
              : [],
          next_cursor: null,
        };
        if (actor === ids.a && hold) {
          hold = null;
          await new Promise((r) => {
            release = r;
          });
        }
        return { data };
      }
      if (name === "write_spectator_follow") {
        if (!actor) return { error: { code: "42501" } };
        const action = args.p_action,
          rows = list(actor);
        if (action === "add") {
          const kind = args.p_kind,
            target = args.p_target;
          if (!rows.some((f) => f.kind === kind && f.target_id === target))
            rows.push({
              id: kind === "event" ? ids.followEvent : ids.followPlayer,
              kind,
              target_id: target,
              label: { name: kind === "event" ? event.name : player.name, state: "NC" },
              notifications: true,
            });
        } else {
          const f = rows.find((x) => x.id === args.p_follow);
          if (f && action === "remove") rows.splice(rows.indexOf(f), 1);
          else if (f) f.notifications = action === "unmute";
        }
        return { data: { ok: true } };
      }
      if (name === "read_spectator_notice") {
        read.add(actor);
        return { data: { ok: true } };
      }
      return { data: [] };
    },
  };
}
async function install(page, server, actor = ids.a, { signed = true } = {}) {
  await page.route(/https:\/\/esm\.sh\/@supabase\/supabase-js@2\.120\.1\?bundle/, (r) =>
    r.fulfill({
      contentType: "text/javascript",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: `
    const key="qa-following-session";
    const makeSession=(actor,version=1)=>actor?{user:{id:actor},access_token:"qa."+btoa(JSON.stringify({sub:actor,role:"authenticated",version})).replaceAll("+","-").replaceAll("/","_").replaceAll("=","")+".unsigned-test"}:null;
    if(localStorage.getItem(key)===null)localStorage.setItem(key,JSON.stringify(makeSession(${signed ? JSON.stringify(actor) : "null"})));
    const session=()=>JSON.parse(localStorage.getItem(key));
    const claims=token=>token?JSON.parse(atob(token.split(".")[1].replaceAll("-","+").replaceAll("_","/"))):{};
    const profile=actor=>({id:actor,display_name:actor==="${ids.b}"?"Taylor Partner":actor==="${ids.b}"?"Second Director":"QA Player",account_kind:"player"});
    const listeners=[];
    const emit=(event,s)=>{window.qaLastAuthEvent={event,actor:s?.user?.id||null};for(const fn of listeners)fn(event,s)};
    addEventListener("storage",e=>{if(e.key===key&&!window.qaSuppressAuthEvents){const s=session();emit(s?(JSON.parse(e.oldValue)?.user?.id===s.user.id?"TOKEN_REFRESHED":"SIGNED_IN"):"SIGNED_OUT",s)}});
    window.qaSetIdentity=(actor,version=1,event="SIGNED_IN")=>{const s=makeSession(actor,version);localStorage.setItem(key,JSON.stringify(s));emit(event,s)};
    window.qaEmitCurrent=()=>emit("SIGNED_IN",session());
    const auth={
      onAuthStateChange(fn){listeners.push(fn);return{}},
      getSession:async()=>({data:{session:session()}}),
      getUser:async(token)=>{const a=claims(token||session()?.access_token).sub;return{data:{user:a?{id:a,email_confirmed_at:"2030-01-01"}:null}}},
      signUp:async()=>({}), signInWithPassword:async()=>{window.qaSetIdentity("${ids.a}");return {data:{session:session(),user:session().user}}},signOut:async()=>{window.qaSetIdentity(null,1,"SIGNED_OUT");return{}}
    };
    export function createClient(_url,_key,options={}){
      const token=async()=>options.accessToken?await options.accessToken():session()?.access_token;
      const query=table=>{let expected;const q={select:()=>q,eq:(_k,v)=>{expected=v;return q},order:()=>q,limit:async()=>({data:[]}),single:async()=>{const a=claims(await token()).sub;return a===expected&&table==="profiles"?{data:profile(a)}:{error:{code:"42501"}}}};return q};
      return{auth,from:query,rpc:async(name,args={})=>{
        if(window.qaHoldBeforeBearer===name){window.qaHoldBeforeBearer=null;await new Promise(resolve=>{window.qaReleaseBearer=resolve})}
        let c;try{c=claims(await token())}catch(error){window.qaRejectedBearer=(window.qaRejectedBearer||0)+1;throw error}
        try{return await (await (options.global?.fetch||fetch)("/qa-following-rpc",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,args,actor:c.sub||null,version:c.version||null})})).json()}finally{(window.qaCompletedRpc||=[]).push({name,actor:c.sub||null})}
      }};
    }
  `,
    })
  );
  await page.route("**/qa-following-rpc", async (r) => {
    const { name, args, actor: authenticatedActor, version } = r.request().postDataJSON();
    await r.fulfill({
      contentType: "application/json",
      json: await server.rpc(authenticatedActor, name, args, version),
    });
  });
}
async function installPublic(page, server, { signed = true } = {}) {
  await install(page, server, ids.a, { signed });
  await page.route("**/rest/v1/rpc/public_spectator_*", async (r) => {
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "apikey,content-type",
      "Access-Control-Allow-Methods": "POST,OPTIONS",
    };
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers });
    expect(r.request().headers().authorization).toBeUndefined();
    const wire = new URL(r.request().url()).pathname.split("/").at(-1);
    const raw = r.request().postDataJSON();
    const name = wire === "public_spectator_revalidate" ? raw.p_endpoint : wire;
    const data =
      name === "public_spectator_player_tracking"
        ? { player, items: [{ event, tournament, match, player_side: "a" }], next_offset: null }
        : name === "public_spectator_events_filtered"
          ? { items: [event], next_offset: null }
          : { event, items: [tournament], next_offset: null };
    const full = envelope(data);
    const json =
      wire === "public_spectator_revalidate" && raw.p_known_version === full.version
        ? {
            schema_version: 1,
            version: full.version,
            observed_at: full.observed_at,
            unchanged: true,
          }
        : full;
    await r.fulfill({ headers, contentType: "application/json", json });
  });
}
const followButton = (page) => page.getByRole("button", { name: "Follow", exact: true });
const followingLink = (page) => page.getByRole("link", { name: "Following", exact: true });
const workspace = (page) => page.locator("[data-following-workspace]");
async function openFollowing(page, server) {
  await installPublic(page, server);
  await page.goto("/#spectate/following");
  await expect(workspace(page).getByText("No follows yet.", { exact: false })).toBeVisible();
}
test("anonymous spectator signs in and returns without silently adding a follow", async ({
  page,
}) => {
  const server = backend();
  await installPublic(page, server, { signed: false });
  await page.goto("/#spectate/player/" + ids.player);
  await expect(page.getByText("Live & Recent Matches")).toBeVisible();
  await followButton(page).click();
  const form = page.locator("#uclAuthForm");
  await form.locator("[name=email]").fill("qa@example.invalid");
  await form.locator("[name=password]").fill("fictional-password");
  await form.locator("button[type=submit]").click();
  await expect(page).toHaveURL(new RegExp("#spectate/player/" + ids.player + "$"));
  await expect(followButton(page)).toBeEnabled();
  expect(server.calls.filter((c) => c.name === "write_spectator_follow")).toHaveLength(0);
  await followButton(page).click();
  await expect(page.getByRole("button", { name: "Following", exact: true })).toBeEnabled();
  expect(
    server.calls.filter((c) => c.name === "write_spectator_follow").map((c) => c.actor)
  ).toEqual([ids.a]);
});
test("follow player and event, view authoritative notice, mute and remove with responsive layout", async ({
  page,
}) => {
  const server = backend();
  await installPublic(page, server);
  await page.goto("/#spectate/player/" + ids.player);
  await expect(followButton(page)).toBeEnabled();
  await followButton(page).click();
  await expect(page.getByRole("button", { name: "Following", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Events", exact: true }).click();
  await expect(followButton(page)).toBeEnabled();
  await followButton(page).click();
  await expect(page.getByRole("button", { name: "Following", exact: true })).toBeEnabled();
  await followingLink(page).click();
  await expect(workspace(page).getByText("2 / 100")).toBeVisible();
  await expect(workspace(page).getByText("Board: Board 7")).toBeVisible();
  await expect(workspace(page).getByText("Private Player", { exact: false })).toBeVisible();
  await workspace(page).getByRole("button", { name: "Mark as Read" }).click();
  await expect(workspace(page).getByText("Read", { exact: true })).toBeVisible();
  const playerCard = workspace(page)
    .locator(".following-card")
    .filter({ has: page.getByRole("heading", { name: player.name, exact: true }) });
  await playerCard.getByRole("button", { name: "Mute", exact: true }).click();
  await expect(playerCard.getByText("Muted", { exact: true })).toBeVisible();
  await page.reload();
  await expect(playerCard.getByRole("button", { name: "Unmute" })).toBeVisible();
  await playerCard.getByRole("button", { name: "Unfollow" }).click();
  await expect(workspace(page).getByText("1 / 100")).toBeVisible();
  server.withdraw();
  await workspace(page).getByRole("button", { name: "Refresh" }).click();
  await expect(workspace(page).getByRole("heading", { name: "Unavailable Event" })).toBeVisible();
  await expect(workspace(page).getByText("No recent activity", { exact: false })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
  await page
    .locator(".staging-directory .admin-actions")
    .getByRole("button", { name: "Settings", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await page.goBack();
  await expect(workspace(page).getByRole("heading", { name: "Unavailable Event" })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await page.getByRole("radio", { name: /Dark/ }).check();
  await page.goBack();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(workspace(page).getByRole("heading", { name: "Unavailable Event" })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
});
test("cross-tab changes discard delayed notification reads and block old-account mutations", async ({
  page,
}) => {
  const server = backend();
  await openFollowing(page, server);
  await page.goto("/#spectate/player/" + ids.player);
  await expect(followButton(page)).toBeEnabled();
  await followButton(page).click();
  await expect(page.getByRole("button", { name: "Following", exact: true })).toBeEnabled();
  await followingLink(page).click();
  await expect(workspace(page).getByText("1 / 100")).toBeVisible();
  const other = await page.context().newPage();
  await installPublic(other, server);
  await other.goto("/#spectate/following");
  await expect(workspace(other).getByText("1 / 100")).toBeVisible();
  server.holdNext();
  await workspace(page).getByRole("button", { name: "Refresh" }).click();
  await expect.poll(() => server.held()).toBe(true);
  await other.evaluate((b) => window.qaSetIdentity(b), ids.b);
  await expect(workspace(page).getByText("No follows yet.", { exact: false })).toBeVisible();
  const late = page.waitForResponse(
    (r) =>
      r.url().endsWith("/qa-following-rpc") &&
      r.request().postDataJSON()?.name === "my_spectator_activity" &&
      r.request().postDataJSON()?.actor === ids.a
  );
  server.release();
  await late;
  await expect(workspace(page).getByText("Published Winter Open")).toHaveCount(0);
  await other.evaluate((a) => window.qaSetIdentity(a), ids.a);
  await expect(workspace(page).getByText("1 / 100")).toBeVisible();
  await page.evaluate(() => (window.qaHoldBeforeBearer = "write_spectator_follow"));
  await workspace(page).getByRole("button", { name: "Unfollow" }).click();
  await expect.poll(() => page.evaluate(() => typeof window.qaReleaseBearer)).toBe("function");
  const number = server.calls.filter((c) => c.name === "write_spectator_follow").length;
  await other.evaluate((b) => window.qaSetIdentity(b), ids.b);
  await expect(workspace(page).getByText("No follows yet.", { exact: false })).toBeVisible();
  const rejected = await page.evaluate(() => window.qaRejectedBearer || 0);
  await page.evaluate(() => window.qaReleaseBearer());
  await expect
    .poll(() => page.evaluate(() => window.qaRejectedBearer || 0))
    .toBeGreaterThan(rejected);
  await expect
    .poll(() => server.calls.filter((c) => c.name === "write_spectator_follow").length)
    .toBe(number);
  await other.evaluate((a) => window.qaSetIdentity(a), ids.a);
  await expect(workspace(page).getByText("1 / 100")).toBeVisible();
  await other.evaluate((a) => window.qaSetIdentity(a, 2, "TOKEN_REFRESHED"), ids.a);
  await expect(workspace(page).getByText("1 / 100")).toBeVisible();
  await other.close();
});
