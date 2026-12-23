// Fixing a score or deleting a set after the fact: the match result and the set
// numbers have to follow.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const tables = {}, db = {};
  const query = (rows, drop) => ({
    toArray: async () => rows(), count: async () => rows().length, first: async () => rows()[0],
    sortBy: async (k) => [...rows()].sort((a, b) => a[k] - b[k]),
    filter: (f) => query(() => rows().filter(f), drop),
    delete: async () => rows().forEach((r) => drop(r.id)),
  });
  for (const name of ['contacts', 'rallies', 'substitutions', 'sets', 'timeouts', 'lineups', 'matches']) {
    const t = tables[name] = new Map();
    db[name] = {
      get: async (id) => t.get(id), delete: async (id) => { t.delete(id); },
      update: async (id, p) => { t.set(id, { ...t.get(id), ...p }); },
      where: (k) => ({ equals: (v) => query(() => [...t.values()].filter((r) => r[k] === v), (id) => t.delete(id)) }),
    };
  }
  return { tables, db };
});
vi.mock('../../db/schema', () => ({ db: h.db }));
vi.mock('../../stats/autoScout', () => ({ autoScoutMatch: async () => {} }));
vi.mock('../uiStore', () => ({ useUiStore: { getState: () => ({ showToast: vi.fn() }) } }));

import { useMatchStore } from '../matchStore';
import { needsNextSetChoice } from '../../stats/matchSettle';
import { matchResult } from '../../utils/matchResult';

const { correctSetScore, deleteSet } = useMatchStore.getState();
const match = () => h.tables.matches.get(1);
const sets  = () => [...h.tables.sets.values()];
const seed  = (scores, m = {}) => {
  Object.values(h.tables).forEach((t) => t.clear());
  h.tables.matches.set(1, { id: 1, format: 'best_of_3', status: 'complete', our_sets_won: 2, opp_sets_won: 0, ...m });
  scores.forEach(([us, them, status = 'complete'], i) => h.tables.sets.set(i + 1, {
    id: i + 1, match_id: 1, set_number: i + 1, status, our_score: us, opp_score: them,
    winner: status === 'complete' ? (us > them ? 'us' : 'them') : null,
  }));
};
beforeEach(() => seed([[25, 20], [25, 23]]));

describe('Fix Score', () => {
  it('reopens a finished match when nobody has won it any more', async () => {
    await correctSetScore(2, 23, 25);
    expect(match()).toMatchObject({ status: 'in_progress', our_sets_won: 1, opp_sets_won: 1 });
    expect(needsNextSetChoice(match(), sets())).toBe(true);
  });

  it('leaves the match alone when the same team still won the set', async () => {
    seed([[25, 20]], { our_sets_won: 1 }); // closed early by the coach
    await correctSetScore(1, 25, 22);
    expect(match()).toMatchObject({ status: 'complete', our_sets_won: 1, opp_sets_won: 0 });
  });

  it('never drops a set being played', async () => {
    seed([[25, 20], [20, 25], [3, 0, 'in_progress']], { status: 'in_progress' });
    h.tables.rallies.set(1, { id: 1, set_id: 3 });
    await correctSetScore(2, 25, 20);
    expect(h.tables.sets.has(3)).toBe(true);
    expect(match().status).toBe('in_progress');
  });
});

describe('Delete set', () => {
  it('renumbers the sets that are left', async () => {
    seed([[25, 20], [20, 25], [15, 9]]);
    await deleteSet(1);
    expect(sets().map((s) => [s.id, s.set_number])).toEqual([[2, 1], [3, 2]]);
  });
});

it('a level match is a tie, not a loss', () => {
  expect(matchResult({ our_sets_won: 1, opp_sets_won: 1 }).label).toBe('T');
  expect(matchResult({ our_sets_won: 2, opp_sets_won: 1 }).label).toBe('W');
  expect(matchResult({ our_sets_won: 0, opp_sets_won: 2 }).label).toBe('L');
});
