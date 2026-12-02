import { describe, it, expect, vi } from 'vitest';
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => undefined }));
vi.mock('../../db/schema', () => ({ db: {} }));
const { trialStatsSentence } = await import('../../hooks/useTrialStats');

describe('trialStatsSentence', () => {
  it('joins non-zero items with commas and "and"', () => {
    expect(trialStatsSentence({ matches: 3, stats: 1240, players: 12, shots: 0 }))
      .toBe('3 matches, 1,240 stats and 12 player profiles');
  });
  it('singular forms and single item', () => {
    expect(trialStatsSentence({ matches: 1, stats: 0, players: 0, shots: 0 })).toBe('1 match');
    expect(trialStatsSentence({ matches: 1, stats: 1, players: 1, shots: 1 })).toBe('1 match, 1 stat, 1 player profile and 1 charted shot');
  });
  it('empty', () => {
    expect(trialStatsSentence({ matches: 0, stats: 0, players: 0, shots: 0 })).toBe('');
    expect(trialStatsSentence(null)).toBe('');
  });
});
