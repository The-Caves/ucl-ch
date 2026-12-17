import { test, expect } from "@playwright/test";
test("player stats pickers close after a single selection, chart series toggle and profile previews don't scroll", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator('[data-action="entryspectate"]').click();
  await page.locator("#hubPlayerSearch").fill("Jordan");
  await page.locator('[data-action="playerdetail:1"]').click();
  const completed = page.locator(".hub-profile-section-grid>.hub-profile-events").last();
  await expect(completed.locator(".hub-event-row")).toHaveCount(3);
  expect(
    await completed.evaluate(
      (el) => el.scrollHeight <= el.clientHeight + 1 && getComputedStyle(el).overflowY === "visible"
    )
  ).toBe(true);
  await expect(completed.locator('[data-action="playerhistory:events"]')).toBeVisible();
  const matches = page.locator(".recent-match-card");
  await expect(matches).toHaveCount(3);
  await expect(matches.first().locator(".recent-match-team")).toHaveCount(2);
  await expect(matches.first().locator(".recent-match-score")).toHaveCount(2);
  await expect(matches.first().locator(".hub-outline-button")).toHaveText("Match");
  await page.locator('[data-action="playerhistory:stats"]').click();
  await expect(page.locator("#view h1")).toHaveText("Advanced Stats");
  for (const [id, value] of [
    ["statsBagsFormat", "doubles"],
    ["statsBagsYear", "2026"],
    ["statsGroupBy", "tier"],
    ["statsMonthlyFormat", "singles"],
    ["statsProgressionFormat", "singles"],
  ]) {
    const select = page.locator("#" + id);
    await select.focus();
    await select.selectOption(value);
    await expect(select).toHaveValue(value);
    await expect(select).not.toBeFocused();
  }
  await page.locator('[data-action="statszoom:all"]').click();
  const bag = page.locator(".bag-accuracy-chart");
  await expect(bag).toBeVisible();
  const on = bag.locator('[data-bag-series="bagOnPct"]');
  const series = bag.locator('polyline[data-chart-series="bagOnPct"]');
  await expect(on).toHaveAttribute("aria-pressed", "true");
  await on.click();
  await expect(on).toHaveAttribute("aria-pressed", "false");
  await expect(series).toBeHidden();
  await expect(bag.locator('polyline[data-chart-series="bagInPct"]')).toBeVisible();
  await expect(bag.locator('[data-bag-readout="bagOnPct"]')).toHaveAttribute("data-series-off", "");
  const point = bag.locator(".chart-point").first();
  await point.focus();
  await page.keyboard.press("Enter");
  await expect(bag.locator(".bag-chart-date")).toHaveText(
    await point.getAttribute("data-chart-date")
  );
  await expect(bag.locator('[data-bag-readout="bagInPct"] strong')).toHaveText(
    await point.getAttribute("data-value-baginpct")
  );
  await page.locator("#statsProgressionFormat").selectOption("all");
  await expect(on).toHaveAttribute("aria-pressed", "false");
  await on.click();
  await expect(on).toHaveAttribute("aria-pressed", "true");
  await expect(series).toBeVisible();
});

