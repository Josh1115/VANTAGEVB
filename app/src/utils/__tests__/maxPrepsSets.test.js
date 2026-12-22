import { describe, it, expect } from 'vitest';
import { setsByPlayer, withNoStatPlayers } from '../maxPreps';
import { buildMaxPrepsText } from '../../stats/export';

const sets = [1, 2, 3].map((id) => ({ id, status: 'complete' }));
const start = (set_id, ...pids) => pids.map((player_id) => ({ set_id, player_id }));
const run = (o) => setsByPlayer({ sets, lineups: [], subs: [], contacts: [], ...o });

describe('MaxPreps sets per player', () => {
  it('counts only the sets a player started or subbed into, once each', () => {
    expect(run({
      lineups: [...start(1, 10, 11), ...start(2, 10), ...start(3, 10)],
      subs: [{ set_id: 2, player_out: 10, player_in: 12 }, { set_id: 2, player_out: 12, player_in: 10 }],
    })).toEqual({ 10: 3, 11: 1, 12: 1 });
  });
  it('counts a libero who came in with no stat', () => {
    expect(run({ subs: [{ set_id: 1, player_out: 10, player_in: 20, libero_swap: true, auto_swap: true }] })[20]).toBe(1);
  });
  it('a lineup mistake gives the set to the right player', () => {
    const fix = { set_id: 1, player_out: 10, player_in: 11, is_correction: true };
    expect(run({ lineups: start(1, 10), subs: [fix] })).toEqual({ 11: 1 });
    // ...unless the player taken out really recorded something
    expect(run({ lineups: start(1, 10), subs: [fix], contacts: [{ set_id: 1, player_id: 10 }] })).toEqual({ 10: 1, 11: 1 });
  });
  it('two players swapping spots by correction both keep the set', () => {
    expect(run({ lineups: start(1, 10, 11), subs: [
      { set_id: 1, player_out: 10, player_in: 11, is_correction: true },
      { set_id: 1, player_out: 11, player_in: 10, is_correction: true },
    ] })).toEqual({ 10: 1, 11: 1 });
  });
  it('ignores opponent taps, empty spots and sets not played', () => {
    expect(setsByPlayer({ sets: [...sets, { id: 4, status: 'scheduled' }], lineups: [...start(4, 10), ...start(1, 0, null)],
      subs: [], contacts: [{ set_id: 1, player_id: 5, opponent_contact: true }] })).toEqual({});
  });
  it('a video correction does not add a set, but a stat means at least 1', () => {
    const vc = (player_id) => ({ set_id: 1, player_id, source: 'video_correction' });
    expect(run({ lineups: start(2, 10), contacts: [vc(10), vc(11)] })).toEqual({ 10: 1, 11: 1 });
  });
  it('writes each player\'s own sets, and zeros for players with no stats', () => {
    const counts = { 10: 1, 11: 3, 99: 2 }; // 99 is no longer on the roster
    const names = { 10: 'Emma', 11: 'Ana' };
    const rows = withNoStatPlayers({ 10: { k: 6, ta: 9 } }, counts, names);
    const lines = buildMaxPrepsText(rows, names, { 10: '4', 11: '7' }, counts, 'team-id').split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[2].split('|').slice(0, 8)).toEqual(['4', '1', '0', '0', '0', '0', '9', '6']);
    expect(lines[3]).toBe(['7', '3', ...Array(17).fill('0')].join('|'));
  });
});
