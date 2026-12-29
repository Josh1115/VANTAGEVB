import { describe, it, expect, vi } from 'vitest';
vi.mock('../schema', () => ({ db: {} }));
const { planReview } = await import('../setReview');

const mk = (...rows) => rows.map(([id, set_number, our_score, opp_score, status = 'complete']) =>
  ({ id, set_number, our_score, opp_score, status, winner: our_score > opp_score ? 'us' : 'them' }));
const M = (us, them, format = 'best_of_3', status = 'complete') => ({ our_sets_won: us, opp_sets_won: them, format, status });
const W = (id, n) => [id, n, 25, 15], L = (id, n) => [id, n, 15, 25];

describe('set numbers', () => {
  it('fixes 1,1,2 and 1,2,2 in the order the sets were created', () => {
    expect(planReview(M(2, 1), mk(W(84, 2), W(82, 1), L(83, 1)))).toEqual({ numbers: [{ id: 83, set_number: 2 }, { id: 84, set_number: 3 }], count: null });
    expect(planReview(M(2, 1), mk(W(1, 1), L(2, 2), W(3, 2))).numbers).toEqual([{ id: 3, set_number: 3 }]);
  });
  it('closes a gap by number, not by id', () => {
    expect(planReview(M(2, 0), mk(W(9, 1), W(4, 3))).numbers).toEqual([{ id: 4, set_number: 2 }]);
  });
  it('trusts good numbers even when ids are out of order', () => {
    expect(planReview(M(2, 1), mk(W(9, 1), L(4, 2), W(5, 3)))).toBeNull();
  });
});

describe('sets-won count', () => {
  it('fixes one win too many, for either side and either format', () => {
    expect(planReview(M(3, 0), mk(W(1, 1), W(2, 2))).count).toEqual({ our_sets_won: 2, opp_sets_won: 0 });
    expect(planReview(M(0, 3), mk(L(1, 1), L(2, 2))).count).toEqual({ our_sets_won: 0, opp_sets_won: 2 });
    expect(planReview(M(4, 0, 'best_of_5'), mk(W(1, 1), W(2, 2), W(3, 3))).count).toEqual({ our_sets_won: 3, opp_sets_won: 0 });
  });
  it('fixes a count too low to have won', () => {
    expect(planReview(M(1, 0), mk(W(1, 1), L(2, 2), W(3, 2)))).toEqual({ numbers: [{ id: 3, set_number: 3 }], count: { our_sets_won: 2, opp_sets_won: 1 } });
  });
  it('leaves alone what a coach may have typed or played on purpose', () => {
    expect(planReview(M(2, 0), mk(W(1, 1)))).toBeNull();                        // tracked only one set
    expect(planReview(M(2, 0), mk(W(1, 1), W(2, 2), L(3, 3)))).toBeNull();      // extra set for fun
    expect(planReview(M(3, 0), mk(W(1, 1), W(2, 2), W(3, 3)))).toBeNull();      // played all three
    expect(planReview(M(3, 0, 'best_of_5'), mk(W(1, 1), W(2, 2)))).toBeNull();  // one set not tracked
    expect(planReview(M(1, 0), mk(W(1, 1)))).toBeNull();                        // ended after one set
    expect(planReview(M(1, 1), mk(W(1, 1), L(2, 2)))).toBeNull();               // tie
    expect(planReview(M(0, 1), mk(W(1, 1), W(2, 2)))).toBeNull();               // would change who won
    expect(planReview(M(3, 0, null), mk(W(1, 1), W(2, 2)))).toBeNull();         // unknown format
  });
});

it('skips matches still being played, reopened, or with no sets', () => {
  expect(planReview(M(0, 0, 'best_of_3', 'in_progress'), mk(W(1, 1), W(2, 1)))).toBeNull();
  expect(planReview(M(1, 0), mk(W(1, 1), [2, 1, 0, 0, 'in_progress']))).toBeNull();
  expect(planReview(M(3, 0), [])).toBeNull();
});
