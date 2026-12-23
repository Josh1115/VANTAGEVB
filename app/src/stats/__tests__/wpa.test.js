import { describe, it, expect } from 'vitest';
import { computePlayerWPA, computePQ, wpaSetInfo } from '../engine';

const match = { id: 9, format: 'best_of_3' };
const wins = (seq) => {
  const rallies = [], contacts = [];
  [...seq].forEach((c, i) => {
    const w = c === 'u' ? 'us' : 'them';
    rallies.push({ set_id: 1, rally_number: i, serve_side: i ? (seq[i - 1] === 'u' ? 'us' : 'them') : 'us', point_winner: w });
    contacts.push({ set_id: 1, match_id: 9, rally_number: i, player_id: w === 'us' ? 1 : 2, action: 'attack', result: w === 'us' ? 'kill' : 'error' });
  });
  return [contacts, rallies];
};
const wpa = (seq, set) => computePlayerWPA(...wins(seq), computePQ(wins(seq)[1]), wpaSetInfo([match], [{ id: 1, match_id: 9, set_number: 1, status: 'complete', ...set }]));
const total = (o) => Object.values(o).reduce((n, p) => n + p.wpa, 0);

describe('WPA', () => {
  it('a set being played at 18-12 is a set to 25, not over at 15', () => {
    const w = wpa('u'.repeat(6) + 'ut'.repeat(12), { status: 'in_progress' });
    expect(w[2].wpa).toBeGreaterThan(-1);
    expect(total(w)).toBeLessThan(0.6);
  });
  it('the latest point of a set being played does not decide the set', () => {
    expect(wpa('ututu', { status: 'in_progress' })[1].wpa).toBeLessThan(0.3);
  });
  it('winning and losing a finished set differ by exactly one set win', () => {
    const run = (seq) => total(computePlayerWPA(...wins(seq), computePQ([]), wpaSetInfo([match], [{ id: 1, match_id: 9, set_number: 1, status: 'complete' }])));
    const won = run('ut'.repeat(19) + 'uuuuuu'), lost = run('tu'.repeat(19) + 'tttttt');
    expect(won).toBeGreaterThan(0); expect(lost).toBeLessThan(0);
    expect(won - lost).toBeCloseTo(1);
  });
  it('knows which sets go to 15', () => {
    const info = (m, n) => wpaSetInfo([{ ...match, ...m }], [{ id: 1, match_id: 9, set_number: n, status: 'complete' }])[1].short;
    expect(info({}, 3)).toBe(true);
    expect(info({}, 2)).toBe(false);
    expect(info({ last_set_score: 25 }, 3)).toBe(false);
    expect(info({ format: 'best_of_5' }, 3)).toBe(false);
    expect(info({ format: 'best_of_5' }, 5)).toBe(true);
  });
});
