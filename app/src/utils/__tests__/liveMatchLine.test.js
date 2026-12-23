import { describe, it, expect } from 'vitest';
import { liveMatchLine, isRedoingSet, withLiveScores } from '../liveMatchLine';
const done = (n, winner) => ({ set_number: n, status: 'complete', winner });
const open = (n, x = {}) => ({ set_number: n, status: 'in_progress', ...x });
const pts = (us, them) => [...Array(us).fill({ point_winner: 'us' }), ...Array(them).fill({ point_winner: 'them' })];

describe('liveMatchLine', () => {
  it('counts sets and points in a normal match', () => {
    const cur = open(3, { our_fudge: 1 });
    expect(liveMatchLine([done(1, 'us'), done(2, 'them'), cur], cur, pts(7, 5))).toEqual({ sets: '1–1', current: 'Set 3 8–5' });
  });
  it('says which set is being redone', () => {
    const cur = open(1, { revising: true });
    expect(liveMatchLine([cur, done(2, 'them'), done(3, 'us')], cur, [])).toEqual({ sets: '1–1', current: 'Redoing Set 1 0–0' });
  });
  it('spots a redo without the mark, but never a normal set', () => {
    expect(isRedoingSet(open(1), [open(1), done(2, 'us')])).toBe(true);
    expect(isRedoingSet(open(2), [done(1, 'us'), open(2)])).toBe(false);
    expect(isRedoingSet(done(1, 'us'), [done(1, 'us'), done(2, 'us')])).toBe(false);
  });
});

describe('withLiveScores', () => {
  it('counts points (and score adjustments) for a set in progress, leaves finished sets alone', () => {
    const pt = (set_id, point_winner) => ({ set_id, point_winner });
    const done = { id: 1, status: 'complete', our_score: 25, opp_score: 9 };
    const live = { id: 2, status: 'in_progress', our_score: 0, opp_score: 0, our_fudge: 1 };
    const out = withLiveScores([done, live], [pt(1, 'us'), pt(2, 'us'), pt(2, 'us'), pt(2, 'them')]);
    expect(out[0]).toBe(done);
    expect([out[1].our_score, out[1].opp_score]).toEqual([3, 1]);
  });
});
