import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ match: null, sets: [], rallies: [], contacts: [] }));
vi.mock('../../db/schema', () => {
  const where = (t) => (f) => ({ equals: (v) => {
    const rows = () => h[t].filter((r) => r[f] === v);
    return { toArray: async () => rows(), count: async () => rows().length, sortBy: async (k) => rows().sort((a, b) => a[k] - b[k]) };
  } });
  return { db: {
    matches: { get: async () => h.match, update: async (_, o) => { Object.assign(h.match, o); } },
    sets: { where: where('sets'), add: async (r) => { h.sets.push({ id: 100 + h.sets.length, ...r }); },
      delete: async (id) => { h.sets = h.sets.filter((s) => s.id !== id); } },
    rallies: { where: where('rallies') }, contacts: { where: where('contacts') },
    transaction: async (...a) => a.at(-1)(),
  } };
});
vi.mock('../autoScout', () => ({ autoScoutMatch: vi.fn().mockResolvedValue() }));

import { settleMatch, startNextSet, closeMatch, needsNextSetChoice, matchOutcome } from '../matchSettle';

const done = (n, winner) => ({ id: n, match_id: 9, set_number: n, status: 'complete', winner, our_score: 0, opp_score: 0 });
const open = (n) => ({ id: n, match_id: 9, set_number: n, status: 'in_progress' });
const setup = (sets, format = 'best_of_3', status = 'in_progress') => {
  Object.assign(h, { match: { id: 9, format, status }, sets, rallies: [], contacts: [] });
};
beforeEach(() => setup([]));

describe('settleMatch after a redo', () => {
  it('1–1 with set 3 being played: match stays open, set 3 kept', async () => {
    setup([done(1, 'us'), done(2, 'them'), open(3)]);
    h.rallies = [{ set_id: 3 }];
    expect(await settleMatch(9)).toEqual({ done: false, nextSetId: 3 });
    expect(h.match).toMatchObject({ status: 'in_progress', our_sets_won: 1, opp_sets_won: 1 });
    expect(h.sets).toHaveLength(3);
  });
  it('a team has won: match ends and an empty leftover set goes away', async () => {
    setup([done(1, 'us'), done(2, 'us'), open(3)]);
    expect(await settleMatch(9)).toEqual({ done: true, nextSetId: null });
    expect(h.match.status).toBe('complete');
    expect(h.sets.map((s) => s.id)).toEqual([1, 2]);
  });
  it('a team has won but set 3 already has points: nothing is deleted', async () => {
    setup([done(1, 'us'), done(2, 'us'), open(3)]);
    h.rallies = [{ set_id: 3 }];
    expect(await settleMatch(9)).toEqual({ done: false, nextSetId: 3 });
    expect(h.sets).toHaveLength(3);
  });
  it('best of 5 needs 3 sets', async () => {
    setup([done(1, 'us'), done(2, 'us')], 'best_of_5');
    expect((await settleMatch(9)).done).toBe(false);
    setup([done(1, 'us'), done(2, 'us'), done(3, 'us')], 'best_of_5');
    expect((await settleMatch(9)).done).toBe(true);
  });
  it('1–1 with nothing open: the coach is asked, and either answer works', async () => {
    setup([done(1, 'us'), done(2, 'them')], 'best_of_3', 'complete');
    expect(await settleMatch(9)).toEqual({ done: false, nextSetId: null });
    expect(needsNextSetChoice(h.match, h.sets)).toBe(true);
    await startNextSet(9); await startNextSet(9); // double tap adds one set
    expect(h.sets.map((s) => s.set_number)).toEqual([1, 2, 3]);
    expect(needsNextSetChoice(h.match, h.sets)).toBe(false);

    setup([done(1, 'us'), done(2, 'them')]);
    await closeMatch(9);
    expect(h.match).toMatchObject({ status: 'complete', our_sets_won: 1, opp_sets_won: 1 });
    expect(needsNextSetChoice(h.match, h.sets)).toBe(false);
  });
  it('a hand-typed set with no winner counts by its score', () => {
    expect(matchOutcome([{ status: 'complete', our_score: 25, opp_score: 20 }], 'best_of_3')).toMatchObject({ us: 1, them: 0 });
  });
});
