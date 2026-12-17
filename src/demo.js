import { makeDoubleElimination, recordResult } from "./engine.js";
import { addScorecardRound, scorecard } from "./scorecard.js";
export const DEMO_VERSION = 2;
function rand(seed) {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(1664525, x) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}
function throws(rng, skill) {
  let holes = 0,
    on = 0;
  for (let b = 0; b < 4; b++) {
    const v = rng();
    if (v < skill) holes++;
    else if (v < skill + 0.37) on++;
  }
  return { holes, on };
}
export function seedDemoSeason() {
  const names = [
      "Queen City Invitational",
      "Carolina Classic",
      "Capital City Bags Open",
      "Fall Championship",
    ],
    events = [],
    matches = [],
    scorecards = [];
  for (let e = 0; e < 4; e++) {
    const id = "demo-" + (e + 1),
      ids = [1, 2, 3, 4, 5, 6, 7, 8],
      rng = rand(4301 + e * 997);
    events.push({
      id,
      name: names[e],
      venue: [
        "The Toss House",
        "Triangle Bag Co.",
        "Civic Recreation Center",
        "Carolina Cornhole Hall",
      ][e],
      city: ["Charlotte, NC", "Raleigh, NC", "Greensboro, NC", "Charlotte, NC"][e],
      status: "Completed",
      format: "Double elimination",
      ids,
      fictional: true,
    });
    let bracket = makeDoubleElimination(ids, id);
    for (let step = 0; step < 32; step++) {
      const m = bracket.find((x) => x.status === "Scheduled" && x.a && x.b);
      if (!m) break;
      const rows = [];
      let result;
      for (let n = 0; n < 80; n++) {
        const a = throws(rng, 0.25 + (m.a === 1 ? 0.12 : 0) + ((m.a + e) % 3) * 0.025),
          b = throws(rng, 0.25 + (m.b === 1 ? 0.12 : 0) + ((m.b + e) % 3) * 0.025);
        const entry = {
          matchId: m.id,
          a: m.a,
          b: m.b,
          aIn: a.holes,
          aOn: a.on,
          bIn: b.holes,
          bOn: b.on,
        };
        rows.push(entry);
        result = scorecard(rows, m.a, m.b);
        if (result.finished) break;
      }
      if (!result?.finished) throw Error("Demo match did not finish");
      scorecards.push(...rows.map((row) => addScorecardRound([], row)[0]));
      bracket = recordResult(bracket, m.id, result.scoreA, result.scoreB);
      const updated = bracket.find((x) => x.id === m.id);
      updated.court = 1 + (step % 8);
    }
    matches.push(...bracket);
  }
  return { events, matches, scorecards };
}
