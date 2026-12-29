// Team per-set averages divide by sets that have stats, not by every set.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ rows: {} }));
vi.mock('../../db/schema', () => {
  const table = (name) => ({
    get: async (id) => (h.rows[name] ?? []).find((r) => r.id === id),
    toArray: async () => h.rows[name] ?? [],
    where: (field) => {
      const pick = (ok) => {
        const rows = () => (h.rows[name] ?? []).filter((r) => ok(r[field]));
        return { toArray: async () => rows() };
      };
      return { equals: (v) => pick((x) => x === v), anyOf: (vs) => pick((x) => vs.includes(x)) };
    },
  });
  return { db: new Proxy({}, { get: (_t, name) => table(name) }) };
});
const { getBatchSetsPlayedCount } = await import('../queries');
const { computeMatchStats, computeSeasonStats, countSetsTracked } = await import('../engine');

const kills = (match_id, set_id, n) => Array.from({ length: n }, (_, i) => ({ id: set_id * 100 + i, match_id, set_id, player_id: 1, action: 'attack', result: 'kill', rally_number: i }));
beforeEach(() => {
  h.rows = {
    matches: [{ id: 1, status: 'complete', format: 'best_of_3' }, { id: 2, status: 'complete', format: 'best_of_3' }],
    sets: [
      { id: 11, match_id: 1, set_number: 1, status: 'complete', our_score: 25, opp_score: 20 },
      { id: 12, match_id: 1, set_number: 2, status: 'complete', our_score: 0, opp_score: 0 },
      { id: 21, match_id: 2, set_number: 1, status: 'complete', our_score: 25, opp_score: 11 },
    ],
    contacts: kills(1, 11, 10),
  };
});

describe('sets with stats', () => {
  it('leaves out an empty set and a match with only a typed score', async () => {
    expect(countSetsTracked([1, 2], h.rows.contacts)).toEqual({ 1: 1, 2: 0 });
    expect(await getBatchSetsPlayedCount([1, 2])).toEqual({ 1: 2, 2: 1 }); // still every set
    expect(countSetsTracked([], h.rows.contacts)).toEqual({});
  });
  it('an empty set does not halve a match\'s averages', async () => {
    const s = await computeMatchStats(1);
    expect(s).toMatchObject({ setsPlayed: 2, setsTracked: 1 });
    expect(s.team.kps).toBe(10);
  });
  it('a set being played counts once it has a stat', async () => {
    h.rows.sets[1].status = 'in_progress';
    expect((await computeMatchStats(1)).team.kps).toBe(10);
    h.rows.contacts.push(...kills(1, 12, 4));
    expect((await computeMatchStats(1)).team.kps).toBe(7);
  });
  it('a match with no stats at all divides by 1, not 0', async () => {
    const s = await computeMatchStats(2);
    expect(s.setsTracked).toBe(1);
    expect(s.team.kps).toBe(0);
  });
  it('per-match averages leave out a match with only a typed score', async () => {
    h.rows.matches = h.rows.matches.map((m) => ({ ...m, season_id: 5 }));
    const s = await computeSeasonStats(5);
    expect(s).toMatchObject({ matchCount: 2, matchesTracked: 1, setsPlayed: 3, setsTracked: 1 });
  });
});
