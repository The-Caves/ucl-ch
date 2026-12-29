import { expect, test } from "@playwright/test";
import { makeDoubleElimination } from "../../src/engine.js";
const event = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const tournament = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const match = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const eventHash = "#spectate/event/" + event;
const tournamentHash = eventHash + "/tournament/" + tournament;
const matchHash = tournamentHash + "/match/" + match;
const trackedPlayer = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const header = {
  id: event,
  name: "Published Winter Open",
  venue: "Public venue",
  city: "Raleigh",
  state: "NC",
  time_zone: "America/New_York",
  starts_at: "2026-12-19T02:00:00Z",
  status: "live",
};
const child = {
  id: tournament,
  name: "Public Singles",
  format: "singles",
  elimination: "single",
  status: "live",
  starts_at: header.starts_at,
};
const result = {
  id: match,
  match_number: 1,
  status: "final",
  score_a: 12,
  score_b: 0,
  result_type: "forfeit",
  winner_entry_id: "b",
  a: { id: "a", players: [{ name: "Visible Entrant" }] },
  b: { id: "b", players: [{ name: "Private Player" }] },
};
const envelope = (data) => ({
  schema_version: 1,
  version: "a".repeat(64),
  observed_at: "2026-12-18T12:00:00Z",
  ...data,
});
async function mockPublic(
  page,
  { pendingDirector = false, secondPage = false, bracketRows = null } = {}
) {
  let withdrawn = false,
    eventStatus = "live",
    version = "a",
    holdNext = null,
    bracketVersion = 0;
  const requests = [];
  await page.route("**/src/ucl-auth-client.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: pendingDirector
        ? `
        const account = {user:{id:"pending-director",emailConfirmed:true},profile:{display_name:"Pending Director",account_kind:"director"},access:{}};
        const session = {user:{id:account.user.id}};
        const application = {id:"pending-reference",applicant_user_id:account.user.id,requested_role:"local",state_code:"NC",status:"pending",created_at:"2026-12-16"};
        const query = {select:()=>query,order:()=>query,limit:async()=>({data:[application]})};
        const client = {auth:{onAuthStateChange:()=>({}),getSession:async()=>({data:{session}})},rpc:async()=>({data:[]}),from:()=>query};
        export async function getUclAuth(){return {client,bindIdentity:()=>({client,loadMyAccount:async()=>account})}}
      `
        : "export async function getUclAuth(){return {client:{auth:{onAuthStateChange:()=>({}),getSession:async()=>({data:{session:null}})},rpc:async(name)=>({data:name==='public_player_directory'?[{id:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',display_name:'Visible Entrant',state:'NC'}]:[]})}}}",
    })
  );
  await page.route("**/rest/v1/rpc/public_spectator_*", async (route) => {
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "apikey,content-type",
      "Access-Control-Allow-Methods": "POST,OPTIONS",
    };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const wire = new URL(route.request().url()).pathname.split("/").at(-1),
      raw = route.request().postDataJSON(),
      conditional = wire === "public_spectator_revalidate",
      name = conditional ? raw.p_endpoint : wire,
      args = conditional ? raw.p_parameters : raw;
    requests.push({
      name,
      args,
      wire,
      raw,
      authorization: route.request().headers().authorization || null,
    });
    let data,
      status = 200;
    if (name === "public_spectator_events_filtered") {
      data = envelope({
        items:
          withdrawn || (args.p_offset === 25 && !secondPage)
            ? []
            : [{ ...header, status: eventStatus }],
        next_offset: args.p_offset === 0 && !withdrawn ? 25 : null,
        version: version.repeat(64),
      });
    } else if (name === "public_spectator_player_tracking" && !withdrawn) {
      const rows = [
        {
          event: header,
          tournament: { ...child, event_id: event },
          match: {
            ...result,
            event_id: event,
            tournament_id: tournament,
            status: "live",
            board: "Board 4",
            result_type: null,
            winner_entry_id: null,
          },
          player_side: "a",
        },
      ].filter((r) => !args.p_status || args.p_status === r.match.status);
      data = envelope({
        player: { id: trackedPlayer, name: "Visible Entrant", state: "NC" },
        items: rows,
        next_offset: null,
      });
    } else if (withdrawn) {
      status = 401;
      data = { code: "42501" };
    } else if (name === "public_spectator_event")
      data = envelope({ event: header, items: [child], next_offset: null });
    else if (name === "public_spectator_tournament")
      data = envelope({ event: header, tournament: child, items: [result], next_offset: null });
    else if (name === "public_spectator_bracket") {
      const next = "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        final = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
      const node = (m) => ({ ...result, event_id: event, tournament_id: tournament, ...m });
      data = envelope({
        event: header,
        tournament: { ...child, event_id: event, elimination: "double" },
        version: bracketVersion.toString(16).padStart(64, "0"),
        items: bracketRows ?? [
          node({ bracket_side: "W", bracket_round: 1, bracket_slot: 0, sources: [] }),
          node({
            id: next,
            match_number: 2,
            bracket_side: "L",
            bracket_round: 1,
            bracket_slot: 0,
            status: "pending",
            result_type: null,
            winner_entry_id: null,
            sources: [{ slot: "a", match_id: match, outcome: "loser" }],
          }),
          node({
            id: final,
            match_number: 3,
            bracket_side: "F",
            bracket_round: 1,
            bracket_slot: 0,
            status: "pending",
            result_type: null,
            winner_entry_id: null,
            sources: [
              { slot: "a", match_id: match, outcome: "winner" },
              { slot: "b", match_id: next, outcome: "winner" },
            ],
          }),
        ],
      });
    } else if (name === "public_spectator_event_scoreboard") {
      const other = {
        ...child,
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        name: "Public Doubles",
        format: "fixed_doubles",
        event_id: event,
      };
      const rows = [
        {
          tournament: other,
          match: {
            ...result,
            id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
            event_id: event,
            tournament_id: other.id,
            status: "live",
            board: "Board 7",
            score_a: 7,
            score_b: 5,
            result_type: null,
            winner_entry_id: null,
          },
        },
        {
          tournament: { ...child, event_id: event },
          match: { ...result, event_id: event, tournament_id: tournament },
        },
      ].filter(
        (r) =>
          (!args.p_format || r.tournament.format === args.p_format) &&
          (!args.p_status || r.match.status === args.p_status)
      );
      data = envelope({ event: header, items: args.p_offset ? [] : rows, next_offset: null });
    } else if (name === "public_spectator_match")
      data = envelope({ event: header, tournament: child, match: result });
    else if (name === "public_spectator_standings")
      data = envelope({
        event: header,
        tournament: child,
        kind: "rounders",
        locked: true,
        items: [{ rank: 1, player: { name: "Private Player" }, games: 1, wins: 1, losses: 0 }],
        next_offset: null,
      });
    else {
      status = 404;
      data = { code: "42501" };
    }
    if (holdNext && name === "public_spectator_events_filtered") {
      const hold = holdNext;
      holdNext = null;
      await hold;
    }
    if (status === 200)
      data.observed_at = new Date(
        Date.parse(data.observed_at) + requests.length * 1000
      ).toISOString();
    if (conditional && status === 200 && data.version === raw.p_known_version)
      data = {
        schema_version: 1,
        version: data.version,
        observed_at: data.observed_at,
        unchanged: true,
      };
    return route.fulfill({
      status,
      headers,
      contentType: "application/json",
      body: JSON.stringify(data),
    });
  });
  return {
    requests,
    setBracket: (rows) => {
      bracketRows = rows;
      bracketVersion++;
    },
    withdraw: () => {
      withdrawn = true;
      version = "c";
    },
    complete: () => {
      eventStatus = "completed";
      version = "b";
    },
    hold: () => {
      let release;
      holdNext = new Promise((resolve) => {
        release = resolve;
      });
      return release;
    },
  };
}
test("published directory, scoped pagination, event hub, match and withdrawal", async ({
  page,
}) => {
  const api = await mockPublic(page);
  await page.goto("/#spectate/events");
  await expect(page.getByRole("heading", { name: "Published Winter Open" })).toBeVisible();
  await expect(page.getByText("Jordan Matthews", { exact: true })).toHaveCount(0);
  await page.getByLabel("Search Events").fill("Winter");
  await page.getByLabel("State", { exact: true }).selectOption("NC");
  await page.getByLabel("Status", { exact: true }).selectOption("live");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect
    .poll(() => api.requests.at(-1)?.args)
    .toMatchObject({ p_search: "Winter", p_state: "NC", p_status: "live", p_offset: 0 });
  await expect(page.getByRole("heading", { name: "Published Winter Open" })).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(
    page.getByText("No events on this page. Return to the previous page.")
  ).toBeVisible();
  await page.getByRole("button", { name: "Previous", exact: true }).click();
  await page.getByRole("link", { name: "View Event" }).click();
  await expect(page).toHaveURL(new RegExp(eventHash + "$"));
  await expect(page.getByRole("heading", { name: "Public Singles" })).toBeVisible();
  await page.getByLabel("Format (This Page)").selectOption("fixed_doubles");
  await expect(page.getByText("No tournaments match this format on this page.")).toBeVisible();
  await page.getByLabel("Format (This Page)").selectOption("singles");
  await page.getByRole("link", { name: "Scores & Bracket" }).click();
  await expect(page).toHaveURL(new RegExp(tournamentHash + "$"));
  await expect(page.getByText("Forfeit", { exact: true })).toBeVisible();
  await expect(page.locator(".spectator-score-side.is-winner")).toContainText("Private Player");
  await page.getByRole("link", { name: "Match Details" }).click();
  await expect(page).toHaveURL(new RegExp(matchHash + "$"));
  await expect(page.getByText("Visible Entrant", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Visible Entrant", { exact: true })).toBeVisible();
  api.withdraw();
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("no longer published");
  await expect(page.getByText("Visible Entrant", { exact: true })).toHaveCount(0);
  expect(api.requests.every((r) => r.authorization === null)).toBe(true);
});
test("public standings, light and dark responsive layouts, reconnect clears and reloads", async ({
  page,
}) => {
  await mockPublic(page);
  await page.addInitScript(() => localStorage.setItem("ucl-theme", "dark"));
  await page.goto("/" + tournamentHash + "/standings");
  await expect(page.getByText("Official Locked Qualification Standings")).toBeVisible();
  await expect(page.getByRole("cell", { name: "Private Player" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.getByRole("alert")).toContainText("Connection lost");
  await expect(page.getByRole("cell", { name: "Private Player" })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByRole("cell", { name: "Private Player" })).toBeVisible();
  await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
});

test("spectator settings Back and Forward restore the original route and revalidate", async ({
  page,
}) => {
  const api = await mockPublic(page);
  await page.goto("/#spectate/events");
  await expect(page.getByRole("heading", { name: header.name })).toBeVisible();
  await page.getByRole("link", { name: "View Event" }).click();
  await expect(page.getByRole("heading", { name: child.name })).toBeVisible();
  const count = () => api.requests.filter((r) => r.name === "public_spectator_event").length;
  const before = count();
  await page.locator(".staging-directory [data-action='settings']").click();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(eventHash + "$"));
  await page.goBack();
  await expect(page.getByRole("heading", { name: child.name })).toBeVisible();
  await expect.poll(count).toBe(before + 1);
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await page.locator("[data-action='settingsback']").click();
  await expect(page.getByRole("heading", { name: child.name })).toBeVisible();
  await expect.poll(count).toBe(before + 2);
  await page.goBack();
  await expect(page).toHaveURL(/#spectate\/events$/);
  await expect(page.getByRole("heading", { name: header.name })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: child.name })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  api.withdraw();
  await page.goBack();
  await expect(page.getByRole("alert")).toContainText("no longer published");
  await expect(page.getByRole("heading", { name: child.name })).toHaveCount(0);
});

test("pending director session restoration preserves public URLs but not private director access", async ({
  page,
}) => {
  const api = await mockPublic(page, { pendingDirector: true });
  await page.goto("/" + matchHash);
  await expect(page.getByRole("button", { name: "My Account", exact: true })).toBeVisible();
  await expect(page.getByText("Visible Entrant", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(matchHash + "$"));
  await page.getByRole("link", { name: "All Events" }).click();
  await expect(page.getByRole("heading", { name: header.name })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "My Account", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: header.name })).toBeVisible();
  await expect(page).toHaveURL(/#spectate\/events$/);
  expect(api.requests.every((r) => r.authorization === null)).toBe(true);
  await page.getByRole("button", { name: "My Account", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Director Approval Pending" })).toBeVisible();
  await page.goto("/#director/overview");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Director Approval Pending" })).toBeVisible();
  await expect(page.locator("form[data-spectator-publication]")).toHaveCount(0);
  await page.goto("/" + matchHash);
  await expect(page.getByText("Visible Entrant", { exact: true })).toBeVisible();
});

test("directory revalidates only the visible current page, preserves draft filters and focus, removes withdrawn events", async ({
  page,
}) => {
  const api = await mockPublic(page, { secondPage: true });
  await page.clock.install();
  await page.goto("/#spectate/events");
  await expect(page.getByRole("heading", { name: header.name })).toBeVisible();
  const search = page.getByLabel("Search Events");
  await search.fill("Winter");
  await page.getByLabel("State", { exact: true }).selectOption("NC");
  await page.getByLabel("From (Venue Date)").fill("2026-12-18");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect
    .poll(() => api.requests.at(-1)?.args)
    .toMatchObject({ p_search: "Winter", p_state: "NC", p_offset: 0 });
  await expect(page.getByRole("heading", { name: header.name })).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Page 2", { exact: true })).toBeVisible();
  await search.fill("Winter draft");
  await page.getByLabel("Status", { exact: true }).selectOption("scheduled");
  await search.focus();
  await search.evaluate((el) => el.setSelectionRange(3, 3));
  const calls = api.requests.length;
  api.complete();
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.fastForward(35000);
  expect(api.requests.length).toBe(calls);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.locator(".spectator-status")).toHaveText("Completed");
  expect(api.requests.length).toBe(calls + 1);
  await expect(search).toHaveValue("Winter draft");
  await expect(search).toBeFocused();
  expect(await search.evaluate((el) => el.selectionStart)).toBe(3);
  await expect(page.getByLabel("State", { exact: true })).toHaveValue("NC");
  await expect(page.getByLabel("Status", { exact: true })).toHaveValue("scheduled");
  await expect(page.getByLabel("From (Venue Date)")).toHaveValue("2026-12-18");
  await expect(page.getByText("Page 2", { exact: true })).toBeVisible();
  expect(api.requests.at(-1).args).toMatchObject({
    p_search: "Winter",
    p_state: "NC",
    p_status: null,
    p_offset: 25,
  });
  const release = api.hold();
  api.withdraw();
  const link = page.getByRole("link", { name: "View Event" });
  await link.focus();
  await page.clock.fastForward(35000);
  await expect.poll(() => api.requests.length).toBe(calls + 2);
  // Duplicate visibility/online notifications while the request is held.
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("online"));
  });
  release();
  await expect(
    page.getByText("No events on this page. Return to the previous page.")
  ).toBeVisible();
  expect(api.requests.length).toBe(calls + 2);
  await expect(link).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Published Events" })).toBeFocused();
  await expect(search).toHaveValue("Winter draft");
  await expect(page.getByText("Page 2", { exact: true })).toBeVisible();
  expect(api.requests.at(-1).args).toMatchObject({
    p_search: "Winter",
    p_state: "NC",
    p_status: null,
    p_offset: 25,
  });
});

test("global venue date and format filters and single event-wide scoreboard", async ({ page }) => {
  const api = await mockPublic(page);
  await page.goto("/#spectate/events");
  await expect(page.getByRole("heading", { name: header.name })).toBeVisible();
  await page.getByLabel("From (Venue Date)").fill("2026-12-18");
  await page.getByLabel("Through (Venue Date)").fill("2026-12-18");
  await page.getByLabel("Format", { exact: true }).selectOption("singles");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect
    .poll(() => api.requests.at(-1))
    .toMatchObject({
      name: "public_spectator_events_filtered",
      args: { p_from: "2026-12-18", p_through: "2026-12-18", p_format: "singles", p_offset: 0 },
    });
  await page.getByRole("link", { name: "View Event" }).click();
  await page.getByRole("link", { name: "Event Scoreboard" }).click();
  await expect(page).toHaveURL(new RegExp(eventHash + "/scoreboard$"));
  await expect(page.getByText("Match 1 · Board 7")).toBeVisible();
  await expect(page.getByRole("link", { name: "Public Doubles" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Public Singles" })).toBeVisible();
  await expect(page.getByText("Forfeit", { exact: true })).toBeVisible();
  expect(api.requests.filter((r) => r.name === "public_spectator_event_scoreboard")).toHaveLength(
    1
  );
  expect(api.requests.filter((r) => r.name === "public_spectator_tournament")).toHaveLength(0);
  await page.getByLabel("Match Status", { exact: true }).selectOption("final");
  await expect(page.getByRole("link", { name: "Public Doubles" })).toHaveCount(0);
  await expect(page.getByText("Forfeit", { exact: true })).toBeVisible();
  await expect
    .poll(() => api.requests.at(-1))
    .toMatchObject({
      name: "public_spectator_event_scoreboard",
      args: { p_event: event, p_status: "final", p_format: null, p_offset: 0 },
    });
  await page.getByLabel("Scoreboard Format").selectOption("fixed_doubles");
  await expect(page.getByText("No published matches match these filters.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Match 1 · Board 7")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
  api.withdraw();
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("no longer published");
  await expect(page.getByText("Match 1 · Board 7")).toHaveCount(0);
  expect(api.requests.every((r) => r.authorization === null)).toBe(true);
});

test("public player tracking board and opponent, filtering, navigation and withdrawal", async ({
  page,
}) => {
  const api = await mockPublic(page);
  await page.goto("/#spectate/players");
  await page.getByRole("link", { name: "Live Matches", exact: true }).click();
  await expect(page).toHaveURL(new RegExp("#spectate/player/" + trackedPlayer + "$"));
  await expect(page.getByRole("heading", { name: "Visible Entrant", exact: true })).toBeVisible();
  await expect(page.getByText("Match 1 · Board 4", { exact: true })).toBeVisible();
  await expect(page.locator(".spectator-score-side").filter({ hasText: "Opponent" })).toContainText(
    "Private Player"
  );
  await expect(page.getByRole("link", { name: "All Players" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
  await page.getByLabel("Match Status", { exact: true }).selectOption("final");
  await expect(page.getByText("No published matches match this status.")).toBeVisible();
  expect(api.requests.at(-1)).toMatchObject({
    name: "public_spectator_player_tracking",
    args: { p_player: trackedPlayer, p_status: "final", p_offset: 0 },
  });
  await page.getByLabel("Match Status", { exact: true }).selectOption("live");
  await expect(page.getByText("Match 1 · Board 4", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Match Details" }).click();
  await expect(page).toHaveURL(new RegExp(matchHash + "$"));
  await page.goBack();
  await expect(page.getByText("Match 1 · Board 4", { exact: true })).toBeVisible();
  api.withdraw();
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("no longer publicly discoverable");
  await expect(page.getByRole("heading", { name: "Visible Entrant", exact: true })).toHaveCount(0);
  expect(api.requests.every((r) => r.authorization === null)).toBe(true);
});

test("initial directory response preserves a search typed while loading", async ({ page }) => {
  const api = await mockPublic(page);
  const release = api.hold();
  await page.goto("/#spectate/events");
  const field = page.getByLabel("Search Events");
  await field.fill("Unsubmitted draft");
  release();
  await expect(page.getByRole("heading", { name: header.name })).toBeVisible();
  await expect(field).toHaveValue("Unsubmitted draft");
  await expect(field).toBeFocused();
});

test("graphical public bracket uses persisted winner/loser edges, zoom, responsive layout and withdrawal", async ({
  page,
}) => {
  const api = await mockPublic(page);
  await page.addInitScript(() => localStorage.setItem("ucl-theme", "dark"));
  await page.goto("/" + tournamentHash);
  await page.getByRole("link", { name: "Graphical Bracket", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Graphical Bracket", exact: true })).toBeVisible();
  await expect(page.locator(".spectator-graph-node")).toHaveCount(3);
  await expect(page.getByRole("heading", { name: "Winners Bracket", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Losers Bracket", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Championship", exact: true })).toBeVisible();
  await expect(page.locator(".spectator-graph-edge")).toHaveCount(3);
  await expect(page.locator(".spectator-graph-edge.is-loser")).toHaveCount(1);
  await expect(page.locator(".spectator-graph-node").first()).toContainText("Forfeit");
  await expect(page.locator(".spectator-graph-node").first().locator(".is-winner")).toContainText(
    "Private Player"
  );
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Zoom Out", exact: true }).click();
  await expect(page.getByText("75%", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Zoom Out", exact: true })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
  await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
  await page.locator(".spectator-graph-node").first().click();
  await expect(page).toHaveURL(new RegExp(matchHash + "$"));
  await page.goBack();
  await expect(page.locator(".spectator-graph-node")).toHaveCount(3);
  api.withdraw();
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("no longer published");
  await expect(page.locator(".spectator-graph-node")).toHaveCount(0);
  expect(api.requests.filter((r) => r.name === "public_spectator_bracket").length).toBeGreaterThan(
    0
  );
  expect(api.requests.every((r) => r.authorization === null)).toBe(true);
});

// Use the established double-elimination generator's actual topology, projected
// into the same shape as the public RPC. UUIDs stand in for persisted match IDs;
// result/availability transitions below are explicit server snapshots.
function generatedBracket(size) {
  const entries = Array.from({ length: size }, (_, i) => i + 1);
  const matches = makeDoubleElimination(entries, "fixture");
  const ids = new Map(
    matches.map((m, i) => [
      m.id,
      "eeeeeeee-eeee-4eee-8eee-" + (i + 1).toString(16).padStart(12, "0"),
    ])
  );
  const entry = (n) =>
    n == null ? null : { id: "entry-" + n, players: [{ name: "Entrant " + n }] };
  return matches.map((m, i) => ({
    id: ids.get(m.id),
    event_id: event,
    tournament_id: tournament,
    match_number: i + 1,
    bracket_side: m.side,
    bracket_round: m.round,
    bracket_slot: m.slot,
    conditional_reset: m.side === "F" && m.round === 2,
    status: m.a != null && m.b != null ? "ready" : "pending",
    resolution: null,
    a: entry(m.a),
    b: entry(m.b),
    score_a: 0,
    score_b: 0,
    winner_entry_id: null,
    result_type: null,
    board: null,
    sources: [
      ["a", m.sourceA],
      ["b", m.sourceB],
    ]
      .filter(([, src]) => src)
      .map(([slot, src]) => ({ slot, match_id: ids.get(src.id), outcome: src.outcome })),
  }));
}

test("two-entry championship and reset show distinct winner/loser slots and live reset board", async ({
  page,
}) => {
  const [opening, championship, reset] = generatedBracket(2);
  expect(championship.sources).toEqual([
    { slot: "a", match_id: opening.id, outcome: "winner" },
    { slot: "b", match_id: opening.id, outcome: "loser" },
  ]);
  expect(reset.sources).toEqual([
    { slot: "a", match_id: championship.id, outcome: "loser" },
    { slot: "b", match_id: championship.id, outcome: "winner" },
  ]);
  const api = await mockPublic(page, { bracketRows: [opening, championship, reset] });
  await page.goto("/" + tournamentHash + "/bracket");
  const nodes = page.locator(".spectator-graph-node");
  await expect(nodes).toHaveCount(3);
  const resetNode = nodes.filter({ hasText: "Match 3" });
  const resetNote = resetNode.locator(".spectator-graph-note");
  await expect(resetNote).toHaveText("If Needed");
  await expect(page.getByRole("heading", { name: "Losers Bracket", exact: true })).toHaveCount(0);
  await expect(page.locator(".spectator-graph-edge")).toHaveCount(4);
  // Match both outcomes and slots from the actual source records. Inspect
  // the coordinates and computed strokes, not only the two DOM elements.
  for (const [source, dest] of [
    [opening, championship],
    [championship, reset],
  ]) {
    const pair = page.locator(
      '.spectator-graph-edge[data-source-match="' +
        source.id +
        '"][data-target-match="' +
        dest.id +
        '"]'
    );
    await expect(pair).toHaveCount(2);
    // Select sibling SVGs by their persisted destination slot.
    const slotA = page.locator(
      '.spectator-graph-edge[data-source-match="' +
        source.id +
        '"][data-target-match="' +
        dest.id +
        '"][data-target-slot="a"]'
    );
    const slotB = page.locator(
      '.spectator-graph-edge[data-source-match="' +
        source.id +
        '"][data-target-match="' +
        dest.id +
        '"][data-target-slot="b"]'
    );
    await expect(slotA).toHaveAttribute("data-outcome", dest.sources[0].outcome);
    await expect(slotB).toHaveAttribute("data-outcome", dest.sources[1].outcome);
    const geometry = await pair.evaluateAll((lines) =>
      lines.map((l) => ({
        slot: l.dataset.targetSlot,
        points: l
          .getAttribute("points")
          .split(" ")
          .map((p) => p.split(",").map(Number)),
        dash: getComputedStyle(l).strokeDasharray,
      }))
    );
    const top = geometry.find((l) => l.slot === "a"),
      bottom = geometry.find((l) => l.slot === "b");
    expect(top.points[0][1]).toBeLessThan(bottom.points[0][1]);
    expect(top.points.at(-1)[1]).toBeLessThan(bottom.points.at(-1)[1]);
    expect(top.points[1][0]).toBeGreaterThan(bottom.points[1][0]);
    expect(top.dash).not.toEqual(bottom.dash);
  }
  const openingFinal = {
    ...opening,
    status: "final",
    score_a: 21,
    score_b: 12,
    result_type: "played",
    winner_entry_id: opening.a.id,
  };
  const championshipFinal = {
    ...championship,
    a: opening.a,
    b: opening.b,
    status: "final",
    score_a: 10,
    score_b: 21,
    result_type: "played",
    winner_entry_id: opening.b.id,
  };
  const resetReady = { ...reset, a: opening.a, b: opening.b, status: "ready" };
  const refresh = page.getByRole("button", { name: "Refresh", exact: true });
  api.setBracket([openingFinal, championshipFinal, resetReady]);
  await refresh.click();
  await expect(resetNode.locator(".spectator-graph-node-head")).toContainText("Ready");
  await expect(resetNote).toHaveText("Reset Activated");
  await expect(resetNode).not.toContainText("If Needed");
  api.setBracket([
    openingFinal,
    championshipFinal,
    { ...resetReady, status: "live", score_a: 7, score_b: 5, board: "Board 12" },
  ]);
  await refresh.click();
  await expect(resetNode.locator(".spectator-graph-node-head")).toContainText("Live");
  await expect(resetNode).toHaveClass(/is-live/);
  await expect(resetNote).toHaveText("Board 12");
  await resetNode.scrollIntoViewIfNeeded();
  await expect(resetNote).toBeInViewport();
  expect(
    await resetNote.evaluate((note) => {
      const r = note.getBoundingClientRect(),
        card = note.closest(".spectator-graph-node").getBoundingClientRect();
      return (
        r.width > 0 &&
        r.height > 0 &&
        r.bottom <= card.bottom &&
        r.left >= card.left &&
        note.scrollWidth <= note.clientWidth
      );
    })
  ).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
  api.setBracket([
    openingFinal,
    championshipFinal,
    {
      ...resetReady,
      status: "final",
      score_a: 21,
      score_b: 15,
      winner_entry_id: opening.a.id,
      result_type: "played",
    },
  ]);
  await refresh.click();
  await expect(resetNode.locator(".spectator-graph-node-head")).toContainText("Final");
  await expect(resetNode.locator(".is-winner")).toContainText("Entrant 1");
  await expect(resetNote).toHaveCount(0);
  await expect(resetNode).not.toContainText("If Needed");
  await expect(page.locator(".spectator-graph-edge")).toHaveCount(4);
});

test("two-entry championship decides reset not needed without retaining conditional or board text", async ({
  page,
}) => {
  const [opening, championship, reset] = generatedBracket(2);
  const api = await mockPublic(page, { bracketRows: [opening, championship, reset] });
  await page.goto("/" + tournamentHash + "/bracket");
  const resetNode = page.locator(".spectator-graph-node").filter({ hasText: "Match 3" });
  await expect(resetNode).toContainText("If Needed");
  api.setBracket([
    {
      ...opening,
      status: "final",
      score_a: 21,
      score_b: 12,
      winner_entry_id: opening.a.id,
      result_type: "played",
    },
    {
      ...championship,
      a: opening.a,
      b: opening.b,
      status: "final",
      score_a: 21,
      score_b: 10,
      winner_entry_id: opening.a.id,
      result_type: "played",
    },
    { ...reset, status: "void", resolution: "reset_not_needed" },
  ]);
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(resetNode).toContainText("Reset Not Needed");
  await expect(resetNode).not.toContainText("If Needed");
  await expect(resetNode.locator(".spectator-graph-note")).toHaveCount(0);
  await expect(page.locator(".spectator-graph-edge")).toHaveCount(4);
});

test("maximum 128-entry double elimination renders all 255 nodes and 382 persisted edges", async ({
  page,
}) => {
  const rows = generatedBracket(128);
  const api = await mockPublic(page, { bracketRows: rows });
  await page.goto("/" + tournamentHash + "/bracket");
  const nodes = page.locator(".spectator-graph-node"),
    edges = page.locator(".spectator-graph-edge");
  await expect(nodes).toHaveCount(255);
  await expect(edges).toHaveCount(382);
  const expected = rows
    .flatMap((m) => m.sources.map((s) => [s.match_id, m.id, s.slot, s.outcome].join(":")))
    .sort();
  expect(
    await edges.evaluateAll((es) =>
      es
        .map((e) =>
          [
            e.dataset.sourceMatch,
            e.dataset.targetMatch,
            e.dataset.targetSlot,
            e.dataset.outcome,
          ].join(":")
        )
        .sort()
    )
  ).toEqual(expected);
  const viewport = page.getByRole("region", { name: "Elimination bracket, scroll to explore" });
  expect(
    await viewport.evaluate((v) => v.scrollWidth > v.clientWidth && v.scrollHeight > v.clientHeight)
  ).toBe(true);
  const reset = rows.at(-1);
  const resetNode = nodes.filter({ hasText: "Match 255" });
  expect(reset.conditional_reset).toBe(true);
  await expect(resetNode).toHaveAttribute("href", tournamentHash + "/match/" + reset.id);
  await expect(resetNode).toContainText("If Needed");
  const map = page.locator(".spectator-graph-map");
  expect(
    await map.evaluate((el) =>
      Array.from(el.querySelectorAll(".spectator-graph-node")).every(
        (node) =>
          node.offsetLeft >= 0 &&
          node.offsetTop >= 0 &&
          node.offsetLeft + node.offsetWidth <= el.offsetWidth &&
          node.offsetTop + node.offsetHeight <= el.offsetHeight
      )
    )
  ).toBe(true);
  await page.getByRole("button", { name: "Zoom In", exact: true }).click();
  await expect(page.getByText("125%", { exact: true })).toBeVisible();
  await resetNode.scrollIntoViewIfNeeded();
  await expect(resetNode).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
  await page.getByRole("button", { name: "Reset Zoom", exact: true }).click();
  await expect(page.getByText("100%", { exact: true })).toBeVisible();
  await expect(nodes).toHaveCount(255);
  expect(api.requests.filter((r) => r.name === "public_spectator_bracket")).toHaveLength(1);
});

test("compact refresh confirms current scope without rebuilding directory or overwriting draft, then withdrawal removes results", async ({
  page,
}) => {
  const api = await mockPublic(page);
  await page.clock.install();
  await page.goto("/#spectate/events");
  const heading = page.getByRole("heading", { name: header.name });
  await expect(heading).toBeVisible();
  const search = page.getByLabel("Search Events");
  await search.fill("unsaved draft");
  await search.focus();
  await search.evaluate((el) => el.setSelectionRange(2, 2));
  const stamp = await page.locator("[data-spectator-confirmed]").textContent();
  const calls = api.requests.length;
  await page.clock.fastForward(35000);
  await expect.poll(() => api.requests.length).toBe(calls + 1);
  expect(api.requests.at(-1).wire).toBe("public_spectator_revalidate");
  expect(api.requests.at(-1).raw).toEqual({
    p_endpoint: "public_spectator_events_filtered",
    p_parameters: api.requests[0].args,
    p_known_version: "a".repeat(64),
  });
  await expect(page.locator("[data-spectator-confirmed]")).not.toHaveText(stamp);
  await expect(search).toHaveValue("unsaved draft");
  await expect(search).toBeFocused();
  expect(await search.evaluate((el) => el.selectionStart)).toBe(2);
  await expect(heading).toBeVisible();
  api.withdraw();
  await page.clock.fastForward(35000);
  await expect(heading).toHaveCount(0);
  await expect(page.getByText("No published events yet.", { exact: false })).toBeVisible();
  expect(api.requests.at(-1).wire).toBe("public_spectator_revalidate");
  expect(api.requests.every((r) => r.authorization === null)).toBe(true);
});

test("offline hides confirmed match and shows last verification time; reconnect uses a full authorized read", async ({
  page,
}) => {
  const api = await mockPublic(page);
  await page.goto("/" + matchHash);
  await expect(page.getByText("Visible Entrant", { exact: true })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.getByRole("alert")).toContainText("Connection lost");
  await expect(page.locator("[data-spectator-confirmed]")).toContainText(
    "Current Data Unavailable"
  );
  await expect(page.getByText("Visible Entrant", { exact: true })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText("Visible Entrant", { exact: true })).toBeVisible();
  expect(api.requests.at(-1).wire).toBe("public_spectator_match");
  await expect(page.locator("[data-spectator-confirmed]")).not.toContainText(
    "Current Data Unavailable"
  );
});
