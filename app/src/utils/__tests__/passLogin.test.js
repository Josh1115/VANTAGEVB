import { beforeEach, describe, expect, it, vi } from 'vitest';

const s = vi.hoisted(() => ({ session: null, from: vi.fn(), rpc: vi.fn() }));
vi.mock('../supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: s.session }, error: null }) },
    from: s.from,
    rpc: s.rpc,
  },
}));
vi.mock('../storage', () => ({
  STORAGE_KEYS: new Proxy({}, { get: (_, k) => k }),
  getStorageItem: () => null,
  setStorageItem: vi.fn(),
}));

import { loadPasses } from '../passApi';

describe('loadPasses and the login', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    s.from.mockReturnValue({ select: () => ({ eq: async () => ({ data: [{ id: 'p1' }], error: null }) }) });
  });

  it('does not ask the server when the login is dead', async () => {
    s.session = null;
    expect(await loadPasses('u1')).toBeNull();
    expect(s.from).not.toHaveBeenCalled();
    expect(s.rpc).not.toHaveBeenCalled();
  });

  it('still loads passes with a good login', async () => {
    s.session = { access_token: 't' };
    expect(await loadPasses('u1')).toEqual([{ id: 'p1' }]);
  });
});
