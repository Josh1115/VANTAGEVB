// Ending the same match twice must not count its last set twice.
import { it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ sets: [], match: {} }));
vi.mock('../../db/schema', () => ({ db: {
  sets: {
    update: async (id, mods) => { Object.assign(h.sets.find((s) => s.id === id), mods); },
    where: () => ({ equals: () => ({
      toArray: async () => h.sets.map((s) => ({ ...s })),
      filter: (fn) => ({ delete: async () => { h.sets = h.sets.filter((s) => !fn(s)); } }),
    }) }),
  },
  matches: { update: async (_id, mods) => { Object.assign(h.match, mods); } },
} }));
vi.mock('../../stats/autoScout', () => ({ autoScoutMatch: async () => {} }));
vi.mock('../../store/uiStore', () => ({ useUiStore: { getState: () => ({ showToast: vi.fn() }) } }));
import { useMatchStore } from '../matchStore';

beforeEach(() => {
  h.match = {};
  h.sets = [{ id: 1, set_number: 1, status: 'complete', winner: 'us', our_score: 25, opp_score: 15 },
            { id: 2, set_number: 2, status: 'in_progress' }];
  useMatchStore.getState().resetMatch();
  useMatchStore.setState({ matchId: 9, currentSetId: 2, setNumber: 2, ourSetsWon: 1, oppSetsWon: 0, ourScore: 25, oppScore: 15 });
});

it('stays 2-0 when End Match runs twice', async () => {
  await useMatchStore.getState().endMatch('us');
  expect(h.match).toMatchObject({ status: 'complete', our_sets_won: 2, opp_sets_won: 0 });
  await useMatchStore.getState().endMatch('us');
  expect(h.match).toMatchObject({ our_sets_won: 2, opp_sets_won: 0 });
  expect(useMatchStore.getState().ourSetsWon).toBe(2);
});
it('counts a loss, and an unplayed 0-0 set for nobody', async () => {
  useMatchStore.setState({ ourScore: 20, oppScore: 25 });
  await useMatchStore.getState().endMatch('them');
  expect(h.match).toMatchObject({ our_sets_won: 1, opp_sets_won: 1 });
  useMatchStore.setState({ ourScore: 0, oppScore: 0 });
  await useMatchStore.getState().endMatch(null);
  expect(h.match).toMatchObject({ our_sets_won: 1, opp_sets_won: 0 });
});
