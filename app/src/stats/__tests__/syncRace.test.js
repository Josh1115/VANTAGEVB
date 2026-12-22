import { describe, it, expect, vi, beforeEach } from 'vitest';

const mem = {};
globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };

const snaps = [];
let nextSnapId = 1;
const table = () => ({ toArray: async () => [], count: async () => 1, toCollection: () => ({ toArray: async () => [] }) });
const autoBackups = {
  add: async (r) => { snaps.push({ ...r, id: nextSnapId++ }); },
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
const { executeMerge, parseMergePreviewFromData } = await import('../merge');

// Fake Supabase: a `backups` table holding one row + a file store.
// `bumpOnRead` simulates another device uploading between our full read and
// our write. `storageDown` simulates file storage not being set up yet.
function fakeSupabase({ row, bumpOnRead = 0, storageDown = false }) {
  const state = { row, reads: 0, metaReads: 0, writes: [], files: new Map(), uploads: 0 };
  const from = () => {
    const q = { filters: {} };
    q.select = (cols = '') => { q.cols = cols; return q; };
    q.eq = (k, v) => { q.filters[k] = v; return q; };
    q.maybeSingle = async () => {
      if (q.cols.includes('path:')) {
        state.metaReads++;
        return { data: state.row ? { created_at: state.row.created_at, path: state.row.payload?.storage_path ?? null } : null, error: null };
      }
      state.reads++;
      const snap = state.row ? { ...state.row } : null;
      if (state.reads <= bumpOnRead && state.row) state.row = { ...state.row, created_at: `other-${state.reads}` };
      return { data: snap, error: null };
    };
    q.single = async () => ({ data: state.row, error: null });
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
  const storage = {
    from: () => ({
      upload: async (path, blob) => {
        if (storageDown) return { error: { message: 'Bucket not found', statusCode: '404' } };
        state.uploads++; state.files.set(path, blob); return { error: null };
      },
      download: async (path) => (state.files.has(path)
        ? { data: state.files.get(path), error: null }
        : { data: null, error: { message: 'Object not found', status: 400 } }),
      remove: async (paths) => { for (const p of paths) state.files.delete(p); return { error: null }; },
    }),
  };
  return { client: { from, storage }, state };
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
  it('syncing afterwards never pushes out the copy made before redoing a set', async () => {
    snaps.length = 0;
    for (let i = 0; i < 3; i++) await saveLocalSnapshot('before_redo');
    for (let i = 0; i < 4; i++) await saveLocalSnapshot('before_sync');
    for (let i = 0; i < 7; i++) await saveLocalSnapshot('app_open');
    expect(snaps.filter((b) => b.label === 'before_redo')).toHaveLength(2);
    expect(snaps).toHaveLength(9);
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

describe('compressed cloud file', () => {
  beforeEach(() => { executeMerge.mockClear(); parseMergePreviewFromData.mockClear(); for (const k in mem) delete mem[k]; });

  it('uploads a gzip file and the row only holds a small pointer', async () => {
    const { client, state } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' } });
    await syncWithCloud(client, session);
    const ptr = state.row.payload;
    expect(ptr.storage_path).toMatch(/^u\/.+\.json\.gz$/);
    expect(ptr.encoding).toBe('gzip');
    expect(ptr.matches).toBeUndefined();
    expect(state.files.size).toBe(1);
  });

  it('a device reading the file gets the exact data back (round trip)', async () => {
    const { client, state } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' } });
    await syncWithCloud(client, session);
    for (const k in mem) delete mem[k]; // pretend this is another device
    state.row = { ...state.row, created_at: '2030-01-01T00:00:00.000Z' };
    await syncWithCloud(client, session);
    const got = parseMergePreviewFromData.mock.calls.at(-1)[0];
    expect(got.version).toBe(1);
    expect(Array.isArray(got.matches)).toBe(true);
  });

  it('old file is removed after a new one replaces it', async () => {
    const { client, state } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' } });
    await syncWithCloud(client, session);
    const first = state.row.payload.storage_path;
    mem.vbstat_coach_name = 'changed';
    await syncWithCloud(client, session);
    expect(state.files.size).toBe(1);
    expect(state.files.has(first)).toBe(false);
  });

  it('file storage not set up → falls back to the old inline row', async () => {
    const { client, state } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' }, storageDown: true });
    await syncWithCloud(client, session);
    expect(state.row.payload.storage_path).toBeUndefined();
    expect(Array.isArray(state.row.payload.matches)).toBe(true);
  });

  it('lost the race → our unused file is deleted', async () => {
    const { client, state } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' }, bumpOnRead: 99 });
    await expect(syncWithCloud(client, session)).rejects.toThrow(SYNC_RACE_MESSAGE);
    expect(state.files.size).toBe(0);
  });

  it('file vanished mid-download (other device replaced it) → re-reads and succeeds', async () => {
    const { client, state } = fakeSupabase({ row: { payload: { storage_path: 'u/gone.json.gz', encoding: 'gzip' }, created_at: 't1' } });
    const realMaybe = client.from;
    let n = 0;
    client.from = () => {
      const q = realMaybe();
      const ms = q.maybeSingle;
      q.maybeSingle = async () => {
        const r = await ms();
        if (!q.cols.includes('path:') && ++n === 1) state.row = { payload: { a: 1 }, created_at: 't2' };
        return r;
      };
      return q;
    };
    await syncWithCloud(client, session);
    expect(n).toBe(2);
    expect(state.writes).toEqual(['update']);
  });
});

describe('upload-only when just this device changed', () => {
  beforeEach(() => { executeMerge.mockClear(); for (const k in mem) delete mem[k]; });

  it('cloud unchanged since our last upload → no download, no merge, just upload', async () => {
    const { client, state } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' } });
    await syncWithCloud(client, session);
    const readsAfterFirst = state.reads;
    mem.vbstat_coach_name = 'changed';
    expect(await syncWithCloud(client, session)).toBe('synced');
    expect(state.reads).toBe(readsAfterFirst);
    expect(executeMerge).toHaveBeenCalledTimes(1);
    expect(state.writes).toEqual(['update', 'update']);
  });

  it('upload-only lost the race → falls back to a full download + merge', async () => {
    const { client, state } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' } });
    await syncWithCloud(client, session);
    mem.vbstat_coach_name = 'changed';
    // another device uploads right after our quick check
    const realFrom = client.from;
    client.from = () => {
      const q = realFrom();
      const ms = q.maybeSingle;
      q.maybeSingle = async () => { const r = await ms(); if (q.cols.includes('path:')) state.row = { ...state.row, created_at: 'other' }; return r; };
      return q;
    };
    await syncWithCloud(client, session);
    expect(executeMerge).toHaveBeenCalledTimes(2);
    expect(state.writes).toEqual(['update', 'update']);
  });

  it('returns "unchanged" when nothing changed', async () => {
    const { client } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' } });
    await syncWithCloud(client, session);
    expect(await syncWithCloud(client, session)).toBe('unchanged');
  });
});

describe('double tap / two buttons', () => {
  beforeEach(() => { executeMerge.mockClear(); for (const k in mem) delete mem[k]; });
  it('a second sync while one is running joins it instead of starting another', async () => {
    const { client, state } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' } });
    const a = syncWithCloud(client, session);
    const b = syncWithCloud(client, session);
    expect(a).toBe(b);
    await Promise.all([a, b]);
    expect(executeMerge).toHaveBeenCalledTimes(1);
    expect(state.writes).toEqual(['update']);
  });
});

describe('progress steps', () => {
  beforeEach(() => { for (const k in mem) delete mem[k]; });
  it('reports checking → downloading → merging → uploading', async () => {
    const { client } = fakeSupabase({ row: { payload: { a: 1 }, created_at: 't1' } });
    const steps = [];
    await syncWithCloud(client, session, { onProgress: (s) => steps.push(s) });
    expect(steps).toEqual(['checking', 'downloading', 'merging', 'uploading']);
  });
});
