import { describe, it, expect, vi, beforeEach } from 'vitest';

let saved = null;
vi.mock('../../utils/storage', async (orig) => ({
  ...(await orig()),
  getStorageItem: (_k, fallback) => saved ?? fallback,
}));
const { accentHex } = await import('../useSettingsStorage');

describe('accentHex (Us line color on score timelines)', () => {
  beforeEach(() => { saved = null; });
  it('defaults to orange', () => { expect(accentHex()).toBe('#e8530b'); });
  it('uses the chosen accent', () => { saved = 'blue'; expect(accentHex()).toBe('#3b82f6'); });
  it('unknown value falls back to orange', () => { saved = 'nope'; expect(accentHex()).toBe('#e8530b'); });
});
