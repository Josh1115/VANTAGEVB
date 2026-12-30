import { projectionLength } from '../projection';
import { teamRank, seasonSnapshot, splitGroups } from '../../utils/playerProfile';
import { describe, it, expect } from 'vitest';
import { buildPosGroups } from '../../components/stats/panels/OffenseBalanceChart';
import { overallLetter } from '../../utils/reportCardGrades';
import { computePlayerStats } from '../engine';
import { VER_TIERS, WVER_TIERS } from '../../components/stats/verTiers';
import { newestSeasonFirst, seasonProgress } from '../../utils/seasonSummary';
import { countRecord, winRate, fmtRecord } from '../../utils/matchResult';
import { programSummary } from '../../utils/historySummary';
import { seasonRecordPills } from '../../utils/seasonUtils';

describe('math review 4', () => {
  it('offense balance counts right side hitters with opposites', () => {
    const stats = { 1: { ta: 10, k: 5, ae: 1 }, 2: { ta: 10, k: 3, ae: 1 }, 3: { ta: 2, k: 1, ae: 0 } };
    const groups = buildPosGroups(stats, { 1: 'RS', 2: 'OPP', 3: 'S' });
    expect(groups.map((g) => [g.pos, g.ta, g.k])).toEqual([['OPP', 20, 8], ['Other', 2, 1]]);
    expect(groups[0].hit_pct).toBeCloseTo(0.3);
  });
});

describe('ties', () => {
  const m = (us, them) => ({ our_sets_won: us, opp_sets_won: them });
  const season = [...Array(10).fill(m(2, 0)), ...Array(5).fill(m(0, 2)), m(1, 1)];
  it('a split match is a tie, not a loss, and half a win', () => {
    const rec = countRecord(season);
    expect(rec).toEqual({ wins: 10, losses: 5, ties: 1 });
    expect(winRate(rec)).toBeCloseTo(0.65625);
    expect(fmtRecord(10, 5, 1)).toBe('10–5–1');
    expect(programSummary(1, { ...rec, total: 16 })).toBe('1 season · 10–5–1 all-time');
  });
  it('nothing changes without ties', () => {
    expect(fmtRecord(10, 5, 0)).toBe('10–5');
    expect(winRate({ wins: 10, losses: 5 })).toBeCloseTo(10 / 15);
    expect(winRate({ wins: 0, losses: 0 })).toBeNull();
  });
  it('season badges use the same win rate', () => {
    const pills = seasonRecordPills([
      { key: 'a', year: 2025, wins: 10, losses: 5, ties: 1 }, { key: 'b', year: 2024, wins: 10, losses: 6 },
    ]);
    expect(pills.a).toContain('Best Win %');
    expect(pills.a).toContain('Fewest Losses');
  });
});

describe('VER and newest season', () => {
  it('each score is graded on its own scale', () => {
    const cs = Array.from({ length: 18 }, (_, i) => ({
      match_id: 1, set_id: 1 + (i % 3), rally_number: i, player_id: 1, action: 'attack',
      result: i < 4 ? 'kill' : i < 7 ? 'error' : 'in_play',
    }));
    const row = computePlayerStats(cs, 3, { 1: 'OH' })[1];
    expect(row.ver).toBeCloseTo(row.ver_raw * 2.7);
    const tier = (tiers, v) => tiers.find((t) => v >= t.min).label;
    for (const [raw, pos] of [[1.43, 2.7], [1.91, 4.75], [1.5, 4.75]]) {
      expect(['LOW', 'AVG', 'GOOD']).toContain(tier(WVER_TIERS, raw * pos));
    }
    expect(tier(WVER_TIERS, 9.05)).toBe('GOOD');
    expect(tier(VER_TIERS, 9.05)).toBe('ELITE'); // the old, wrong grade
  });
  it('newest season goes by year, not by which was added last', () => {
    const sorted = [{ id: 1, year: 2026 }, { id: 2, year: 2024 }, { id: 3, year: '2025' }].sort(newestSeasonFirst);
    expect(sorted.map((s) => s.id)).toEqual([1, 3, 2]);
  });
});

describe('season progress and overall grade', () => {
  it('progress counts regular season and tourney matches only', () => {
    const m = (match_type, status) => ({ match_type, status });
    expect(seasonProgress([m('reg-season', 'complete'), m('tourney', 'scheduled'), m('exhibition', 'complete'), m('ihsa-playoffs', 'complete')], 'complete'))
      .toEqual({ completed: 1, total: 2 });
  });
  it('straight letters average to the same letter', () => {
    expect([4, 3, 2, 1, 0].map(overallLetter)).toEqual(['A', 'B', 'C', 'D', 'F']);
    expect([3.8, 3.4, 2.6, 2.2, 1.6].map(overallLetter)).toEqual(['A-', 'B+', 'B-', 'C+', 'C-']);
    expect(overallLetter(null)).toBe('—');
  });
});

describe('projection, ties and pass rank on the player page', () => {
  it('projection length never falls below matches already played', () => {
    expect([20, 35, 40].map((n) => projectionLength(35, n))).toEqual([35, 35, 40]);
  });
  it('ties show in the team record and month labels', () => {
    const row = { sp: 10, k: 5 };
    expect(seasonSnapshot({ position: 'OH', pid: 1, current: { year: 2026, row, byId: { 1: row }, matchesPlayed: 3, record: { w: 1, l: 1, t: 1 } } }).sub).toContain('TEAM 1-1-1');
    const m = (id, date, a, b) => ({ id, date, our_sets_won: a, opp_sets_won: b, status: 'complete' });
    const labels = splitGroups([m(1, '2026-09-01', 1, 1), m(2, '2026-09-02', 2, 0), m(3, '2026-10-01', 2, 0)]).map((g) => g.label);
    expect(labels).toContain('September (1-0-1)');
    expect(labels).toContain('October (1-0)');
  });
  it('pass rank needs 10 rated passes, not 10 receptions', () => {
    const apr = { key: 'apr', fmt: 'dec2', min: { field: 'rated', value: 10 } };
    const byId = { 1: { sp: 5, pa: 10, p3: 1, apr: 3 }, 2: { sp: 5, pa: 12, p2: 12, apr: 2 } };
    expect(teamRank(byId, 1, apr)).toBeNull();
    expect(teamRank(byId, 2, apr)).toBe(1);
  });
});
