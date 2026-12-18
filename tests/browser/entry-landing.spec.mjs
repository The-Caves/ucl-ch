import { test, expect } from "@playwright/test";
const snap = async (page, info, name) =>
  info.attach(name, { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
const menu = async (page) => {
  const t = page.locator("#publicMenuToggle");
  if ((await t.isVisible()) && (await t.getAttribute("aria-expanded")) !== "true") await t.click();
};
const nav = async (page, id) => {
  await menu(page);
  await page.locator('#nav [data-action="page:' + id + '"]').click();
};
const equipment = async (page, id) => {
  await menu(page);
  if (await page.locator("#nav .equipment-menu summary").count())
    await page.locator("#nav .equipment-menu summary").click();
  await page.locator('#nav [data-action="page:' + id + '"]').click();
};
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#view h1").first()).toBeVisible();
});
test("landing has league title and clear entry choices, without tagline stack", async ({
  page,
}, info) => {
  await expect(page.locator("#view h1")).toContainText("United Cornhole League");
  await expect(page.locator("#view h1")).not.toContainText("Every board");
  for (const a of ["entrylogin", "entryregister", "entryspectate", "entrydirector"])
    await expect(page.locator('[data-action="' + a + '"]')).toBeVisible();
  await snap(page, info, "ucl-landing");
});
test("spectator is anonymous with simple home, one directory and dedicated home navigation", async ({
  page,
}, info) => {
  await page.locator('[data-action="entrypreview"]').click();
  await expect(page.locator("#view h1").first()).toHaveText("Spectator Home");
  await expect(page.locator(".public-demo-footer")).toContainText("Demonstration Data");
  await expect(page.locator(".discovery-player-row")).toHaveCount(5);
  await expect(page.locator(".discovery-player-row").first()).toContainText("Singles CSR");
  await expect(page.locator(".top .avatar")).toBeHidden();
  await expect(page.locator(".top .accountlabel")).toHaveText("Sign In");
  await expect(page.locator(".top .accountlabel")).toBeVisible();
  await expect(
    page.locator('[data-action="page:director"],[data-action="register"],[data-action="director"]')
  ).toHaveCount(0);
  await snap(page, info, "spectator-home");
  await expect(page.locator("#hubPlayerSearch")).toBeVisible();
  await page.locator('[data-action="spectatortab:events"]').click();
  await expect(page.locator("#view h1")).toHaveText("Spectator Home");
  await expect(page.locator("#spectatorEventSearch")).toBeVisible();
  await expect(page.locator("#directorySearch")).toHaveCount(0);
  await page.locator("#spectatorEventSearch").fill("Raleigh");
  await expect(page.locator(".public-event-card").first()).toContainText("Raleigh");
  await page.locator('[data-action="spectatorfilter:live"]').click();
  await expect(page.locator(".public-event-card").first()).toContainText("Live");
  await page.locator('.public-event-card [data-action^="eventgroupscores:"]').first().click();
  await expect(page.locator(".hub-event-page")).toBeVisible();
  await page.locator(".top .brand").click();
  await expect(page.locator("#view h1")).toContainText("Spectator Home");
  await expect(page.locator("#hubPlayerSearch")).toBeVisible();
  await page.locator("#hubPlayerSearch").fill("Jordan");
  await page.locator("#publicPlayerState").selectOption("NC");
  await page.locator("#publicPlayerCity").selectOption("Charlotte");
  await expect(page.locator(".discovery-player-row")).toHaveCount(1);
  await expect(
    page.locator('[data-action^="toggleplayerfollow:"],[data-action="playerstab:following"]')
  ).toHaveCount(0);
  await page.locator(".brand").click();
  await expect(page.locator("#view h1")).toHaveText("Spectator Home");
  await page.locator(".top .account").click();
  await expect(page.locator("#uclAuthForm")).toBeVisible();
  await expect(page.locator("#view h1")).toHaveText("Sign In to UCL");
});
test("player registration, accessible password toggle, separate director account flow", async ({
  page,
}, info) => {
  await page.locator('[data-action="entrylogin"]').click();
  await expect(page.locator('#uclAuthForm [name="email"]')).toBeVisible();
  await expect(page.locator(".entry-auth-box")).not.toContainText("Supabase");
  await page.locator('[data-action="entryregister"]').click();
  await expect(page.locator('#uclAuthForm [name="firstName"]')).toBeVisible();
  await expect(page.locator('#uclAuthForm [name="lastName"]')).toBeVisible();
  await expect(page.locator('#uclAuthForm [name="confirmPassword"]')).toBeVisible();
  await expect(page.locator('#uclAuthForm [name="city"]')).toHaveAttribute("required", "");
  await expect(page.locator('#uclAuthForm [name="state"]')).toHaveAttribute("required", "");
  await expect(page.locator('#uclAuthForm [name="displayName"]')).toHaveCount(0);
  await expect(page.locator("#ucl-password-help")).toContainText("12–256 characters");
  await expect(page.locator('#uclAuthForm [name="password"]')).toHaveAttribute("minlength", "12");
  await expect(page.locator('#uclAuthForm [name="role"]')).toHaveCount(0);
  await page.locator("#ucl-password").fill("sample-password-only");
  await page.locator('[data-password-toggle="ucl-password"]').click();
  await expect(page.locator("#ucl-password")).toHaveAttribute("type", "text");
  await page.locator('[data-password-toggle="ucl-password"]').click();
  await expect(page.locator("#ucl-password")).toHaveAttribute("type", "password");
  await page.locator("#ucl-confirmPassword").fill("different-password");
  await expect
    .poll(() => page.locator("#ucl-confirmPassword").evaluate((el) => el.validationMessage))
    .toBe("Passwords must match.");
  await page.locator("#ucl-confirmPassword").fill("sample-password-only");
  await expect
    .poll(() => page.locator("#ucl-confirmPassword").evaluate((el) => el.validationMessage))
    .toBe("");
  await snap(page, info, "player-registration");
  await page.locator('.entry-auth-back [data-action="entrywelcome"]').click();
  await page.locator('[data-action="entrydirector"]').click();
  await expect(page.locator("#view h1")).toHaveText("Director Access");
  await expect(page.locator(".entry-auth-copy")).toContainText(
    "Apply for a local or state director role"
  );
  await page.locator('[data-action="entrydirectorregister"]').click();
  await expect(page.locator('[name="firstName"]')).toBeVisible();
  await expect(page.locator('[name="lastName"]')).toBeVisible();
  await expect(page.locator('[name="displayName"]')).toHaveCount(0);
  await expect(page.locator('[name="requestedRole"]')).toBeVisible();
  await expect(page.locator("#view")).toContainText(
    "Receive approval before directing league events"
  );
  await snap(page, info, "director-registration");
  await page.locator('.entry-auth-links [data-action="entrydirectorlogin"]').click();
  await page.locator('[data-action="entryforgot"]').click();
  await expect(page.locator("#uclResetForm")).toBeVisible();
});
test("equipment menu opens Bags first; company theme, photos and Board specifications are available", async ({
  page,
}, info) => {
  await page.locator('[data-action="entrypreview"]').click();
  await equipment(page, "equipmentbags");
  await expect(page.locator("#view h1")).toHaveText("Bags");
  await expect(page.locator(".equipment-preview-note")).toContainText(
    "official UCL-approved bag list has not been published"
  );
  await page.locator("#equipmentSearch").fill("Ridge Control");
  await expect(page.locator(".equipment-bag-card")).toHaveCount(1);
  await page.locator(".manufacturer-button").filter({ hasText: "Ridge Demo Bags" }).click();
  await expect(page.locator("#view h1")).toHaveText("Ridge Demo Bags");
  await expect(page.locator(".equipment-bag-card").first()).toContainText("Slow Side");
  await expect(page.locator(".equipment-bag-card").first()).toContainText("Fast Side");
  await expect(page.locator(".equipment-bag-card").first()).toContainText("Not Approved");
  await expect
    .poll(() =>
      page
        .locator(".equipment-bag-card img")
        .first()
        .evaluate((img) => img.complete && img.naturalWidth > 0)
    )
    .toBe(true);
  await page.locator("#equipmentFast").selectOption("10");
  await expect(page.locator(".equipment-bag-card")).toHaveCount(0);
  await page.locator("#equipmentFast").selectOption("7");
  await expect(page.locator(".equipment-bag-card")).toHaveCount(1);
  await snap(page, info, "equipment-bag-company");
  await equipment(page, "equipmentboards");
  await expect(page.locator("#view h1")).toHaveText("Boards");
  await expect(page.locator(".equipment-board-card")).toContainText("Playing Surface");
  await expect
    .poll(() =>
      page
        .locator(".equipment-board-card img")
        .evaluate((img) => img.complete && img.naturalWidth > 0)
    )
    .toBe(true);
  await snap(page, info, "equipment-boards");
});
test("landing and spectator pages fit viewport and primary controls are usable", async ({
  page,
}, info) => {
  const metrics = async () =>
    page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
  let m = await metrics();
  expect(m.scrollWidth).toBeLessThanOrEqual(m.width + 2);
  const small = await page.locator(".entry-options .entry-button").evaluateAll(
    (nodes) =>
      nodes.filter((x) => {
        const r = x.getBoundingClientRect();
        return r.height < 40 || r.width < 75;
      }).length
  );
  expect(small).toBe(0);
  await page.locator('[data-action="entrypreview"]').click();
  m = await metrics();
  expect(m.scrollWidth).toBeLessThanOrEqual(m.width + 2);
  await snap(page, info, "spectator-layout");
  await equipment(page, "equipmentbags");
  m = await metrics();
  expect(m.scrollWidth).toBeLessThanOrEqual(m.width + 2);
  await snap(page, info, "equipment-layout");
});

test("public players have searchable history and metric-selectable leaderboard", async ({
  page,
}, info) => {
  await page.locator('[data-action="entrypreview"]').click();
  await page.locator("#hubPlayerSearch").fill("Jordan");
  await page.locator('[data-action="playerdetail:1"]').click();
  await expect(page.locator("#view h1")).toHaveText("Jordan Matthews");
  await expect(page.locator('[data-action="playerhistory:stats"]')).toBeVisible();
  await page.locator('[data-action="playerhistory:stats"]').click();
  await expect(page.locator("#view h1")).toHaveText("Advanced Stats");
  await expect(page.locator("#view")).toContainText("OPPR");
  await expect(page.locator("#view")).toContainText("Bags Off");
  await page.locator("#statsProgressionFormat").selectOption("singles");
  await expect(page.locator("#view")).toContainText("CSR Progression");
  await page.locator("#statsOpponentSearch").fill("no-such-opponent");
  await expect(page.locator("#view")).toContainText("No opponents match this search");
  await page.locator('[data-action="playerhistory:matches"]').click();
  await expect(page.locator("#view h1")).toHaveText("Match History");
  await expect(page.locator("#playerHistorySearch")).toBeVisible();
  await page.locator("#playerHistorySearch").fill("no-such-opponent");
  await expect(page.locator("#view")).toContainText("No results match");
  await page.locator("#playerHistorySearch").fill("");
  await expect(page.locator(".hub-history-row").first()).toBeVisible();
  await page.locator('[data-action="playerhistory:events"]').click();
  await expect(page.locator("#view h1")).toHaveText("Completed Events");
  await expect(page.locator("#playerHistorySearch")).toBeVisible();
  await nav(page, "leaderboard");
  await expect(page.locator("#view h1")).toHaveText("Player Leaderboard");
  await page.locator('[data-action="leaderboardmetric:ppr"]').click();
  await expect(page.locator('[data-action="leaderboardmetric:ppr"]')).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await page.locator('[data-action="leaderboardmetric:winpct"]').click();
  await expect(page.locator('[data-action="leaderboardmetric:winpct"]')).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await page.locator('[data-action="leaderboardformat:doubles"]').click();
  await expect(page.locator('[data-action="leaderboardformat:doubles"]')).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await snap(page, info, "filtered-leaderboard");
});
test("event radius and status filters work on one discovery page", async ({ page }, info) => {
  await page.locator('[data-action="entrypreview"]').click();
  await page.locator('[data-action="spectatortab:events"]').click();
  await page.locator("#spectatorOrigin").fill("Raleigh, NC");
  await page.locator("#spectatorRadius").selectOption("25");
  await expect(page.locator(".public-event-card").first()).toContainText("Raleigh");
  for (const row of await page.locator(".public-event-card").all())
    await expect(row).toContainText("Raleigh");
  await page.locator("#spectatorOrigin").fill("Unknown");
  await expect(page.locator("#view")).toContainText("Choose a supported city");
  await page.locator("#spectatorOrigin").fill("Raleigh, NC");
  await snap(page, info, "event-distance-filter");
});

