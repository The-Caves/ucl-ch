// Single spatial map for both elimination paths. Match nodes are positioned by round;
// SVG lines connect actual winner/loser destinations, not visual guesses.
export function bracketLayout(matches) {
  const cardW = 210,
    cardH = 94,
    gapX = 72,
    unitY = 116,
    top = 72;
  const winners = matches.filter((m) => m.side === "W"),
    losers = matches.filter((m) => m.side === "L"),
    finals = matches.filter((m) => m.side === "F");
  const maxW = Math.max(1, ...winners.map((m) => m.round)),
    maxL = Math.max(1, ...losers.map((m) => m.round));
  const positions = new Map();
  const firstCount = Math.max(1, ...winners.filter((m) => m.round === 1).map((m) => m.slot + 1));
  for (const m of winners) {
    const stride = 2 ** (m.round - 1),
      center = (m.slot * stride + (stride - 1) / 2) * unitY;
    positions.set(m.id, { x: (m.round - 1) * (cardW + gapX) + 24, y: top + center });
  }
  const losersTop = top + firstCount * unitY + 145;
  for (const m of losers) {
    const perRound = losers.filter((x) => x.round === m.round).length;
    const space = Math.max(1, firstCount / perRound);
    positions.set(m.id, {
      x: (m.round - 1) * (cardW + gapX) + 24,
      y: losersTop + (m.slot + 0.5) * space * unitY - 50,
    });
  }
  const finalX = Math.max(maxW, maxL) * (cardW + gapX) + 45;
  for (const m of finals)
    positions.set(m.id, {
      x: finalX + (m.round - 1) * (cardW + gapX),
      y: top + (firstCount * unitY) / 2 - 40 + (m.round - 1) * 130,
    });
  const width = finalX + finals.length * (cardW + gapX) + 60,
    height = losersTop + firstCount * unitY + 100;
  const lines = [];
  for (const m of matches) {
    const dest = positions.get(m.id);
    if (!dest) continue;
    // Terminate at the destination's actual A/B slots, not a common center.
    // In a two-entry championship or reset, both slots may reference the
    // very same source match. Give that pair separate exit ports and elbows.
    // These are routing lanes, not claims about which source entrant won.
    const sharedSource = m.sourceA && m.sourceA.id === m.sourceB?.id;
    for (const [slot, src] of [
      ["a", m.sourceA],
      ["b", m.sourceB],
    ]) {
      const origin = positions.get(src?.id);
      if (!origin) continue;
      const port = slot === "a" ? 36 : 60;
      const x1 = origin.x + cardW,
        y1 = origin.y + (sharedSource ? port : cardH / 2),
        x2 = dest.x,
        y2 = dest.y + port;
      // Stagger the elbows in the direction of travel so the paired
      // polylines stay separate even over a long vertical span.
      const lane = sharedSource
        ? (slot === "a" ? 1 : -1) * (y2 >= y1 ? 1 : -1) * Math.min(12, (x2 - x1) / 4)
        : 0;
      const mid = x1 + (x2 - x1) / 2 + lane;
      lines.push({
        from: src.id,
        to: m.id,
        outcome: src.outcome,
        targetSlot: slot,
        points:
          x2 > x1
            ? `${x1},${y1} ${mid},${y1} ${mid},${y2} ${x2},${y2}`
            : `${x1},${y1} ${x1 + 22},${y1} ${x1 + 22},${y2 - 20} ${x2 - 20},${y2 - 20} ${x2 - 20},${y2} ${x2},${y2}`,
      });
    }
  }
  return { width, height, cardW, cardH, positions, lines, losersTop, finalX };
}
