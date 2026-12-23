import { describe, it, expect } from 'vitest';
import { matchesPlayed, milestoneWatch } from '../milestoneWatch';

const P = (id, extra = {}) => ({ id, name: `P${id}`, jersey_number: String(id), is_active: true, ...extra });
const set = (stats, played) => ({ stats, played });

describe('milestoneWatch', () => {
  it('counts each match a player recorded something in once', () => {
    expect(matchesPlayed([{ player_id: 1, match_id: 1 }, { player_id: 1, match_id: 1 }, { player_id: 1, match_id: 2 },
      { player_id: 2, match_id: 2, opponent_contact: true }, { player_id: null, match_id: 3 }])).toEqual({ 1: 2 });
  });
  it('shows how many are needed, including totals from before Vantage', () => {
    const [w] = milestoneWatch([P(1, { pre_vbstat_k: 300 })], set({ 1: { k: 188 } }, { 1: 20 }), set({ 1: { k: 100 } }, { 1: 10 }));
    expect(w).toMatchObject({ pid: 1, label: 'kills', total: 488, target: 500, need: 12, tonight: true });
  });
  it('separates tonight from a few matches away, and hides far-off ones', () => {
    const career = set({ 1: { k: 75 }, 2: { k: 60 }, 3: { k: 85 } }, { 1: 9, 2: 9, 3: 9 });
    const season = set({ 1: { k: 50 }, 2: { k: 50 }, 3: { k: 50 } }, { 1: 5, 2: 5, 3: 5 });
    expect(milestoneWatch([P(1), P(2), P(3)], career, season).map((w) => [w.pid, w.need, w.tonight, w.matches])).toEqual([
      [3, 15, true, 2], [1, 25, false, 3]]);
  });
  it('uses the career pace before the first match of the season', () => {
    expect(milestoneWatch([P(1)], set({ 1: { dig: 95 } }, { 1: 10 }), set({}, {}))[0]).toMatchObject({ need: 5, tonight: true });
  });
  it('moves on to the next tier once one is reached, and handles half blocks', () => {
    expect(milestoneWatch([P(1)], set({ 1: { blk_tot: 25 } }, { 1: 2 }), null)[0]).toMatchObject({ target: 50, need: 25 });
    expect(milestoneWatch([P(1)], set({ 1: { blk_tot: 23.5 } }, { 1: 10 }), null)[0].need).toBe(1.5);
  });
  it('leaves out archived or removed players and players with no matches', () => {
    const c = set({ 1: { k: 99 }, 2: { k: 99 }, 3: {} }, { 1: 9, 2: 9 });
    expect(milestoneWatch([P(1, { is_active: false }), P(2, { removed: true }), P(3, { pre_vbstat_k: 99 })], c, null)).toEqual([]);
  });
});
