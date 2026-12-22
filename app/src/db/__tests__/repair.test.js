import { describe, it, expect, vi, beforeEach } from 'vitest';

const log = [];
let deleteResult = () => Promise.resolve();
vi.mock('dexie', () => ({ default: { delete: (name) => { log.push(`delete ${name}`); return deleteResult(); } } }));
vi.mock('../schema', () => ({ db: { name: 'VBAPPv2_coach1', close: () => log.push('close') } }));

const makeStorage = (o) => ({ getItem: (k) => o[k] ?? null, setItem: (k, v) => { o[k] = String(v); }, removeItem: (k) => { delete o[k]; } });
const session = {}, local = {};
globalThis.sessionStorage = makeStorage(session);
globalThis.localStorage = makeStorage(local);
const PENDING = 'vbstat_db_restore_pending';
const { clearDamagedDb, OTHER_TAB_MESSAGE } = await import('../repair');
const { friendlySyncError } = await import('../../utils/syncErrorMessage');

beforeEach(() => {
  log.length = 0; deleteResult = () => Promise.resolve();
  for (const o of [session, local]) for (const k in o) delete o[k];
});

describe('clearDamagedDb', () => {
  it("clears this coach's own database, not the old shared one, and remembers to restore", async () => {
    await clearDamagedDb({ teams: [{ id: 1 }] });
    expect(log).toEqual(['close', 'delete VBAPPv2_coach1']);
    expect(local[PENDING]).toBe('VBAPPv2_coach1');
  });
  it('touches nothing when the cloud copy is empty or missing', async () => {
    for (const p of [undefined, {}, { teams: [] }]) await expect(clearDamagedDb(p)).rejects.toThrow(/Nothing on this device was changed/);
    expect(log).toEqual([]);
    expect(local[PENDING]).toBeUndefined();
  });
  it('gives up with a clear reason when another tab holds the database', async () => {
    deleteResult = () => new Promise(() => {});
    const e = await clearDamagedDb({ teams: [{ id: 1 }] }, 5).catch((x) => x);
    expect(friendlySyncError(e, 'Restore failed')).toBe(`Restore failed: ${OTHER_TAB_MESSAGE}`);
  });
});

describe('open state', () => {
  let s;
  beforeEach(async () => { vi.resetModules(); s = await import('../openState'); });
  it('first failure reloads once; second shows the repair screen', () => {
    const reload = vi.fn(), seen = vi.fn();
    s.dbOpenFailed(new Error('x'), reload);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(s.getRepairState()).toBe(null);
    s.subscribeRepairState(seen);
    s.dbOpenFailed(new Error('still broken'), reload);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(s.getRepairState()).toMatchObject({ kind: 'damaged', error: { message: 'still broken' } });
    expect(seen).toHaveBeenCalled();
  });
  it('a good open resets the retry for next time', () => {
    const reload = vi.fn();
    s.dbOpenFailed(new Error('x'), reload); s.dbOpened('db', 1); s.dbOpenFailed(new Error('x'), reload);
    expect(reload).toHaveBeenCalledTimes(2);
  });
  it('finishes an interrupted restore, only for that coach and only when empty', () => {
    s.markRestorePending('coachA');
    s.dbOpened('coachB', 0);
    expect(s.getRepairState()).toBe(null);
    s.dbOpened('coachA', 0);
    expect(s.getRepairState()).toEqual({ kind: 'restoring' });
    s.clearRestorePending();
    expect(s.getRepairState()).toBe(null);
    s.markRestorePending('coachA');
    s.dbOpened('coachA', 3); // old data opened after all: keep it
    expect(s.getRepairState()).toBe(null);
    expect(local[PENDING]).toBeUndefined();
  });
});
