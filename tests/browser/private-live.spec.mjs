import { test, expect } from "@playwright/test";
test("paired tablet and independent spectator context observe server-confirmed round updates", async ({
  browser,
}) => {
  const tablet = await browser.newContext(),
    spectator = await browser.newContext();
  try {
    const a = await tablet.newPage(),
      b = await spectator.newPage();
    const pair = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      session = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      share = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    let used = false,
      rounds = 0,
      heartbeat = false;
    const match = () => ({
      id: "match",
      tournament_name: "Live QA",
      match_number: 1,
      version: rounds + 1,
      next_round: rounds + 1,
      status: rounds === 2 ? "final" : "live",
      a: "QA Alice",
      b: "QA Bob",
      score_a: 12 * rounds,
      score_b: 0,
      a_members: [{ id: "alice", name: "QA Alice" }],
      b_members: [{ id: "bob", name: "QA Bob" }],
      rounds: [],
    });
    const routeMock = async (p) => {
      await p.route("**/src/ucl-auth-client.js", (r) =>
        r.fulfill({
          contentType: "application/javascript",
          body: `export async function getUclAuth(){return {client:{rpc:async(name,args)=>fetch("/qa-live-rpc",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,args})}).then(r=>r.json())}}}`,
        })
      );
      await p.route("**/qa-live-rpc", (r) => {
        const { name, args } = r.request().postDataJSON();
        let data, error;
        if (name === "competition_tablet_pair" && args.p_code === pair && !used) {
          used = true;
          data = { session_key: session };
        } else if (name === "competition_tablet_read" && args.p_token === session) {
          data = { board_label: "QA Board", match: rounds === 2 ? null : match() };
        } else if (name === "competition_tablet_heartbeat" && args.p_token === session) {
          heartbeat = true;
          data = true;
        } else if (
          name === "competition_tablet_round" &&
          args.p_token === session &&
          args.p_version === rounds + 1 &&
          args.p_round === rounds + 1 &&
          args.p_a_in === 4
        ) {
          rounds++;
          data = { changed: true, match: match() };
        } else if (name === "competition_spectator_read" && args.p_code === share) {
          data = {
            event_name: "QA Event",
            tournaments: [{ id: "tournament", name: "Live QA" }],
            selected: "tournament",
            matches: [
              { ...match(), stage: "elimination", board: rounds === 2 ? null : "QA Board" },
            ],
          };
        } else error = { code: "42501", message: "Invalid access" };
        return r.fulfill({ json: { data, error } });
      });
    };
    await routeMock(a);
    await routeMock(b);
    await a.goto("http://127.0.0.1:8765/live.html?mode=tablet");
    await a.getByLabel("Access Code").fill(pair);
    await a.getByRole("button", { name: "Pair Tablet" }).click();
    await expect(a.getByRole("heading", { name: "QA Board" })).toBeVisible();
    await b.goto("http://127.0.0.1:8765/live.html?mode=spectator");
    await b.getByLabel("Access Code").fill(share);
    await b.getByRole("button", { name: "Watch Tournament" }).click();
    await expect(b.getByRole("heading", { name: "QA Event" })).toBeVisible();
    await expect(b.getByRole("button", { name: "Save Round" })).toHaveCount(0);
    await a.locator("[name=a_in]").selectOption("4");
    await a.getByRole("button", { name: "Save Round" }).click();
    await expect(a.getByRole("heading", { name: "Round 2" })).toBeVisible();
    await expect(b.locator(".live-scoreline strong").first()).toHaveText("12", { timeout: 10000 });
    expect(heartbeat).toBe(true);
    await a.locator("[name=a_in]").selectOption("4");
    await a.getByRole("button", { name: "Save Round" }).click();
    await expect(a.getByRole("heading", { name: "Waiting for a Match" })).toBeVisible();
    await expect(b.locator(".live-scoreline strong").first()).toHaveText("24", { timeout: 10000 });
    expect(rounds).toBe(2);
    await a.reload();
    await expect(a.getByRole("heading", { name: "Waiting for a Match" })).toBeVisible();
  } finally {
    await tablet.close();
    await spectator.close();
  }
});

