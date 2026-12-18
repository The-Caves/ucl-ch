import { test, expect } from "@playwright/test";
test("player stats pickers close after a single selection, chart series toggle and profile previews don't scroll", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator('[data-action="entrypreview"]').click();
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
  await page.locator('[data-action="entrypreview"]').click();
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
  await page.locator('[data-action="entrypreview"]').click();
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

test("player identity leads the header and combined bag and round-result graphs toggle independently", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator('[data-action="entrypreview"]').click();
  await page.locator("#hubPlayerSearch").fill("Jordan");
  await page.locator('[data-action="playerdetail:1"]').click();
  await page.locator('[data-action="playerhistory:stats"]').click();
  const identity = page.locator(".history-person-label > strong");
  await expect(identity).toHaveText("Jordan Matthews");
  const sizes = await page
    .locator(".history-person-label")
    .evaluate((el) => [
      parseFloat(getComputedStyle(el.querySelector("strong")).fontSize),
      parseFloat(getComputedStyle(el.querySelector("h1")).fontSize),
    ]);
  expect(sizes[0]).toBeGreaterThan(sizes[1]);
  const headings = await page.locator(".dashboard-panel > header h2").allTextContents();
  expect(headings.at(-1)).toBe("Compare Performance");
  await page.locator('[data-action="statszoom:all"]').click();
  const bag = page.locator(".bag-accuracy-chart"),
    results = page.locator(".round-results-chart");
  const four = bag.locator('[data-chart-toggle="fourBagPct"]');
  await expect(bag.locator("[data-chart-toggle]")).toHaveCount(4);
  await four.click();
  await expect(bag.locator('polyline[data-chart-series="fourBagPct"]').first()).toBeHidden();
  await expect(bag.locator('polyline[data-chart-series="bagInPct"]').first()).toBeVisible();
  await four.click();
  await expect(bag.locator('polyline[data-chart-series="fourBagPct"]').first()).toBeVisible();
  for (const [chart, key] of [
    [bag, "fourBagPct"],
    [results, "roundWinPct"],
  ]) {
    const p = chart.locator(".chart-point").first();
    await p.focus();
    await page.keyboard.press("Enter");
    await expect(chart.locator('[data-chart-value="' + key + '"] strong')).toHaveText(
      await p.getAttribute("data-value-" + key.toLowerCase())
    );
    expect(await chart.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  const point = results.locator(".chart-point").first();
  await expect(results.locator('[data-chart-value="roundWinPct"] small')).toHaveText(
    await point.getAttribute("data-count-roundwinpct")
  );
  await results.locator('[data-chart-toggle="roundLossPct"]').click();
  await expect(results.locator('polyline[data-chart-series="roundLossPct"]').first()).toBeHidden();
  await expect(results.locator('polyline[data-chart-series="roundWinPct"]').first()).toBeVisible();
});

test("spectator match scorecard has compact expandable rounds with real bag totals", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("ucl-theme", "dark"));
  await page.goto("/_site/");
  await page.locator('[data-action="entrypreview"]').click();
  await page.locator("#hubPlayerSearch").fill("Jordan");
  await page.locator('[data-action="playerdetail:1"]').click();
  const centered = await page
    .locator(".hub-profile-events .competition-section-heading h2")
    .evaluateAll((headings) =>
      headings.every((h) => {
        const a = h.getBoundingClientRect(),
          b = h.parentElement.getBoundingClientRect();
        return Math.abs(a.left + a.width / 2 - b.left - b.width / 2) < 2;
      })
    );
  expect(centered).toBe(true);
  await page.locator('[data-action="playerhistory:matches"]').first().click();
  await page
    .locator(".match-history-card")
    .filter({ hasText: "Singles" })
    .first()
    .getByRole("button", { name: "View Match", exact: true })
    .click();
  await expect(page.locator(".match-scorecard h2")).toHaveText("Match Score");
  const nav = page.locator(".matchnav .action");
  await expect(nav).toHaveCount(2);
  const layout = await nav.evaluateAll((buttons) =>
    buttons.map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, width: r.width };
    })
  );
  expect(Math.abs(layout[0].width - layout[1].width)).toBeLessThan(2);
  expect(Math.abs(layout[0].top - layout[1].top)).toBeLessThan(2);
  const score = page.locator(".match-scoreline");
  expect(await score.evaluate((el) => getComputedStyle(el).display)).toBe("grid");
  const sides = await score.locator(".match-score-side").evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, left: r.left, width: r.width };
    })
  );
  expect(Math.abs(sides[0].top - sides[1].top)).toBeLessThan(2);
  expect(sides[1].left).toBeGreaterThan(sides[0].left + sides[0].width);
  await expect(page.locator(".match-score-meta dt")).toHaveText(["Board", "Rounds"]);
  await expect(page.locator(".round-column-head > span")).toHaveText([
    "Round",
    "No.",
    "Match Score",
  ]);
  const rounds = page.locator(".match-round-section details");
  expect(await rounds.count()).toBeGreaterThan(1);
  await expect(page.locator(".match-round-section details[open]")).toHaveCount(0);
  const first = rounds.first();
  await first.locator("summary").click();
  await expect(first).toHaveAttribute("open", "");
  await expect(first.locator(".round-bag-breakdown")).toHaveCount(2);
  await expect(first.locator(".round-award")).toHaveCount(0);
  await expect(first.locator("summary > span").nth(1)).toHaveClass("round-number");
  for (const breakdown of await first.locator(".round-bag-breakdown").all()) {
    const values = (await breakdown.locator("dd").allTextContents()).map(Number);
    expect(values.reduce((a, b) => a + b, 0)).toBe(4);
  }
  const scores = await first.locator(".round-raw-points b").allTextContents();
  const raw = await first.locator(".round-throw-points strong").allTextContents();
  expect(scores).toEqual(raw);
  const section = page.locator(".match-round-section");
  expect(
    await section.evaluate(
      (el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1
    )
  ).toBe(true);
  await first.locator("summary").click();
  await expect(first).not.toHaveAttribute("open", "");
  const table = page.locator(".match-stat-section table");
  await expect(table).toBeVisible();
  await expect(table.locator("thead th").nth(1)).toHaveText("Stat");
  await expect(table.locator("tbody tr th")).toHaveText([
    "Rounds",
    "PPR",
    "OPPR",
    "DPR",
    "Total Points",
    "Bags In",
    "Bags On",
    "Bags Off",
    "4 Baggers",
    "Bags In %",
    "Bags On %",
    "Bags Off %",
    "4 Bagger %",
  ]);
  const next = page.locator(".match-next-section");
  await expect(next.locator("h2")).toHaveText("Next Match");
  await expect(next.locator(".match-next-row")).toHaveCount(2);
  const colors = await next
    .locator(".match-next-status")
    .evaluateAll((nodes) => nodes.map((el) => getComputedStyle(el).borderColor));
  expect(colors[0]).not.toBe(colors[1]);
  await expect(next.locator(".match-next-winner strong")).not.toContainText("advances");
  await expect(next).not.toContainText("Losers Bracket");
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const fits = await page
      .locator(".match-scorecard,.match-round-section,.match-stat-section,.match-next-section")
      .evaluateAll((nodes) => nodes.every((el) => el.scrollWidth <= el.clientWidth + 1));
    expect(fits).toBe(true);
    expect(
      await score.evaluate((el) => {
        const [a, b] = el.querySelectorAll(".match-score-side");
        return Math.abs(a.getBoundingClientRect().top - b.getBoundingClientRect().top) < 2;
      })
    ).toBe(true);
  }
});

