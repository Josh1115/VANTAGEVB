import { describe, it, expect } from 'vitest';
import { matchResult, teamRank, ordinal, formatStat, lastGames, statValue } from '../playerProfile';

const byId = {
  10: { sp: 10, kps: 3.4, hit_pct: 0.285, ta: 80, ace: 6, dips: 2.9 },
  11: { sp: 10, kps: 2.0, hit_pct: 0.400, ta: 5,  ace: 9, dips: 3.5 },  // too few attacks for hit %
  12: { sp: 8,  kps: 3.9, hit_pct: 0.150, ta: 60, ace: 2, dips: 1.0 },
  13: { sp: 0,  kps: 9.9 },                                              // never played
};
const KPS  = { key: 'kps',     label: 'KILLS/SET', fmt: 'dec1' };
const HIT  = { key: 'hit_pct', label: 'HIT %',     fmt: 'hit', min: { field: 'ta', value: 10 } };
const ACES = { key: 'aces_ps', label: 'ACES/SET',  fmt: 'dec1' };
const DIPS = { key: 'dips',    label: 'DIGS/SET',  fmt: 'dec1' };

describe('teamRank', () => {
  it('ranks kills/set among teammates who played', () => {
    expect(teamRank(byId, 12, KPS)).toBe(1);
    expect(teamRank(byId, 10, KPS)).toBe(2);
    expect(teamRank(byId, 11, KPS)).toBe(3);
  });
  it('hit % ignores players under 10 attacks', () => {
    expect(teamRank(byId, 10, HIT)).toBe(1);   // .400 player doesn't qualify
    expect(teamRank(byId, 11, HIT)).toBe(null);
  });
  it('aces/set is worked out from aces ÷ sets', () => {
    expect(statValue(byId[11], ACES)).toBeCloseTo(0.9);
    expect(teamRank(byId, 11, ACES)).toBe(1);
  });
  it('zero of a counted stat = no rank; a .000 hitter still ranks', () => {
    const team = { 1: { sp: 5, dig: 0, hit_pct: 0, ta: 20 }, 2: { sp: 5, dig: 4, hit_pct: 0.2, ta: 20 } };
    expect(teamRank(team, 1, { key: 'dig' })).toBe(null);
    expect(teamRank(team, 2, { key: 'dig' })).toBe(1);
    expect(teamRank(team, 1, HIT)).toBe(2);
  });
  it('unknown player = no rank', () => expect(teamRank(byId, 99, DIPS)).toBe(null));
});

describe('ordinal + formatStat', () => {
  it.each([[1, '1st'], [2, '2nd'], [3, '3rd'], [4, '4th'], [11, '11th'], [12, '12th'], [13, '13th'], [21, '21st'], [22, '22nd']])('%i → %s', (n, s) => expect(ordinal(n)).toBe(s));
  it('formats', () => {
    expect(formatStat(3.444, 'dec1')).toBe('3.4');
    expect(formatStat(2.345, 'dec2')).toBe('2.35');
    expect(formatStat(0.285, 'hit')).toBe('.285');
    expect(formatStat(-0.05, 'hit')).toBe('-.050');
    expect(formatStat(null, 'dec1')).toBe('—');
  });
});

describe('lastGames', () => {
  const rows = [1, 2, 3, 4, 5, 6, 7].map((id) => ({ _key: id, k: id, dig: 1 }));
  rows.push({ _key: 8, k: null, dig: null, ace: null, ast: null }); // didn't play
  const matches = rows.map((r) => ({ id: r._key, our_sets_won: r._key % 2 ? 3 : 1, opp_sets_won: r._key % 2 ? 1 : 3 }));
  it('newest 5 games played, newest first, with W/L', () => {
    const g = lastGames(rows, matches);
    expect(g.map((r) => r._key)).toEqual([7, 6, 5, 4, 3]);
    expect(g[0]).toMatchObject({ result: 'W', score: '3-1' });
    expect(g[1]).toMatchObject({ result: 'L', score: '1-3' });
  });
  it('unfinished match = no W/L', () => {
    expect(lastGames([{ _key: 1, k: 2 }], [{ id: 1 }])[0].result).toBe(null);
  });
});