test("equipment dropdown dismisses on click away and Escape; leaderboard metric options share one row", async ({
  page,
}) => {
  await page.locator('[data-action="entrypreview"]').click();
  await menu(page);
  if (await page.locator("#publicMenuToggle").isVisible()) {
    await expect(page.locator("#mobileNavDrawer")).toBeVisible();
    await expect(page.locator("#nav .equipment-menu")).toHaveCount(0);
    await expect(page.locator('#nav [data-action="page:equipmentbags"]')).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#mobileNavDrawer")).not.toBeVisible();
    const headingY = await page
      .locator(".discovery-heading")
      .evaluate((el) => el.getBoundingClientRect().top);
    await menu(page);
    expect(
      await page.locator(".discovery-heading").evaluate((el) => el.getBoundingClientRect().top)
    ).toBe(headingY);
    await page.mouse.click(4, 400);
    await expect(page.locator("#mobileNavDrawer")).not.toBeVisible();
    await menu(page);
    await page.locator("#drawerClose").click();
    await expect(page.locator("#mobileNavDrawer")).not.toBeVisible();
  } else {
    const sum = page.locator("#nav .equipment-menu summary"),
      detail = page.locator("#nav .equipment-menu");
    await sum.click();
    await expect(detail).toHaveAttribute("open", "");
    await page.locator(".discovery-heading h1").click();
    await expect(detail).not.toHaveAttribute("open", "");
    await sum.click();
    await page.keyboard.press("Escape");
    await expect(detail).not.toHaveAttribute("open", "");
  }
  await nav(page, "leaderboard");
  const tops = await page
    .locator(".leaderboard-metrics button")
    .evaluateAll((nodes) => nodes.map((n) => Math.round(n.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
});
test("confirmed pending director gets only status, reference and signout (mocked auth transport)", async ({
  page,
}) => {
  await page.route("**/src/ucl-auth-client.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
 let signed=false;
 const app={id:"qa-reference-123",applicant_user_id:"qa-user",requested_role:"local",state_code:"NC",status:"pending",created_at:"2026-12-16"};
 const account={user:{id:"qa-user",email:"qa@example.invalid"},profile:{id:"qa-user",display_name:"QA Director",account_kind:"director"},access:{}};
 const client={auth:{onAuthStateChange:()=>({}),getSession:async()=>({data:{session:signed?{user:{id:account.user.id}}:null}})},rpc:async()=>({data:[],error:null}),from:()=>({select:()=>({order:()=>({limit:async()=>({data:[app],error:null})})})})};
 const accounts={signIn:async()=>{signed=true;return{authenticated:true}},loadMyAccount:async()=>signed?account:null,signOut:async()=>{signed=false;return true}};
 export async function getUclAuth(){return{accounts,client,bindIdentity:()=>({client,loadMyAccount:()=>accounts.loadMyAccount()})}}
 `,
    })
  );
  await page.goto("/");
  await page.locator('[data-action="entrydirector"]').click();
  await page.locator('[data-action="entrydirectorlogin"]').click();
  await page.locator('[name="email"]').fill("qa@example.invalid");
  await page.locator('[name="password"]').fill("not-real-password");
  await page.locator("#uclAuthSubmit").click();
  await expect(page.locator("#view h1")).toHaveText("Director Approval Pending");
  await expect(page.locator(".application-reference")).toHaveText("qa-reference-123");
  await expect(
    page.locator(
      "#view [data-action='entrywelcome'],#view [data-action='entryapply'],#view [data-action='page:events']"
    )
  ).toHaveCount(0);
  await page.locator('[data-action="entryrefresh"]').click();
  await expect(page.locator(".application-reference")).toHaveText("qa-reference-123");
  await page.locator('[data-action="entrysignout"]').click();
  await expect(page.locator("#view h1")).toContainText("United Cornhole League");
});
test("shared performance dashboard filters recorded competition and compares event contexts", async ({
  page,
}, info) => {
  await page.locator('[data-action="entrypreview"]').click();
  await page.locator("#hubPlayerSearch").fill("Jordan");
  await page.locator('[data-action="playerdetail:1"]').click();
  await page.locator('[data-action="playerhistory:stats"]').click();
  const compare = page
      .locator(".dashboard-panel")
      .filter({ has: page.getByRole("heading", { name: "Compare Performance", exact: true }) }),
    scope = compare.locator("header span");
  const monthly = page
      .locator(".dashboard-panel")
      .filter({ has: page.getByRole("heading", { name: "Monthly Performance", exact: true }) }),
    initial = await monthly.locator("header span").textContent(),
    initialValues = await monthly.locator(".dashboard-month-col strong").allTextContents(),
    overall = await scope.textContent();
  await expect(page.locator(".analytics-dashboard")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Competition Filters" })).toHaveCount(0);
  await page.locator("#statsGroupBy").selectOption("tier");
  await page.locator("#statsGroupMetric").selectOption("opponentPpr");
  await expect(compare).toContainText("National");
  await page.locator("#statsCompareTier").selectOption("local");
  await expect(scope).not.toHaveText(overall);
  await expect(monthly.locator("header span")).toHaveText(initial);
  expect(await monthly.locator(".dashboard-month-col strong").allTextContents()).toEqual(
    initialValues
  );
  await page.locator("#statsCompareTier").selectOption("all");
  await expect(scope).toHaveText(overall);
  await page.locator("#statsTrendMetric").selectOption("winPct");
  await expect(page.locator("#statsTrendMetric")).toHaveValue("winPct");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
  );
  expect(overflow).toBe(false);
  await snap(page, info, "player-analytics-dashboard");
});

test("header controls do not overlap and appearance persists without an account", async ({
  page,
}, info) => {
  await page.locator('[data-action="entrypreview"]').click();
  await page.locator("#appearanceSettings").click();
  await expect(page.locator("#view h1")).toHaveText("Settings");
  await page.getByRole("radio", { name: /Dark/ }).check();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.locator('[data-action="settingsback"]').click();
  const dark = await page
    .locator(".discovery-filter-panel")
    .evaluate((e) => getComputedStyle(e).backgroundColor);
  await page.locator("#appearanceSettings").click();
  await page.getByRole("radio", { name: /Light/ }).check();
  await page.locator('[data-action="settingsback"]').click();
  const light = await page
    .locator(".discovery-filter-panel")
    .evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(dark).not.toBe(light);
  await page.locator("#appearanceSettings").click();
  await page.getByRole("radio", { name: /Dark/ }).check();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.locator('[data-action="entrypreview"]').click();
  const bounds = await page.evaluate(() => {
    const el = (s) => document.querySelector(s).getBoundingClientRect(),
      nav = el("#nav"),
      home = el(".homeicon"),
      account = el(".account"),
      gear = el("#appearanceSettings");
    return {
      navVisible: !!nav.width,
      navRight: nav.right,
      homeLeft: home.left,
      homeRight: home.right,
      accountLeft: account.left,
      accountRight: account.right,
      gearLeft: gear.left,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  if (bounds.navVisible) expect(bounds.navRight).toBeLessThanOrEqual(bounds.homeLeft + 1);
  expect(bounds.homeRight).toBeLessThanOrEqual(bounds.accountLeft + 1);
  expect(bounds.accountRight).toBeLessThanOrEqual(bounds.gearLeft + 1);
  expect(bounds.overflow).toBeLessThanOrEqual(2);
  await snap(page, info, "dark-spectator-header");
  await page.locator("#appearanceSettings").click();
  await page.getByRole("radio", { name: /Light/ }).check();
});
test("advanced stats independent filters, date progression and drill-through history work", async ({
  page,
}, info) => {
  await page.locator('[data-action="entrypreview"]').click();
  await page.locator("#hubPlayerSearch").fill("Jordan");
  await page.locator('[data-action="playerdetail:1"]').click();
  await page.locator('[data-action="playerhistory:stats"]').click();
  await expect(page.locator(".dashboard-month-col")).toHaveCount(12);
  await page.locator("#statsMonthlyYear").selectOption("2026");
  await expect(page.locator(".dashboard-month-col")).toHaveCount(12);
  await page.locator("#statsMonthlyFormat").selectOption("singles");
  await expect(page.locator("#statsHeadFormat")).toHaveValue("all");
  await page.locator('[data-action="statszoom:all"]').click();
  const current = new Date().toISOString().slice(0, 7);
  await expect(page.locator("#statsProgressTo")).toHaveValue(current);
  const point = page.locator(".interactive-progression .chart-point").first();
  await point.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".chart-crosshair").first()).toHaveAttribute("visibility", "visible");
  const chart = page.locator(".interactive-progression").first();
  await chart.scrollIntoViewIfNeeded();
  const rect = await chart.boundingBox();
  await page.mouse.move(rect.x + rect.width * 0.15, rect.y + rect.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width * 0.9, rect.y + rect.height * 0.5, { steps: 12 });
  await page.mouse.up();
  const guide = chart.locator(".chart-crosshair");
  await expect(guide).toHaveAttribute("visibility", "visible");
  expect(Number(await guide.getAttribute("x1"))).toBeGreaterThan(150);
  await page.locator("#statsHeadFormat").selectOption("singles");
  await page.locator("#statsOpponentSearch").fill("Morgan");
  const opponent = page.locator(".matchup-card").first();
  await opponent.locator(".matchup-analyze").click();
  await expect(page.locator(".history-drill-chip")).toContainText("Morgan Hayes");
  await expect(page.locator("#historyFormat")).toHaveValue("singles");
  await expect(page.locator("#playerHistorySearch")).toHaveAttribute(
    "placeholder",
    "Event or Tournament"
  );
  for (const row of await page.locator(".match-history-card").all())
    await expect(row).toContainText("Morgan Hayes");
  await page.locator('[data-action="statsback"]').click();
  await expect(page.locator("#view h1")).toHaveText("Advanced Stats");
  await expect(page.locator("#statsOpponentSearch")).toHaveValue("Morgan");
  await expect(page.locator("#statsMonthlyFormat")).toHaveValue("singles");
  await page.locator("#statsPartnersTier").selectOption("local");
  await page.locator("#statsPartnerSearch").fill("");
  const partner = page.locator(".matchup-card").last();
  const name = await partner.locator(".dashboard-drill strong").innerText();
  await partner.locator(".matchup-analyze").click();
  await expect(page.locator(".history-drill-chip")).toContainText("Partner: " + name + " · Local");
  await expect(page.locator("#historyFormat")).toHaveValue("doubles");
  await expect(page.locator(".match-history-card").first()).toContainText(name);
  await page.locator('[data-action="statsback"]').click();
  await expect(page.locator("#statsPartnersTier")).toHaveValue("local");
  await partner.locator('[data-action^="statsprofile:"]').click();
  await expect(page.locator("#view h1")).toHaveText(name);
  await page.locator('[data-action="statsback"]').click();
  await expect(page.locator("#view h1")).toHaveText("Advanced Stats");
  await page.locator('[data-action="playerhistory:matches"]').click();
  await page.locator("#historyFormat").selectOption("singles");
  await expect(page.locator(".match-history-card").first()).toContainText("Singles");
  await page.locator("#historyLocation").fill("no-such-place");
  await expect(page.locator("#view")).toContainText("No results match");
  await page.locator('[data-action="historyreset"]').click();
  await expect(page.locator(".match-history-card").first()).toContainText("Opponent Career CSR");
  await page.locator('[data-action="playerhistory:events"]').click();
  await page.locator("#historyLocation").fill("no-such-place");
  await expect(page.locator("#view")).toContainText("No results match");
  await page.locator('[data-action="historyreset"]').click();
  await expect(page.locator(".event-history-card").first()).toBeVisible();
  await snap(page, info, "event-history-filters");
});

test("guest hearts prompt for a player account; server Favorites isolate accounts and confirm removal", async ({
  page,
}, info) => {
  const server = new Map(),
    traffic = [];
  await page.route("**/__qa/favorites", async (route) => {
    const req = route.request(),
      { actor, kind, id } = req.postDataJSON(),
      method = req.method(),
      rows = server.get(actor) || [];
    traffic.push(method);
    if (method === "POST")
      server.set(actor, [
        { kind, target_key: id },
        ...rows.filter((r) => r.kind !== kind || r.target_key !== id),
      ]);
    if (method === "DELETE")
      server.set(
        actor,
        rows.filter((r) => r.kind !== kind || r.target_key !== id)
      );
    await route.fulfill({ json: { data: method === "PUT" ? rows : [], error: null } });
  });
  await page.route("**/src/ucl-auth-client.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
 let signed=sessionStorage.getItem("qa-favorite-account")||"";
 const request=async(method,actor,kind,id)=>{const r=await fetch("/__qa/favorites",{method,headers:{"Content-Type":"application/json"},body:JSON.stringify({actor,kind,id})});return r.json()};
 const client={auth:{onAuthStateChange:()=>({}),getSession:async()=>({data:{session:signed?{user:{id:signed}}:null}})},rpc:async()=>({data:[],error:null}),from:table=>table==="preview_favorites"?{select:()=>({eq:(_k,actor)=>({order:()=>({limit:()=>request("PUT",actor)})})}),insert:r=>request("POST",r.user_id,r.kind,r.target_key),delete:()=>({eq:(_k,actor)=>({eq:(_k,kind)=>({eq:(_k,id)=>request("DELETE",actor,kind,id)})})})}:({select:()=>({order:()=>({limit:async()=>({data:[],error:null})})})})};
 const accounts={signIn:async(email)=>{signed=typeof email==="string"?email:email.email;sessionStorage.setItem("qa-favorite-account",signed);return{authenticated:true}},loadMyAccount:async()=>signed?{user:{id:signed,email:signed},profile:{id:signed,display_name:"QA Player",account_kind:"player"},access:{}}:null,signOut:async()=>{signed="";sessionStorage.removeItem("qa-favorite-account");return true}};
 export async function getUclAuth(){return{accounts,client,bindIdentity:()=>({client,loadMyAccount:()=>accounts.loadMyAccount()})}}
 `,
    })
  );
  await page.goto("/");
  await page.locator('[data-action="entrypreview"]').click();
  await expect(page.locator(".favorite-heart")).toHaveCount(0);
  await page.locator('[data-action="playerdetail:1"]').click();
  const heart = page.locator('[data-action="savefavorite:player:1"]');
  await heart.click();
  await expect(page.locator("#favoriteAuthDialog")).toBeVisible();
  await expect(page.locator("#favoriteAuthDialog")).toContainText("Create Player Account");
  await page.locator("#favoriteAuthClose").click();
  await expect(heart).toHaveAttribute("aria-pressed", "false");
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((k) => k.startsWith("ucl-preview-favorites-v1:"))
    )
  ).toHaveLength(0);
  await heart.click();
  await page.locator('[data-action="favoriteauth:login"]').click();
  await page.locator('[name="email"]').fill("favorites-a@example.invalid");
  await page.locator('[name="password"]').fill("not-real-password");
  await page.locator("#uclAuthSubmit").click();
  await expect(heart).toHaveAttribute("aria-pressed", "true");
  expect(traffic).toEqual(["PUT", "POST"]);
  await heart.click();
  await expect(page.locator("#favoriteRemoveDialog")).toBeVisible();
  await page.locator("#favoriteRemoveCancel").click();
  await expect(heart).toHaveAttribute("aria-pressed", "true");
  expect(traffic).toEqual(["PUT", "POST"]);
  await nav(page, "favorites");
  await expect(page.locator(".favorite-card")).toHaveCount(1);
  await expect(page.locator(".favorite-card")).toContainText("Jordan Matthews");
  await page.locator('[data-action="favoritefilter:event"]').click();
  await expect(page.locator(".favorite-empty")).toBeVisible();
  await page.locator('[data-action="page:events"]').last().click();
  // Event and child tournament hearts are restricted to the event overview.
  await page.locator('.public-event-card [data-action^="eventgroup:"]').first().click();
  const eventHeart = page.locator('[data-action^="savefavorite:event:"]').first(),
    tournamentHeart = page.locator('[data-action^="savefavorite:tournament:"]').first();
  await eventHeart.click();
  await expect(eventHeart).toHaveAttribute("aria-pressed", "true");
  await tournamentHeart.click();
  await expect(tournamentHeart).toHaveAttribute("aria-pressed", "true");
  await nav(page, "favorites");
  await page.locator('[data-action="favoritefilter:all"]').click();
  await expect(page.locator(".favorite-card")).toHaveCount(3);
  await snap(page, info, "account-favorites");
  expect(traffic).toEqual(["PUT", "POST", "POST", "POST"]);
  const savedPlayer = page.locator('[data-action="savefavorite:player:1"]');
  await savedPlayer.click();
  await expect(page.locator("#favoriteRemoveMessage")).toContainText("Jordan Matthews");
  await page.locator("#favoriteRemoveConfirm").click();
  await expect(page.locator(".favorite-card")).toHaveCount(2);
  expect(traffic.at(-1)).toBe("DELETE");
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((k) => k.startsWith("ucl-preview-favorites-v1:"))
    )
  ).toHaveLength(0);
  await page.locator(".top .account").click();
  await page.locator('[data-action="entrysignout"]').click();
  await page.locator('[data-action="entrylogin"]').click();
  await page.locator('[name="email"]').fill("favorites-b@example.invalid");
  await page.locator('[name="password"]').fill("not-real-password");
  await page.locator("#uclAuthSubmit").click();
  await page.locator('#view [data-action="page:favorites"]').click();
  await expect(page.locator(".favorite-empty")).toBeVisible();
  await page.locator(".top .account").click();
  await page.locator('[data-action="entrysignout"]').click();
  await page.locator('[data-action="entrylogin"]').click();
  await page.locator('[name="email"]').fill("favorites-a@example.invalid");
  await page.locator('[name="password"]').fill("not-real-password");
  await page.locator("#uclAuthSubmit").click();
  await page.locator('#view [data-action="page:favorites"]').click();
  await expect(page.locator(".favorite-card")).toHaveCount(2);
  expect(traffic.filter((x) => x === "PUT")).toHaveLength(3);
});

