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