test("published live scorecard remains centered with two-digit scores and updates across demo tabs", async ({
  page,
  context,
}) => {
  await page.addInitScript(() => localStorage.setItem("ucl-theme", "dark"));
  await page.goto("/_site/");
  const paths = await page
    .locator('link[rel="stylesheet"],script[type="module"]')
    .evaluateAll((nodes) =>
      nodes.map((node) => (node.src || node.href).match(/\/releases\/([a-f0-9]{20})\/src\//)?.[1])
    );
  expect(paths).toHaveLength(7);
  expect(paths.every(Boolean)).toBe(true);
  expect(new Set(paths).size).toBe(1);
  await page.locator('[data-action="entrypreview"]').click();
  await page.locator('[data-action="spectatortab:events"]').click();
  await page.locator("#spectatorEventSearch").fill("Raleigh");
  await page.locator('[data-action="spectatorfilter:live"]').click();
  await page.locator('.public-event-card [data-action^="eventgroupscores:"]').first().click();
  const liveId = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem("ch-v4")).matches.find(
        (m) => m.eventId === "ucl-singles-live" && m.status === "In Progress"
      ).id
  );
  await page
    .locator('[data-action="match:' + liveId + '"]')
    .first()
    .click();
  await expect(page.locator(".match-status")).toHaveText("Live");
  const worker = await context.newPage();
  await worker.goto("/_site/");
  await expect(worker.locator('[data-action="entryspectate"]')).toBeVisible();
  await worker.evaluate((id) => {
    const state = JSON.parse(localStorage.getItem("ch-v4"));
    const m = state.matches.find((match) => match.id === id);
    const base = { matchId: id, a: m.a, b: m.b, aOn: 0, bOn: 0 };
    state.scorecards = state.scorecards
      .filter((r) => r.matchId !== id)
      .concat([
        { ...base, aIn: 4, bIn: 0 },
        { ...base, aIn: 0, bIn: 4 },
        ...Array.from({ length: 8 }, () => ({ ...base, aIn: 4, bIn: 4 })),
      ]);
    localStorage.setItem("ch-v4", JSON.stringify(state));
  }, liveId);
  await expect(page.locator(".match-round-section .match-section-heading > span")).toHaveText(
    "10 Rounds"
  );
  await expect(page.locator(".match-score-value")).toHaveText(["12", "12"]);
  await expect(page.locator(".match-score-meta dd").last()).toHaveText("10");
  const row = page.locator('[data-round-number="10"]');
  await row.locator("summary").click();
  await expect(row).toHaveAttribute("open", "");
  await expect(row.locator(".round-throw-points")).toHaveText(["12", "12"]);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const layout = await page.evaluate(() => {
      const center = (el) => {
        const r = el.getBoundingClientRect();
        return r.left + r.width / 2;
      };
      const same = (a, b) => Math.abs(a - b) < 2;
      const fits = (el) => el.scrollWidth <= el.clientWidth + 1;
      const sides = [...document.querySelectorAll(".match-score-side")];
      const rects = sides.map((el) => el.getBoundingClientRect());
      const meta = [...document.querySelectorAll(".match-score-meta > div")];
      const labels = [...document.querySelectorAll(".round-column-head > span")];
      const cols = [...document.querySelectorAll('[data-round-number="10"] > summary > span')];
      const round = cols[1].querySelector("strong");
      const chevron = cols[1].querySelector(".round-chevron");
      return {
        equalPanels: same(rects[0].width, rects[1].width) && same(rects[0].top, rects[1].top),
        centeredNames: sides.every(
          (el) =>
            same(center(el), center(el.querySelector(".match-score-names"))) &&
            same(center(el), center(el.querySelector(".match-score-value"))) &&
            getComputedStyle(el.querySelector(".match-competitor-name")).fontWeight >= 700
        ),
        alignedScores: same(
          sides[0].querySelector(".match-score-value").getBoundingClientRect().top,
          sides[1].querySelector(".match-score-value").getBoundingClientRect().top
        ),
        metadata:
          same(meta[0].getBoundingClientRect().width, meta[1].getBoundingClientRect().width) &&
          meta.every((el) => same(center(el), center(el.querySelector("dd")))),
        roundColumns:
          labels.every((el, i) => same(center(el), center(cols[i]))) &&
          same(center(round), center(rowSummary())) &&
          same(center(chevron), center(round)),
        chevron: chevron.getBoundingClientRect().width > 0,
        fits: [
          ...document.querySelectorAll(
            ".match-scorecard,.match-round-section,.match-score-pair,.match-round-throw"
          ),
        ].every(fits),
      };
      function rowSummary() {
        return document.querySelector('[data-round-number="10"] > summary');
      }
    });
    expect(layout).toEqual({
      equalPanels: true,
      centeredNames: true,
      alignedScores: true,
      metadata: true,
      roundColumns: true,
      chevron: true,
      fits: true,
    });
  }
  await worker.evaluate((id) => {
    const state = JSON.parse(localStorage.getItem("ch-v4"));
    const m = state.matches.find((match) => match.id === id);
    state.scorecards.push({ matchId: id, a: m.a, b: m.b, aIn: 1, aOn: 0, bIn: 0, bOn: 0 });
    localStorage.setItem("ch-v4", JSON.stringify(state));
  }, liveId);
  await expect(page.locator(".match-round-section .match-section-heading > span")).toHaveText(
    "11 Rounds"
  );
  await expect(page.locator(".match-score-meta dd").last()).toHaveText("11");
  await expect(page.locator(".match-score-value")).toHaveText(["15", "12"]);
  await expect(row).toHaveAttribute("open", "");
  await worker.close();
});

