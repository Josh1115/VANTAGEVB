import { describe, it, expect, vi } from 'vitest';
vi.mock('../../db/schema', () => ({ db: {} }));
const { playedTo15, wpaSetInfo } = await import('../engine');
const set = (our_score, opp_score, status = 'complete') => ({ id: 1, match_id: 1, set_number: 3, status, our_score, opp_score });

describe('playedTo15', () => {
  it('goes by the real score when it only fits one target, whatever was saved', () => {
    for (const saved of [15, 25, undefined]) {
      for (const [a, b] of [[15, 13], [14, 16], [8, 15], [20, 18]]) expect(playedTo15(set(a, b), saved)).toBe(true);
      for (const [a, b] of [[25, 14], [22, 25], [25, 23], [24, 26]]) expect(playedTo15(set(a, b), saved)).toBe(false);
    }
  });
  it('uses the saved setting when the score was stopped early, or is not final', () => {
    for (const s of [set(13, 11), set(16, 12), set(0, 0), set(15, 9, 'in_progress'), undefined]) {
      expect(playedTo15(s, 15)).toBe(true);
      expect(playedTo15(s, 25)).toBe(false);
      expect(playedTo15(s, undefined)).toBe(true);
    }
  });
});

it('WPA only treats the deciding set as short', () => {
  const m = [{ id: 1, format: 'best_of_3', last_set_score: 25 }];
  expect(wpaSetInfo(m, [set(14, 16)])[1].short).toBe(true);
  expect(wpaSetInfo(m, [{ ...set(14, 16), set_number: 2 }])[1].short).toBe(false);
  expect(wpaSetInfo([{ ...m[0], last_set_score: 15 }], [set(25, 20)])[1].short).toBe(false);
});
