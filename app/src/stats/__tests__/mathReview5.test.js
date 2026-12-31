// Records percentages, stat corrections and unfinished matches.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ rows: {} }));
vi.mock('../../db/schema', () => {
  const list = (rows) => ({ filter: (f) => list(rows.filter(f)), toArray: async () => rows });
  const table = (name) => ({
    ...list(h.rows[name] ?? []),
    where: (field) => {
      const pick = (ok) => list((h.rows[name] ?? []).filter((r) => ok(r[field])));
      return { equals: (v) => pick((x) => x === v), anyOf: (vs) => pick((x) => vs.includes(x)) };
    },
  });
  return { db: new Proxy({}, { get: (_t, name) => table(name) }) };
});
const { computeLeaderboards, computePlayerMatchLines, RECORD_STAT_DEFS } = await import('../../pages/RecordsPage');
const { computePlayerStats, computeTeamStats, countSetsTracked } = await import('../engine');
const { typedRate, rateForForm } = await import('../../utils/seasonRecords');
const { countedInOrder } = await import('../../utils/seasonSummary');
const { blockTotal } = await import('../blockRules');

const add = (match_id, set_id, action, result, n) => Array.from({ length: n }, (_, i) => ({ match_id, set_id, player_id: 1, action, result, rally_number: i }));
const fix = (match_id, set_id, count = 1) => ({ match_id, set_id, player_id: 1, action: 'dig', result: 'success', count, rally_number: 0, synthetic: true, source: 'video_correction' });
const shown = (tab, key, row) => RECORD_STAT_DEFS[tab].find((d) => d.key === key).fmt(row.val);

beforeEach(() => {
  h.rows = {
    players: [{ id: 1, name: 'Amy', team_id: 9, position: 'OH', is_active: true, year: 'Junior' }],
    seasons: [{ id: 5, team_id: 9, year: 2026 }],
    matches: [
      { id: 10, season_id: 5, status: 'complete', date: '2026-09-01' },
      { id: 11, season_id: 5, status: 'in_progress', date: '2026-09-02' },
    ],
    contacts: [
      ...add(10, 101, 'attack', 'kill', 80), ...add(10, 101, 'attack', 'in_play', 120),
      ...add(10, 101, 'serve', 'ace', 12), ...add(10, 101, 'serve', 'in', 108),
      ...add(11, 111, 'attack', 'kill', 15),
    ],
    historical_records: [],
  };
});

describe('records percentages', () => {
  it('career K% and ACE% show as real percents and rank fairly against typed ones', async () => {
    h.rows.historical_records = [{ id: 1, team_id: 9, category: 'career', stat: 'k_pct', player_name: 'Old Star', value: 38 }];
    const b = await computeLeaderboards('career', 9);
    expect(b.k_pct.map((r) => [r.name, shown('career', 'k_pct', r)])).toEqual([['Amy', '40.0%'], ['Old Star', '38.0%']]);
    expect(shown('career', 'ace_pct', b.ace_pct[0])).toBe('10.0%');
    expect(shown('career', 'hit_pct', b.hit_pct[0])).toBe('.400');
  });
  it('a typed team percent shows as typed, old way (0.095) or new (9.5)', async () => {
    for (const value of [9.5, 0.095]) {
      h.rows.historical_records = [{ id: 1, team_id: 9, category: 'team_season', stat: 'ace_pct', season_year: '2019', value }];
      const b = await computeLeaderboards('team_season', 9);
      expect(shown('team_season', 'ace_pct', b.ace_pct[0])).toBe('9.5%');
    }
  });
  it('the edit box shows what was typed, and other stats are left alone', () => {
    expect(rateForForm('k_pct', typedRate('k_pct', 38.5))).toBe('38.5');
    expect(typedRate('k', 38)).toBe(38);
    expect(rateForForm('hit_pct', 0.312)).toBe('0.312');
    expect(rateForForm('k', null)).toBe('');
  });
});

describe('stat corrections', () => {
  const kills = add(10, 101, 'attack', 'kill', 8);
  it('change the stat but not the sets played', () => {
    const s = computePlayerStats([...kills, fix(10, 100)])[1];
    expect([s.dig, s.sp, s.mp, s.kps]).toEqual([1, 1, 1, 8]);
    expect(countSetsTracked([10], [fix(10, 100), ...kills])).toEqual({ 10: 1 });
  });
  it('a match with only corrections still counts as one set', () => {
    const s = computePlayerStats([...kills, fix(12, 120), fix(12, 120)])[1];
    expect([s.sp, s.mp]).toEqual([2, 2]);
    expect(countSetsTracked([12], [fix(12, 120)])).toEqual({ 12: 1 });
  });
});

it('unfinished matches stay out of every records list', async () => {
  for (const tab of ['season', 'career', 'team_season', 'match', 'team_match']) {
    expect((await computeLeaderboards(tab, 9)).k.map((r) => r.val)).toEqual([80]);
  }
  expect((await computePlayerMatchLines(9, 1)).map((l) => l.matchId)).toEqual([10]);
});

it('Last 5 and halves use start times, and skip exhibitions and unfinished matches', () => {
  const m = (id, date, match_time, status = 'complete', match_type = 'tourney') => ({ id, date, match_time, status, match_type });
  const list = [
    m(1, '2026-09-05T12:00:00.000Z', '15:00'), m(2, '2026-09-05T12:00:00.000Z', '09:00'), m(3, '2026-09-01T12:00:00.000Z', '18:00'),
    m(4, '2026-09-06T12:00:00.000Z', '18:00', 'complete', 'exhibition'), m(5, '2026-09-07T12:00:00.000Z', '18:00', 'in_progress'),
  ];
  expect(countedInOrder(list).map((x) => x.id)).toEqual([3, 2, 1]);
  expect(list.map((x) => x.id)).toEqual([1, 2, 3, 4, 5]); // the original list is left alone
  expect(countedInOrder(undefined)).toEqual([]);
});

it('team blocks follow the same rule as player blocks, before and after Dec 23', () => {
  const pair = (timestamp) => [1, 2].map((player_id) => ({ match_id: 1, set_id: 1, player_id, action: 'block', result: 'assist', timestamp }));
  for (const [day, team] of [[Date.UTC(2026, 8, 1), 2], [Date.UTC(2026, 11, 26), 1]]) {
    const cs = pair(day), ps = computePlayerStats(cs);
    expect(blockTotal(computeTeamStats(cs))).toBe(team);
    expect(blockTotal(ps[1]) + blockTotal(ps[2])).toBe(team);
  }
});
