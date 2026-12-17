// Cancellation scoring: each completed round adds only the positive bag-point difference.
export function roundPoints(holes, on) {
  holes = Number(holes);
  on = Number(on);
  if (!Number.isInteger(holes) || !Number.isInteger(on) || holes < 0 || on < 0 || holes + on > 4)
    throw Error("Enter 0–4 bags in/on, totaling at most four");
  return holes * 3 + on;
}
function sameCompetitor(a, b) {
  return Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((id, i) => Number(id) === Number(b[i]))
    : !Array.isArray(a) && !Array.isArray(b) && Number(a) === Number(b);
}
export function scorecard(rows, playerA, playerB, options = {}) {
  const maxRounds = Number(options.maxRounds || 0);
  if (maxRounds && (!Number.isInteger(maxRounds) || maxRounds < 1 || maxRounds > 30))
    throw Error("Invalid round cap");
  let a = 0,
    b = 0;
  const history = [];
  let aTotal = 0,
    bTotal = 0,
    aIn = 0,
    bIn = 0,
    aOn = 0,
    bOn = 0,
    aFour = 0,
    bFour = 0;
  for (const row of rows) {
    if (!sameCompetitor(row.a, playerA) || !sameCompetitor(row.b, playerB))
      throw Error("Scorecard players do not match");
    const pa = roundPoints(row.aIn, row.aOn),
      pb = roundPoints(row.bIn, row.bOn);
    a = Math.min(21, a + Math.max(0, pa - pb));
    b = Math.min(21, b + Math.max(0, pb - pa));
    aTotal += pa;
    bTotal += pb;
    aIn += row.aIn;
    bIn += row.bIn;
    aOn += row.aOn;
    bOn += row.bOn;
    if (row.aIn === 4) aFour++;
    if (row.bIn === 4) bFour++;
    history.push({ ...row, pointsA: pa, pointsB: pb, delta: pa - pb, scoreA: a, scoreB: b });
    if (a >= 21 || b >= 21 || (maxRounds && history.length >= maxRounds && a !== b)) break;
  }
  const n = history.length;
  const summary = (total, ins, ons, four, net) => ({
    ppr: n ? Number((total / n).toFixed(2)) : null,
    dpr: n ? Number((net / n).toFixed(2)) : null,
    fourBagPct: n ? Number(((four / n) * 100).toFixed(1)) : null,
    offPct: n ? Number((((4 * n - ins - ons) / (4 * n)) * 100).toFixed(1)) : null,
    in: ins,
    on: ons,
    off: 4 * n - ins - ons,
  });
  return {
    scoreA: a,
    scoreB: b,
    history,
    rounds: n,
    finished: a >= 21 || b >= 21 || Boolean(maxRounds && n >= maxRounds && a !== b),
    needsTiebreak: Boolean(maxRounds && n >= maxRounds && a === b),
    overtime: Boolean(maxRounds && n > maxRounds),
    statsA: summary(aTotal, aIn, aOn, aFour, aTotal - bTotal),
    statsB: summary(bTotal, bIn, bOn, bFour, bTotal - aTotal),
  };
}
export function addScorecardRound(existing, { matchId, a, b, aIn, aOn, bIn, bOn }) {
  roundPoints(aIn, aOn);
  roundPoints(bIn, bOn);
  const previous = existing.filter((r) => r.matchId === matchId);
  if (previous.length && scorecard(previous, a, b).finished)
    throw Error("Match has already reached 21");
  return [
    ...existing,
    {
      matchId,
      a,
      b,
      aIn: Number(aIn),
      aOn: Number(aOn),
      bIn: Number(bIn),
      bOn: Number(bOn),
      timestamp: new Date().toISOString(),
    },
  ];
}
