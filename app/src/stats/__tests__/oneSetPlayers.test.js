import { describe, it, expect } from 'vitest';
import { computeMatchPlayers, computePQ, computePlayerStats } from '../engine';

// Two sets, 25-15 each. Player 1 gets our kills, player 2 makes our errors.
const rallies = [], contacts = [];
for (const set_id of [1, 2]) for (let i = 0; i < 40; i++) {
  const us = i % 8 < 5;
  rallies.push({ set_id, rally_number: i, serve_side: i % 2 ? 'us' : 'them', point_winner: us ? 'us' : 'them' });
  contacts.push({ match_id: 1, set_id, rally_number: i, player_id: us ? 1 : 2, action: 'attack', result: us ? 'kill' : 'error' });
}
const positions = { 1: 'MB', 2: 'OH' };
const pq = computePQ(rallies);
const one = (id) => computeMatchPlayers(contacts.filter((c) => c.set_id === id), rallies.filter((r) => r.set_id === id), 1, positions, pq).players;
const all = computeMatchPlayers(contacts, rallies, 2, positions, pq).players;

describe('one set of a match', () => {
  it('keeps the position weighting', () => {
    expect(one(1)[1].pos_label).toBe('MB');
    expect(one(1)[1].pos_mult).toBe(all[1].pos_mult);
    expect(one(1)[1].ver).toBeCloseTo(all[1].ver); // both sets are identical
    expect(computePlayerStats(contacts, 2)[1].pos_label).toBeNull();
  });
  it('has WPA, and the sets add up to the match', () => {
    for (const pid of [1, 2]) expect(one(1)[pid].wpa + one(2)[pid].wpa).toBeCloseTo(all[pid].wpa);
  });
});