import { buildCareerTable, seasonHighs, splitGroups, computeSplits, achievementsFeed } from '../playerProfile';

describe('#1 buildCareerTable', () => {
  it('one row per season played + career with rebuilt rates', () => {
    const { rows, career } = buildCareerTable([
      { year: 2025, row: { sp: 10, k: 20, ae: 5, ta: 50, ace: 3, dig: 9, ast: 1, blk: 2 } },
      { year: 2026, row: { sp: 30, k: 90, ae: 10, ta: 200, ace: 7, dig: 21, ast: 4, blk: 3.5 } },
      { year: 2027, row: { sp: 0 } }, // didn't play
    ], null);
    expect(rows.map((r) => r.label)).toEqual(['2025', '2026']);
    expect(rows[0].kps).toBe(2);
    expect(career).toMatchObject({ sp: 40, k: 110, ace: 10, blk: 5.5 });
    expect(career.hit_pct).toBeCloseTo((110 - 15) / 250);
  });
  it('adds a Before Vantage row from typed-in totals', () => {
    const { rows, career } = buildCareerTable([{ year: 2026, row: { sp: 10, k: 30, ae: 0, ta: 60 } }], { pre_vbstat_k: 200, pre_vbstat_sp: 50 });
    expect(rows[0]).toMatchObject({ label: 'Before Vantage', k: 200, sp: 50, hit_pct: null });
    expect(career).toMatchObject({ k: 230, sp: 60 });
  });
  it('nothing played = empty', () => expect(buildCareerTable([], null)).toEqual({ rows: [], career: null, counted: 0 }));
  it('new season before first game = "-" row, not counted', () => {
    const { rows, career, counted } = buildCareerTable([{ year: 2025, row: { sp: 10, k: 30, ae: 0, ta: 60 } }], null, { year: 2026, started: false });
    expect(rows.map(r => r.label)).toEqual(['2025', '2026']);
    expect(rows[1].pending).toBe(true);
    expect(counted).toBe(1);
    expect(career.k).toBe(30);
  });
  it('new season started but player has no sets = 0s', () => {
    const { rows } = buildCareerTable([{ year: 2025, row: { sp: 10, k: 30, ae: 0, ta: 60 } }], null, { year: 2026, started: true });
    expect(rows[1].pending).toBeUndefined();
    expect(rows[1].k).toBe(0);
  });
  it('no placeholder when the player already has a row for the new season', () => {
    const { rows } = buildCareerTable([{ year: 2026, row: { sp: 4, k: 5, ae: 0, ta: 9 } }], null, { year: 2026, started: true });
    expect(rows).toHaveLength(1);
  });
});

describe('#2 seasonHighs', () => {
  const rows = [
    { _key: 1, opp: 'A', date: '9/1', k: 8, ace: 0, dig: 12, ast: null, blks: 1, hit_pct: 0.5, ta: 6 },
    { _key: 2, opp: 'B', date: '9/8', k: 15, ace: 3, dig: 4, ast: 2, blks: 0, hit_pct: 0.3, ta: 30 },
  ];
  it('best single match per stat, hit % needs 10 attacks', () => {
    const h = Object.fromEntries(seasonHighs(rows).map((x) => [x.label, x]));
    expect(h.Kills).toMatchObject({ value: 15, opp: 'B', matchId: 2 });
    expect(h.Digs).toMatchObject({ value: 12, opp: 'A' });
    expect(h['Hitting %']).toMatchObject({ value: 0.3, opp: 'B' }); // .500 on 6 attacks doesn't count
    expect(h.Aces.value).toBe(3);
  });
  it('zero-only stats are left out', () => expect(seasonHighs([{ _key: 1, k: 0 }])).toEqual([]));
});

