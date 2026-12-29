import { describe, it, expect, vi } from 'vitest';

const M = (id, us, them, match_type, status = 'complete') => ({ id, status, our_sets_won: us, opp_sets_won: them, match_type });
let MATCHES;
const kills = { 1: 10, 2: 5, 3: 25 };
const pick = (ids) => ids.map((id) => ({ id, match_id: id, set_id: id, rally_number: 1, player_id: 7, action: 'attack', result: 'kill', count: kills[id] }));
vi.mock('../queries', () => ({
  getMatchesForSeason:          async () => MATCHES,
  getContactsForMatches:        async (ids) => pick(ids),
  getRalliesForMatches:         async () => [],
  getBatchSetsPlayedCount:      async (ids) => Object.fromEntries(ids.map((id) => [id, 1])),
  getPlayerPositionsForMatches: async () => ({}),
  getOppScoredForMatches:       async () => 0,
  getOurScoredForMatches:       async () => 0,
  getTimeoutsForMatches:        async () => [],
  getSetsForMatches:            async () => [],
}));
const { computeSeasonStats } = await import('../engine');
const read = (s) => [s.team.k, s.pointQuality.earned.k, s.matchCount, s.wins, s.losses, s.exhibitionsSkipped];

describe('season stats and exhibitions', () => {
  it('leaves exhibitions out of everything by default', async () => {
    MATCHES = [M(1, 2, 0, 'reg-season'), M(2, 0, 2), M(3, 2, 0, 'exhibition')];
    expect(read(await computeSeasonStats(1))).toEqual([15, 15, 2, 1, 1, 1]);
    expect(read(await computeSeasonStats(1, { result: 'win' }))).toEqual([10, 10, 1, 1, 0, 1]);
  });
  it('shows them when picked by type or by match', async () => {
    expect(read(await computeSeasonStats(1, { matchType: ['exhibition'] }))).toEqual([25, 25, 1, 1, 0, 0]);
    expect(read(await computeSeasonStats(1, { matchIds: [1, 3] }))).toEqual([35, 35, 2, 2, 0, 0]);
  });
  it('a season with only exhibitions says so', async () => {
    MATCHES = [M(3, 2, 0, 'exhibition')];
    expect(await computeSeasonStats(1)).toEqual({ empty: true, totalMatchCount: 1, exhibitionsSkipped: 1, unfinished: [] });
  });
  it('unfinished matches stay out, so matches = wins + losses, and are named', async () => {
    MATCHES = [M(1, 2, 0), M(2, 0, 2), M(3, 1, 0, 'reg-season', 'in_progress')];
    const s = await computeSeasonStats(1);
    expect(read(s)).toEqual([15, 15, 2, 1, 1, 0]);
    expect(s.unfinished.map((m) => m.id)).toEqual([3]);
    expect(read(await computeSeasonStats(1, { matchIds: [3] }))[0]).toBe(25); // picked on purpose
    MATCHES = [M(3, null, null, 'reg-season', 'scheduled')];
    expect(await computeSeasonStats(1)).toMatchObject({ empty: true, unfinished: [] });
  });
});
