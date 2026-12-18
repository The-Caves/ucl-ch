import { expect, test } from "@playwright/test";
const event = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const tournament = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const match = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const eventHash = "#spectate/event/" + event;
const tournamentHash = eventHash + "/tournament/" + tournament;
const matchHash = tournamentHash + "/match/" + match;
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
async function mockPublic(page) {
  let withdrawn = false;
  const requests = [];
  await page.route("**/src/ucl-auth-client.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: "export async function getUclAuth(){return {client:{auth:{onAuthStateChange:()=>({}),getSession:async()=>({data:{session:null}})},rpc:async()=>({data:[]})}}}",
    })
  );
  await page.route("**/rest/v1/rpc/public_spectator_*", async (route) => {
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "apikey,content-type",
      "Access-Control-Allow-Methods": "POST,OPTIONS",
    };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const name = new URL(route.request().url()).pathname.split("/").at(-1),
      args = route.request().postDataJSON();
    requests.push({ name, args, authorization: route.request().headers().authorization || null });
    let data,
      status = 200;
    if (name === "public_spectator_events") {
      data = envelope({
        items: withdrawn || args.p_offset === 25 ? [] : [header],
        next_offset: args.p_offset === 0 && !withdrawn ? 25 : null,
      });
    } else if (withdrawn) {
      status = 401;
      data = { code: "42501" };
    } else if (name === "public_spectator_event")
      data = envelope({ event: header, items: [child], next_offset: null });
    else if (name === "public_spectator_tournament")
      data = envelope({ event: header, tournament: child, items: [result], next_offset: null });
    else if (name === "public_spectator_match")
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
    return route.fulfill({
      status,
      headers,
      contentType: "application/json",
      body: JSON.stringify(data),
    });
  });
  return {
    requests,
    withdraw: () => {
      withdrawn = true;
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