test("compact phone welcome and aligned borderless heart controls", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.reload();
  for (const id of ["entrylogin", "entryregister", "entryspectate", "entrydirector"]) {
    const el = page.locator('[data-action="' + id + '"]');
    await expect(el).toBeVisible();
    const r = await el.boundingBox();
    expect(r.y + r.height).toBeLessThanOrEqual(740);
  }
  await snap(page, info, "compact-landing");
  await page.locator('[data-action="entrypreview"]').click();
  await page.locator('[data-action="playerdetail:1"]').click();
  const profile = page.locator(".favorite-profile-heading"),
    heart = profile.locator(".favorite-heart"),
    person = profile.locator(".profile-person");
  const hb = await heart.boundingBox(),
    pb = await person.boundingBox();
  expect(Math.abs(hb.y + hb.height / 2 - pb.y - pb.height / 2)).toBeLessThan(4);
  expect(hb.x).toBeGreaterThanOrEqual(pb.x + pb.width - 1);
  expect(await heart.evaluate((e) => getComputedStyle(e).borderTopWidth)).toBe("0px");
  await snap(page, info, "mobile-profile-heart");
  await page.locator(".homeicon").click();
  await page.locator('[data-action="spectatortab:events"]').click();
  await page.locator('.public-event-card [data-action^="eventgroup:"]').first().click();
  const card = page.locator(".hub-child-bracket").first(),
    b = await card.locator(".hub-primary-button").boundingBox(),
    h = await card.locator(".favorite-heart").boundingBox();
  expect(Math.abs(b.y + b.height / 2 - h.y - h.height / 2)).toBeLessThan(5);
  expect(h.x).toBeGreaterThanOrEqual(b.x + b.width - 1);
  const title = await page.locator(".event-favorite-heading h1").boundingBox(),
    heading = await page.locator(".event-favorite-heading").boundingBox();
  expect(Math.abs(title.x + title.width / 2 - heading.x - heading.width / 2)).toBeLessThan(2);
  await snap(page, info, "mobile-event-heart");
});

test("registration opens confirmation screen and allows resend", async ({ page }) => {
  await page.route("**/src/ucl-auth-client.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
  const accounts={signUp:async()=>({emailConfirmationRequired:true}),resendConfirmation:async()=>true};
  const client={auth:{onAuthStateChange:()=>({}),getSession:async()=>({data:{session:null}})}};
  export async function getUclAuth(){return {client,accounts,bindIdentity:()=>({client,loadMyAccount:()=>accounts.loadMyAccount()})}}
  `,
    })
  );
  await page.goto("/");
  await page.locator('[data-action="entryregister"]').click();
  await page.locator("[name=firstName]").fill("QA");
  await page.locator("[name=lastName]").fill("Player");
  await page.locator("[name=state]").selectOption("NC");
  await page.locator("[name=city]").fill("Raleigh");
  await page.locator("[name=email]").fill("qa@example.invalid");
  await page.locator("[name=password]").fill("not-real-password");
  await page.locator("[name=confirmPassword]").fill("not-real-password");
  await page.locator("#uclAuthSubmit").click();
  await expect(page.locator("#view h1")).toHaveText("Confirm Your Email");
  await expect(page.locator("#uclAuthForm")).toHaveCount(0);
  await page.locator('[data-action="entryresend"]').click();
  await expect(page.locator(".entry-message")).toContainText("new email has been requested");
  await page.locator('[data-action="entrylogin"]').click();
  await expect(page.locator("#view h1")).toHaveText("Sign In to UCL");
});

test("normal spectator directory reads staging instead of simulator", async ({ page }) => {
  await page.route("**/src/ucl-auth-client.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
  const client={auth:{onAuthStateChange:()=>({}),getSession:async()=>({data:{session:null}})},from:()=>{throw Error("Public directory must not query profiles")},rpc:async(name,args)=>{if(name!=="public_player_directory")return{data:[]};sessionStorage.setItem("directory-search",args.p_search);return {data:[{id:"real-id",display_name:"Staging Player",city:"Private QA City",state:"NC"}]}}};
  export async function getUclAuth(){return {client,accounts:{}}}
  `,
    })
  );
  await page.goto("/");
  await page.locator('[data-action="entryspectate"]').click();
  await expect(page.getByText("Staging Player", { exact: true })).toBeVisible();
  await expect(page.locator(".staging-directory .entry-application-item")).toContainText("NC");
  await expect(page.locator(".staging-directory")).not.toContainText("Private QA City");
  await page.locator("#uclStagingSearch [name=search]").fill("NC");
  await page.locator("#uclStagingSearch").getByRole("button", { name: "Search" }).click();
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("directory-search")))
    .toBe("NC");
  await expect(page.getByText("Staging Player", { exact: true })).toBeVisible();
  await expect(page.getByText("Jordan Matthews", { exact: true })).toHaveCount(0);
  await page.route("**/rest/v1/rpc/public_spectator_events_filtered", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "apikey,content-type",
        "Access-Control-Allow-Methods": "POST,OPTIONS",
      },
      body: JSON.stringify({
        schema_version: 1,
        version: "a".repeat(64),
        observed_at: "2026-12-18T12:00:00Z",
        items: [],
        next_offset: null,
      }),
    })
  );
  await page.locator('[data-action="entrystaging:events"]').click();
  await expect(page.getByText("No published events yet.", { exact: false })).toBeVisible();
});

