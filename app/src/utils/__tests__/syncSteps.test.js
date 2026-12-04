import { describe, it, expect, beforeEach } from 'vitest';

const store = {};
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};
const { shouldShowSyncSteps, markSyncStepsSeen } = await import('../syncSteps');

describe('sync steps pop-up limit', () => {
  beforeEach(() => { for (const k of Object.keys(store)) delete store[k]; });

  it('shows the first 3 times, then stops', () => {
    for (let i = 0; i < 3; i++) { expect(shouldShowSyncSteps()).toBe(true); markSyncStepsSeen(false); }
    expect(shouldShowSyncSteps()).toBe(false);
  });

  it("stops right away with Don't show this again", () => {
    expect(shouldShowSyncSteps()).toBe(true);
    markSyncStepsSeen(true);
    expect(shouldShowSyncSteps()).toBe(false);
  });
});
