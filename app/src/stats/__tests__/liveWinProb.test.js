import { describe, it, expect } from 'vitest';
import { computeLiveWinProb, computeWinProbHistory } from '../liveWinProb';
import { FORMAT } from '../../constants';

const base = { rallies: [], historicalPQ: { p: 0.55, q: 0.45 }, ourScore: 0, oppScore: 0, serveSide: 'us', ourSetsWon: 0, oppSetsWon: 0, setNumber: 1, format: FORMAT.BEST_OF_3, lastSetScore: 15 };
const rally = (n, w, side) => ({ set_id: 1, rally_number: n, point_winner: w, serve_side: side });

describe('live win chance', () => {
  it('uses the last-set score chosen for the match', () => {
    const third = { ...base, setNumber: 3, ourSetsWon: 1, oppSetsWon: 1, ourScore: 13, oppScore: 10 };
    const to15 = computeLiveWinProb(third), to25 = computeLiveWinProb({ ...third, lastSetScore: 25 });
    expect(to15.setWinProb).toBeGreaterThan(to25.setWinProb + 0.1);
    expect(to15.matchWinProb).toBeCloseTo(to15.setWinProb); // last set decides the match
    expect(computeLiveWinProb({ ...third, setNumber: 2 }).setWinProb).toBeCloseTo(to25.setWinProb);
    const fifth = { ...third, format: FORMAT.BEST_OF_5, ourSetsWon: 2, oppSetsWon: 2, setNumber: 5 };
    expect(computeLiveWinProb(fifth).setWinProb).toBeCloseTo(to15.setWinProb);
  });

  it('graph includes the point just played and ends on the live number', () => {
    const rallies = [rally(0, 'us', 'us'), rally(1, 'them', 'us'), rally(2, 'us', 'them')];
    const live = computeLiveWinProb({ ...base, rallies, ourScore: 2, oppScore: 1 });
    const h = computeWinProbHistory(live, rallies, live.matchWinProb);
    expect(h).toHaveLength(4);
    expect(h.at(-1).pct).toBe(Math.round(live.matchWinProb * 100));
    expect(h.at(-1).pct).toBeGreaterThan(h.at(-2).pct); // we won the last point
    expect(computeWinProbHistory(live, [], 0.5)).toEqual([]);
  });

  it('graph remembers sets already won', () => {
    const rallies = [rally(0, 'us', 'us')];
    const start = (us, them) => {
      const live = computeLiveWinProb({ ...base, rallies, setNumber: 2, ourSetsWon: us, oppSetsWon: them, ourScore: 1 });
      return computeWinProbHistory(live, rallies, live.matchWinProb)[0].pct;
    };
    expect(start(1, 0)).toBeGreaterThan(65);
    expect(start(0, 1)).toBeLessThan(35);
  });
});
