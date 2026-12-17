// End-to-end browser QA of the existing browser-local demonstration.
// Real cross-device scoring / Supabase Auth cannot pass until the backend exists.
import { test, expect } from "@playwright/test";
const nav = (id) => '#nav button[data-action="page:' + id + '"]';

async function capture(page, testInfo, label) {
  const body = await page.screenshot({ fullPage: true });
  await testInfo.attach(label, { body, contentType: "image/png" });
}
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#view")).not.toBeEmpty();
  await expect(page.locator("#view h1").first()).toBeVisible();
  await page.locator('[data-action="entrydemo"]').click();
  await expect(page.locator("#view h1").first()).toContainText("Welcome Back");
});
test("player QA agent explores primary navigation and back-to-dashboard", async ({
  page,
}, info) => {
  for (const [tab, title] of [
    ["events", "Tournaments"],
    ["players", "Players"],
    ["stats", "Statistics"],
    ["home", "Welcome Back"],
  ]) {
    await page.locator(nav(tab)).click();
    await expect(page.locator("#view h1").first()).toContainText(title);
    await expect(page.locator("#view")).not.toBeEmpty();
  }
  await capture(page, info, "player-dashboard");
});
test("director QA agent can enter tools, enable demo access and open board tablet", async ({
  page,
}, info) => {
  await page.locator("button.account").click();
  await expect(page.locator("#view")).toContainText("Director Tools");
  await page.locator('[data-action="page:director"]').first().click();
  await expect(page.locator("#view h1").first()).toContainText("Tournament Director");
  await page.locator('[data-action="director"]').click();
  await expect(page.locator('[data-action="page:boardcenter"]')).toBeVisible();
  await page.locator('[data-action="page:boardcenter"]').click();
  await expect(page.locator("#view h1").first()).toContainText("Board Command Center");
  await capture(page, info, "director-board-command");
  await page.locator('[data-action^="boardtablet:"]').first().click();
  await expect(page.locator(".board-tablet-header")).toBeVisible();
  await capture(page, info, "board-tablet");
});
test("spectator-style QA agent can browse tournament and player directory", async ({
  page,
}, info) => {
  // This is only a simulated spectator; the prototype auto-signs into a local demo player.
  await page.locator(nav("events")).click();
  await expect(page.locator("#view h1").first()).toContainText("Tournaments");
  await expect(page.locator("#view")).toContainText("Tournament");
  await capture(page, info, "event-directory");
  await page.locator(nav("players")).click();
  await expect(page.locator("#view h1").first()).toBeVisible();
  await capture(page, info, "player-discovery");
});
test("UX QA agent records navigation, labeling, overflow and tap-target heuristic findings", async ({
  page,
}, info) => {
  const screens = [];
  for (const tab of ["home", "events", "players", "stats"]) {
    await page.locator(nav(tab)).click();
    const findings = await page.evaluate(() => {
      const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
      const controls = [
        ...document.querySelectorAll("#view button, #view a, #view input, #view select"),
      ].filter(visible);
      const unnamedButtons = controls.filter(
        (el) =>
          el.tagName === "BUTTON" &&
          !((el.innerText || "").trim() || el.getAttribute("aria-label") || el.title)
      ).length;
      const smallTargets = controls.filter((el) => {
        const b = el.getBoundingClientRect();
        return b.width > 0 && b.height > 0 && (b.width < 32 || b.height < 32);
      }).length;
      const duplicates = [...document.querySelectorAll("[id]")]
        .map((el) => el.id)
        .filter((id, i, all) => all.indexOf(id) !== i);
      return {
        pageHeading: document.querySelector("#view h1")?.innerText || "",
        unnamedButtons,
        smallTargets,
        duplicateIds: [...new Set(duplicates)],
        viewportWidth: document.documentElement.clientWidth,
        fullContentWidth: document.documentElement.scrollWidth,
        horizontalPageOverflow:
          document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
        visibleControls: controls.length,
      };
    });
    screens.push({ tab, ...findings });
  }
  await info.attach("heuristic-audit.json", {
    body: Buffer.from(JSON.stringify({ prototypeOnly: true, screens }, null, 2)),
    contentType: "application/json",
  });
  await capture(page, info, "ux-statistics-page");
  // Suggestions are audit data, not automatically labeled defects unless reproduced.
  expect(screens.every((s) => !!s.pageHeading)).toBe(true);
  expect(screens.every((s) => s.duplicateIds.length === 0)).toBe(true);
});

test("my statistics uses the same dashboard as a public competitor profile", async ({
  page,
}, info) => {
  await page.locator(nav("stats")).click();
  await expect(page.locator(".analytics-dashboard")).toBeVisible();
  const scope = page
      .locator(".dashboard-panel")
      .filter({ has: page.getByRole("heading", { name: "Monthly Performance", exact: true }) })
      .locator("header span"),
    overall = await scope.textContent();
  await page.locator("#statsMonthlyFormat").selectOption("doubles");
  await expect(scope).not.toHaveText(overall);
  await expect(page.locator("#view")).toContainText("Doubles Partners");
  await page.locator("#statsMonthlyFormat").selectOption("all");
  await expect(scope).toHaveText(overall);
  await page.locator(nav("players")).click();
  await page.locator("#hubPlayerSearch").fill("Jordan");
  await page.locator('[data-action="playerdetail:1"]').click();
  await page.locator('[data-action="playerhistory:stats"]').click();
  await expect(scope).toHaveText(overall);
});