describe('#3 splits', () => {
  const matches = [
    { id: 1, date: '2026-09-01', location: 'home', our_sets_won: 3, opp_sets_won: 0 },
    { id: 2, date: '2026-09-05', location: 'away', our_sets_won: 1, opp_sets_won: 3 },
    { id: 3, date: '2026-09-09', location: 'home' }, // in progress
  ];
  it('groups matches by place / result / recent', () => {
    const g = Object.fromEntries(splitGroups(matches).map((x) => [x.label, x.ids]));
    expect(g.Home).toEqual([1, 3]); expect(g.Away).toEqual([2]);
    expect(g.Wins).toEqual([1]); expect(g.Losses).toEqual([2]);
    expect(g['Last 5']).toEqual([1, 2, 3]);
  });
  it('uses only this player’s contacts and skips empty splits', () => {
    const contacts = [
      { player_id: 7, match_id: 1, set_id: 10, rotation_num: 1 }, { player_id: 7, match_id: 2, set_id: 20, rotation_num: 4 },
      { player_id: 8, match_id: 2, set_id: 20, rotation_num: 2 },
    ];
    const statsFor = (cs) => (cs.length ? { sp: new Set(cs.map((c) => c.set_id)).size, k: cs.length } : null);
    const rows = computeSplits(contacts, matches, 7, statsFor);
    const by = Object.fromEntries(rows.map((r) => [r.label, r]));
    expect(by.Season.row.k).toBe(2);
    expect(by.Home.row.k).toBe(1);
    expect(by.Neutral).toBeUndefined();
    expect(Object.keys(by).filter((l) => l.startsWith('Rotation'))).toEqual(['Rotation 1', 'Rotation 4']);
    expect(by['Rotation 1'].perSet).toBe(false);
  });
});

describe('#4 achievementsFeed', () => {
  const tiers = { k: [100, 250], ace: [25] };
  const lines = [
    { matchId: 2, opp: 'B', date: '2026-09-08', stats: { k: 12, ace: 1, dig: 11 } },
    { matchId: 1, opp: 'A', date: '2026-09-01', stats: { k: 9, ace: 2, dig: 3 } },
  ];
  it('career milestones counted from typed-in totals, firsts, double-double, awards — newest first', () => {
    const feed = achievementsFeed(lines, tiers, { pre_vbstat_k: 95 }, [{ type: { name: 'Team MVP' }, winners: [{ year: '2025' }] }]);
    const texts = feed.map((f) => f.text);
    expect(texts).toContain('Reached 100 career kills');
    expect(feed.find((f) => f.text === 'Reached 100 career kills')).toMatchObject({ matchId: 1, opp: 'A' }); // 95 + 9 = 104 in match 1
    expect(texts).toContain('First 10+ kills match (12)');
    expect(texts).toContain('First 10+ digs match (11)');
    expect(texts).toContain('First double-double');
    expect(texts).not.toContain('First triple-double');
    expect(texts).toContain('Team MVP (2025)');
    expect(feed[0].text).toBe('Team MVP (2025)'); // awards come first
  });
  it('awards: most prestigious first, then newest; milestones after', () => {
    const feed = achievementsFeed(lines, tiers, null, [
      { type: { name: 'Team MVP' }, winners: [{ year: '2025' }] },
      { type: { name: 'All-State' }, winners: [{ year: '2024' }, { year: '2025' }] },
    ]);
    const awards = feed.filter((f) => f.kind === 'award').map((f) => f.text);
    expect(awards).toEqual(['All-State (2025)', 'All-State (2024)', 'Team MVP (2025)']);
    expect(feed.slice(0, 3).every((f) => f.kind === 'award')).toBe(true);
  });
  it('no lines, no awards = empty', () => expect(achievementsFeed([], tiers, null)).toEqual([]));
});

import { fmtDate } from '../playerProfile';
describe('fmtDate', () => {
  it('ISO → m/d/yy without timezone shift', () => {
    expect(fmtDate('2026-09-08')).toBe('9/8/26');
    expect(fmtDate('2026-09-08T12:00:00.000Z')).toBe('9/8/26');
    expect(fmtDate(null)).toBe('—');
  });
});

import { gameHighTags } from '../playerProfile';
describe('gameHighTags', () => {
  const g1 = { rows: [{ _key: 1, k: 10, ace: 1 }, { _key: 2, k: 14, ace: 0 }, { _key: 3, k: 8, ace: 1 }] };
  const g2 = { rows: [{ _key: 4, k: 20 }, { _key: 5, k: 5 }, { _key: 6, k: 9 }] };
  it('career high beats season high; ties both tagged; zeros never tagged', () => {
    const t = gameHighTags([g1, g2]);
    expect(t['4|k']).toBe('CH');
    expect(t['2|k']).toBe('SH');
    expect(t['1|ace']).toBe('CH');
    expect(t['3|ace']).toBe('CH');
    expect(t['2|ace']).toBeUndefined();
    expect(t['5|k']).toBeUndefined();
  });
  it('needs 3+ games', () => {
    expect(gameHighTags([{ rows: [{ _key: 1, k: 5 }, { _key: 2, k: 3 }] }])).toEqual({});
  });
});

