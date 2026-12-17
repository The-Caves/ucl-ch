// Deterministic, browser-local QA personas. No hosted Supabase writes, no real user accounts.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import {
  createConfiguredTournament,
  addSignup,
  addFixedTeam,
  launchTournament,
  advanceSwapToBracket,
  realIds,
  rounderStandings,
} from "../src/tournament-formats.js";
import { recordResult } from "../src/engine.js";
import { scorecard } from "../src/scorecard.js";

function random(seed) {
  let x = seed >>> 0;
  return () => (x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296;
}
const formats = ["singles", "fixed-doubles", "blind-draw", "swap-singles", "swap-doubles"];
function playStage(state, tournamentId, rng, metrics) {
  let count = 0;
  for (; count < 2000; count++) {
    const match = state.matches.find(
      (m) => m.eventId === tournamentId && m.status === "Scheduled" && m.a != null && m.b != null
    );
    if (!match) break;
    const a = realIds(match.a),
      b = realIds(match.b);
    assert.ok(a.length && b.length, "Match must have actual players");
    assert.equal(new Set([...a, ...b]).size, a.length + b.length, "No player on both sides");
    const winnerA = match.side === "F" && match.round === 1 ? true : rng() < 0.5;
    const rows = Array.from({ length: 7 }, (_, i) => ({
      matchId: match.id,
      a: match.a,
      b: match.b,
      aIn: winnerA ? 2 : 1,
      aOn: 0,
      bIn: winnerA ? 1 : 2,
      bOn: 0,
      ...(Array.isArray(match.a) || Array.isArray(match.b)
        ? {
            throwerA: a[i % a.length],
            throwerB: b[i % b.length],
          }
        : {}),
    }));
    const card = scorecard(rows, match.a, match.b);
    assert.equal(card.finished, true);
    assert.equal(card.scoreA + card.scoreB, 21, "One side must finish on 21");
    assert.throws(
      () => scorecard([{ ...rows[0], aIn: 4, aOn: 1 }], match.a, match.b),
      /0–4 bags|at most four/
    );
    state.scorecards.push(...rows);
    state.matches = recordResult(state.matches, match.id, card.scoreA, card.scoreB);
    assert.throws(
      () => recordResult(state.matches, match.id, card.scoreA, card.scoreB),
      /already final|Result already final/i
    );
    const final = state.matches.find((m) => m.id === match.id);
    assert.equal(final?.status, "Final");
    assert.equal(final.scoreA, card.scoreA);
    assert.equal(final.scoreB, card.scoreB);
    metrics.rounds += rows.length;
    metrics.matches++;
  }
  if (count === 2000) throw Error("Tournament did not finish in 2,000 matches");
  const playable = state.matches.filter(
    (m) => m.eventId === tournamentId && m.status === "Scheduled" && m.a != null && m.b != null
  );
  assert.equal(playable.length, 0, "Unplayed ready games remain");
}
export function runCampaign({ eventCount = 60, seed = 74117 } = {}) {
  assert.ok(Number.isInteger(eventCount) && eventCount > 0 && eventCount <= 200);
  const rng = random(seed),
    metrics = {
      seed,
      events: 0,
      tournaments: 0,
      matches: 0,
      rounds: 0,
      players: 0,
      formats: {},
      findings: [],
    };
  for (let i = 0; i < eventCount; i++) {
    const id = "qa-event-" + i;
    const state = {
      director: true,
      eventGroups: [
        { id, name: "QA Regional " + i, venue: "Fictional Civic Center", city: "Raleigh, NC" },
      ],
      events: [],
      matches: [],
      scorecards: [],
      boardStations: [],
      seedMetrics: {},
    };
    const roster = Array.from({ length: 16 }, (_, j) => ({
      id: j + 1,
      name: "QA Player " + (j + 1),
    }));
    for (const format of formats) {
      const count = format === "blind-draw" ? 12 : format === "singles" && i % 3 === 0 ? 16 : 8;
      const t = createConfiguredTournament(state, {
        parentId: id,
        name: "QA " + format + " " + i,
        format,
        rounders: 2,
        elimination: i % 3 === 0 ? "single" : "double",
        seeding: format.startsWith("swap-") ? "rounder-ppr" : "random",
        seed: seed + i * 97 + metrics.tournaments,
      });
      for (let player = 1; player <= count; player++) addSignup(state, t.id, player, roster);
      if (format === "fixed-doubles")
        for (let player = 1; player <= count; player += 2)
          addFixedTeam(state, t.id, player, player + 1);
      const launched = launchTournament(state, t.id);
      assert.ok(launched.matchCount > 0, format + " generated a bracket");
      try {
        playStage(state, t.id, rng, metrics);
        if (format.startsWith("swap-")) {
          const standings = rounderStandings(state, t.id);
          assert.equal(standings.length, count, "All swap players ranked");
          assert.ok(
            standings.every((p) => p.ppr != null),
            "Every player has a PPR"
          );
          advanceSwapToBracket(state, t.id);
          playStage(state, t.id, rng, metrics);
        }
        assert.equal(t.stage, "bracket", "Playoffs must be generated");
        const finals = state.matches.filter((m) => m.eventId === t.id && m.status === "Final");
        assert.ok(finals.length > 0, "No finalized matches");
        const ids = state.matches.filter((m) => m.eventId === t.id).map((m) => m.id);
        assert.equal(new Set(ids).size, ids.length, "Duplicate match identifiers");
        metrics.tournaments++;
        metrics.formats[format] = (metrics.formats[format] || 0) + 1;
      } catch (e) {
        throw Error("QA event " + i + " / " + format + " failed: " + e.message, { cause: e });
      }
    }
    metrics.events++;
    metrics.players += roster.length;
  }
  return metrics;
}
if (process.argv[1] && import.meta.url === new URL("file://" + process.argv[1]).href) {
  const events = Number(process.env.UCL_QA_EVENTS || 60);
  const result = runCampaign({ eventCount: events });
  mkdirSync("qa-reports", { recursive: true });
  writeFileSync(
    "qa-reports/simulation.json",
    JSON.stringify(
      { ...result, scope: "local_prototype_only", realAuthAccounts: 0, remoteWrites: 0 },
      null,
      2
    ) + "\n"
  );
  console.log("UCL QA tournament simulation:", JSON.stringify(result));
}