test("private realtime hints refresh authorized snapshots and recover a lost tablet receipt after reload", async ({
  browser,
}) => {
  const tablet = await browser.newContext(),
    spectator = await browser.newContext();
  const pair = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    session = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    share = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  let rounds = 0,
    version = 1,
    frozen = false,
    firstRequest = null,
    attempts = 0;
  const match = () => ({
    id: "match",
    tournament_id: "tournament",
    tournament_name: "Recovery QA",
    match_number: 1,
    version,
    next_round: rounds + 1,
    status: "live",
    frozen,
    a: "QA Alice",
    b: "QA Bob",
    score_a: 12 * rounds,
    score_b: 0,
    a_members: [{ id: "alice", name: "QA Alice" }],
    b_members: [{ id: "bob", name: "QA Bob" }],
    rounds: [],
  });
  const mock = async (page) => {
    await page.route("**/src/ucl-auth-client.js", (r) =>
      r.fulfill({
        contentType: "application/javascript",
        body: `export async function getUclAuth(){return {client:{
        rpc:async(name,args)=>fetch("/qa-recovery-rpc",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,args})}).then(r=>r.json()),
        channel(topic,opts){if(!opts.config.private)throw Error("Not private");let listener;return {on(type,filter,cb){listener=()=>cb({});window.addEventListener("qa-realtime-signal",listener);return this},subscribe(cb){queueMicrotask(()=>cb("SUBSCRIBED"));window.qaRealtimeStatus=cb},leave(){window.removeEventListener("qa-realtime-signal",listener)}}},
        removeChannel(channel){channel.leave()}
      }}}`,
      })
    );
    await page.route("**/qa-recovery-rpc", (r) => {
      const { name, args } = r.request().postDataJSON();
      let data, error;
      if (name === "competition_tablet_pair" && args.p_code === pair)
        data = { session_key: session };
      else if (name === "competition_tablet_read" && args.p_token === session)
        data = { board_label: "Recovery Board", match: match() };
      else if (name === "competition_tablet_heartbeat" && args.p_token === session) data = true;
      else if (name === "competition_live_topic" && [session, share].includes(args.p_token))
        data = "ucl-cap:" + (args.p_token === session ? "a" : "b").repeat(64);
      else if (name === "competition_tablet_round" && args.p_token === session) {
        attempts++;
        if (!firstRequest) {
          firstRequest = args;
          rounds++;
          version++;
          error = { code: "PGRST504", message: "Lost response after commit" };
        } else if (JSON.stringify(args) === JSON.stringify(firstRequest))
          data = { changed: false, match: match() };
        else error = { code: "40001", message: "Unexpected request" };
      } else if (name === "competition_spectator_read" && args.p_code === share)
        data = {
          event_name: "Recovery Event",
          tournaments: [{ id: "tournament", name: "Recovery QA" }],
          selected: "tournament",
          matches: [{ ...match(), stage: "elimination", board: "Recovery Board" }],
        };
      else error = { code: "42501", message: "Invalid access" };
      return r.fulfill({ json: { data, error } });
    });
  };
  try {
    const a = await tablet.newPage(),
      b = await spectator.newPage();
    await mock(a);
    await mock(b);
    await a.goto("http://127.0.0.1:8765/live.html?mode=tablet");
    await a.getByLabel("Access Code").fill(pair);
    await a.getByRole("button", { name: "Pair Tablet" }).click();
    await expect(a.locator("#liveConnection")).toContainText("Live updates");
    await b.goto("http://127.0.0.1:8765/live.html?mode=spectator");
    await b.getByLabel("Access Code").fill(share);
    await b.getByRole("button", { name: "Watch Tournament" }).click();
    await expect(b.locator("#liveConnection")).toContainText("Live updates");
    await a.locator("[name=a_in]").selectOption("4");
    await a.getByRole("button", { name: "Save Round" }).click();
    await expect(a.getByRole("region", { name: "Pending round confirmation" })).toContainText(
      "Round 1 awaiting confirmation"
    );
    // No four-second poll is required: this independent context reacts to a push hint.
    await b.evaluate(() => window.dispatchEvent(new Event("qa-realtime-signal")));
    await expect(b.locator(".live-scoreline strong").first()).toHaveText("12", { timeout: 2500 });
    await a.reload();
    await expect(a.getByRole("button", { name: "Retry Round Confirmation" })).toBeEnabled();
    await expect(a.getByRole("button", { name: "Save Round" })).toBeDisabled();
    await a.getByRole("button", { name: "Retry Round Confirmation" }).click();
    await expect(a.getByRole("heading", { name: "Round 2" })).toBeVisible();
    await expect(a.getByRole("button", { name: "Save Round" })).toBeEnabled();
    expect(rounds).toBe(1);
    expect(attempts).toBe(2);
    // Another director pauses while the tablet operator is editing.
    await a.locator("[name=a_in]").selectOption("4");
    frozen = true;
    version++;
    await a.evaluate(() => window.dispatchEvent(new Event("qa-realtime-signal")));
    await expect(a.locator("#liveNotice")).toContainText("Match changed while entering scores");
    await expect(a.locator("[name=a_in]")).toHaveValue("4");
    await expect(a.getByRole("button", { name: "Save Round" })).toBeDisabled();
    a.once("dialog", (d) => d.accept());
    await a.getByRole("button", { name: "Refresh" }).click();
    await expect(a.getByText("Scoring paused by the director.")).toBeVisible();
    expect(attempts).toBe(2);
    await b.evaluate(() => window.qaRealtimeStatus("CHANNEL_ERROR"));
    await expect(b.locator("#liveConnection")).toContainText("Polling");
  } finally {
    await tablet.close();
    await spectator.close();
  }
});
