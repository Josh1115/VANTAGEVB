import { it, expect, vi } from 'vitest';
vi.mock('../../db/schema', () => ({ db: {} }));
const { filterMatches } = await import('../engine');

it('a match still being played shows under neither Win nor Loss', () => {
  const ms = [
    { id: 1, status: 'in_progress', our_sets_won: 1, opp_sets_won: 0 },
    { id: 2, status: 'in_progress', our_sets_won: 0, opp_sets_won: 1 },
    { id: 3, status: 'complete', our_sets_won: 2, opp_sets_won: 0 },
    { id: 4, status: 'complete', our_sets_won: 0, opp_sets_won: 2 },
  ];
  expect(filterMatches(ms, { result: 'win' }).map((m) => m.id)).toEqual([3]);
  expect(filterMatches(ms, { result: 'loss' }).map((m) => m.id)).toEqual([4]);
});
