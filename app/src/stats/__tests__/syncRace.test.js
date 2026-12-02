import { describe, it, expect, vi, beforeEach } from 'vitest';

const mem = {};
globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };

const snaps = [];
const table = () => ({ toArray: async () => [], count: async () => 1, toCollection: () => ({ toArray: async () => [] }) });
const autoBackups = {
  add: async (r) => { snaps.push({ ...r, id: snaps.length + 1 }); },
  orderBy: () => ({ toArray: async () => [...snaps] }),
  bulkDelete: async (ids) => { for (const id of ids) snaps.splice(snaps.findIndex((b) => b.id === id), 1); },
};
vi.mock('../../db/schema', () => ({ db: new Proxy({}, { get: (_, k) => (k === 'tables' ? [] : k === 'auto_backups' ? autoBackups : table()) }) }));
vi.mock('../../utils/supabase', () => ({ supabase: {} }));
vi.mock('../merge', () => ({
  parseMergePreviewFromData: vi.fn(async () => ({ valid: true, conflicts: [] })),
  executeMerge: vi.fn(async () => {}),
  autoSyncDecision: vi.fn(),
  tombstoneKeyForMatch: vi.fn(),
  isMatchTombstoneOutdated: vi.fn(),
  dedupeLocalMatches: vi.fn(async () => {}),
}));
vi.mock('../queries', () => ({ cascadeDeleteMatchRow: vi.fn() }));

const { syncWithCloud, SYNC_RACE_MESSAGE, saveLocalSnapshot, SYNC_TIMEOUT_RETRY_MS } = await import('../backup');
const { executeMerge } = await import('../merge');

// Fake Supabase `backups` table holding one row; `bumpOnRead` simulates another
// device uploading between our read and our write.
function fakeSupabase({ row, bumpOnRead = 0 }) {
  const state = { row, reads: 0, writes: [] };
  const from = () => {
    const q = { filters: {} };
    q.select = () => q;
    q.eq = (k, v) => { q.filters[k] = v; return q; };
    q.maybeSingle = async () => {
      state.reads++;
      const snap = state.row ? { ...state.row } : null;
      if (state.reads <= bumpOnRead && state.row) state.row = { ...state.row, created_at: `other-${state.reads}` };
      return { data: snap, error: null };
    };
    q.insert = async (r) => {
      if (state.row) return { error: { code: '23505' } };
      state.row = r; state.writes.push('insert'); return { error: null };
    };
    q.update = (r) => {
      q.then = (res) => {
        const hit = state.row && state.row.created_at === q.filters.created_at;
        if (hit) { state.row = r; state.writes.push('update'); }
        return Promise.resolve({ data: hit ? [{ user_id: 'u' }] : [], error: null }).then(res);
      };
      return q;
    };
    q.upsert = async (r) => { state.row = r; state.writes.push('upsert'); return { error: null }; };
    return q;
  };
  return { client: { from }, state };
}
const session = { user: { id: 'u' } };

describe('syncWithCloud optimistic lock', () => {
  beforeEach(() => { executeMerge.mockClear(); for (const k in mem) delete mem[k]; });

  it('saves when nobody else uploaded', async () => {
    const { client, state } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' } });
    await syncWithCloud(client, session);
    expect(state.writes).toEqual(['update']);
    expect(executeMerge).toHaveBeenCalledTimes(1);
  });

  it('another device uploaded mid-sync → re-pull, merge again, then save', async () => {
    const { client, state } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' }, bumpOnRead: 1 });
    await syncWithCloud(client, session);
    expect(state.reads).toBe(2);
    expect(executeMerge).toHaveBeenCalledTimes(2);
    expect(state.writes).toEqual(['update']);
  });

  it('gives up after 3 lost races without overwriting', async () => {
    const { client, state } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' }, bumpOnRead: 99 });
    await expect(syncWithCloud(client, session)).rejects.toThrow(SYNC_RACE_MESSAGE);
    expect(state.writes).toEqual([]);
  });

  it('no cloud row yet → insert', async () => {
    const { client, state } = fakeSupabase({ row: null });
    await syncWithCloud(client, session);
    expect(state.writes).toEqual(['insert']);
  });
});

