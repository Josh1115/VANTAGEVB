import { describe, it, expect } from 'vitest';
import { computeTimeoutEffectiveness } from '../engine';

// Rally numbers start at 0; a timeout saved at rally_number N comes before rally N.
const rallies = [
  ...['us', 'them', 'them', 'us', 'us', 'us'].map((w, i) => ({ set_id: 1, rally_number: i, point_winner: w })),
  ...['them', 'them', 'us'].map((w, i) => ({ set_id: 2, rally_number: i, point_winner: w })),
];

describe('timeout list (each timeout on its own line)', () => {
  const te = computeTimeoutEffectiveness([
    { set_id: 1, rally_number: 3, our_score: 1, opp_score: 2, side: 'us' },   // next 3: us us us
    { set_id: 2, rally_number: 0, our_score: 0, opp_score: 0, side: 'them' }, // next 3: them them us
    { set_id: 2, rally_number: 3, our_score: 1, opp_score: 2, side: 'us' },   // nothing after
  ], rallies);
  it('lists every timeout with score, side and rallies won after', () => {
    expect(te.list).toEqual([
      { set_id: 1, rally_number: 3, side: 'us',   our_score: 1, opp_score: 2, won: 3, of: 3 },
      { set_id: 2, rally_number: 0, side: 'them', our_score: 0, opp_score: 0, won: 1, of: 3 },
      { set_id: 2, rally_number: 3, side: 'us',   our_score: 1, opp_score: 2, won: 0, of: 0 },
    ]);
  });
  it('totals are unchanged', () => {
    expect(te.us).toMatchObject({ count: 2, win3: 3, total3: 3 });
    expect(te.them).toMatchObject({ count: 1, win3: 1, total3: 3 });
  });
  it('no timeouts → empty list', () => {
    expect(computeTimeoutEffectiveness([], rallies).list).toEqual([]);
  });
});
