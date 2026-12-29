// One test per error found in the 2026-12-29 math review, so none of them can come back.
import { describe, it, expect, vi } from 'vitest';
vi.mock('../../db/schema', () => ({ db: {} }));
const e = await import('../engine');
const { buildSetRecap } = await import('../lineupBoard');

let t = 0;
const c = (rally, action, result, x = {}) => ({ set_id: 1, match_id: 1, player_id: 7, rally_number: rally, rotation_num: 1, timestamp: ++t, action, result, ...x });
const opp = (rally, action, result) => c(rally, action, result, { player_id: null, opponent_contact: true });
const r = (n, serve_side, point_winner, our_rotation = 1) => ({ set_id: 1, rally_number: n, serve_side, point_winner, our_rotation, server_player_id: 7 });
const fix = (action, result, count = 1) => c(0, action, result, { synthetic: true, source: 'video_correction', count });
const typed = (action, result, count = 1) => c(0, action, result, { synthetic: true, count });

describe('math review', () => {
  it('1. two even teams each see about 50%, and the two sides add up to 100%', () => {
    const { pAlpha, pBeta, qAlpha, qBeta } = e.computePQ([]);
    const set = (o, p, side) => e.computeSetWinProbUncertain(pAlpha, pBeta, qAlpha, qBeta, o, p, side);
    const match = e.computeMatchWinProb(set(0, 0, 'us'), set(0, 0, 'them'), 0, 0, 2);
    expect(match).toBeGreaterThan(0.48);
    expect(match).toBeLessThan(0.52);
    expect(set(12, 9, 'us') + set(9, 12, 'them')).toBeCloseTo(1, 2);
    expect(e.calibrateMatchWinProb).toBeUndefined();
  });

  it('2. set trends only count our plays', () => {
    const cs = [c(0, 'attack', 'kill'), c(1, 'attack', 'error'), c(2, 'attack', 'attempt'), c(3, 'attack', 'attempt'),
      opp(4, 'attack', 'kill'), opp(5, 'attack', 'kill'), opp(6, 'serve', 'error'), fix('attack', 'kill', 2)];
    expect(e.computeSetTrends(cs, [{ id: 1, set_number: 1 }])[0]).toMatchObject({ 'K%': 50, 'HIT%': 33, 'SE%': 0 });
  });

  it('4. typed-in receptions count as receptions but have no pass rating', () => {
    const real = [c(1, 'pass', '2'), c(2, 'pass', '1')];
    for (const old of [typed('pass', 'unrated', 20), typed('pass', '3', 20)]) { // new way, and how it used to be saved
      expect(e.computeTeamStats([...real, old])).toMatchObject({ pa: 22, p3: 0, apr: 1.5, pp_pct: 0 });
      expect(e.computeTeamStats([old])).toMatchObject({ pa: 20, apr: null, ver_raw: 0 });
    }
    expect(e.computeTeamStats([fix('pass', '3', 2)])).toMatchObject({ pa: 2, p3: 2, apr: 3 }); // corrections are rated
  });

  it('5. WPA charges setting errors, drops and unplayable free balls to the player', () => {
    for (const bad of [c(0, 'set', 'ball_handling_error'), c(0, 'freeball_receive', 'free_ball_error'), c(0, 'dig', 'freeball', { dig_rating: 0 })]) {
      const wpa = e.computePlayerWPA([bad], [r(0, 'them', 'them'), r(1, 'them', 'us')]);
      expect(wpa[7].wpa).toBeLessThan(0);
      expect(wpa[7].wpa_count).toBe(1);
    }
  });

  it('6. video corrections never join the first rally of the set', () => {
    const cs = [c(0, 'pass', '3'), c(0, 'attack', 'kill')];
    const rs = [r(0, 'them', 'us')];
    const more = [...cs, fix('dig', 'success'), fix('attack', 'error'), fix('attack', 'kill')];
    for (const f of [e.computeISvsOOS, e.computeTransitionAttack, e.computeDigToKill, e.computePointPaths, e.computePlayerWPA]) {
      expect(f(more, rs)).toEqual(f(cs, rs));
    }
    expect(e.computeRallyHistogram(more)).toEqual(e.computeRallyHistogram(cs));
    expect(e.computeTeamStats(more).k).toBe(2); // but they still count in the totals
    const set = { id: 1, set_number: 1, our_score: 1, opp_score: 0 };
    expect(buildSetRecap([...cs, fix('pass', '1')], rs, set).battle.byPass.bad.n).toBe(0);
  });

  it('7. a blocked hit is how THEY scored, not our error', () => {
    const cs = [c(0, 'attack', 'error', { error_type: 'blk' }), opp(0, 'block', 'solo'), c(1, 'attack', 'error', { error_type: 'ob' })];
    const { sp, so } = e.computePointPaths(cs, [r(0, 'us', 'them'), r(1, 'them', 'them')]);
    expect(sp).toMatchObject({ opp_kill: 1, our_err: 0 });
    expect(so).toMatchObject({ opp_kill: 0, our_err: 1 });
  });

  it('8. a free ball rated 0 is a Given point and earns no VER', () => {
    const zero = c(0, 'dig', 'freeball', { dig_rating: 0 });
    expect(e.computePointQuality([zero]).given).toMatchObject({ free0: 1, total: 1 });
    expect(e.computeTeamStats([zero])).toMatchObject({ ver_raw: 0, fb_dig: 1 });
    expect(e.computeTeamStats([c(0, 'dig', 'freeball', { dig_rating: 2 })]).ver_raw).toBe(0.5);
  });

  it('9. a kill off a later free ball is not credited to the earlier dig', () => {
    const cs = [c(0, 'dig', 'success'), c(0, 'attack', 'attempt'), c(0, 'dig', 'freeball'), c(0, 'attack', 'kill')];
    expect(e.computeDigToKill(cs, [r(0, 'us', 'us')]).team).toMatchObject({ dg: 1, dg_k: 0 });
  });
});
