import { test, expect } from "@playwright/test";

const ids = {
  player: "a1111111-1111-4111-8111-111111111111",
  partner: "a2222222-2222-4222-8222-222222222222",
  director: "a3333333-3333-4333-8333-333333333333",
  event: "a4444444-4444-4444-8444-444444444444",
  singles: "a5555555-5555-4555-8555-555555555555",
  doubles: "a6666666-6666-4666-8666-666666666666",
  entry: "a7777777-7777-4777-8777-777777777777",
  notice: "a8888888-8888-4888-8888-888888888888",
};
const firstToken = "a".repeat(64),
  updatedToken = "b".repeat(64);
const date = "2030-01-02T18:00:00Z";
const baseOption = {
  event_id: ids.event,
  event_name: "Winter Cornhole Open",
  event_city: "Raleigh",
  state: "NC",
  starts_at: date,
  ends_at: "2030-01-02T22:00:00Z",
  time_zone: "America/New_York",
  entry_fee_enabled: true,
  entry_fee_cents: 1500,
  door_fee_cents: 500,
  opens_at: "2029-12-01T12:00:00Z",
  closes_at: "2030-01-02T17:00:00Z",
  elimination: "double",
  entry_capacity: 4,
  registered_count: 1,
  seeding_method: "random",
  already_registered: false,
  configuration_token: firstToken,
};
const path = "/#director/competition/" + ids.event + "/tournaments/" + ids.singles;
const findTab = (page) => page.getByRole("button", { name: "Find Tournaments", exact: true });
const mineTab = (page) => page.getByRole("button", { name: "My Tournaments", exact: true });
const card = (page, name) =>
  page
    .locator(".player-reg-card")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