describe('splitGroups postseason', () => {
  it('adds Regular Season / Postseason only when playoffs exist', () => {
    const reg = [{ id: 1, match_type: 'reg-season' }, { id: 2, match_type: 'tourney' }];
    expect(splitGroups(reg).some(g => g.group === 'Postseason')).toBe(false);
    const g = splitGroups([...reg, { id: 3, match_type: 'ihsa-playoffs' }]).filter(x => x.group === 'Postseason');
    expect(g.map(x => [x.label, x.ids])).toEqual([['Regular Season', [1, 2]], ['Postseason', [3]]]);
  });
});

import { statChange, seasonSnapshot } from '../playerProfile';
describe('statChange vs last season', () => {
  const K = { key: 'k', fmt: 'int' };
  const HIT = { key: 'hit_pct', fmt: 'hit', min: { field: 'ta', value: 10 } };
  it('counting stats compared per set', () => {
    expect(statChange({ k: 40, sp: 10 }, { k: 60, sp: 20 }, K)).toEqual({ up: true, text: '+1.0/set' });
    expect(statChange({ k: 20, sp: 10 }, { k: 60, sp: 20 }, K)).toEqual({ up: false, text: '-1.0/set' });
  });
  it('hit % format, min attempts, and no change hidden', () => {
    expect(statChange({ hit_pct: 0.3, ta: 50, sp: 5 }, { hit_pct: 0.255, ta: 50, sp: 5 }, HIT)).toEqual({ up: true, text: '+.045' });
    expect(statChange({ hit_pct: 0.3, ta: 5, sp: 5 }, { hit_pct: 0.2, ta: 50, sp: 5 }, HIT)).toBeNull();
    expect(statChange({ k: 30, sp: 10 }, { k: 30, sp: 10 }, K)).toBeNull();
  });
  it('snapshot only compares to an earlier season and needs 6+ sets', () => {
    const past = [{ year: 2025, row: { k: 50, sp: 25 } }, { year: 2026, row: { k: 30, sp: 10 } }];
    const snap = (sp) => seasonSnapshot({ position: 'OH', pid: 1, current: { year: 2026, row: { k: 3 * sp, sp }, byId: null }, pastRows: past });
    expect(snap(10).stats[0].change).toEqual({ up: true, text: '+1.0/set' });
    expect(snap(5).stats[0].change).toBeNull();
  });
});

import { weekdayOf } from '../playerProfile';
describe('By Day of Week split', () => {
  it('reads the calendar day with no time-zone shift', () => {
    expect(weekdayOf('2026-12-07')).toBe('Monday');
    expect(weekdayOf('2026-12-08')).toBe('Tuesday');
    expect(weekdayOf('2026-12-12')).toBe('Saturday');
    expect(weekdayOf('2026-12-13')).toBe('Sunday');
    expect(weekdayOf('2024-02-29')).toBe('Thursday');
    expect(weekdayOf('2026-12-08T23:30:00Z')).toBe('Tuesday');
    expect(weekdayOf(null)).toBe(null);
    expect(weekdayOf('')).toBe(null);
  });
  it('groups matches by day, Monday first, and only shows days played', () => {
    const matches = [
      { id: 1, date: '2026-12-08', location: 'home' }, // Tue
      { id: 2, date: '2026-12-12', location: 'away' }, // Sat
      { id: 3, date: '2026-12-12', location: 'away' }, // Sat
      { id: 4, date: '2026-12-15', location: 'home' }, // Tue
      { id: 5, date: null, location: 'home' },         // no date → no day
    ];
    const days = splitGroups(matches).filter((g) => g.group === 'Weekday');
    expect(days.map((d) => d.label)).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
    expect(days.find((d) => d.label === 'Tuesday').ids).toEqual([1, 4]);
    expect(days.find((d) => d.label === 'Saturday').ids).toEqual([2, 3]);
    // computeSplits drops days with no sets played
    const contacts = [1, 2, 3, 4].map((mid) => ({ player_id: 7, match_id: mid }));
    const rows = computeSplits(contacts, matches, 7, (cs) => (cs.length ? { sp: cs.length, k: cs.length } : null));
    expect(rows.filter((r) => r.group === 'Weekday').map((r) => [r.label, r.mp])).toEqual([['Tuesday', 2], ['Saturday', 2]]);
  });
});

