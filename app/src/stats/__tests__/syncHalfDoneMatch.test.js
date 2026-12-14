// Bug C: a device that synced mid-match must not keep (and re-upload) its
// half-done copy once the game was finished on another device.
import { describe, it, expect, vi } from 'vitest';
vi.mock('../../db/schema', () => ({ db: {} }));
vi.mock('../queries', () => ({ cascadeDeleteMatchRow: () => {} }));
import { autoSyncDecision } from '../merge';

const copy = (status, contactCount, updatedAt) => ({ status, contactCount, updatedAt });
const T1 = '2026-10-04T15:00:00.000Z'; // iPad syncs between sets
const T2 = '2026-10-04T17:30:00.000Z'; // iPad finishes the match
const T3 = '2026-10-04T16:00:00.000Z';

describe('the 4-step scenario', () => {
  // 1-2: iPad syncs mid-match at T1, computer picks up the half-done copy (120 taps).
  const computer = copy('in_progress', 120, T1);
  it('3-4: computer syncs after the iPad finished → takes the finished match', () => {
    expect(autoSyncDecision({ current: computer, imported: copy('complete', 310, T2) })).toBe('replace');
  });
  it('mid-match progress from the other device (more taps, saved later) is taken too', () => {
    expect(autoSyncDecision({ current: computer, imported: copy('in_progress', 200, T3) })).toBe('replace');
  });
});

describe('a match being scored here stays protected', () => {
  const scoringHere = copy('in_progress', 250, T2);
  it('older cloud copy with fewer taps → keep', () => {
    expect(autoSyncDecision({ current: scoringHere, imported: copy('in_progress', 120, T1) })).toBe('keep');
  });
  it('cloud copy saved later but with FEWER taps → keep (never lose taps)', () => {
    expect(autoSyncDecision({ current: scoringHere, imported: copy('complete', 100, '2026-10-05T00:00:00.000Z') })).toBe('keep');
  });
  it('more taps but not saved later → keep', () => {
    expect(autoSyncDecision({ current: scoringHere, imported: copy('complete', 300, T1) })).toBe('keep');
  });
  it('same taps, both half-done, cloud newer → keep (nothing gained)', () => {
    expect(autoSyncDecision({ current: scoringHere, imported: copy('in_progress', 250, '2026-10-05T00:00:00.000Z') })).toBe('keep');
  });
  it('a finished match here is never replaced', () => {
    expect(autoSyncDecision({ current: copy('complete', 300, T1), imported: copy('complete', 400, T2) })).toBe('keep');
  });
});
