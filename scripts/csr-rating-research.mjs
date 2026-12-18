// Research only: never imported by the public app/official eligibility pipeline.
import { pathToFileURL } from "node:url";
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const expected = (a, b) => 1 / (1 + 10 ** clamp((b - a) / 400, -6, 6));
const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const conf = (r) => Math.min(1, r / 3);
const observed = (a, b, r) => clamp(0.5 + (a - b) / (4 * r), 0, 1);
export const MODELS = [
  { id: "team_only" },
  { id: "direct_v1" },
  { id: "pot_direct", absoluteWeight: 0 },
  { id: "pot_hybrid_30", absoluteWeight: 0.3 },
  { id: "pot_hybrid_60", absoluteWeight: 0.6 },
  { id: "pot_hybrid_90", absoluteWeight: 0.9 },
  { id: "pot_hybrid_60_placement", absoluteWeight: 0.6, seedAnchor: true },
];
// Scores are total raw bag points for the two real opposing throwers at each end.
// Each side must have 2 actual players, each with >=1 attributed head-to-head round.
export function ratingDelta(model, a, b, pointsA, pointsB, rounds, aWon) {
  if (
    ![a, b, pointsA, pointsB, rounds].every((x) => Array.isArray(x) && x.length === 2) ||
    ![...a, ...b, ...pointsA, ...pointsB].every(Number.isFinite) ||
    !rounds.every((r) => Number.isInteger(r) && r >= 1) ||
    !rounds.every((r, i) => [pointsA[i], pointsB[i]].every((x) => x >= 0 && x <= 12 * r))
  )
    throw Error("Verified two-player sides and matched rounds required");
  const win = aWon ? 1 : 0;
  const teamResidual = win - expected(avg(a), avg(b));
  if (model.id === "team_only") {
    const base = 32 * teamResidual;
    return [
      [base, base],
      [-base, -base],
    ];
  }
  const direct = rounds.map((r, i) => observed(pointsA[i], pointsB[i], r) - expected(a[i], b[i]));
  if (model.id === "direct_v1") {
    const base = 32 * 0.25 * conf(Math.min(...rounds)) * teamResidual;
    const d = direct.map((x, i) => base + 32 * 0.75 * conf(rounds[i]) * x);
    return [d, d.map((x) => -x)];
  }
  // Candidate v2 design, deliberately experimental. Team result creates a closed point pool.
  const w = model.absoluteWeight;
  if (!Number.isFinite(w) || w < 0 || w > 1) throw Error("Invalid absolute-PPR weight");
  const base = 16 * conf(Math.min(...rounds)) * teamResidual;
  const makeSide = (ratings, pts, sign, residual, baseSide) => {
    const evidence = ratings.map((r, i) => {
      // Fixed hypothetical anchor for synthetic tests ONLY. Needs calibration on real results.
      const expectedPpr = clamp(7 + (r - 1500) / 100, 0, 12);
      const absolute = clamp((pts[i] / rounds[i] - expectedPpr) / 2, -1, 1);
      return conf(rounds[i]) * ((1 - w) * 2 * sign * residual[i] + w * absolute);
    });
    const unbounded = (16 * (evidence[0] - evidence[1])) / 2;
    // Winner floor zero; losing teammate may gain up to 6, but nobody moves more than 24.
    const limit = Math.max(
      0,
      Math.min(24 - Math.abs(baseSide), baseSide >= 0 ? baseSide : Math.abs(baseSide) + 6)
    );
    const transfer = clamp(unbounded, -limit, limit);
    return [baseSide + transfer, baseSide - transfer];
  };
  return [makeSide(a, pointsA, 1, direct, base), makeSide(b, pointsB, -1, direct, -base)];
}
const rngOf = (seed) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
const shuffle = (a, rand) => {
  const x = [...a];
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
};
function corr(x, y) {
  const mx = avg(x),
    my = avg(y);
  const a = x.map((v) => v - mx),
    b = y.map((v) => v - my);
  return (
    a.reduce((s, v, i) => s + v * b[i], 0) /
    Math.sqrt(a.reduce((s, v) => s + v * v, 0) * b.reduce((s, v) => s + v * v, 0))
  );
}
export function simulation({ scenario, seed = 90321, weeks = 100 }) {
  const rand = rngOf(seed),
    n = 64;
  const skills = Array.from({ length: n }, (_, i) => 4.2 + (5.6 * i) / (n - 1));
  const fixed = Array.from({ length: n / 2 }, (_, i) => [i, n - 1 - i]);
  const states = MODELS.map((m) => ({
    model: m,
    r: Array(n).fill(1500),
    winningNegative: 0,
    lossPositive: 0,
    netError: 0,
    maxMove: 0,
    squaredProbabilityError: 0,
  }));
  const raw = (id) => {
    let result = 0;
    const inside = (skills[id] - 3.4) / 8;
    for (let i = 0; i < 4; i++) {
      const p = rand();
      result += p < inside ? 3 : p < 0.85 ? 1 : 0;
    }
    return result;
  };
  // A synthetic pre-rating calibration sample, independent from match outcomes and skill labels.
  // This is an initial placement (not rating points created mid-match).
  const placementRand = rngOf(seed ^ 0x92b41);
  const placement = skills.map((skill) => {
    let points = 0;
    for (let bag = 0; bag < 120; bag++) {
      const u = placementRand();
      points += u < (skill - 3.4) / 8 ? 3 : u < 0.85 ? 1 : 0;
    }
    return 1500 + 100 * (points / 30 - 7);
  });
  for (const state of states) if (state.model.seedAnchor) state.r = [...placement];
  let matches = 0;
  for (let w = 0; w < weeks; w++) {
    // Disconnected divisions: players never encounter another skill division.
    const divisionTeams = Array.from({ length: 4 }, (_, d) => {
      const ids = shuffle(
        Array.from({ length: 16 }, (_, k) => d * 16 + k),
        rand
      );
      return Array.from({ length: 8 }, (_, i) => ids.slice(i * 2, i * 2 + 2));
    });
    let games = [];
    if (scenario === "divisions") {
      for (const teams of divisionTeams) {
        const s = shuffle(teams, rand);
        for (let i = 0; i < s.length; i += 2) games.push([s[i], s[i + 1]]);
      }
    } else {
      let teams =
        scenario === "random_partners"
          ? Array.from({ length: 32 }, (_, i) => i)
          : fixed.map((t) =>
              scenario === "mixed_ends" && rand() < 0.5 ? [...t].reverse() : [...t]
            );
      if (scenario === "random_partners") {
        const ids = shuffle(
          Array.from({ length: n }, (_, i) => i),
          rand
        );
        teams = teams.map((i) => ids.slice(2 * i, 2 * i + 2));
      }
      teams = shuffle(teams, rand);
      for (let i = 0; i < teams.length; i += 2) games.push([teams[i], teams[i + 1]]);
    }
    for (const [a, b] of games) {
      const pa = [0, 0],
        pb = [0, 0],
        rounds = [0, 0];
      let sa = 0,
        sb = 0,
        i = 0;
      while (Math.max(sa, sb) < 21 && i < 100) {
        const k = i++ % 2,
          x = raw(a[k]),
          y = raw(b[k]);
        pa[k] += x;
        pb[k] += y;
        rounds[k]++;
        sa += Math.max(0, x - y);
        sb += Math.max(0, y - x);
      }
      if (!rounds.every((r) => r > 0) || sa === sb) continue;
      const win = sa > sb;
      matches++;
      for (const state of states) {
        const ar = a.map((id) => state.r[id]),
          br = b.map((id) => state.r[id]);
        state.squaredProbabilityError += (expected(avg(ar), avg(br)) - (win ? 1 : 0)) ** 2;
        const [da, db] = ratingDelta(state.model, ar, br, pa, pb, rounds, win);
        state.netError = Math.max(
          state.netError,
          Math.abs([...da, ...db].reduce((s, x) => s + x, 0))
        );
        state.winningNegative += (win ? da : db).filter((x) => x < -1e-9).length;
        state.lossPositive += (win ? db : da).filter((x) => x > 1e-9).length;
        state.maxMove = Math.max(state.maxMove, ...[...da, ...db].map(Math.abs));
        a.forEach((id, j) => (state.r[id] += da[j]));
        b.forEach((id, j) => (state.r[id] += db[j]));
      }
    }
  }
  return states.map((s) => ({
    scenario,
    model: s.model.id,
    matches,
    players: n,
    skillCorrelation: +corr(skills, s.r).toFixed(3),
    strongerFixedPartnersHigher: fixed.filter(([a, b]) => s.r[b] > s.r[a] + 1e-9).length,
    winningNegative: s.winningNegative,
    losingPositive: s.lossPositive,
    maxAbsoluteMove: +s.maxMove.toFixed(2),
    maxNetPointsError: s.netError,
    matchBrier: +(s.squaredProbabilityError / matches).toFixed(4),
  }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const seeds = [90321, 45129, 80211];
  const scenarios = ["segregated_ends", "mixed_ends", "divisions", "random_partners"];
  const all = seeds.flatMap((seed) =>
    scenarios.flatMap((scenario) => simulation({ scenario, seed }))
  );
  const summary = scenarios.flatMap((scenario) =>
    MODELS.map((m) => {
      const rows = all.filter((x) => x.scenario === scenario && x.model === m.id);
      return {
        scenario,
        model: m.id,
        matches: rows.reduce((s, x) => s + x.matches, 0),
        meanSkillCorrelation: +avg(rows.map((x) => x.skillCorrelation)).toFixed(3),
        meanStrongerPartnersHigher: +avg(rows.map((x) => x.strongerFixedPartnersHigher)).toFixed(1),
        winningNegative: rows.reduce((s, x) => s + x.winningNegative, 0),
        losingPositive: rows.reduce((s, x) => s + x.losingPositive, 0),
        maxMove: Math.max(...rows.map((x) => x.maxAbsoluteMove)),
        maxNetPointsError: Math.max(...rows.map((x) => x.maxNetPointsError)),
        meanBrier: +avg(rows.map((x) => x.matchBrier)).toFixed(4),
      };
    })
  );
  console.log(JSON.stringify({ syntheticOnly: true, seeds, summary }, null, 2));
}