test("confirmed administrator sees bounded database overview and no fixture names", async ({
  page,
}) => {
  await page.route("**/src/ucl-auth-client.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
    let signed=false;
    const account={user:{id:"admin-id",emailConfirmed:true},profile:{id:"admin-id",display_name:"QA Admin",account_kind:"player"},access:{platform_admin:true}};
    const query={select:()=>query,order:()=>query,eq:()=>query,limit:async()=>({data:[],error:null})};
    const client={auth:{onAuthStateChange:()=>({}),getSession:async()=>({data:{session:signed?{user:{id:account.user.id}}:null}})},rpc:async(name)=>({data:name==="get_platform_admin_overview"?{counts:{accounts:1,confirmed:1,pending:0,directors:0,organizations:0,events:0,tournaments:0,matches:0,escalations:0},escalations:[],profiles:[{display_name:"QA Admin",confirmed:true,admin:true}],directors:[],events:[]}:[],error:null}),from:()=>query};
    const accounts={signIn:async()=>{signed=true;return {authenticated:true}},loadMyAccount:async()=>signed?account:null,signOut:async()=>{signed=false}};
    export async function getUclAuth(){return {client,accounts,bindIdentity:()=>({client,loadMyAccount:()=>accounts.loadMyAccount()})}}
  `,
    })
  );
  await page.goto("/");
  await page.locator('[data-action="entrylogin"]').click();
  await page.locator("[name=email]").fill("qa@example.invalid");
  await page.locator("[name=password]").fill("not-real-password");
  await page.locator("#uclAuthSubmit").click();
  await expect(page.locator("#view h1")).toHaveText("Operations Center");
  await expect(page.locator(".admin-metric")).toHaveCount(5);
  await expect(page.locator(".admin-header-title")).toBeVisible();
  await expect(page.locator(".admin-identity")).toContainText("Platform Administrator");
  await expect(page.locator(".admin-avatar")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Account Support", exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Competition Activity", exact: true })
  ).toBeVisible();
  await expect(page.locator(".admin-settings-icon")).toBeVisible();
  await expect(page.locator(".top")).toBeHidden();
  await expect(page.locator("#admin-accounts")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "My Statistics", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Apply to Direct", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "QA Preview Favorites", exact: true })).toHaveCount(
    0
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
  const navigate = async (name) => {
    if (await page.locator(".admin-mobile-nav").isVisible()) {
      await page.locator(".admin-mobile-nav summary").click();
      await page.locator(".admin-mobile-nav").getByRole("link", { name, exact: true }).click();
    } else {
      await page.locator(".admin-sidebar").getByRole("link", { name, exact: true }).click();
    }
  };
  await navigate("Account Support");
  await expect(page.locator("#view h1")).toHaveText("Account Support");
  await expect(page.locator(".admin-metric")).toHaveCount(0);
  await expect(page.locator("#admin-accounts")).toBeInViewport();
  await expect(page.getByText("Jordan Matthews", { exact: true })).toHaveCount(0);
  await navigate("System and Audit");
  await expect(page.locator("#view h1")).toHaveText("System and Audit");
  await expect(page.getByRole("button", { name: "Initialize QA Accounts" })).toBeVisible();
  await page.goBack();
  await expect(page.locator("#view h1")).toHaveText("Account Support");
  await page.locator('[data-action="entrysignout"]').click();
  await expect(page.locator("#view h1")).toContainText("United Cornhole League");
});

test("director switches into player view, restores route, and reviews applications in-app", async ({
  page,
}) => {
  let browserPrompts = 0;
  page.on("dialog", async (d) => {
    browserPrompts++;
    await d.dismiss();
  });
  await page.route("**/src/ucl-auth-client.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
    const account = {user:{id:"director",emailConfirmed:true},profile:{id:"director",display_name:"QA Director",account_kind:"director"},access:{}};
    const application = {id:"application",applicant_user_id:"candidate",applicant_name:"QA Candidate",applicant_city:"Greenville",applicant_state:"SC",requested_role:"state",state_code:"SC",statement:"Experienced league operator",status:"pending",created_at:"2026-12-17",business_name:"QA Venue"};
    const pending = () => !sessionStorage.getItem("qa-decision");
    const query = {select:()=>query,order:()=>query,eq:()=>query,limit:async()=>({data:pending()?[application]:[],error:null})};
    const profiles={select:()=>profiles,order:()=>profiles,eq:()=>profiles,ilike:()=>profiles,limit:async()=>({data:[{id:"player-id",display_name:"Real Staging Player",city:"Raleigh",state:"NC"}],error:null})};
    const saved={select:()=>saved,order:()=>saved,eq:()=>saved,limit:async()=>({data:[{kind:"player",target_key:"1"}],error:null})};
    const client={auth:{onAuthStateChange:()=>({}),getSession:async()=>({data:{session:sessionStorage.getItem("qa-signed")?{user:{id:"director"}}:null}})},from:table=>table==="profiles"?profiles:table==="preview_favorites"?saved:query,rpc:async(name,args)=>{
      if(name==="public_player_directory") return {data:[{id:"player-id",display_name:"Real Staging Player",city:"Private QA City",state:"NC"}]};
      if(name==="my_player_registrations") return {data:[{tournament_name:"Real QA Tournament",event_name:"QA Event",starts_at:"2026-12-17",format:"singles",tournament_status:"registration",registration_status:"registered"}]};
      if(name==="get_my_director_roles") return {data:[{role:"national"}]};
      if(name==="get_director_workspace") return {data:{directors:[{role:"state",state_code:"NC",display_name:"QA State Director"}],applications:[application]}};
      if(name==="director_operations") {
        const r=pending()?application:{...application,status:"approved",reviewer_name:"QA Director"};
        const director={id:"12345678-1234-1234-1234-123456789abc",role:"state",state_code:"NC",display_name:"QA State Director",granted_at:"2026-12-17"};
        const event={name:"QA Test Event",city:"Raleigh",state:"NC",starts_at:"2026-12-17",status:"draft",organization:"QA League",tournament_count:0,participant_count:0,tournaments:[]};
        return {data:{counts:{pending:pending()?1:0,approved:pending()?0:1,rejected:0,directors:1,events:1,live:0,drafts:1},directors:[director],applications:args.p_status==="pending"&&!pending()?[]:[r],events:[event],profile:args.p_section==="profile"?director:null}};
      }
      if(name==="get_director_application_detail") return {data:pending()?application:{...application,status:"approved",audit:[{decision:"approved",note:"Verified eligibility and experience.",recorded_at:"2026-12-17",reviewer_name:"QA Director"}]}};

      if(name==="review_director_application"){sessionStorage.setItem("qa-decision",JSON.stringify(args));return{data:args.p_decision}}
      return {data:[]};
    }};
    const accounts={signIn:async()=>{sessionStorage.setItem("qa-signed","yes");return{authenticated:true}},loadMyAccount:async()=>sessionStorage.getItem("qa-signed")?account:null,signOut:async()=>sessionStorage.removeItem("qa-signed")};
    export async function getUclAuth(){return{client,accounts,bindIdentity:()=>({client,loadMyAccount:()=>accounts.loadMyAccount()})}};
  `,
    })
  );
  await page.goto("/");
  await page.locator('[data-action="entrylogin"]').click();
  await page.locator("[name=email]").fill("qa@example.invalid");
  await page.locator("[name=password]").fill("not-real-password");
  await page.locator("#uclAuthSubmit").click();
  await expect(page.locator("#view h1")).toHaveText("Director Dashboard");
  await expect(page.getByText("Welcome, QA Director.")).toBeVisible();
  await page.getByRole("button", { name: "View Director" }).click();
  await expect(page.locator("#view h1")).toHaveText("Director Profile");
  await expect(page.getByText("QA State Director", { exact: true })).toBeVisible();
  await expect(page.getByText("QA Test Event", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("QA State Director", { exact: true })).toBeVisible();
  await page.locator('[data-action="entryswitch:player"]').click();
  await expect(page.locator("#view h1")).toHaveText("Welcome, QA Director.");
  await expect(page.getByRole("heading", { name: "My Tournaments", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Apply to Direct", exact: true })).toHaveCount(0);
  await expect(page.locator(".top")).toBeVisible();
  await expect(page.locator(".member-stat-grid")).toBeVisible();
  await expect(page.getByText("Real QA Tournament", { exact: true })).toBeVisible();
  await expect(page.getByText("Jordan Matthews", { exact: true })).toHaveCount(0);
  await page.locator('#view [data-action="entryplayer:players"]').click();
  await expect(page.locator("#view h1")).toHaveText("Find Players");
  await expect(page.getByText("Real Staging Player", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/#player\/players$/);
  await page.reload();
  await expect(page.getByText("Real Staging Player", { exact: true })).toBeVisible();
  await expect(page.locator(".member-player-card")).toContainText("NC");
  await expect(page.locator(".member-player-card")).not.toContainText("Private QA City");
  await page.locator('input[name="search"]').fill("Staging");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("Real Staging Player", { exact: true })).toBeVisible();
  await menu(page);
  await page.locator('#nav [data-action="entryplayer:events"]').click();
  await expect(page.locator("#view h1")).toHaveText("Tournaments");
  await page.getByRole("button", { name: "My Tournaments", exact: true }).click();
  await expect(page.getByText("Real QA Tournament", { exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.locator("#view h1")).toHaveText("Find Players");
  await menu(page);
  await page.locator('#nav [data-action="entryplayer:stats"]').click();
  await expect(page.locator("#view h1")).toHaveText("My Statistics");
  await expect(page.locator(".member-stat-grid")).toBeVisible();
  await expect(page.locator(".top .accountlabel")).toHaveText("Profile");
  await page.locator(".top .homeicon").click();
  await expect(page.locator("#view h1")).toHaveText("Welcome, QA Director.");
  await page.locator('#view [data-action="page:favorites"]').click();
  await expect(page.locator("#view h1")).toHaveText("Favorites");
  await expect(page.locator(".member-preview-notice")).toContainText("QA preview favorites only");
  await expect(page.locator(".favorite-card")).toContainText("Jordan Matthews");
  await page.locator(".favorite-card [data-action^=playerdetail]").click();
  await expect(page.locator(".member-preview-banner")).toContainText("QA Preview");
  await page.getByRole("button", { name: "Return to Player Dashboard" }).click();
  await expect(page.locator("#view h1")).toHaveText("Welcome, QA Director.");
  await page.locator(".top .account").click();
  await expect(page.locator("#view h1")).toHaveText("My Profile");
  await expect(page.locator(".member-person")).toContainText("QA Director");
  await page.locator(".top .homeicon").click();
  await expect(page.locator("#view h1")).toHaveText("Welcome, QA Director.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
  await page.reload();
  await expect(page.locator('[data-action="entryswitch:director"]')).toBeVisible();
  await page.locator('[data-action="entryswitch:director"]').click();
  await page.getByRole("link", { name: "Pending Approvals", exact: false }).click();
  await expect(page.locator("#view h1")).toHaveText("Approvals");
  await page.reload();
  await expect(page.locator("#view h1")).toHaveText("Approvals");
  await page.getByRole("button", { name: "Review Application" }).click();
  const dialog = page.locator("#uclDirectorReview");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("QA Candidate");
  await expect(dialog).toContainText("Greenville, SC");
  await expect(dialog).toContainText("QA Venue");
  await dialog.locator("#directorReviewCancel").click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem("qa-decision"))).toBeNull();
  await page.getByRole("button", { name: "Review Application" }).click();
  await dialog.locator("[name=note]").fill("Verified eligibility and experience.");
  await dialog.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.locator("main .entry-message")).toContainText("approved");
  expect(JSON.parse(await page.evaluate(() => sessionStorage.getItem("qa-decision")))).toEqual({
    p_application_id: "application",
    p_decision: "approved",
    p_note: "Verified eligibility and experience.",
  });
  await page.getByRole("button", { name: "View Decision" }).click();
  await expect(dialog).toContainText("Audit History");
  await expect(dialog).toContainText("Verified eligibility and experience.");
  await expect(dialog.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await dialog.locator("#directorReviewCancel").click();
  expect(browserPrompts).toBe(0);
  await page.locator('[data-action="entrysignout"]').click();
  await page.reload();
  await expect(page.locator('[data-action="entrylogin"]')).toBeVisible();
});

async function mockCompetitionAuth(page, { multiStateVenues = false } = {}) {
  await page.route("**/src/ucl-auth-client.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
    const org="12345678-1234-1234-1234-123456789abc";
    const account={user:{id:"director",emailConfirmed:true},profile:{id:"director",display_name:"QA Director",account_kind:"director"},access:{organizations:[{organization_id:org,role:"director",status:"active"}]}};
    const applications={select:()=>applications,order:()=>applications,limit:async()=>({data:[]})};
    const organizations={select:()=>organizations,in:()=>organizations,order:async()=>({data:[{id:org,name:"QA Organization"}]})};
    const savedVenues=[{id:"33333333-3333-3333-3333-333333333333",organization_id:org,name:"QA Hall",street_address:"100 Fictional QA St",city:"Raleigh",state:"NC",postal_code:"12345",time_zone:"America/New_York"}];
    if(${multiStateVenues})savedVenues.push(
      {id:"33333333-3333-4333-8333-333333333334",organization_id:org,name:"QA NC Annex",street_address:"200 Fictional NC St",city:"Cary",state:"NC",postal_code:"27513",time_zone:"America/New_York"},
      {id:"33333333-3333-4333-8333-333333333335",organization_id:org,name:"QA SC Hall",street_address:"300 Fictional SC St",city:"Greenville",state:"SC",postal_code:"29601",time_zone:"America/New_York"}
    );
    const getEvent=()=>JSON.parse(sessionStorage.getItem("competition-event")||"null");
    const getTournaments=()=>JSON.parse(sessionStorage.getItem("competition-tournaments")||"[]");
    const operationalStatus=e=>e?.status==="scheduled"&&getTournaments().some(t=>["live","completed"].includes(t.status))?"live":e?.status;

    const getRoster=id=>JSON.parse(sessionStorage.getItem("competition-roster:"+id)||"[]");
    const player={id:"44444444-4444-4444-4444-444444444444",display_name:"QA Player",username:"qaplayer",city:"Raleigh",state:"NC"};
    const partner={id:"66666666-6666-4666-8666-666666666666",display_name:"QA Partner",username:"qapartner",city:"Cary",state:"NC"};
    const teamId="77777777-7777-4777-8777-777777777777";
    const getTeams=id=>JSON.parse(sessionStorage.getItem("competition-teams:"+id)||"[]");
    const getPlan=id=>JSON.parse(sessionStorage.getItem("competition-seed-plan:"+id)||"null");
    const client={auth:{onAuthStateChange:()=>({}),getSession:async()=>({data:{session:sessionStorage.getItem("qa-signed")?{user:{id:"director"}}:null}})},from:table=>table==="organizations"?organizations:applications,rpc:async(name,args)=>{
      if(name==="get_my_director_roles")return{data:[{role:"national"}]};
      if(name==="director_operations"){
        const e=getEvent(), all=e?[{...e,status:operationalStatus(e),lifecycle_status:e.status,managed:true,organization:"QA Organization",tournament_count:getTournaments().length,participant_count:0,tournaments:getTournaments()}]:[];
        const events=all.filter(r=>args.p_section==="overview"||((args.p_status==="all"||args.p_status==="managed"||args.p_status===r.status)&&String([r.name,r.venue,r.city,r.state,r.organization].join(" ")).toLowerCase().includes((args.p_search||"").toLowerCase())));
        return{data:{counts:{events:all.length,managed:all.length,live:all.filter(r=>r.status==="live").length,scheduled:all.filter(r=>r.status==="scheduled").length,drafts:all.filter(r=>r.status==="draft").length,completed:all.filter(r=>r.status==="completed").length,directors:1,pending:0},events}};
      }
      if(name==="competition_event_detail")return{data:{event:{...getEvent(),operational_status:operationalStatus(getEvent())},can_close:["scheduled","live"].includes(getEvent()?.status)&&getTournaments().some(t=>t.status==="completed")&&getTournaments().every(t=>["completed","cancelled"].includes(t.status)),tournaments:getTournaments(),tournament_count:getTournaments().length,board_count:0,participant_count:0,audit:[]}};
      if(name==="competition_venues")return{data:savedVenues.filter(v=>v.organization_id===args.p_organization&&[v.name,v.street_address,v.city,v.state,v.postal_code].join(" ").toLowerCase().includes((args.p_search||"").toLowerCase()))};
      if(name==="competition_record"){
        const tournament=getTournaments().find(t=>t.id===args.p_tournament);
        const roster=getRoster(args.p_tournament);
        const teams=getTeams(args.p_tournament);
        if(tournament?.format==="fixed_doubles")return {data:{event:getEvent(),tournament,board_count:0,entry_count:teams.filter(t=>t.status!=="withdrawn").length,team_roster_count:teams.length,team_roster:teams,roster_count:0,roster:[]}};
        if(["blind_draw_doubles","singles_swap","doubles_swap"].includes(tournament?.format))return{data:{event:getEvent(),tournament,board_count:0,entry_count:0,pool_registration_count:roster.filter(r=>r.status!=="withdrawn").length,pool_checked_in_count:roster.filter(r=>r.status==="checked_in").length,roster_count:roster.length,roster}};
        return{data:{event:getEvent(),tournament,board_count:0,entry_count:roster.filter(r=>r.status!=="withdrawn").length,roster_count:roster.length,roster,seed_plan:getPlan(args.p_tournament),bracket_generated:!!sessionStorage.getItem("competition-bracket:"+args.p_tournament)}};
      }
      if(name==="competition_board_floor"){
        const queue=sessionStorage.getItem("qa-board-queue");
        if(queue)return {data:JSON.parse(queue)};
        const boards=JSON.parse(sessionStorage.getItem("qa-live-boards")||"[]");
        return{data:{event_name:getEvent().name,event_status:getEvent().status,boards,ready:[],ready_count:0,recent:[]}};
      }
      if(name==="competition_event_lifecycle"){
        const e=getEvent();
        if(e.id!==args.p_event||e.revision!==args.p_revision||!args.p_reason)return{error:{message:"Invalid lifecycle"}};
        if(args.p_command==="reopen"&&e.status==="completed")e.status="live";else if(args.p_command==="close"&&e.status==="live"&&getTournaments().every(t=>t.status==="completed"))e.status="completed";else return{error:{message:"Invalid event state"}};
        e.revision++;sessionStorage.setItem("competition-event",JSON.stringify(e));return{data:{status:e.status,revision:e.revision,changed:true}};
      }
      if(name==="competition_match_history"){
        const w=JSON.parse(sessionStorage.getItem("qa-repair-workspace")||"{}"),m=w.matches?.find(m=>m.id===args.p_match);
        const rounds=JSON.parse(sessionStorage.getItem("qa-history-rounds")||"[]");
        if(!m||args.p_offset<0)return{error:{message:"Invalid history"}};
        return{data:{event_name:getEvent().name,event_status:getEvent().status,tournament_name:w.tournament_name,tournament_status:w.tournament_status,offset:args.p_offset,count:rounds.length,can_correct:getEvent().status==="live",match:{...m,rounds:rounds.slice().reverse().slice(args.p_offset,args.p_offset+25).reverse()}}};
      }
      if(name==="competition_repair_workspace"){
        return {data:JSON.parse(sessionStorage.getItem("qa-repair-workspace")||"null")};
      }
      if(name==="competition_substitution_candidates"){
        return{data:(args.p_search.toLowerCase().includes("replacement")?[{id:"new-qa-profile",display_name:"QA Replacement",username:"qareplacement",state:"NC"}]:[])};
      }
      if(name==="competition_request_substitution"){
        const w=JSON.parse(sessionStorage.getItem("qa-repair-workspace"));
        if(args.p_revision!==w.tournament_revision||args.p_entry!=="original-entry"||args.p_old_participant!=="old-player"||args.p_replacement_profile!=="new-qa-profile"||!args.p_reason)return{error:{message:"Invalid substitution request"}};
        w.cases=[{id:"qa-case",kind:"roster",match_number:1,status:"pending",mine:true,can_review:!!w.local_direct,reason:args.p_reason,substitution:{outgoing_name:"QA Incorrect",incoming_name:"QA Replacement",seed:1},impact:[{id:"w",match_number:1,status:"ready",a:"QA Incorrect",b:"QA Opponent",a_score:0,b_score:0,recorded_rounds:0}]}];
        sessionStorage.setItem("qa-repair-workspace",JSON.stringify(w));return{data:{id:"qa-case",changed:true}};
      }
      if(name==="competition_apply_substitution"){
        const w=JSON.parse(sessionStorage.getItem("qa-repair-workspace")),c=w.cases.find(c=>c.id===args.p_case);
        if(!w.local_direct||!c?.can_review||w.tournament_status!=="ready"||!args.p_reason)return{error:{message:"Not allowed"}};
        c.status="applied";c.review_reason=args.p_reason;c.replaced_matches=1;c.can_review=false;c.substitution.applied=true;
        sessionStorage.setItem("qa-repair-workspace",JSON.stringify(w));return{data:{status:"applied",replacement_count:1}};
      }
      if(name==="competition_request_repair"){
        const w=JSON.parse(sessionStorage.getItem("qa-repair-workspace"));
        const m=w.matches.find(m=>m.id===args.p_match);
        if(!m||m.version!==args.p_version||!args.p_reason||args.p_kind!=="winner"||args.p_proposal?.b_in!==4)return{error:{message:"Invalid repair request"}};
        w.cases=[{id:"qa-case",match_number:1,kind:"winner",status:"pending",reason:args.p_reason,mine:true,can_review:false,proposal:{...args.p_proposal,old_score_a:12,old_score_b:0,score_a:0,score_b:12},impact:[{id:"f",match_number:2,status:"final",a:"QA Player",b:"QA Partner",a_score:12,b_score:0,recorded_rounds:1}]}];
        sessionStorage.setItem("qa-repair-workspace",JSON.stringify(w));return{data:{id:"qa-case",changed:true}};
      }
      if(name==="competition_review_repair"){
        const w=JSON.parse(sessionStorage.getItem("qa-repair-workspace")),c=w.cases.find(c=>c.id===args.p_case);
        if(!c?.mine||args.p_decision!=="cancel")return{error:{message:"Unauthorized decision"}};
        c.status="cancelled";c.review_reason=args.p_reason;sessionStorage.setItem("qa-repair-workspace",JSON.stringify(w));return{data:{status:"cancelled"}};
      }
      if(name==="competition_director_control"){
        const ts=getTournaments(),t=ts.find(x=>x.id===args.p_tournament);
        if(t && ["freeze_tournament","resume_tournament"].includes(args.p_command) && args.p_version===t.revision){
          t.frozen=args.p_command==="freeze_tournament";t.revision++;
          sessionStorage.setItem("competition-tournaments",JSON.stringify(ts));
          return{data:{changed:true,result:{frozen:t.frozen,revision:t.revision}}};
        }
        return{error:{message:"Invalid control"}};
      }
      if(name==="competition_assign_next"){
        const floor=JSON.parse(sessionStorage.getItem("qa-board-queue")),board=floor.boards.find(b=>b.id===args.p_board),m=floor.ready[0];
        if(args.p_event!==getEvent().id||!board?.enabled||board.match||m?.id!==args.p_match||m.version!==args.p_version)return{error:{message:"Recommendation changed"}};
        board.match={...m,status:"live",version:m.version+1};floor.ready.shift();floor.ready_count--;
        sessionStorage.setItem("qa-board-queue",JSON.stringify(floor));return{data:{changed:true,match:board.match}};
      }
      if(name==="competition_move_board"){
        const floor=JSON.parse(sessionStorage.getItem("qa-board-queue")),src=floor.boards.find(b=>b.id===args.p_source),dst=floor.boards.find(b=>b.id===args.p_destination);
        if(args.p_event!==getEvent().id||!src?.match||src.match.id!==args.p_match||src.match.version!==args.p_version||!dst?.enabled||dst.match||!args.p_reason)return{error:{message:"Move not allowed"}};
        dst.match={...src.match,version:src.match.version+1};src.match=null;
        for(const m of floor.held)m.busy_boards=m.busy_boards.map(label=>label===src.label?dst.label:label);
        sessionStorage.setItem("qa-board-queue",JSON.stringify(floor));return{data:{changed:true,match:dst.match}};
      }
      if(name==="competition_board_command"){
        const boards=JSON.parse(sessionStorage.getItem("qa-live-boards")||"[]");
        if(args.p_command==="add"){
          boards.push({id:"qa-board",label:args.p_label||"Board 1",number:1,enabled:true,paired:false});
          sessionStorage.setItem("qa-live-boards",JSON.stringify(boards));return{data:{id:"qa-board",changed:true}};
        }
        if(args.p_command==="pair")return{data:{id:"qa-board",pairing_code:"12345678-1234-4234-8234-123456789abc",changed:true}};
        return{data:{id:"qa-board",changed:true}};
      }
      if(name==="competition_rounders_read"){
        const t=getTournaments().find(x=>x.id===args.p_tournament),cfg=JSON.parse(sessionStorage.getItem("qa-rounder-config")||"null");
        return{data:cfg?{started:true,event_name:getEvent().name,tournament:t,ranking:cfg.p_ranking,team_size:cfg.p_team_size,pairing:cfg.p_pairing,rounds:[{round:1,matches:2,final:0}],standings:[],matches:[]}
          :{started:false,tournament:t,event_name:getEvent().name}};
      }
      if(name==="competition_rounders_start"){
        sessionStorage.setItem("qa-rounder-config",JSON.stringify(args));return{data:{status:"started",changed:true}};
      }
      if(name==="competition_seed_reorder"){
        const plan=getPlan(args.p_tournament);
        if(plan?.locked||plan?.id!==args.p_plan)return{error:{message:"Invalid preview"}};
        const updated={...plan,id:"88888888-8888-4888-8888-999999999999",entries:args.p_order.map((old,i)=>({...plan.entries[old-1],seed:i+1}))};
        sessionStorage.setItem("competition-seed-plan:"+args.p_tournament,JSON.stringify(updated));
        return{data:{id:updated.id,status:"prepared",changed:true}};
      }
      if(name==="competition_generate_bracket"){
        const plan=getPlan(args.p_tournament), tournament=getTournaments().find(t=>t.id===args.p_tournament);
        if(!plan?.locked)return{error:{message:"Lock seeds first"}};
        const a=plan.entries[0].display_name,b=plan.entries[1].display_name;
        const graph={generated:true,event_name:getEvent().name,tournament_name:tournament.name,elimination:"double",field_size:2,competitor_count:2,match_count:3,matches:[
          {id:"w",side:"W",round:1,slot:0,matchNumber:1,status:"ready",a,b},
          {id:"f",side:"F",round:1,slot:0,matchNumber:2,status:"pending",sourceA:{id:"w",matchNumber:1,outcome:"winner"},sourceB:{id:"w",matchNumber:1,outcome:"loser"}},
          {id:"r",side:"F",round:2,slot:0,matchNumber:3,status:"pending",conditionalReset:true,sourceA:{id:"f",matchNumber:2,outcome:"loser"},sourceB:{id:"f",matchNumber:2,outcome:"winner"}}]};
        sessionStorage.setItem("competition-bracket:"+args.p_tournament,JSON.stringify(graph));
        return{data:{id:"graph",changed:true,match_count:3}};
      }
      if(name==="competition_bracket")return{data:JSON.parse(sessionStorage.getItem("competition-bracket:"+args.p_tournament)||"null")};
      if(name==="competition_seed_write"){
        const id="99999999-9999-4999-8999-999999999999";
        const tournament=getTournaments().find(t=>t.id===args.p_tournament);
        const roster=getRoster(args.p_tournament);
        if(tournament?.status!=="registration" || roster.length!==2 || roster.some(r=>r.status!=="checked_in"))return{error:{message:"Check in every active competitor"}};
        if(args.p_command==="prepare" && args.p_plan===null){
          const plan={id,locked:false,method:tournament.seeding_method,entries:roster.map((r,i)=>({seed:i+1,display_name:r.display_name,members:[r.id],solo:false}))};
          sessionStorage.setItem("competition-seed-plan:"+args.p_tournament,JSON.stringify(plan));
          return{data:{id,status:"prepared",changed:true}};
        }
        const plan=getPlan(args.p_tournament);
        if(args.p_command==="lock" && args.p_plan===plan?.id){
          sessionStorage.setItem("competition-seed-plan:"+args.p_tournament,JSON.stringify({...plan,locked:true}));
          sessionStorage.setItem("competition-tournaments",JSON.stringify(getTournaments().map(t=>t.id===args.p_tournament?{...t,status:"ready"}:t)));
          return{data:{id,status:"locked",changed:true}};
        }
        return{error:{message:"Invalid preview"}};
      }
      if(name==="competition_registration_candidates"){
        const tournament=getTournaments().find(t=>t.id===args.p_tournament);
        return {data:(tournament?.format==="fixed_doubles"?[player,partner]:[player]).filter(p=>p.display_name.toLowerCase().startsWith(args.p_search.toLowerCase()))};
      }
      if(name==="competition_team_registration_write"){
        const status=args.p_command==="register"?"registered":args.p_command==="check_in"?"checked_in":"withdrawn";
        if(args.p_command==="register" && (args.p_player_a!==player.id || args.p_player_b!==partner.id || args.p_entry!==null))return {error:{message:"Invalid pair"}};
        if(args.p_command!=="register" && (args.p_entry!==teamId || args.p_player_a!==null || args.p_player_b!==null))return {error:{message:"Invalid team"}};
        const team={id:teamId,status,display_name:"QA Player / QA Partner",members:[{...player,id:"55555555-5555-5555-5555-555555555555",has_profile:true},{...partner,id:"88888888-8888-4888-8888-888888888888",has_profile:true}]};
        sessionStorage.setItem("competition-teams:"+args.p_tournament,JSON.stringify([team]));
        sessionStorage.setItem("competition-tournaments", JSON.stringify(getTournaments().map(t=>t.id===args.p_tournament?{...t,status:"registration"}:t)));
        return {data:{status,entry_id:teamId,changed:true}};
      }
      if(name==="competition_registration_write"){
        const roster=getRoster(args.p_tournament);
        const status=args.p_command==="register"?"registered":args.p_command==="check_in"?"checked_in":"withdrawn";
        const participant={id:"55555555-5555-5555-5555-555555555555",display_name:player.display_name,city:player.city,state:player.state,has_profile:true,status};
        sessionStorage.setItem("competition-roster:"+args.p_tournament,JSON.stringify([participant]));
        sessionStorage.setItem("competition-tournaments", JSON.stringify(getTournaments().map(t=>t.id===args.p_tournament?{...t,status:"registration"}:t)));
        return {data:{status,participant_id:participant.id,changed:true}};
      }
      if(name==="competition_write"){
        if(args.p_command==="create_event")sessionStorage.setItem("competition-event",JSON.stringify({...args.p_fields,id:args.p_event,status:"draft",revision:0,starts_at:args.p_fields.starts_local+":00-05:00"}));
        if(args.p_command==="edit_event"){
          const e=getEvent(),f=args.p_fields,v=savedVenues.find(v=>v.id===f.venue_id);
          sessionStorage.setItem("competition-event-edit",JSON.stringify(f));
          if("state" in f || "organization_id" in f || args.p_expected_revision!==e.revision ||
            (f.venue_id && (!v || v.state!==e.state || v.organization_id!==e.organization_id)))
            return{error:{message:"Venue does not belong to this organization and state"}};
          sessionStorage.setItem("competition-event",JSON.stringify({...e,...f,state:e.state,revision:e.revision+1,starts_at:f.starts_local+":00-05:00"}));
        }
        if(args.p_command==="create_tournament"){
          const record={...args.p_fields,id:args.p_tournament,status:"draft",revision:0};
          for(const field of ["csr_min","csr_max","ppr_min","ppr_max","entry_capacity"])record[field]=record[field]?Number(record[field]):null;
          sessionStorage.setItem("competition-tournaments",JSON.stringify([...getTournaments(),record]));
        }
        if(args.p_command==="schedule_event")sessionStorage.setItem("competition-event",JSON.stringify({...getEvent(),status:"scheduled",revision:1}));
        return{data:args.p_tournament||args.p_event};
      }
      return{data:[]};
    }};
    const accounts={signIn:async()=>{sessionStorage.setItem("qa-signed","yes");return{authenticated:true}},loadMyAccount:async()=>sessionStorage.getItem("qa-signed")?account:null,signOut:async()=>sessionStorage.removeItem("qa-signed")};
    export async function getUclAuth(){return{client,accounts,bindIdentity:()=>({client,loadMyAccount:()=>accounts.loadMyAccount()})}};
  `,
    })
  );
}
test("director dashboards filter authorized events and retain real actions in both themes", async ({
  page,
}, info) => {
  const event = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    name: "Friday Live",
    venue: "QA Hall",
    city: "Raleigh",
    state: "NC",
    event_tier: "local",
    status: "scheduled",
    time_zone: "America/New_York",
    starts_at: "2027-01-15T23:00:00Z",
  };
  await page.addInitScript((event) => {
    if (!sessionStorage.getItem("competition-event"))
      sessionStorage.setItem("competition-event", JSON.stringify(event));
    if (!sessionStorage.getItem("competition-tournaments"))
      sessionStorage.setItem(
        "competition-tournaments",
        JSON.stringify([
          {
            id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            name: "Live Singles",
            format: "singles",
            status: "live",
            elimination: "single",
          },
          {
            id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
            name: "Upcoming Doubles",
            format: "fixed_doubles",
            status: "registration",
            elimination: "double",
          },
        ])
      );
    if (!localStorage.getItem("ucl-theme")) localStorage.setItem("ucl-theme", "light");
  }, event);
  await mockCompetitionAuth(page);
  await page.goto("/");
  await page.locator('[data-action="entrylogin"]').click();
  await page.locator("[name=email]").fill("qa@example.invalid");
  await page.locator("[name=password]").fill("not-real-password");
  await page.locator("#uclAuthSubmit").click();
  await expect(page.locator("#view h1")).toHaveText("Director Dashboard");
  await expect(page.locator(".director-hub-events")).toContainText("Friday Live");
  await expect(
    page.locator(".director-hub-events").getByRole("link", { name: "Board Control" })
  ).toBeVisible();
  await expect(page.locator(".director-status-metric.live strong")).toHaveText("1");
  await expect(page.locator(".director-status-metric.scheduled strong")).toHaveText("0");
  await expect(page.locator("#view")).not.toContainText("next competition milestone");
  await snap(page, info, "director-hub-light");
  await page.locator(".director-status-metric.live").click();
  await expect(page.locator(".director-status-tab[aria-current]")).toHaveText("Live");
  await expect(page.locator(".director-portfolio-row")).toHaveCount(1);
  await page.locator(".director-portfolio-row").getByRole("link", { name: "Manage Event" }).click();
  await expect(page.locator(".comp-hero .director-status")).toHaveText("Live");
  await expect(page.getByRole("link", { name: "Create Tournament" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Cancel Event" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Close Event" })).toHaveCount(0);
  await expect(page.getByText("Upcoming Doubles", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "All Events" }).click();
  await expect(page.locator(".director-portfolio-row")).toHaveCount(1);
  await page.locator(".director-status-metric.draft").click();
  await expect(page.locator(".director-portfolio-row")).toHaveCount(0);
  await expect(page.locator(".director-status-metric.live strong")).toHaveText("1");
  await page.locator(".director-status-tabs").getByRole("link", { name: "All Events" }).click();
  await expect(page.locator(".director-portfolio-row")).toHaveCount(1);
  await page.locator("#directorFilterForm [name=search]").fill("No Such Venue");
  await page.locator("#directorFilterForm").getByRole("button", { name: "Search" }).click();
  await expect(page.locator(".director-portfolio-row")).toHaveCount(0);
  // Clearing the field and switching status must not retain a stale search.
  await page.locator("#directorFilterForm [name=search]").fill("");
  await page.locator(".director-status-metric.live").click();
  await expect(page.locator(".director-portfolio-row")).toHaveCount(1);
  await expect(page.locator("#directorFilterForm [name=search]")).toHaveValue("");
  await page.locator("#directorFilterForm [name=search]").fill("QA Hall");
  await page.locator("#directorFilterForm").getByRole("button", { name: "Search" }).click();
  await expect(page.locator(".director-portfolio-row")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true
  );
  await snap(page, info, "events-portfolio-light");
  await page.evaluate(() => localStorage.setItem("ucl-theme", "dark"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".director-portfolio-row")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true
  );
  await snap(page, info, "events-portfolio-dark");
  await page.getByRole("link", { name: "Create Event" }).click();
  await expect(page.locator("[data-setup-summary]")).toContainText("Unnamed Event");
  await expect(page.locator("[name=event_tier]")).toHaveValue("local");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true
  );
  await snap(page, info, "event-creation-dark");
});

test("multi-state national director can create across states but cannot copy out-of-state venues while editing", async ({
  page,
}) => {
  const nc = "33333333-3333-3333-3333-333333333333",
    annex = "33333333-3333-4333-8333-333333333334",
    sc = "33333333-3333-4333-8333-333333333335";
  await mockCompetitionAuth(page, { multiStateVenues: true });
  await page.goto("/");
  await page.locator('[data-action="entrylogin"]').click();
  await page.locator("[name=email]").fill("qa@example.invalid");
  await page.locator("[name=password]").fill("not-real-password");
  await page.locator("#uclAuthSubmit").click();
  await expect(page.locator("#view h1")).toHaveText("Director Dashboard");
  await page.getByRole("link", { name: "Create Event" }).click();
  const form = page.locator("#uclEventDraftForm");
  const venueSelect = form.locator("[name=venue_id]"),
    state = form.locator("[name=state]"),
    summary = form.locator("[data-setup-summary]"),
    address = form.locator("[name=venue_address]");
  await expect(venueSelect.locator("option")).toHaveCount(4);
  await venueSelect.selectOption(sc);
  await expect(state).toHaveValue("SC");
  await expect(address).toHaveValue("300 Fictional SC St");
  await expect(summary).toContainText("QA SC Hall · Greenville · SC");
  await venueSelect.selectOption(nc);
  await expect(state).toHaveValue("NC");
  await form.locator("[name=name]").fill("Multi-State QA Event");
  await form.locator("[name=starts_local]").fill("2027-01-15T18:00");
  await form.getByRole("button", { name: "Save Event Draft" }).click();
  await expect(page.locator("#view h1")).toHaveText("Multi-State QA Event");
  await page.getByRole("link", { name: "Edit Event" }).click();
  await expect(page.locator("#view h1")).toHaveText("Edit Event");
  await expect(state).toBeDisabled();
  await expect(state).toHaveValue("NC");
  await expect(venueSelect.locator("option")).toHaveCount(3);
  await expect(venueSelect.locator(`option[value="${sc}"]`)).toHaveCount(0);
  await venueSelect.selectOption(annex);
  await expect(address).toHaveValue("200 Fictional NC St");
  await expect(summary).toContainText("QA NC Annex · Cary · NC");
  // Same-state selection still saves; the RPC payload omits locked jurisdiction.
  await address.fill("201 Fictional NC St");
  await expect(venueSelect).toHaveValue("");
  await venueSelect.selectOption(annex);
  await form.getByRole("button", { name: "Save Event", exact: true }).click();
  await expect(page.locator("#view h1")).toHaveText("Multi-State QA Event");
  const firstWrite = await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem("competition-event-edit"))
  );
  expect(firstWrite.venue_id).toBe(annex);
  expect(firstWrite).not.toHaveProperty("state");
  expect(firstWrite).not.toHaveProperty("organization_id");
  await page.getByRole("link", { name: "Edit Event" }).click();
  await expect(venueSelect).toHaveValue(annex);
  await expect(state).toHaveValue("NC");
  await expect(venueSelect.locator("option")).toHaveCount(3);
  // A restrictive search must not discard an already selected in-state venue.
  await form.locator("[name=venue_search]").fill("QA SC Hall");
  await form.getByRole("button", { name: "Search Venues" }).click();
  await expect(form.locator("[data-venue-status]")).toContainText("No saved venues found");
  await expect(venueSelect).toHaveValue(annex);
  await expect(venueSelect.locator(`option[value="${sc}"]`)).toHaveCount(0);
  // Exercise the defensive handler independently of the visible choices, as if
  // a stale option survived a search or was inserted by another UI path.
  await venueSelect.evaluate((el, id) => {
    el.add(new Option("QA SC Hall", id));
    el.value = id;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, sc);
  await expect(venueSelect).toHaveValue("");
  await expect(form.locator("[data-venue-status]")).toContainText("unavailable");
  await expect(state).toHaveValue("NC");
  await expect(address).toHaveValue("200 Fictional NC St");
  await expect(form.locator("[name=venue]")).toHaveValue("QA NC Annex");
  await expect(form.locator("[name=city]")).toHaveValue("Cary");
  await expect(form.locator("[name=postal_code]")).toHaveValue("27513");
  await expect(summary).toContainText("QA NC Annex · Cary · NC");
  await expect(summary).not.toContainText("Greenville");
  // A manual edit after the rejected selection cannot inherit an out-of-state
  // address, city, ZIP, venue id, or jurisdiction.
  await address.fill("201 Fictional NC St");
  await expect(venueSelect).toHaveValue("");
  await expect(summary).toContainText("QA NC Annex · Cary · NC");
  await form.getByRole("button", { name: "Save Event", exact: true }).click();
  await expect(page.locator("#view h1")).toHaveText("Multi-State QA Event");
  const manualWrite = await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem("competition-event-edit"))
  );
  expect(manualWrite).toMatchObject({
    venue_id: "",
    venue_address: "201 Fictional NC St",
    venue: "QA NC Annex",
    city: "Cary",
    postal_code: "27513",
  });
  expect(manualWrite).not.toHaveProperty("state");
  expect(manualWrite).not.toHaveProperty("organization_id");
});

test("director creates a private event, configures a tournament and restores its route", async ({
  page,
}, info) => {
  await mockCompetitionAuth(page);
  await page.goto("/");
  await page.locator('[data-action="entrylogin"]').click();
  await page.locator("[name=email]").fill("qa@example.invalid");
  await page.locator("[name=password]").fill("not-real-password");
  await page.locator("#uclAuthSubmit").click();
  await expect(page.locator("#view h1")).toHaveText("Director Dashboard");
  await page.getByRole("link", { name: "Manage Events", exact: false }).click();
  await page.getByRole("link", { name: "Create Event" }).click();
  await expect(page.getByRole("heading", { name: "Create Event", exact: true })).toBeVisible();
  const form = page.locator("#uclEventDraftForm");
  await form.locator("[name=organization_id]").selectOption("12345678-1234-1234-1234-123456789abc");
  await form.locator("[name=name]").fill("Friday QA Competition");
  await form.locator("[name=venue_id]").selectOption("33333333-3333-3333-3333-333333333333");
  await expect(form.locator("[name=venue_address]")).toHaveValue("100 Fictional QA St");
  await expect(form.locator("[name=state]")).toHaveValue("NC");
  await form.locator("[name=door_fee_enabled]").check();
  await form.locator("[name=door_fee]").fill("5.00");
  await form.locator("[name=starts_local]").fill("2027-01-15T18:00");
  await expect(form.locator("[data-setup-summary]")).toContainText("Friday QA Competition");
  await expect(form.locator("[data-setup-summary]")).toContainText("QA Hall");
  await expect(form.locator("[data-setup-summary]")).toContainText("$5.00");
  await expect(form.locator("[data-setup-summary]")).toContainText("2027-01-15 18:00");
  expect(await page.evaluate(() => sessionStorage.getItem("competition-event"))).toBeNull();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true
  );
  // Director layouts are CSS-responsive; resizing must never discard unsaved configuration.
  const originalViewport = page.viewportSize();
  await page.setViewportSize({
    width: originalViewport.width > 780 ? 700 : 1050,
    height: originalViewport.height,
  });
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  await expect(form.locator("[name=name]")).toHaveValue("Friday QA Competition");
  await expect(form.locator("[name=venue]")).toHaveValue("QA Hall");
  await page.setViewportSize(originalViewport);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  await expect(form.locator("[name=starts_local]")).toHaveValue("2027-01-15T18:00");
  await snap(page, info, "event-creation-review");
  await expect(form.locator("[name=name]")).toHaveValue("Friday QA Competition");
  await form.getByRole("button", { name: "Save Event Draft" }).click();
  await expect(page.getByRole("heading", { name: "Friday QA Competition" })).toBeVisible();
  await expect(page).toHaveURL(/#director\/competition\/[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: "Create Tournament" }).click();
  await expect(page.getByRole("heading", { name: "Create Tournament", exact: true })).toBeVisible();
  const tournament = page.locator('[data-competition-command="create_tournament"]');
  await tournament.locator("[name=name]").fill("Doubles Swap QA");
  await expect(tournament.locator("[name=qualification_rounds]")).toBeHidden();
  for (const [format, minimum, maximum] of [
    ["singles", 2, 128],
    ["fixed_doubles", 2, 128],
    ["blind_draw_doubles", 3, 256],
    ["singles_swap", 4, 128],
    ["doubles_swap", 4, 256],
  ]) {
    await tournament.locator("[name=format]").selectOption(format);
    const capacity = tournament.locator("[name=entry_capacity]");
    await expect(capacity).toHaveAttribute("min", String(minimum));
    await expect(capacity).toHaveAttribute("max", String(maximum));
    await expect(tournament.locator("[data-capacity-hint]")).toContainText(
      `Choose ${minimum}–${maximum}`
    );
    await capacity.fill(String(minimum - 1));
    expect(await capacity.evaluate((input) => input.validity.rangeUnderflow)).toBe(true);
    await capacity.fill(String(minimum));
    expect(await capacity.evaluate((input) => input.validity.valid)).toBe(true);
    await capacity.fill(String(maximum));
    expect(await capacity.evaluate((input) => input.validity.valid)).toBe(true);
  }
  await tournament.locator("[name=format]").selectOption("fixed_doubles");
  await expect(tournament.locator("[data-capacity-hint]")).toContainText("teams");
  await expect(tournament.locator("[name=entry_capacity]")).toHaveAttribute("max", "128");
  await tournament.locator("[name=entry_capacity]").fill("24");
  await expect(tournament.locator("[data-setup-summary]")).toContainText("24 teams");
  await tournament.locator("[name=format]").selectOption("doubles_swap");
  await expect(tournament.locator("[name=entry_capacity]")).toHaveAttribute("max", "256");
  await tournament.locator("[name=rounders_elimination_team_size]").selectOption("1");
  await expect(tournament.locator("[name=entry_capacity]")).toHaveAttribute("max", "128");
  await tournament.locator("[name=entry_capacity]").fill("129");
  expect(
    await tournament
      .locator("[name=entry_capacity]")
      .evaluate((input) => input.validity.rangeOverflow)
  ).toBe(true);
  await tournament.locator("[name=rounders_elimination_team_size]").selectOption("2");
  await expect(tournament.locator("[name=entry_capacity]")).toHaveAttribute("max", "256");
  await tournament.locator("[name=entry_capacity]").fill("24");
  await expect(tournament.locator("[data-setup-summary]")).toContainText("24 players");
  await expect(tournament.locator("[name=qualification_rounds]")).toBeVisible();
  await expect(tournament.locator("[name=seeding_method]")).toHaveValue("qualification");
  await tournament.locator("[name=qualification_rounds]").fill("4");
  await tournament.locator("[name=pairing_method]").selectOption("top_bottom");
  await tournament.locator("[name=entry_fee_enabled]").check();
  await tournament.locator("[name=entry_fee]").fill("12.50");
  await tournament.locator("[name=csr_min]").fill("1400");
  await expect(tournament.locator("[data-setup-summary]")).toContainText("1400 – Any");
  await expect(tournament.locator("[data-setup-summary]")).toContainText("Top / Bottom");
  await expect(tournament.locator("[data-setup-summary]")).toContainText("$12.50");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true
  );
  await snap(page, info, "tournament-creation-review");
  await tournament.getByRole("button", { name: "Create Tournament" }).click();
  await expect(page.getByText("Doubles Swap QA", { exact: true })).toBeVisible();
  await expect(page.getByText("$12.50", { exact: true })).toBeVisible();
  await expect(page.getByText("1400", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "View Participants" }).click();
  await expect(page.getByText("No participants have registered.")).toBeVisible();
  await page.getByRole("link", { name: "Back to Tournament" }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Doubles Swap QA" })).toBeVisible();
  await page.getByRole("link", { name: "Edit Tournament" }).click();
  const editing = page.locator('[data-competition-command="edit_tournament"]');
  const editCapacity = editing.locator("[name=entry_capacity]");
  await expect(editCapacity).toHaveAttribute("min", "4");
  await editCapacity.fill("3");
  expect(await editCapacity.evaluate((input) => input.validity.rangeUnderflow)).toBe(true);
  await editCapacity.fill("4");
  expect(await editCapacity.evaluate((input) => input.validity.valid)).toBe(true);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Doubles Swap QA" })).toBeVisible();
  await page.getByRole("link", { name: "Back to Event" }).click();
  await page.getByRole("link", { name: "Schedule Event" }).click();
  await page
    .locator('[data-competition-command="schedule_event"]')
    .getByRole("button", { name: "Schedule Event" })
    .click();
  await expect(page.locator(".comp-hero .director-status")).toHaveText("Scheduled");
  await page.reload();
  await expect(page.getByText("Doubles Swap QA", { exact: true })).toBeVisible();
  await expect(page.locator(".comp-hero .director-status")).toHaveText("Scheduled");
  // The next phase uses dedicated registration pages and server-backed roster state.
  await page.getByRole("link", { name: "Create Tournament" }).click();
  const singles = page.locator('[data-competition-command="create_tournament"]');
  await singles.locator("[name=name]").fill("Singles Registration QA");
  await singles.locator("[name=format]").selectOption("singles");
  await singles.getByRole("button", { name: "Create Tournament" }).click();
  await page.getByRole("link", { name: "View Participants" }).click();
  await page.getByRole("link", { name: "Register Player" }).click();
  await expect(page.getByRole("heading", { name: "Register a Player" })).toBeVisible();
  await page.getByRole("searchbox", { name: "Player Name or Username" }).fill("QA");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("QA Player", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Register", exact: true }).click();
  const row = page.locator(".comp-roster-row").filter({ hasText: "QA Player" });
  await expect(row.locator(".director-status")).toHaveText("Registered");
  await page.getByRole("button", { name: "Check In", exact: true }).click();
  await expect(row.locator(".director-status")).toHaveText("Checked In");
  await page.reload();
  await expect(row.locator(".director-status")).toHaveText("Checked In");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(row.locator(".director-status")).toHaveText("Withdrawn");
  await expect(row.getByRole("button", { name: "Check In" })).toHaveCount(0);
});

test("director registers two teammates, checks in the team and withdraws it", async ({ page }) => {
  const event = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    organization_id: "12345678-1234-1234-1234-123456789abc",
    name: "Fixed Doubles QA Event",
    status: "scheduled",
    time_zone: "America/New_York",
  };
  const tournament = {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    event_id: event.id,
    name: "Fixed Doubles QA",
    format: "fixed_doubles",
    status: "draft",
    entry_capacity: 10,
  };
  await page.addInitScript(
    ({ event, tournament }) => {
      if (!sessionStorage.getItem("competition-event")) {
        sessionStorage.setItem("competition-event", JSON.stringify(event));
        sessionStorage.setItem("competition-tournaments", JSON.stringify([tournament]));
      }
    },
    { event, tournament }
  );
  await mockCompetitionAuth(page);
  await page.goto("/");
  await page.locator('[data-action="entrylogin"]').click();
  await page.locator("[name=email]").fill("qa@example.invalid");
  await page.locator("[name=password]").fill("not-real-password");
  await page.locator("#uclAuthSubmit").click();
  await expect(page.locator("#view h1")).toHaveText("Director Dashboard");
  await page.getByRole("link", { name: "Manage Events", exact: false }).click();
  await page.getByRole("link", { name: "Manage Event", exact: true }).click();
  await page.getByRole("link", { name: "Manage Tournament", exact: true }).click();
  await page.getByRole("link", { name: "View Participants" }).click();
  await expect(page.getByRole("heading", { name: "Team Roster" })).toBeVisible();
  await page.getByRole("link", { name: "Register Team" }).click();
  await expect(page.getByRole("heading", { name: "Register a Team" })).toBeVisible();
  const search = page.getByRole("searchbox", { name: "Player Name or Username" });
  const searchButton = page.getByRole("button", { name: "Search", exact: true });
  await search.fill("QA Player");
  await searchButton.click();
  await page.getByRole("button", { name: "Select Player", exact: true }).click();
  await expect(page.locator(".comp-team-slot").first()).toContainText("QA Player");
  await expect(page.getByRole("button", { name: "Register Team", exact: true })).toHaveCount(0);
  await search.fill("QA Partner");
  await searchButton.click();
  await expect(page.locator(".comp-team-slot").first()).toContainText("QA Player");
  await page.getByRole("button", { name: "Select Player", exact: true }).click();
  await expect(page.locator(".comp-team-slot").nth(1)).toContainText("QA Partner");
  await page.getByRole("button", { name: "Register Team", exact: true }).click();
  const row = page.locator(".comp-team-row");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("QA Player");
  await expect(row).toContainText("QA Partner");
  await expect(row.locator(".director-status")).toHaveText("Registered");
  await page.getByRole("button", { name: "Check In Team" }).click();
  await expect(row.locator(".director-status")).toHaveText("Checked In");
  await page.reload();
  await expect(row.locator(".director-status")).toHaveText("Checked In");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Withdraw Team" }).click();
  await expect(row.locator(".director-status")).toHaveText("Withdrawn");
  await expect(row.getByRole("button", { name: "Check In Team" })).toHaveCount(0);
});

for (const format of ["blind_draw_doubles", "singles_swap", "doubles_swap"]) {
  test(
    "director registers and checks in individual " + format + " players without generating teams",
    async ({ page }) => {
      const event = {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        organization_id: "12345678-1234-1234-1234-123456789abc",
        name: "Pool QA Event",
        status: "scheduled",
        time_zone: "America/New_York",
      };
      const tournament = {
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        event_id: event.id,
        name: "Player Pool QA",
        format,
        status: "draft",
        entry_capacity: 10,
      };
      await page.addInitScript(
        ({ event, tournament }) => {
          if (!sessionStorage.getItem("competition-event")) {
            sessionStorage.setItem("competition-event", JSON.stringify(event));
            sessionStorage.setItem("competition-tournaments", JSON.stringify([tournament]));
          }
        },
        { event, tournament }
      );
      await mockCompetitionAuth(page);
      await page.goto("/");
      await page.locator('[data-action="entrylogin"]').click();
      await page.locator("[name=email]").fill("qa@example.invalid");
      await page.locator("[name=password]").fill("not-real-password");
      await page.locator("#uclAuthSubmit").click();
      await expect(page.locator("#view h1")).toHaveText("Director Dashboard");
      await page.getByRole("link", { name: "Manage Events", exact: false }).click();
      await page.getByRole("link", { name: "Manage Event", exact: true }).click();
      await page.getByRole("link", { name: "Manage Tournament", exact: true }).click();
      await page.getByRole("link", { name: "View Participants" }).click();
      await expect(page.getByRole("heading", { name: "Player Pool" })).toBeVisible();
      await expect(page.getByText("Player Capacity", { exact: true })).toBeVisible();
      await page.getByRole("link", { name: "Register Player" }).click();
      await expect(page.getByRole("heading", { name: "Register a Player" })).toBeVisible();
      await expect(
        page.getByText("Register players individually.", { exact: false })
      ).toBeVisible();
      await page.getByRole("searchbox", { name: "Player Name or Username" }).fill("QA");
      await page.getByRole("button", { name: "Search", exact: true }).click();
      await expect(page.getByText("QA Player", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Register", exact: true }).click();
      const row = page.locator(".comp-roster-row").filter({ hasText: "QA Player" });
      await expect(row.locator(".director-status")).toHaveText("Registered");
      await expect(page.getByRole("link", { name: "Register Team" })).toHaveCount(0);
      await row.getByRole("button", { name: "Check In", exact: true }).click();
      await expect(row.locator(".director-status")).toHaveText("Checked In");
      await page.reload();
      await expect(row.locator(".director-status")).toHaveText("Checked In");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      page.once("dialog", (dialog) => dialog.accept());
      await row.getByRole("button", { name: "Withdraw", exact: true }).click();
      await expect(row.locator(".director-status")).toHaveText("Withdrawn");
    }
  );
}

for (const method of ["csr", "manual"])
  test(
    "director reviews " + method + " seeds, confirms lock and restores the route",
    async ({ page }) => {
      const event = {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        organization_id: "12345678-1234-1234-1234-123456789abc",
        name: "QA Seed Event",
        status: "scheduled",
        time_zone: "America/New_York",
      };
      const tournament = {
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        event_id: event.id,
        name: "QA " + method + " Seeds",
        format: "singles",
        status: "registration",
        seeding_method: method,
        csr_min: 1500,
      };
      const roster = [
        {
          id: "55555555-5555-5555-5555-555555555555",
          display_name: "QA Player",
          status: "checked_in",
          has_profile: true,
        },
        {
          id: "88888888-8888-4888-8888-888888888888",
          display_name: "QA Partner",
          status: "checked_in",
          has_profile: true,
        },
      ];
      await page.addInitScript(
        ({ event, tournament, roster }) => {
          if (!sessionStorage.getItem("competition-event")) {
            sessionStorage.setItem("competition-event", JSON.stringify(event));
            sessionStorage.setItem("competition-tournaments", JSON.stringify([tournament]));
            sessionStorage.setItem("competition-roster:" + tournament.id, JSON.stringify(roster));
          }
        },
        { event, tournament, roster }
      );
      await mockCompetitionAuth(page);
      await page.goto("/");
      await page.locator('[data-action="entrylogin"]').click();
      await page.locator("[name=email]").fill("qa@example.invalid");
      await page.locator("[name=password]").fill("not-real-password");
      await page.locator("#uclAuthSubmit").click();
      await expect(page.locator("#view h1")).toHaveText("Director Dashboard");
      await page.getByRole("link", { name: "Manage Events", exact: false }).click();
      await page.getByRole("link", { name: "Manage Event", exact: true }).click();
      await page.getByRole("link", { name: "Manage Tournament", exact: true }).click();
      await expect(
        page.getByText("Unrated players cannot register", { exact: false })
      ).toBeVisible();
      await page.getByRole("button", { name: "Prepare Seed Preview" }).click();
      await expect(page.getByText("Seed 1 · QA Player", { exact: true })).toBeVisible();
      await expect(page.getByText("Seed 2 · QA Partner", { exact: true })).toBeVisible();
      if (method === "manual") {
        await page.getByLabel("New seed for QA Player").fill("2");
        await page.getByRole("button", { name: "Save Manual Seed Order" }).click();
        await expect(
          page.getByText("Assign each seed number from 1 to 2 exactly once.")
        ).toBeVisible();
        await page.getByLabel("New seed for QA Partner").fill("1");
        await page.getByRole("button", { name: "Lock Seeds", exact: true }).click();
        await expect(page.getByText("Save your manual seed order before locking.")).toBeVisible();
        await page.getByRole("button", { name: "Save Manual Seed Order" }).click();
        await expect(page.getByText("Seed 1 · QA Partner", { exact: true })).toBeVisible();
      }
      await page.reload();
      await expect(
        page.getByText("Seed 1 · " + (method === "manual" ? "QA Partner" : "QA Player"), {
          exact: true,
        })
      ).toBeVisible();
      page.once("dialog", (dialog) => dialog.accept());
      await page.getByRole("button", { name: "Lock Seeds", exact: true }).click();
      await expect(page.getByText("Seeds are locked.", { exact: false })).toBeVisible();
      await expect(page.locator(".comp-hero .director-status")).toHaveText("Ready");
      await expect(page.getByRole("button", { name: "Lock Seeds", exact: true })).toHaveCount(0);
      page.once("dialog", (dialog) => dialog.accept());
      await page.getByRole("button", { name: "Generate Bracket" }).click();
      await expect(page.getByRole("heading", { name: "Elimination Bracket" })).toBeVisible();
      await expect(page.getByText("Loser of Match 1", { exact: true })).toBeVisible();
      await expect(page.getByText("Match 3 · If Needed", { exact: true })).toBeVisible();
      await page.reload();
      await expect(page.getByRole("heading", { name: "Elimination Bracket" })).toBeVisible();
      await page.getByRole("link", { name: "← Tournament", exact: true }).click();
      await expect(page.getByRole("link", { name: "View Bracket" })).toBeVisible();
      await page.getByRole("link", { name: "View Participants" }).click();
      await expect(page.getByRole("link", { name: "Register Player" })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
    }
  );

test("director configures record-ranked top/top Rounders then pairs an event board", async ({
  page,
}) => {
  const event = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    organization_id: "12345678-1234-1234-1234-123456789abc",
    name: "QA Rounders Event",
    status: "scheduled",
    time_zone: "America/New_York",
  };
  const tournament = {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    event_id: event.id,
    name: "QA Swap",
    format: "doubles_swap",
    status: "registration",
    seeding_method: "qualification",
    pairing_method: "top_bottom",
    qualification_rounds: 3,
  };
  await page.addInitScript(
    ({ event, tournament }) => {
      if (!sessionStorage.getItem("competition-event")) {
        sessionStorage.setItem("competition-event", JSON.stringify(event));
        sessionStorage.setItem("competition-tournaments", JSON.stringify([tournament]));
      }
    },
    { event, tournament }
  );
  await mockCompetitionAuth(page);
  await page.goto("/");
  await page.locator('[data-action="entrylogin"]').click();
  await page.locator("[name=email]").fill("qa@example.invalid");
  await page.locator("[name=password]").fill("not-real-password");
  await page.locator("#uclAuthSubmit").click();
  await expect(page.locator("#view h1")).toHaveText("Director Dashboard");
  await page.getByRole("link", { name: "Manage Events", exact: false }).click();
  await page.getByRole("link", { name: "Manage Event", exact: true }).click();
  await page.getByRole("link", { name: "Manage Tournament", exact: true }).click();
  await page.getByRole("link", { name: "Configure Rounders" }).click();
  await page.locator("[name=ranking]").selectOption("record");
  await page.locator("[name=team_size]").selectOption("2");
  await page.locator("[name=pairing]").selectOption("top_top");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Start Rounders" }).click();
  await expect(page.getByRole("heading", { name: "Rounder Standings" })).toBeVisible();
  await expect(page.getByText("Ranked by Record · Top / Top Doubles · In Progress")).toBeVisible();
  await page.getByRole("link", { name: "Board Control", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Board Control" })).toBeVisible();
  await page.getByLabel("Board Name (Optional)").fill("QA Board 1");
  await page.getByRole("button", { name: "Add Board" }).click();
  await expect(page.getByRole("heading", { name: "QA Board 1" })).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Pair Tablet" }).click();
  await expect(page.getByRole("heading", { name: "Tablet Pairing Code" })).toBeVisible();
  await expect(page.getByLabel("Access code")).toHaveValue("12345678-1234-4234-8234-123456789abc");
});

test("director pauses and resumes an entire active tournament with a reason", async ({ page }) => {
  const event = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    organization_id: "12345678-1234-1234-1234-123456789abc",
    name: "QA Control Event",
    status: "scheduled",
    time_zone: "America/New_York",
  };
  const tournament = {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    event_id: event.id,
    name: "QA Active Singles",
    format: "singles",
    status: "live",
    seeding_method: "manual",
    revision: 3,
    frozen: false,
  };
  await page.addInitScript(
    ({ event, tournament }) => {
      if (!sessionStorage.getItem("competition-event")) {
        sessionStorage.setItem("competition-event", JSON.stringify(event));
        sessionStorage.setItem("competition-tournaments", JSON.stringify([tournament]));
      }
    },
    { event, tournament }
  );
  await mockCompetitionAuth(page);
  await page.goto("/");
  await page.locator('[data-action="entrylogin"]').click();
  await page.locator("[name=email]").fill("qa@example.invalid");
  await page.locator("[name=password]").fill("not-real-password");
  await page.locator("#uclAuthSubmit").click();
  await expect(page.locator("#view h1")).toHaveText("Director Dashboard");
  await page.getByRole("link", { name: "Manage Events", exact: false }).click();
  await page.getByRole("link", { name: "Manage Event", exact: true }).click();
  await page.getByRole("link", { name: "Manage Tournament", exact: true }).click();
  const freeze = page.locator('form[data-live-command="freeze_tournament"]');
  await freeze.getByLabel("Reason").fill("QA pause");
  page.once("dialog", (d) => d.accept());
  await freeze.getByRole("button", { name: "Pause Tournament" }).click();
  await expect(
    page.getByText("Tournament paused. Tablets and new assignments are blocked.")
  ).toBeVisible();
  const resume = page.locator('form[data-live-command="resume_tournament"]');
  await resume.getByLabel("Reason").fill("QA resume");
  page.once("dialog", (d) => d.accept());
  await resume.getByRole("button", { name: "Resume Tournament" }).click();
  await expect(freeze).toBeVisible();
});

test("director submits and cancels a reviewed winner correction without self-approval", async ({
  page,
}) => {
  const event = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    organization_id: "12345678-1234-1234-1234-123456789abc",
    name: "QA Repair Event",
    status: "scheduled",
    time_zone: "America/New_York",
  };
  const tournament = {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    event_id: event.id,
    name: "QA Completed Singles",
    format: "singles",
    status: "completed",
    seeding_method: "manual",
    revision: 3,
    frozen: false,
  };
  await page.addInitScript(
    ({ event, tournament }) => {
      if (sessionStorage.getItem("competition-event")) return;
      sessionStorage.setItem("competition-event", JSON.stringify(event));
      sessionStorage.setItem("competition-tournaments", JSON.stringify([tournament]));
      sessionStorage.setItem(
        "competition-bracket:" + tournament.id,
        JSON.stringify({ generated: true })
      );
      sessionStorage.setItem(
        "qa-repair-workspace",
        JSON.stringify({
          event_name: event.name,
          tournament_name: tournament.name,
          tournament_status: "completed",
          frozen: false,
          cases: [],
          matches: [
            {
              id: "w",
              match_number: 1,
              tournament_name: tournament.name,
              a: "QA Player",
              b: "QA Partner",
              status: "final",
              version: 3,
              next_round: 2,
              score_a: 12,
              score_b: 0,
              a_members: [{ id: "player", name: "QA Player" }],
              b_members: [{ id: "partner", name: "QA Partner" }],
              rounds: [
                {
                  round_number: 1,
                  a_thrower_id: "player",
                  b_thrower_id: "partner",
                  a_in: 4,
                  a_on: 0,
                  b_in: 0,
                  b_on: 0,
                },
              ],
            },
          ],
        })
      );
    },
    { event, tournament }
  );
  await mockCompetitionAuth(page);
  await page.goto("/");
  await page.locator('[data-action="entrylogin"]').click();
  await page.locator("[name=email]").fill("qa@example.invalid");
  await page.locator("[name=password]").fill("not-real-password");
  await page.locator("#uclAuthSubmit").click();
  await expect(page.locator("#view h1")).toHaveText("Director Dashboard");
  await page.getByRole("link", { name: "Manage Events", exact: false }).click();
  await page.getByRole("link", { name: "Manage Event", exact: true }).click();
  await page.getByRole("link", { name: "Manage Tournament", exact: true }).click();
  await page.getByRole("link", { name: "Repair Review" }).click();
  await expect(page.getByRole("heading", { name: "Repair Review" })).toBeVisible();
  await page.locator("summary").filter({ hasText: "Match 1 · QA Player" }).click();
  const request = page.locator('form[data-live-command="repair_winner_request"]');
  await request.locator('[name="a_in"]').selectOption("0");
  await request.locator('[name="b_in"]').selectOption("4");
  await request.getByLabel("Reason").fill("QA incorrectly recorded winner");
  await request.getByRole("button", { name: "Request Winner Correction" }).click();
  await expect(page.getByText("1 dependent matches in review plan")).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve and Rebuild" })).toHaveCount(0);
  const cancel = page.locator('form[data-live-command="repair_cancel"]');
  await cancel.getByLabel("Reason").fill("QA issue withdrawn");
  await cancel.getByRole("button", { name: "Cancel Request" }).click();
  await expect(page.getByText("Decision: QA issue withdrawn")).toBeVisible();
});

test("local director corrects an unplayed roster with no second approval", async ({ page }) => {
  const event = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    organization_id: "12345678-1234-1234-1234-123456789abc",
    name: "QA Substitution Event",
    status: "scheduled",
    time_zone: "America/New_York",
  };
  const tournament = {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    event_id: event.id,
    name: "QA Unplayed Singles",
    format: "singles",
    status: "ready",
    seeding_method: "manual",
    revision: 7,
    frozen: true,
  };
  await page.addInitScript(
    ({ event, tournament }) => {
      if (sessionStorage.getItem("competition-event")) return;
      sessionStorage.setItem("competition-event", JSON.stringify(event));
      sessionStorage.setItem("competition-tournaments", JSON.stringify([tournament]));
      sessionStorage.setItem(
        "competition-bracket:" + tournament.id,
        JSON.stringify({ generated: true })
      );
      sessionStorage.setItem(
        "qa-repair-workspace",
        JSON.stringify({
          event_name: event.name,
          tournament_name: tournament.name,
          tournament_status: "ready",
          frozen: true,
          tournament_revision: 7,
          substitution_supported: true,
          local_direct: true,
          substitution_entries: [
            {
              id: "original-entry",
              name: "QA Incorrect",
              seed: 1,
              members: [{ id: "old-player", name: "QA Incorrect", slot: 1 }],
            },
          ],
          cases: [],
          matches: [],
        })
      );
    },
    { event, tournament }
  );
  await mockCompetitionAuth(page);
  await page.goto("/");
  await page.locator('[data-action="entrylogin"]').click();
  await page.locator("[name=email]").fill("qa@example.invalid");
  await page.locator("[name=password]").fill("not-real-password");
  await page.locator("#uclAuthSubmit").click();
  await expect(page.locator("#view h1")).toHaveText("Director Dashboard");
  await page.getByRole("link", { name: "Manage Events", exact: false }).click();
  await page.getByRole("link", { name: "Manage Event", exact: true }).click();
  await page.getByRole("link", { name: "Manage Tournament", exact: true }).click();
  await page.getByRole("link", { name: "Repair Review" }).click();
  await expect(page.getByRole("heading", { name: "Replace Incorrect Player" })).toBeVisible();
  await page.getByLabel("Search Replacement Player").fill("Replacement");
  await page
    .locator("#directorFilterForm")
    .getByRole("button", { name: "Search", exact: true })
    .click();
  const form = page.locator('form[data-live-command="substitution_request"]');
  await form.getByLabel("Incorrect Player").selectOption("original-entry|old-player");
  await form.getByLabel("Correct Replacement").selectOption("new-qa-profile");
  await form.getByLabel("Reason").fill("QA incorrect registration");
  await form.getByRole("button", { name: "Preview Player Correction" }).click();
  await expect(page.getByText("QA Incorrect → QA Replacement", { exact: true })).toBeVisible();
  await expect(page.getByText("1 affected matches in review plan")).toBeVisible();
  const apply = page.locator('form[data-live-command="substitution_apply"]');
  await expect(apply).toBeVisible();
  await apply.getByLabel("Reason").fill("QA direct local correction");
  page.once("dialog", (d) => d.accept());
  await apply.getByRole("button", { name: "Apply Player Correction" }).click();
  await expect(page.getByText("Decision: QA direct local correction")).toBeVisible();
  await expect(page.locator('form[data-live-command="repair_cancel"]')).toHaveCount(0);
});

test("director reopens closed event and previews a winner correction on an older recorded round", async ({
  page,
}) => {
  const event = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    organization_id: "12345678-1234-1234-1234-123456789abc",
    name: "QA Historical Event",
    status: "completed",
    revision: 4,
    time_zone: "America/New_York",
  };
  const tournament = {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    event_id: event.id,
    name: "QA Historical Singles",
    format: "singles",
    status: "completed",
    seeding_method: "manual",
    revision: 3,
    frozen: false,
  };
  await page.addInitScript(
    ({ event, tournament }) => {
      if (sessionStorage.getItem("competition-event")) return;
      sessionStorage.setItem("competition-event", JSON.stringify(event));
      sessionStorage.setItem("competition-tournaments", JSON.stringify([tournament]));
      sessionStorage.setItem(
        "competition-bracket:" + tournament.id,
        JSON.stringify({ generated: true })
      );
      const rounds = Array.from({ length: 30 }, (_, i) => ({
        round_number: i + 1,
        a_thrower_id: "player",
        b_thrower_id: "partner",
        a_in: 0,
        a_on: 0,
        b_in: 0,
        b_on: 0,
        a_points: 0,
        b_points: 0,
      }));
      sessionStorage.setItem("qa-history-rounds", JSON.stringify(rounds));
      sessionStorage.setItem(
        "qa-repair-workspace",
        JSON.stringify({
          event_name: event.name,
          tournament_name: tournament.name,
          tournament_status: "completed",
          frozen: false,
          cases: [],
          matches: [
            {
              id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
              match_number: 1,
              side: "W",
              tournament_id: tournament.id,
              a: "QA Player",
              b: "QA Partner",
              status: "final",
              version: 3,
              next_round: 31,
              score_a: 12,
              score_b: 0,
              a_members: [{ id: "player", name: "QA Player" }],
              b_members: [{ id: "partner", name: "QA Partner" }],
              rounds: rounds.slice(-12),
            },
          ],
        })
      );
    },
    { event, tournament }
  );
  await mockCompetitionAuth(page);
  await page.goto("/");
  await page.locator('[data-action="entrylogin"]').click();
  await page.locator("[name=email]").fill("qa@example.invalid");
  await page.locator("[name=password]").fill("not-real-password");
  await page.locator("#uclAuthSubmit").click();
  await expect(page.locator("#view h1")).toHaveText("Director Dashboard");
  await page.getByRole("link", { name: "Manage Events", exact: false }).click();
  await page.getByRole("link", { name: "Manage Event", exact: true }).click();
  const reopen = page.locator('form[data-live-command="event_reopen"]');
  await reopen.getByLabel("Reason").fill("QA audited history correction");
  page.once("dialog", (d) => d.accept());
  await reopen.getByRole("button", { name: "Reopen for Corrections" }).click();
  await expect(page.locator('form[data-live-command="event_close"]')).toBeVisible();
  await page.getByRole("link", { name: "Manage Tournament", exact: true }).click();
  await page.getByRole("link", { name: "Repair Review" }).click();
  await page.locator("summary").filter({ hasText: "Match 1 · QA Player" }).click();
  await page.getByRole("link", { name: "Full Match History" }).click();
  await expect(page.getByRole("heading", { name: "Match History" })).toBeVisible();
  await expect(page.getByText("1–25 of 30 rounds (newest first)")).toBeVisible();
  await page.getByRole("button", { name: "Older Rounds" }).click();
  await expect(page.getByText("26–30 of 30 rounds (newest first)")).toBeVisible();
  await page.getByText("Correct Round (1)", { exact: true }).click();
  const correction = page.locator('form[data-live-correction][data-round="1"]');
  await correction.locator("[name=b_in]").selectOption("4");
  await correction.getByLabel("Correction Reason").fill("QA longstanding wrong score");
  page.once("dialog", (d) => d.accept());
  await correction.getByRole("button", { name: "Preview Winner Repair" }).click();
  await expect(page.getByRole("heading", { name: "Repair Review" })).toBeVisible();
  await expect(page.getByText("Round 1 · Proposed score:", { exact: false })).toBeVisible();
});

test("director dispatches an eligible recommendation and moves a scored match without changing its identity", async ({
  page,
}) => {
  const event = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    organization_id: "12345678-1234-1234-1234-123456789abc",
    name: "QA Queue Event",
    status: "live",
    time_zone: "America/New_York",
  };
  const tournament = {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    event_id: event.id,
    name: "QA Singles",
    format: "singles",
    status: "live",
    revision: 3,
  };
  const match = {
    id: "active-match",
    tournament_id: tournament.id,
    tournament_name: tournament.name,
    match_number: 1,
    a: "QA Alice",
    b: "QA Bob",
    a_members: [{ id: "alice", name: "QA Alice" }],
    b_members: [{ id: "bob", name: "QA Bob" }],
    status: "live",
    score_a: 12,
    score_b: 0,
    version: 2,
    next_round: 2,
    rounds: [
      {
        round_number: 1,
        a_thrower_id: "alice",
        b_thrower_id: "bob",
        a_in: 4,
        a_on: 0,
        b_in: 0,
        b_on: 0,
      },
    ],
  };
  const recommended = {
    ...match,
    id: "recommended",
    match_number: 2,
    a: "QA Cara",
    b: "QA Drew",
    a_members: [{ id: "cara", name: "QA Cara" }],
    b_members: [{ id: "drew", name: "QA Drew" }],
    status: "ready",
    score_a: 0,
    version: 1,
    next_round: 1,
    rounds: [],
  };
  const held = {
    ...recommended,
    id: "held-match",
    match_number: 3,
    tournament_name: "QA Doubles",
    a: "QA Alice / QA Eve",
    hold_code: "player_busy",
    busy_boards: ["QA Board 1"],
  };
  const floor = {
    event_name: event.name,
    event_status: event.status,
    queue_policy: "ucl-event-fair-wave-v1",
    ready: [recommended],
    ready_count: 1,
    held: [held],
    held_count: 1,
    recent: [],
    tournament_queue: [
      {
        id: tournament.id,
        name: tournament.name,
        active_count: 1,
        ready_count: 1,
        held_count: 0,
        pending_count: 0,
        completed_count: 0,
      },
    ],
    tournament_queue_count: 1,
    boards: [
      { id: "board1", label: "QA Board 1", enabled: true, paired: true, match },
      { id: "board2", label: "QA Board 2", enabled: true, paired: true },
      { id: "board3", label: "QA Board 3", enabled: true, paired: true },
      { id: "board4", label: "QA Board 4", enabled: false },
    ],
  };
  await page.addInitScript(
    ({ event, tournament, floor }) => {
      if (!sessionStorage.getItem("competition-event")) {
        sessionStorage.setItem("competition-event", JSON.stringify(event));
        sessionStorage.setItem("competition-tournaments", JSON.stringify([tournament]));
        sessionStorage.setItem("qa-board-queue", JSON.stringify(floor));
      }
    },
    { event, tournament, floor }
  );
  await mockCompetitionAuth(page);
  await page.goto("/");
  await page.locator('[data-action="entrylogin"]').click();
  await page.locator("[name=email]").fill("qa@example.invalid");
  await page.locator("[name=password]").fill("not-real-password");
  await page.locator("#uclAuthSubmit").click();
  await expect(page.locator("#view h1")).toHaveText("Director Dashboard");
  await page.getByRole("link", { name: "Manage Events", exact: false }).click();
  await page.getByRole("link", { name: "Manage Event", exact: true }).click();
  await page.getByRole("link", { name: "Board Control", exact: true }).click();
  await expect(page.getByText("Next Recommended Match", { exact: true })).toBeVisible();
  await page.locator("[data-queue-held] summary").click();
  await expect(
    page.getByText("Player in another match · QA Board 1", { exact: true })
  ).toBeVisible();
  const board = (label) =>
    page
      .locator(".live-board-card")
      .filter({ has: page.getByRole("heading", { name: label, exact: true }) });
  const second = board("QA Board 2");
  await expect(second.locator("[name=assignment] option")).toHaveCount(1);
  await expect(second.locator("[name=assignment]")).toHaveValue("recommended|1");
  await second.getByRole("button", { name: "Assign Recommended Match" }).click();
  await expect(second.getByRole("heading", { name: "Round 1", exact: true })).toBeVisible();
  const first = board("QA Board 1"),
    third = board("QA Board 3");
  await first.getByText("Move Match to Another Board", { exact: true }).click();
  await expect(first.locator("[name=destination_board] option")).toHaveCount(2);
  await first.getByLabel("Destination Board").selectOption("board3");
  await first
    .locator('[data-live-command="move_board"] [name=reason]')
    .fill("Tablet needs charging");
  page.once("dialog", (d) => d.accept());
  await first.getByRole("button", { name: "Move Match", exact: true }).click();
  await expect(third.getByRole("heading", { name: "Round 2", exact: true })).toBeVisible();
  await expect(third.locator("[data-live-score]")).toHaveAttribute("data-match", "active-match");
  await expect(third.locator("[data-live-score]")).toHaveAttribute("data-version", "3");
  await expect(first.getByRole("heading", { name: "Round 2", exact: true })).toHaveCount(0);
  if ((await page.locator("[data-queue-held]").getAttribute("open")) === null)
    await page.locator("[data-queue-held] summary").click();
  await expect(
    page.getByText("Player in another match · QA Board 3", { exact: true })
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => JSON.parse(sessionStorage.getItem("qa-board-queue")).boards[2].match.score_a
    )
  ).toBe(12);
});
