import { describe, it, expect, vi } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const M = (id, us, them, match_type = 'reg-season') => ({ id, status: 'complete', our_sets_won: us, opp_sets_won: them, match_type });
vi.mock('../queries', () => ({
  getMatchesForSeason:             async () => [M(1, 2, 0), M(2, 2, 1), M(3, 0, 2), M(4, 1, 2), M(5, 2, 0, 'exhibition')],
  getSetsForMatches:               async () => [],
  getContactsForMatches:           async () => [],
  getRalliesForMatchesWithMatchId: async () => [],
  getPlayerPositionsForMatches:    async () => ({}),
  getBatchSetsPlayedCount:         async () => ({}),
}));
const { computePointQuality, computeTeamStats, computeOppDisplayStats, computePointGaps, computeWinCorrelation } = await import('../engine');
const { PointQualityPanel } = await import('../../components/stats/PointQualityPanel');
const { fmtHitting } = await import('../formatters');

const c = (action, result, o = {}) => ({ set_id: 1, player_id: 7, action, result, ...o });
const fix = (action, result, count) => c(action, result, { count, source: 'video_correction' });

describe('Point Distribution counts match the team stats', () => {
  it('takes away negative corrections and adds up typed totals', () => {
    const list = [c('attack', 'kill'), c('attack', 'kill'), fix('attack', 'kill', -1), c('attack', 'kill', { count: 12 }),
      c('attack', 'error'), fix('attack', 'error', -1), c('block', 'solo'), fix('block', 'solo', -1), fix('block', 'assist', 2),
      c('serve', 'ace', { count: 3 }), fix('pass', '0', 2)];
    const pq = computePointQuality(list), t = computeTeamStats(list, 1);
    expect(pq.earned).toEqual({ ace: 3, k: 13, sblk: 0, hblk: 1, total: 17 });
    expect([pq.earned.k, pq.given.ae, pq.earned.sblk + pq.earned.hblk, pq.earned.ace]).toEqual([t.k, t.ae, t.blk, t.ace]);
    expect(computeOppDisplayStats(list).ace).toBe(pq.given.p0);
  });
});

describe('why tags and scoreboard disagree', () => {
  const sets = [{ id: 1, set_number: 1, status: 'complete', our_score: 1, opp_score: 0 }, { id: 2, set_number: 2, status: 'complete', our_score: 1, opp_score: 0 }];
  const list = [c('attack', 'kill'), fix('attack', 'kill', 1), c('attack', 'kill', { set_id: 2 }), c('serve', 'ace', { set_id: 2 })];
  it('separates corrections from sets that are really off', () => {
    const g = computePointGaps(sets, list);
    expect(g.corrections).toBe(1);
    expect(g.sets.map((x) => [x.set.id, x.diff])).toEqual([[2, 1]]);
    const t = renderToStaticMarkup(h(PointQualityPanel, { pq: computePointQuality(list), ourScored: 2, oppScored: 0, gaps: g })).replace(/<[^>]+>/g, '');
    expect(t).toContain('Tagged plays add up to 2 more than the scoreboard');
    expect(t).toContain('+1 from video corrections');
    expect(t).toContain('Check the score or plays in: Set 2 (+1)');
  });
});

describe('Insights win/loss', () => {
  it('skips exhibitions unless picked', async () => {
    expect((await computeWinCorrelation(1)).win.matches).toBe(2);
    expect((await computeWinCorrelation(1, { matchType: ['reg-season', 'exhibition'] })).win.matches).toBe(3);
    expect((await computeWinCorrelation(1, { matchIds: [1, 2, 3, 4, 5] })).win.matches).toBe(3);
  });
});

it('hitting format', () => {
  expect([0.1864, -0.045, 1, -1, 0, -0.0001, null].map(fmtHitting)).toEqual(['.186', '-.045', '1.000', '-1.000', '.000', '.000', '—']);
});
