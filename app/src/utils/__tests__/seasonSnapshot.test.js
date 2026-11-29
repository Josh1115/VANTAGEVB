import { describe, it, expect } from 'vitest';
import { seasonSnapshot, snapshotStatsFor } from '../playerProfile';

const me = { sp: 52, k: 186, hit_pct: 0.284, ta: 400, ace: 22, dig: 140, ast: 5, blk: 12.5, pa: 0 };
const mate = { sp: 50, k: 200, hit_pct: 0.3, ta: 420, ace: 10, dig: 150, ast: 3, blk: 3 };

describe('seasonSnapshot', () => {
  it('shows current-season totals with team ranks', () => {
    const s = seasonSnapshot({ position: 'OH', pid: 1, current: { year: 2026, row: me, byId: { 1: me, 2: mate }, matchesPlayed: 18, record: { w: 14, l: 4 } } });
    expect(s.title).toBe('2026 Season Stats');
    expect(s.last).toBe(false);
    expect(s.sub).toBe('18 MP · 52 SETS · TEAM 14-4');
    expect(s.stats.map((x) => [x.label, x.value, x.rank])).toEqual([
      ['KILLS', '186', 2], ['HIT %', '+0.284', 2], ['ACES', '22', 1], ['DIGS', '140', 2],
    ]);
  });
  it('falls back to last season with no ranks when current has no sets', () => {
    const s = seasonSnapshot({ position: 'MB', pid: 1, current: { year: 2026, row: null, byId: {} }, pastRows: [{ year: 2024, row: mate }, { year: 2025, row: me }, { year: 2026, row: null }] });
    expect(s.title).toBe('2025 Season Stats');
    expect(s.last).toBe(true);
    expect(s.stats.find((x) => x.label === 'BLOCKS').value).toBe('12.5');
    expect(s.stats.every((x) => x.rank == null)).toBe(true);
  });
  it('returns null with no stats anywhere', () => {
    expect(seasonSnapshot({ position: 'S', pid: 1, current: { year: 2026, row: null } })).toBe(null);
  });
  it('picks stats by position', () => {
    expect(snapshotStatsFor('S')[0].label).toBe('ASSISTS');
    expect(snapshotStatsFor('L')[1].label).toBe('PASS');
  });
});