describe('safety snapshot before sync', () => {
  beforeEach(() => { for (const k in mem) delete mem[k]; });
  it('takes a BEFORE SYNC copy once per sync, even when retrying', async () => {
    snaps.length = 0;
    const { client } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' }, bumpOnRead: 1 });
    await syncWithCloud(client, session);
    expect(snaps.map((b) => b.label)).toEqual(['before_sync']);
  });
  it('keeps only the newest 2 safety copies and never prunes match-end saves for them', async () => {
    snaps.length = 0;
    for (let i = 0; i < 5; i++) await saveLocalSnapshot('match_end');
    for (let i = 0; i < 4; i++) await saveLocalSnapshot('before_sync');
    expect(snaps.filter((b) => b.label === 'match_end')).toHaveLength(5);
    expect(snaps.filter((b) => b.label === 'before_sync')).toHaveLength(2);
  });
});

describe('skip when nothing changed', () => {
  beforeEach(() => { executeMerge.mockClear(); for (const k in mem) delete mem[k]; });

  it('second sync with no changes anywhere does no merge and no upload', async () => {
    const { client, state } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' } });
    await syncWithCloud(client, session);
    expect(state.writes).toEqual(['update']);
    // Supabase hands timestamps back as "+00:00", not "Z"
    state.row.created_at = state.row.created_at.replace('Z', '+00:00');
    await syncWithCloud(client, session);
    expect(state.writes).toEqual(['update']);
    expect(executeMerge).toHaveBeenCalledTimes(1);
  });

  it('a change on this device → full sync again', async () => {
    const { client, state } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' } });
    await syncWithCloud(client, session);
    mem.vbstat_coach_name = 'New Coach';
    await syncWithCloud(client, session);
    expect(state.writes).toEqual(['update', 'update']);
  });

  it('another device uploaded since → full sync again', async () => {
    const { client, state } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' } });
    await syncWithCloud(client, session);
    state.row = { ...state.row, created_at: '2030-01-01T00:00:00.000Z' };
    await syncWithCloud(client, session);
    expect(state.writes).toEqual(['update', 'update']);
    expect(executeMerge).toHaveBeenCalledTimes(2);
  });

  it('last-synced time changing by itself does not count as a change', async () => {
    const { client, state } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' } });
    await syncWithCloud(client, session);
    mem.vbstat_last_cloud_sync = String(Date.now());
    await syncWithCloud(client, session);
    expect(state.writes).toEqual(['update']);
  });
});

describe('server timeout retry', () => {
  beforeEach(() => { executeMerge.mockClear(); for (const k in mem) delete mem[k]; SYNC_TIMEOUT_RETRY_MS.splice(0, 9, 1, 1); });

  it('retries after a timeout and then succeeds', async () => {
    const { client, state } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' } });
    executeMerge.mockImplementationOnce(async () => { throw Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' }); });
    await syncWithCloud(client, session);
    expect(state.writes).toEqual(['update']);
    expect(executeMerge).toHaveBeenCalledTimes(2);
  });

  it('gives up after 2 retries and shows the timeout error', async () => {
    const { client, state } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' } });
    executeMerge.mockImplementation(async () => { throw Object.assign(new Error('timeout'), { code: '57014' }); });
    await expect(syncWithCloud(client, session)).rejects.toThrow('timeout');
    expect(executeMerge).toHaveBeenCalledTimes(3);
    expect(state.writes).toEqual([]);
    executeMerge.mockImplementation(async () => {});
  });

  it('other errors are not retried', async () => {
    const { client } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' } });
    executeMerge.mockImplementationOnce(async () => { throw new Error('boom'); });
    await expect(syncWithCloud(client, session)).rejects.toThrow('boom');
    expect(executeMerge).toHaveBeenCalledTimes(1);
  });
});