const settleLayout = async (page, width) => {
  await page.setViewportSize({ width, height: 844 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
};
// WCAG 2.1 AA normal-text contrast against the nearest opaque surface.
// Verify the rendered colors instead of assuming a dark-theme token exists.
async function expectReadable(locator) {
  const contrast = await locator.evaluate((node) => {
    const rgb = (value) => value.match(/[\d.]+/g).map(Number);
    const luminance = (color) =>
      color.slice(0, 3).reduce((sum, channel, i) => {
        const s = channel / 255;
        return (
          sum +
          (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][i]
        );
      }, 0);
    const foreground = rgb(getComputedStyle(node).color);
    let surface = node;
    while (surface) {
      const color = rgb(getComputedStyle(surface).backgroundColor);
      if (color.length === 3 || color[3] === 1) {
        const a = luminance(foreground),
          b = luminance(color);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      }
      surface = surface.parentElement;
    }
    return 0;
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
}
function backend() {
  const opts = [
    {
      ...baseOption,
      tournament_id: ids.singles,
      tournament_name: "Open Singles",
      format: "singles",
    },
    {
      ...baseOption,
      tournament_id: ids.doubles,
      tournament_name: "Fixed Doubles",
      format: "fixed_doubles",
      csr_min: 500,
      ppr_min: 5,
    },
  ];
  let stale = false,
    reject = null,
    directorStale = false,
    directorDenied = false;
  const calls = [],
    registrations = new Map(),
    notices = [],
    event = {
      id: ids.event,
      name: "Winter Cornhole Open",
      state: "NC",
      city: "Raleigh",
      venue: "QA Hall",
      starts_at: date,
      time_zone: "UTC",
      status: "scheduled",
    },
    tournament = {
      id: ids.singles,
      name: "Open Singles",
      format: "singles",
      elimination: "double",
      status: "draft",
      revision: 1,
      entry_capacity: 4,
      player_registration_enabled: false,
    };
  function rows(actor) {
    return registrations.get(actor) || [];
  }
  return {
    calls,
    opts,
    event,
    tournament,
    notices,
    stale() {
      stale = true;
    },
    reject(error) {
      reject = error;
    },
    staleDirector() {
      directorStale = true;
    },
    denyDirector() {
      directorDenied = true;
    },
    async rpc(actor, name, args) {
      calls.push({ actor, name, args });
      if (name === "get_my_director_roles")
        return { data: actor === ids.director ? [{ role: "national" }] : [] };
      if (name === "my_player_registrations") return { data: rows(actor) };
      if (name === "player_registration_options") {
        return {
          data: opts
            .filter((o) =>
              [o.tournament_name, o.event_name, o.state]
                .join(" ")
                .toLowerCase()
                .includes((args.p_search || "").toLowerCase())
            )
            .map((o) => ({
              ...o,
              already_registered: rows(actor).some((r) => r.tournament_id === o.tournament_id),
            }))
            .slice(args.p_offset, args.p_offset + 25),
        };
      }
      if (name === "public_player_directory")
        return {
          data: [
            { id: actor, display_name: "Own Player", state: "NC" },
            {
              id: ids.partner,
              display_name: "Taylor Partner",
              state: "SC",
              city: "Private Partner City",
            },
          ],
        };
      if (name === "player_register") {
        if (stale) {
          stale = false;
          const o = opts.find((o) => o.tournament_id === args.p_tournament);
          o.entry_fee_cents = 2500;
          o.configuration_token = updatedToken;
          return {
            error: { code: "40001", message: "Registration details changed. Refresh and review" },
          };
        }
        if (reject) {
          const error = reject;
          reject = null;
          return { error };
        }
        const o = opts.find((o) => o.tournament_id === args.p_tournament);
        if (args.p_configuration_token !== o.configuration_token)
          return { error: { code: "40001", message: "Registration details changed" } };
        const r = {
          ...o,
          tournament_status: "registration",
          registration_status: "registered",
          partner_name: args.p_partner ? "Taylor Partner" : null,
        };
        registrations.set(actor, [...rows(actor), r]);
        if (args.p_partner) {
          registrations.set(args.p_partner, [
            ...rows(args.p_partner),
            { ...r, partner_name: "QA Player" },
          ]);
          notices.push({
            id: ids.notice,
            recipient: args.p_partner,
            actor_name: "QA Player",
            tournament_name: o.tournament_name,
            event_name: o.event_name,
            created_at: date,
            read_at: null,
          });
        }
        return { data: { status: "registered", changed: true, entry_id: ids.entry } };
      }
      if (name === "my_registration_notices")
        return {
          data: notices.filter((n) => n.recipient === actor).map(({ recipient, ...n }) => n),
        };
      if (name === "read_registration_notice") {
        const n = notices.find((n) => n.id === args.p_notice && n.recipient === actor);
        if (!n) return { error: { code: "42501" } };
        n.read_at = date;
        return { data: { id: n.id, read_at: n.read_at } };
      }
      if (name === "competition_record")
        return directorDenied
          ? { error: { code: "42501" } }
          : {
              data: {
                event: { ...event },
                tournament: { ...tournament },
                entry_count: 1,
                board_count: 0,
                seed_plan: null,
                bracket_generated: false,
                roster: [],
              },
            };
      if (name === "set_player_registration") {
        if (directorStale) {
          directorStale = false;
          tournament.revision++;
          return { error: { code: "40001", message: "Tournament revision changed" } };
        }
        if (actor !== ids.director || args.p_revision !== tournament.revision)
          return { error: { code: "42501" } };
        tournament.player_registration_enabled = args.p_enabled;
        tournament.revision++;
        return {
          data: {
            tournament_id: tournament.id,
            player_registration_enabled: tournament.player_registration_enabled,
            revision: tournament.revision,
          },
        };
      }
      return { data: [] };
    },
  };
}
async function install(page, server, actor = ids.player, { signed = true } = {}) {
  await page.route("**/src/ucl-auth-client.js", (r) =>
    r.fulfill({
      contentType: "text/javascript",
      body: `
    const actor=${JSON.stringify(actor)}, signed=${signed};
    const account={user:{id:actor,emailConfirmed:true},profile:{id:actor,display_name:actor==="${ids.partner}"?"Taylor Partner":"QA Player",account_kind:"player"},access:{}};
    const query={select:()=>query,eq:()=>query,order:()=>query,limit:async()=>({data:[]})};
    const client={auth:{onAuthStateChange:()=>({}),getSession:async()=>({data:{session:signed?{user:{id:actor}}:null}})},from:()=>query,rpc:async(name,args={})=>await (await fetch("/qa-registration-rpc",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,args})})).json()};
    const accounts={loadMyAccount:async()=>signed?account:null,signOut:async()=>{}};
    export async function getUclAuth(){return{client,accounts}};
  `,
    })
  );
  await page.route("**/qa-registration-rpc", async (r) => {
    const { name, args } = r.request().postDataJSON();
    await r.fulfill({ contentType: "application/json", json: await server.rpc(actor, name, args) });
  });
}
test("player searches open tournaments, reviews fees and capacity, and registers with reviewed token", async ({
  page,
}, info) => {
  const server = backend();
  await install(page, server);
  await page.goto("/#player/events");
  await expect(card(page, "Open Singles")).toBeVisible();
  await expect(card(page, "Fixed Doubles")).toBeVisible();
  await expectReadable(page.locator(".player-reg-search label"));
  await expectReadable(page.locator(".player-reg-tabs button").nth(1));
  const searchBox = page.getByRole("searchbox", { name: "Search Tournaments" });
  await searchBox.fill("Singles");
  for (const width of [320, 390, 768, 1365]) {
    await settleLayout(page, width);
    await expect(searchBox).toHaveValue("Singles");
  }
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(card(page, "Fixed Doubles")).toHaveCount(0);
  expect(
    server.calls.filter((c) => c.name === "player_registration_options").at(-1).args.p_search
  ).toBe("Singles");
  await card(page, "Open Singles").getByRole("button", { name: "Review & Register" }).click();
  await expect(page.getByRole("heading", { name: "Review Registration" })).toBeVisible();
  await expect(page.locator(".player-reg-review")).toContainText("$15.00");
  await expect(page.locator(".player-reg-review")).toContainText("$5.00");
  await expectReadable(page.locator(".player-reg-review .player-reg-facts dt").first());
  await expectReadable(page.locator(".player-reg-review .player-reg-facts dd").first());
  await expectReadable(page.locator(".player-reg-note"));
  await expect(page.locator(".player-reg-review")).toContainText("1 / 4 Players");
  await expect(page.getByRole("heading", { name: "Doubles Partner" })).toHaveCount(0);
  for (const width of [320, 390, 768, 1365]) await settleLayout(page, width);
  await info.attach("registration-review-light", {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });
  await page.getByRole("button", { name: "Confirm Registration", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Registration confirmed by UCL" })
  ).toBeVisible();
  await expect(card(page, "Open Singles")).toContainText("Registered");
  expect(server.calls.filter((c) => c.name === "player_register").map((c) => c.args)).toEqual([
    {
      p_event: ids.event,
      p_tournament: ids.singles,
      p_configuration_token: firstToken,
      p_partner: null,
    },
  ]);
  await findTab(page).click();
  await expect(
    card(page, "Open Singles").getByRole("button", { name: "View My Tournaments" })
  ).toBeVisible();
});

test("stale doubles terms require explicit refresh, partner reselection, reconfirmation; partner notice is recipient-only", async ({
  page,
  browser,
}, info) => {
  const server = backend();
  server.stale();
  await install(page, server);
  await page.addInitScript(() => localStorage.setItem("ucl-theme", "dark"));
  await page.goto("/#player/events");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(card(page, "Fixed Doubles")).toBeVisible();
  await expectReadable(page.locator(".player-reg-search label"));
  await expectReadable(page.locator(".player-reg-tabs button").nth(1));
  await expectReadable(card(page, "Fixed Doubles").locator(".player-reg-facts dd").first());
  await card(page, "Fixed Doubles").getByRole("button", { name: "Review & Register" }).click();
  const confirm = page.getByRole("button", { name: "Confirm Team Registration" });
  await expect(confirm).toBeDisabled();
  await expectReadable(page.locator(".player-reg-review .player-reg-facts dt").first());
  await expectReadable(page.locator(".player-reg-review .player-reg-facts dd").first());
  await expectReadable(page.locator(".player-reg-note"));
  await page.getByRole("searchbox", { name: "Partner Name or State" }).fill("Taylor");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("Own Player", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Private Partner City")).toHaveCount(0);
  await page.getByRole("button", { name: "Select Taylor Partner" }).click();
  await expect(confirm).toBeEnabled();
  await settleLayout(page, 320);
  await confirm.click();
  await expect(page.getByRole("alert")).toContainText("Registration details changed");
  await expect(confirm).toBeDisabled();
  await expect(page.locator(".player-reg-review")).toContainText("$15.00");
  expect(server.calls.filter((c) => c.name === "player_register")).toHaveLength(1);
  await page.getByRole("button", { name: "Refresh Tournament Details" }).click();
  await expect(card(page, "Fixed Doubles")).toContainText("$25.00");
  expect(server.calls.filter((c) => c.name === "player_register")).toHaveLength(1);
  await card(page, "Fixed Doubles").getByRole("button", { name: "Review & Register" }).click();
  await expect(confirm).toBeDisabled();
  await page.getByRole("searchbox", { name: "Partner Name or State" }).fill("Taylor");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("button", { name: "Select Taylor Partner" }).click();
  await info.attach("doubles-reconfirmation-dark", {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });
  await confirm.click();
  await expect(card(page, "Fixed Doubles")).toContainText("Taylor Partner");
  expect(
    server.calls
      .filter((c) => c.name === "player_register")
      .map((c) => c.args.p_configuration_token)
  ).toEqual([firstToken, updatedToken]);
  await page.getByRole("button", { name: "Notifications" }).click();
  await expect(page.getByText("No partner registration notifications yet.")).toBeVisible();

  const partnerContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const other = await partnerContext.newPage();
    await install(other, server, ids.partner);
    await other.goto(new URL("/#player/events", page.url()).href);
    await other.getByRole("button", { name: "Notifications" }).click();
    await expect(other.getByText("Unread", { exact: true })).toBeVisible();
    await expect(other.locator(".player-reg-notices")).toContainText("QA Player");
    await other.getByRole("button", { name: "Mark as Read" }).click();
    await expect(other.getByText("Read", { exact: true })).toBeVisible();
    await other.getByRole("button", { name: "View My Tournaments" }).click();
    await expect(card(other, "Fixed Doubles")).toContainText("QA Player");
  } finally {
    await partnerContext.close();
  }
});

test("capacity and eligibility rejection remain honest and a full tournament cannot submit", async ({
  page,
}) => {
  const server = backend();
  server.opts[0].registered_count = 4;
  server.reject({
    code: "22023",
    message: "Player does not meet the official rating requirements or is unrated",
  });
  await install(page, server);
  await page.goto("/#player/events");
  await card(page, "Open Singles").getByRole("button", { name: "View Details" }).click();
  await expect(
    page.getByRole("button", { name: "Confirm Registration", exact: true })
  ).toBeDisabled();
  await page.getByRole("button", { name: "Back to Tournaments" }).click();
  await card(page, "Fixed Doubles").getByRole("button", { name: "Review & Register" }).click();
  await page.getByRole("searchbox", { name: "Partner Name or State" }).fill("Taylor");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("button", { name: "Select Taylor Partner" }).click();
  await page.getByRole("button", { name: "Confirm Team Registration" }).click();
  await expect(page.getByRole("alert")).toContainText("official rating requirements");
  await expect(page.getByText("Registration confirmed by UCL.")).toHaveCount(0);
  await mineTab(page).click();
  await expect(page.getByText("You have no tournament registrations yet.")).toBeVisible();
});
test("director reviews scoped enable/disable setting, rejects stale revision, and refreshes without automatic mutation", async ({
  page,
}, info) => {
  const server = backend();
  server.staleDirector();
  await install(page, server, ids.director);
  await page.goto(path);
  const enable = page.getByRole("button", { name: "Enable Player Registration" }),
    disable = page.getByRole("button", { name: "Disable Player Registration" });
  await expect(enable).toBeVisible();
  await expect(page.getByText("Director Registration Only", { exact: true })).toBeVisible();
  await enable.click();
  await expect(
    page.getByText("Tournament settings changed. Refresh and review before trying again.")
  ).toBeVisible();
  await expect(enable).toBeDisabled();
  expect(server.calls.filter((c) => c.name === "set_player_registration")).toHaveLength(1);
  await page.getByRole("button", { name: "Refresh Registration Status" }).click();
  await expect(enable).toBeEnabled();
  await enable.click();
  await expect(disable).toBeVisible();
  await expect(page.getByText("Enabled · Registration Open", { exact: true })).toBeVisible();
  for (const width of [320, 390, 768, 1365]) await settleLayout(page, width);
  await info.attach("director-player-registration", {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });
  await disable.click();
  await expect(enable).toBeVisible();
  expect(
    server.calls
      .filter((c) => c.name === "set_player_registration")
      .map((c) => [c.args.p_revision, c.args.p_enabled])
  ).toEqual([
    [1, true],
    [2, true],
    [3, false],
  ]);
});

test("unauthenticated player route directs to sign-in without private registration reads", async ({
  page,
}) => {
  const server = backend();
  await install(page, server, ids.player, { signed: false });
  await page.goto("/#player/events");
  await expect(page.getByRole("heading", { name: "Sign In to UCL" })).toBeVisible();
  expect(
    server.calls.filter((c) =>
      /player_registration_options|my_player_registrations|my_registration_notices|player_register/.test(
        c.name
      )
    )
  ).toHaveLength(0);
});

test("a regular player cannot obtain director controls by editing the route", async ({ page }) => {
  const server = backend();
  await install(page, server);
  await page.goto(path);
  await expect(page.locator(".member-workspace")).toBeVisible();
  await expect(page.getByRole("button", { name: "Enable Player Registration" })).toHaveCount(0);
  expect(
    server.calls.some(
      (c) => c.name === "competition_record" || c.name === "set_player_registration"
    )
  ).toBe(false);
});