test("published recent match cards fill desktop width and remain stacked on phones", async ({
  page,
}) => {
  await page.goto("/_site/");
  await page.locator('[data-action="entrypreview"]').click();
  await page.locator("#hubPlayerSearch").fill("Jordan");
  await page.locator('[data-action="playerdetail:1"]').click();
  const cards = page.locator(".recent-match-card");
  await expect(cards).toHaveCount(3);
  // The navigation breakpoint must not detach/recreate the profile cards.
  // A detached node may return all-zero geometry while the new DOM looks correct.
  await cards.evaluateAll((nodes) => {
    window.qaOriginalRecentCards = nodes;
  });
  for (const width of [320, 390, 768, 900, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    );
    expect(
      await cards.evaluateAll((nodes) =>
        nodes.every((node, i) => node === window.qaOriginalRecentCards[i] && node.isConnected)
      )
    ).toBe(true);
    const layouts = await cards.evaluateAll((nodes) =>
      nodes.map((card) => {
        const rect = (el) => el.getBoundingClientRect();
        const [header, board, footer] = [...card.children].map(rect);
        const [teamA, teamB] = [...card.querySelectorAll(".recent-match-team")].map(rect);
        const style = getComputedStyle(card);
        const c = rect(card);
        const left = c.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
        const right = c.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
        const near = (a, b) => Math.abs(a - b) < 2;
        const desktop = window.innerWidth >= 900;
        const fits = [card, ...card.querySelectorAll("header,footer,.recent-match-team")].every(
          (el) => el.scrollWidth <= el.clientWidth + 1
        );
        const scoreSeparate = [...card.querySelectorAll(".recent-match-team")].every(
          (team) => rect(team.firstElementChild).right <= rect(team.lastElementChild).left
        );
        return {
          fits,
          scoreSeparate,
          fills: desktop
            ? near(header.left, left) &&
              near(footer.right, right) &&
              header.right < board.left &&
              board.right < footer.left &&
              board.width >= (right - left) * 0.45
            : [header, board, footer].every((r) => near(r.left, left) && near(r.right, right)),
          teams: desktop
            ? near(teamA.top, teamB.top) &&
              near(teamA.width, teamB.width) &&
              near(teamA.right, teamB.left)
            : near(teamA.left, teamB.left) &&
              near(teamA.width, teamB.width) &&
              teamA.bottom <= teamB.top,
          order: desktop
            ? header.left < board.left && board.left < footer.left
            : header.bottom < board.top && board.bottom < footer.top,
        };
      })
    );
    for (const layout of layouts)
      expect(layout, `Recent match card at ${width}px`).toEqual({
        fits: true,
        scoreSeparate: true,
        fills: true,
        teams: true,
        order: true,
      });
  }
});

