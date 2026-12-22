import { describe, it, expect, vi } from 'vitest';
vi.mock('../../db/schema', () => ({ db: {} }));
const { endedSeasonRows } = await import('../seasonUtils');
const { splitGroups } = await import('../playerProfile');

describe('endedSeasonRows', () => {
  const seasons = [{ id: 1, team_id: 5, year: 2024, status: 'ended' }, { id: 2, team_id: 5, year: 2025, status: 'ended' }, { id: 3, team_id: 5, year: 2026 }];
  const records = { 2024: { wins: 9, losses: 3 }, 2025: { wins: 2, losses: 1 }, 2026: { wins: 4, losses: 2 } };
  it('adds ended seasons nobody filled in, once, and not the current one', () => {
    expect(endedSeasonRows([{ year: '2024' }], seasons, records)).toEqual([{ id: 'season-2', team_id: 5, year: '2025', wins: 2, losses: 1, noDetails: true }]);
  });
  it('skips ended seasons with no finished games', () => expect(endedSeasonRows([], seasons, {})).toEqual([]));
});

it('a match still being played is not a win or a loss in the splits', () => {
  const g = splitGroups([{ id: 1, status: 'in_progress', our_sets_won: 1, opp_sets_won: 0 }, { id: 2, status: 'complete', our_sets_won: 2, opp_sets_won: 0 }]);
  expect(g.find((x) => x.label === 'Wins').ids).toEqual([2]);
});