describe('splitGroups by month', () => {
  it('adds one split per month, oldest first, with the team record', () => {
    const ms = [
      { id: 3, date: '2026-10-02', our_sets_won: 1, opp_sets_won: 3 },
      { id: 1, date: '2026-09-01', our_sets_won: 3, opp_sets_won: 0 },
      { id: 2, date: '2026-09-20', our_sets_won: 3, opp_sets_won: 2 },
      { id: 4, date: '2026-10-10' }, // in progress: in the month, not the record
    ];
    const months = splitGroups(ms).filter((g) => g.group === 'Month');
    expect(months.map((g) => g.label)).toEqual(['September (2-0)', 'October (0-1)']);
    expect(months.map((g) => g.ids)).toEqual([[1, 2], [3, 4]]);
  });
  it('skips By Month when all games are in one month', () => {
    const ms = [{ id: 1, date: '2026-09-01' }, { id: 2, date: '2026-09-20' }];
    expect(splitGroups(ms).some((g) => g.group === 'Month')).toBe(false);
  });
});

describe('matchResult', () => {
  it('gives W/L with our sets first, blank when unknown or tied', () => {
    expect(matchResult(2, 1)).toEqual({ result: 'W', score: '2-1' });
    expect(matchResult(0, 2)).toEqual({ result: 'L', score: '0-2' });
    expect(matchResult(1, 1)).toEqual({ result: null, score: '' });
    expect(matchResult(null, null)).toEqual({ result: null, score: '' });
  });
});

describe('APR on the profile tables', () => {
  it('career APR weighs every pass equally; no passes = null; pre-app totals do not break it', () => {
    const base = { sp: 10, k: 0, ae: 0, ta: 0 };
    const { rows, career } = buildCareerTable([
      { year: 2025, row: { ...base, pa: 4, p1: 0, p2: 0, p3: 4 } },
      { year: 2026, row: { ...base, pa: 16, p1: 16, p2: 0, p3: 0 } },
    ], { pre_vbstat_k: 50 });
    expect(rows.map((r) => r.apr ?? null)).toEqual([null, 3, 1]);
    expect(career.apr).toBeCloseTo(28 / 20);
    expect(buildCareerTable([{ year: 2026, row: base }], null).career.apr).toBeNull();
  });
  it('a rotation where the player only passed still shows', () => {
    const rows = computeSplits([{ player_id: 7, match_id: 1, rotation_num: 3 }], [], 7,
      (cs) => (cs.length ? { sp: 0, pa: cs.length, apr: 2 } : null));
    expect(rows.map((r) => r.label)).toEqual(['Rotation 3']);
  });
});

describe('splitGroups same-day order', () => {
  it('Last 5 goes by start time when matches share a date', () => {
    const day = (id, match_time) => ({ id, date: '2026-09-12', match_time });
    const list = [day(1, '15:00'), day(2, '09:00'), day(3, '10:00'), day(4, '11:00'), day(5, '12:00'), day(6, '13:00')];
    expect(splitGroups(list).find((g) => g.label === 'Last 5').ids).toEqual([3, 4, 5, 6, 1]);
  });
});

describe('achievementsFeed same-day order', () => {
  it('gives a first to the earlier match when two share a date', () => {
    const line = (matchId, match_time, k) => ({ matchId, match_time, date: '2026-09-12', opp: 'X', stats: { k } });
    const feed = achievementsFeed([line(1, '15:00', 12), line(2, '09:00', 11)], {}, null);
    expect(feed.find((i) => i.kind === 'first').matchId).toBe(2);
  });
});
