// Second math review (2026-12-29): one check per error found.
import { describe, it, expect } from 'vitest';
import { computeServingPoints, computeSetTrends, computePlayerWPA } from '../engine';
import { computeAttackByPosition } from '../attackByPosition';
import { scoutNoteView } from '../../utils/scoutNotes';
import { notEnoughToGrade, ratedPasses } from '../../utils/reportCardGrades';
import { fmtPassRating, calcAPR } from '../formatters';

describe('second math review', () => {
  it('auto rotation notes are shown as OUR rotation, others are left alone', () => {
    expect(scoutNoteView({ id: 1, type: 'rotation_strength', value: 'R1 held us to 42% SR (5/12)' }))
      .toEqual({ id: 1, type: 'our_rotation_low', value: 'Our Rotation 1: 42% sideout (5/12)' });
    expect(scoutNoteView({ type: 'rotation_weakness', value: 'R6 — we sideout 100% (4/4)' }))
      .toEqual({ type: 'our_rotation_high', value: 'Our Rotation 6: 100% sideout (4/4)' });
    const typed = { type: 'rotation_strength', value: 'R2 has their best server' };
    expect(scoutNoteView(typed)).toBe(typed);
  });

  it('attack by position counts hitters who left the floor, and shares add to 100%', () => {
    const atk = (player_id, result, x = {}) => ({ action: 'attack', player_id, result, ...x });
    const rows = computeAttackByPosition(
      [atk(1, 'kill'), atk(2, 'error'), atk(3, 'in_play'), atk(4, 'kill', { count: 2 }), atk(9, 'kill'), atk(1, 'kill', { opponent_contact: true })],
      { 1: 'OH', 2: 'OH', 3: 'MB', 4: 'RS' });
    const by = Object.fromEntries(rows.map((r) => [r.cat, r]));
    expect([by.OUTSIDE.ta, by.OUTSIDE.k, by.OUTSIDE.ae]).toEqual([2, 1, 1]);
    expect(by.OPPOSITE.ta).toBe(2);
    expect(by.OTHER.ta).toBe(1);
    expect(rows.reduce((t, r) => t + r.pct, 0)).toBeCloseTo(1);
    expect(computeAttackByPosition([], {}).map((r) => r.cat)).not.toContain('OTHER');
  });

  it('receptions with no rating give a blank, never a 0 or a grade', () => {
    const cs = Array.from({ length: 25 }, () => ({ action: 'pass', result: 'unrated', set_id: 1, player_id: 5 }));
    expect(computeSetTrends(cs, [{ id: 1, set_number: 1 }])[0].APR).toBeNull();
    expect(notEnoughToGrade('Passing', { pa: 25, p0: 0, p1: 0, p2: 0, p3: 0 })).toBe('0 of 20 rated passes');
    expect(notEnoughToGrade('Passing', { pa: 25, p0: 1, p1: 4, p2: 10, p3: 10 })).toBeNull();
    expect(ratedPasses({ pa: 25, p3: 3 })).toBe(3);
  });

  it('practice pass rating is rounded to two places', () => {
    expect(fmtPassRating(calcAPR([3, 1, 1]))).toBe('1.67');
    expect(fmtPassRating(calcAPR([]))).toBe('—');
  });

  it('serving points and serve-error charges follow the player who served', () => {
    const r = (n, w, s) => ({ set_id: 1, rally_number: n, serve_side: 'us', point_winner: w, server_player_id: s, our_score: 0, opp_score: 0 });
    const sv = (n, p, result = 'in') => ({ match_id: 1, set_id: 1, rally_number: n, action: 'serve', result, player_id: p });
    expect(computeServingPoints([r(0, 'us', 7), r(1, 'us', 7), r(2, 'us', null), r(3, 'them', 7)], [sv(0, 8), sv(2, 8), sv(3, 8)])).toEqual({ 7: 1, 8: 2 });
    expect(computeServingPoints([r(0, 'us', 7)])).toEqual({ 7: 1 });
    const wpa = computePlayerWPA([sv(0, 8, 'error')], [r(0, 'them', 7)], { p: 0.5, q: 0.5 }, { 1: { match_id: 1, set_number: 1, format: 'best_of_3' } });
    expect(Object.keys(wpa)).toEqual(['8']);
  });
});