test("championship and elimination results are plain text in singles and doubles", async ({
  page,
}) => {
  await page.goto("/_site/");
  await page.locator('[data-action="entrypreview"]').click();
  await page.locator("#hubPlayerSearch").fill("Jordan");
  await page.locator('[data-action="playerdetail:1"]').click();
  await page.locator('[data-action="playerhistory:matches"]').first().click();
  for (const [tournament, id] of [
    ["Autumn Championship", "ucl-history-10-F1-0"],
    ["Queen City Pairs Classic", "ucl-history-9-F2-0"],
  ]) {
    await page.locator("#playerHistorySearch").fill(tournament);
    await page.locator('[data-action="match:' + id + '"]').click();
    const result = page.locator(".match-next-section");
    await expect(result.locator(".match-next-result")).toHaveText(["Champion", "Eliminated"]);
    await expect(result.getByRole("button")).toHaveCount(0);
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await expect
        .poll(async () =>
          result.locator(".match-next-result").evaluateAll((nodes) =>
            nodes.every((el) => {
              const s = getComputedStyle(el);
              return (
                el.tagName === "SPAN" &&
                s.borderTopWidth === "0px" &&
                s.backgroundColor === "rgba(0, 0, 0, 0)" &&
                s.cursor !== "pointer" &&
                el.tabIndex === -1 &&
                el.getBoundingClientRect().right <=
                  el.parentElement.getBoundingClientRect().right + 0.5
              );
            })
          )
        )
        .toBe(true);
    }
    await page.getByRole("button", { name: "Back to Match History", exact: true }).click();
  }
});
