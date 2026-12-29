// Live win chance: one calculation shared by the live screen and the timeout
// screen (its numbers and its graph), so they can never disagree.
import { computePQ, computeSetWinProbUncertain, computeMatchWinProb } from './engine';
import { FORMAT, SIDE } from '../constants';

// The deciding set is short (to 15) unless the match was set up to play it to 25.
export const matchShape = (format, setNumber, lastSetScore) => {
  const bestOf3 = format === FORMAT.BEST_OF_3;
  const shortLast = (lastSetScore ?? 15) === 15;
  return { setsToWin: bestOf3 ? 2 : 3, shortLast, shortNow: shortLast && setNumber === (bestOf3 ? 3 : 5) };
};

export function computeLiveWinProb({
  rallies, historicalPQ, ourScore, oppScore, serveSide, ourSetsWon, oppSetsWon, setNumber, format, lastSetScore,
}) {
  const { setsToWin, shortLast, shortNow } = matchShape(format, setNumber, lastSetScore);

  // Recency-weighted p/q for the current set (recent rallies count more), and how
  // sure that estimate is (see computeSetWinProbUncertain).
  const cur = computePQ(rallies, historicalPQ?.p, historicalPQ?.q, 0.93);
  // Sets still to come use every rally from today's match, weighted equally.
  const all = computePQ([...(historicalPQ?.currentMatchRallies ?? []), ...rallies], historicalPQ?.p, historicalPQ?.q);

  const future = (short) => computeSetWinProbUncertain(all.pAlpha, all.pBeta, all.qAlpha, all.qBeta, 0, 0, SIDE.THEM, short);
  const pFutureSet = future(false);
  const pDecider = shortLast ? future(true) : pFutureSet;

  const at = (us, them, side) => {
    const setWinProb = computeSetWinProbUncertain(cur.pAlpha, cur.pBeta, cur.qAlpha, cur.qBeta, us, them, side, shortNow);
    return { setWinProb, matchWinProb: computeMatchWinProb(setWinProb, pFutureSet, ourSetsWon, oppSetsWon, setsToWin, pDecider) };
  };
  return { ...at(ourScore, oppScore, serveSide), p: cur.p, q: cur.q, at };
}

// Match win chance before each rally of the current set, ending with right now.
export function computeWinProbHistory(live, rallies, now) {
  if (!rallies.length) return [];
  let us = 0, them = 0;
  const pcts = [];
  for (const r of [...rallies].sort((a, b) => a.rally_number - b.rally_number)) {
    pcts.push(live.at(us, them, r.serve_side).matchWinProb);
    if (r.point_winner === SIDE.US) us++;
    else if (r.point_winner === SIDE.THEM) them++;
  }
  pcts.push(now);
  return pcts.map((v, i) => ({ x: i, pct: Math.round(v * 100) }));
}