test("comparison charts toggle independent series and matchup cards fit the mobile layout", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator('[data-action="entryspectate"]').click();
  await page.locator("#hubPlayerSearch").fill("Jordan");
  await page.locator('[data-action="playerdetail:1"]').click();
  await page.locator('[data-action="playerhistory:stats"]').click();
  await page.locator('[data-action="statszoom:all"]').click();
  const ppr = page.locator(".ppr-progression-chart");
  const oppr = ppr.locator('[data-chart-toggle="opponentPpr"]');
  const dpr = ppr.locator('[data-chart-value="dpr"]');
  await expect(ppr.locator('[data-chart-value="dpr"]')).toContainText("DPR");
  await expect(ppr.locator("polygon")).toHaveCount(0);
  await oppr.click();
  await expect(oppr).toHaveAttribute("aria-pressed", "false");
  await expect(dpr).toBeVisible();
  await expect(dpr).toHaveAttribute("data-series-off", "");
  await expect(ppr.locator('polyline[data-chart-series="opponentPpr"]').first()).toBeHidden();
  await expect(ppr.locator('polyline[data-chart-series="ppr"]').first()).toBeVisible();
  await oppr.click();
  await expect(ppr.locator("polygon")).toHaveCount(0);
  await expect(dpr).not.toHaveAttribute("data-series-off", "");
  const csr = page.locator(".csr-progression-chart");
  const doubles = csr.locator('[data-chart-toggle="doublesCsr"]');
  await expect(doubles).toHaveAttribute("aria-pressed", "true");
  await doubles.click();
  await expect(csr.locator('[data-chart-series="doublesCsr"]').first()).toBeHidden();
  await expect(csr.locator('[data-chart-series="singlesCsr"]').first()).toBeVisible();
  await doubles.click();
  await expect(csr.locator('[data-chart-series="doublesCsr"]').first()).toBeVisible();
  await expect(page.locator('[data-chart-value="fourBagPct"]')).toBeVisible();
  const opponent = page.locator(".opponent-card").first(),
    partner = page.locator(".partner-card").first();
  for (const card of [opponent, partner]) {
    await expect(card.locator(".matchup-ratings")).toContainText("CSR");
    await expect(card.locator(".matchup-actions button")).toHaveCount(2);
    const sizes = await card
      .locator(".matchup-actions button")
      .evaluateAll((buttons) => buttons.map((el) => el.getBoundingClientRect().width));
    expect(Math.abs(sizes[0] - sizes[1])).toBeLessThan(2);
    expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  await expect(partner).toContainText("Partner PPR");
  await expect(partner).toContainText("Team OPPR");
  await expect(partner).toContainText("Team DPR");
});

test("round frequency labels remain readable for large histories and exact counts are selectable", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator('[data-action="entryspectate"]').click();
  await page.locator("#hubPlayerSearch").fill("Jordan");
  await page.locator('[data-action="playerdetail:1"]').click();
  await page.locator('[data-action="playerhistory:stats"]').click();
  const chart = page.locator(".round-distribution-chart");
  await expect(chart.locator("[data-round-score]")).toHaveCount(12);
  await expect(chart.locator('[data-round-score="11"]')).toHaveCount(0);
  const bar = chart.locator('[data-round-score="7"]');
  await bar.click();
  await expect(bar).toHaveAttribute("aria-pressed", "true");
  await expect(chart.locator("output")).toHaveText(await bar.getAttribute("data-round-frequency"));
  await page.setViewportSize({ width: 375, height: 740 });
  await chart.evaluate(async (el) => {
    const { renderRoundScoreDistribution } = await import("/src/public-player-analytics.js");
    el.outerHTML = renderRoundScoreDistribution([
      123, 999, 1234, 5678, 9999, 10000, 20500, 99999, 123456, 999999, 23, 0, 12345,
    ]);
  });
  await expect(chart.locator('[data-round-score="7"]')).toHaveAttribute(
    "aria-label",
    "7 Points · 99,999 Rounds"
  );
  expect(await chart.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  const labelsFit = await chart
    .locator("button strong")
    .evaluateAll((els) => els.every((el) => el.scrollWidth <= el.clientWidth + 1));
  expect(labelsFit).toBe(true);
});

test("landing fills the phone viewport without clipping entry controls", async ({ page }) => {
  for (const height of [667, 740, 844]) {
    await page.setViewportSize({ width: 390, height });
    await page.goto("/");
    await expect(page.locator(".entry-lead")).toHaveText(
      "Discover Tournaments and Follow Competitors."
    );
    const layout = await page.evaluate(() => ({
      height: document.documentElement.scrollHeight,
      viewport: window.innerHeight,
      intro: document.querySelector(".entry-intro").getBoundingClientRect().top,
      footer: document.querySelector(".entry-footer").getBoundingClientRect().bottom,
    }));
    expect(layout.height).toBeLessThanOrEqual(layout.viewport + 2);
    expect(layout.intro).toBeLessThan(85);
    expect(layout.footer).toBeGreaterThan(layout.viewport - 45);
    for (const action of [
      "entrylogin",
      "entryregister",
      "entryspectate",
      "entrydirector",
      "entrydemo",
    ]) {
      const control = page.locator('[data-action="' + action + '"]');
      await expect(control).toBeInViewport();
    }
  }
});
