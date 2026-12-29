import { describe, it, expect, afterEach, vi } from 'vitest';
import { computeISvsOOS, computeXKByPassRating, pickMetricVal } from '../engine';
import { inSystemMin, inSystemLabels } from '../inSystem';

const c = (rally_number, timestamp, action, result, extra) => ({ set_id: 1, rally_number, timestamp, action, result: String(result), rotation_num: 1, player_id: 7, ...extra });
const rallies = [1, 2, 3, 4].map((n) => ({ set_id: 1, rally_number: n, point_winner: 'us', our_rotation: 1 }));
const contacts = [
  // 3 pass, hit gets dug; our 1 dig, hit gets dug; our 3 dig, kill
  c(1, 1, 'pass', 3), c(1, 2, 'attack', 'attempt'), c(1, 3, 'dig', 'success', { dig_rating: 1 }), c(1, 4, 'attack', 'attempt'),
  c(1, 5, 'dig', 'success', { dig_rating: 3 }), c(1, 6, 'attack', 'kill'),
  // 2 pass, kill
  c(2, 1, 'pass', 2), c(2, 2, 'attack', 'kill'),
  // free ball rated 2, hitting error, then an unrated dig and a kill
  c(3, 1, 'dig', 'freeball', { dig_rating: 2 }), c(3, 2, 'attack', 'error'), c(3, 3, 'dig', 'success'), c(3, 4, 'attack', 'kill'),
  // 3 pass never hit; the kill comes off the 1 dig, so it isn't a P3 kill
  c(4, 1, 'pass', 3), c(4, 2, 'dig', 'success', { dig_rating: 1 }), c(4, 3, 'attack', 'kill'),
];
const setTo = (pass, dig) => vi.stubGlobal('localStorage', { getItem: (k) => (k === 'vbstat_in_system_min' ? pass : dig) });
const split = () => { const { total: t, byRotation } = computeISvsOOS(contacts, rallies); expect(byRotation[1].is.ta).toBe(t.is.ta); return [t.is.ta, t.is.k, t.oos.ta, t.oos.k, t.p3.ta, t.unrated]; };

describe('in system: every hit is judged by the pass or dig before it', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('defaults to 3s only, also when the saved value is junk', () => {
    for (const v of [null, '3', 'x']) { setTo(v, v); expect(inSystemMin()).toEqual({ pass: 3, dig: 3 }); expect(split()).toEqual([2, 1, 4, 2, 1, 1]); }
    expect(inSystemLabels()).toEqual({ is: '3 pass or dig', oos: '1–2 pass or dig' });
  });
  it('passes and digs are set separately; P3 and unrated never move', () => {
    setTo('2', '3'); expect(split()).toEqual([3, 2, 3, 1, 1, 1]);
    expect(inSystemLabels()).toEqual({ is: '2–3 pass, 3 dig', oos: '1 pass, 1–2 dig' });
    setTo('3', '2'); expect(split()).toEqual([3, 1, 3, 2, 1, 1]);
    setTo('2', '2'); expect(split()).toEqual([4, 2, 2, 1, 1, 1]);
    expect(pickMetricVal('isOos_p3', 'ta', { isOos: computeISvsOOS(contacts, rallies) })).toBe(1);
  });
  it('a match with no saved rally winners still counts hits, just not win %', () => {
    setTo('3', '3');
    const t = computeISvsOOS(contacts, []).total;
    expect([t.is.ta, t.is.k, t.is.win_pct]).toEqual([2, 1, null]);
    expect(computeISvsOOS(contacts, rallies.slice(0, 1)).total.is.win_pct).toBe(1);
  });
  it('the P3 box counts only hits straight off a 3 pass', () => {
    expect(computeXKByPassRating(contacts)[7]).toMatchObject({ xk3_ta: 1, xk3_k: 0, xk2_ta: 1, xk2_k: 1, xk1_ta: 0 });
  });
});
