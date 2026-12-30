import { describe, it, expect } from 'vitest';
import { scoreTimeline } from '../scoreFlow';
import { playerFaults } from '../playerFaults';
import { computePlayerStats, computePointQuality } from '../engine';
import { buildCareerTable, computeSplits } from '../../utils/playerProfile';

const c = (o) => ({ match_id: 1, set_id: 1, rally_number: 0, player_id: 1, ...o });
const season = [{ year: 2026, row: { sp: 50, k: 150, ae: 0, ta: 300 } }];
const kps = (pre) => buildCareerTable(season, pre).career.kps;

describe('math review 3', () => {
  it('timeout graph plays the sets in order', () => {
    const rs = [[9, 'us'], [4, 'them']].flatMap(([set_id, point_winner]) => [0, 1, 2].map((rally_number) => ({ set_id, rally_number, point_winner })));
    const line = (nums) => scoreTimeline(rs, nums).map((p) => `${p.us}-${p.opp}`).join(' ');
    expect(line({ 9: 1, 4: 2 })).toBe('0-0 1-0 2-0 3-0 3-1 3-2 3-3'); // by set number, not by id
    expect(line()).toBe('0-0 0-1 0-2 0-3 1-3 2-3 3-3');
    expect(scoreTimeline([])).toHaveLength(1);
  });

  it('splits count the matches the player was in', () => {
    const matches = [1, 2, 3, 4].map((id) => ({ id, location: 'home', date: `2026-09-0${id}` }));
    const rows = computeSplits([c({ action: 'attack', result: 'kill' })], matches, 1, (cs) => computePlayerStats(cs)[1]);
    expect(rows.find((r) => r.label === 'Season').mp).toBe(1);
  });

  it('player faults match every point given away, plus blocked swings and aces', () => {
    const cs = [
      c({ action: 'error', result: 'double' }), c({ action: 'error', result: 'lift' }), c({ action: 'error', result: 'net' }),
      c({ action: 'dig', result: 'freeball', dig_rating: 0 }), c({ action: 'dig', result: 'freeball', dig_rating: 2 }),
      c({ action: 'serve', result: 'error' }), c({ action: 'attack', result: 'error', error_type: 'blk' }), c({ action: 'attack', result: 'error' }),
      c({ action: 'pass', result: '0' }), c({ action: 'set', result: 'ball_handling_error' }), c({ action: 'freeball_receive', result: 'free_ball_error' }),
    ];
    expect(playerFaults(computePlayerStats(cs)[1])).toBe(10);
    expect(computePointQuality(cs).conceded).toBe(10);
  });

  it('career HIT% leaves out kills from before the app', () => {
    const hit = (pre, rows = season) => buildCareerTable(rows, pre).career.hit_pct;
    expect(hit({ pre_vbstat_k: 500 })).toBe(0.5);
    expect(hit({ pre_vbstat_k: 500, pre_vbstat_sp: 100 })).toBe(0.5);
    expect(hit(null)).toBe(0.5);
    expect(hit({ pre_vbstat_k: 500 }, [])).toBe(null);
  });

  it('career K/S needs both old kills and old sets', () => {
    expect(kps({ pre_vbstat_k: 500 })).toBe(3);
    expect(kps({ pre_vbstat_k: 500, pre_vbstat_sp: '' })).toBe(3);
    expect(kps({ pre_vbstat_sp: 100 })).toBe(3);
    expect(kps({ pre_vbstat_k: 350, pre_vbstat_sp: 50 })).toBe(5);
    expect(kps({ pre_vbstat_k: 0, pre_vbstat_sp: 50 })).toBe(1.5);
    expect(kps(null)).toBe(3);
    expect(buildCareerTable(season, { pre_vbstat_k: 500 }).career.k).toBe(650);
  });
});
