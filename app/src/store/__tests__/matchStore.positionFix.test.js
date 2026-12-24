/**
 * Position fixes that must survive UNDO and a reload, and UNDO/points tapped while
 * a sub, assist or opponent block is still being saved (10 ms per write).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const tables = {}; const fail = new Set(); let nextId = 0;
  const wait = () => new Promise((r) => setTimeout(r, 10));
  const query = (m, list) => ({
    filter: (f) => query(m, () => list().filter(f)),
    toArray: async () => list().map((r) => ({ ...r })),
    delete: async () => { list().forEach((r) => m.delete(r.id)); },
  });
  const db = {};
  for (const name of ['contacts', 'rallies', 'substitutions', 'sets', 'timeouts', 'matches', 'lineups']) {
    const m = tables[name] = new Map();
    db[name] = {
      add:    async (r) => { await wait(); if (fail.has(name)) throw new Error('full'); m.set(++nextId, { ...r, id: nextId }); return nextId; },
      delete: async (id) => { await wait(); m.delete(id); },
      update: async (id, p) => { await wait(); if (m.has(id)) m.set(id, { ...m.get(id), ...p }); },
      where:  (k) => ({ equals: (v) => query(m, () => [...m.values()].filter((r) => r[k] === v)) }),
    };
  }
  return { tables, fail, db };
});
vi.mock('../../db/schema', () => ({ db: h.db }));
vi.mock('../../store/uiStore', () => ({ useUiStore: { getState: () => ({ showToast: vi.fn() }) } }));
vi.mock('../../utils/storage', () => ({
  getIntStorage: () => NaN, getBoolStorageDefaultTrue: () => false, STORAGE_KEYS: {},
}));

import { useMatchStore, reconstructSetState } from '../matchStore';

const store   = () => useMatchStore.getState();
const settle  = () => new Promise((r) => setTimeout(r, 60));
const rows    = (t) => [...h.tables[t].values()];
const POS     = ['OH', 'MB', 'S', 'OH', 'MB', 'RS'];
const player  = (id, position) => ({ id, name: `P${id}`, jersey_number: String(id), position });
const byId    = Object.fromEntries([...POS.map((p, i) => player(10 + i, p)), player(16, 'L'), player(17, 'OH')].map((p) => [p.id, p]));
const base    = (labelOf) => POS.map((p, i) => ({
  position: i + 1, serveOrder: i + 1, playerId: 10 + i, playerName: `P${10 + i}`, jersey: String(10 + i), positionLabel: labelOf(10 + i, p),
}));
const reload  = () => reconstructSetState({
  setRow: h.tables.sets.get(1), allSets: rows('sets'), rallies: rows('rallies'), timeoutRows: [], subRows: rows('substitutions'),
  baseLineup: base((id) => rows('lineups').find((r) => r.player_id === id).position_label),
  baseRotation: 1, playersById: byId, format: 'best_of_3', lastSetScore: 15, libero1Id: 16, libero2Id: null,
});
const court     = (s) => s.lineup.map((sl) => `${sl.playerId}:${sl.positionLabel}`).join(' ');
const labelOf   = (s, id) => s.lineup.find((sl) => sl.playerId === id)?.positionLabel;
const sameAfterReload = () => {
  const r = reload();
  expect(court(r)).toBe(court(store()));
  expect(r.liberoOnCourt).toBe(store().liberoOnCourt);
  expect(r.rotationNum).toBe(store().rotationNum);
};

beforeEach(() => {
  h.fail.clear();
  Object.values(h.tables).forEach((t) => t.clear());
  h.tables.sets.set(1, { id: 1, match_id: 1, set_number: 1, status: 'in_progress', serving_first: 'them' });
  POS.forEach((p, i) => h.tables.lineups.set(500 + i, { id: 500 + i, set_id: 1, player_id: 10 + i, position_label: p }));
  store().resetMatch();
  store().setMatch(1, 1, 1, 'best_of_3', 15);
  store().setLineup(base((_, p) => p), 1);
  store().setLibero(16, 'P16', '16');
  useMatchStore.setState({ serveSide: 'them' });
});

describe('position fix', () => {
  it('stays when an earlier point is undone', async () => {
    await store().addPoint('us');
    store().setPositionLabel(13, 'RS'); await settle();
    await store().undoLast();
    expect(labelOf(store(), 13)).toBe('RS');
    sameAfterReload();
  });

  it('stays when the player comes back through an undone sub', async () => {
    store().setPositionLabel(13, 'RS'); await settle();
    await store().substitutePlayer(13, byId[17]);
    await store().undoLast();
    expect(labelOf(store(), 13)).toBe('RS');
    sameAfterReload();
  });

  it('survives a reload for a starter who went out and came back', async () => {
    await store().substitutePlayer(13, byId[17]);
    await store().substitutePlayer(17, byId[13]);
    store().setPositionLabel(13, 'RS'); await settle();
    expect(labelOf(reload(), 13)).toBe('RS');
    sameAfterReload();
  });

  it('on the libero survives a reload, and they still count as the libero', async () => {
    await store().swapLibero(byId[16], 4);
    store().setPositionLabel(16, 'DS'); await settle();
    expect(reload().liberoOnCourt).toBe(true);
    sameAfterReload();
    for (const side of ['us', 'them', 'us']) await store().addPoint(side); // rotates them toward the front row
    await settle();
    sameAfterReload();
  });

  it('on a player with a libero queued for them survives the swap in and out', async () => {
    await store().swapLibero(byId[16], 1); // front row: queued only
    store().setPositionLabel(11, 'OPP'); await settle();
    sameAfterReload();
    await store().addPoint('us'); await settle(); // 11 rotates to serve, libero in
    expect(store().liberoOnCourt).toBe(true);
    await store().swapLibero(byId[16]); await settle();
    expect(labelOf(store(), 11)).toBe('OPP');
    sameAfterReload();
  });
});

describe('tapped while a sub is still saving', () => {
  it('a side-out point keeps its rotation', async () => {
    const sub = store().substitutePlayer(11, byId[17]);
    store().addPoint('us');
    expect(await sub).toBe(true); await settle();
    expect(store().lineup[0].playerId).toBe(17);
    sameAfterReload();
  });

  it('UNDO takes the sub back, not the point before it', async () => {
    await store().addPoint('us');
    const sub = store().substitutePlayer(12, byId[17]);
    await store().undoLast();
    await sub; await settle();
    expect([store().ourScore, store().subsUsed]).toEqual([1, 0]);
    expect(rows('substitutions')).toEqual([]);
    sameAfterReload();
  });

  it('a sub that fails to save is taken back off the court', async () => {
    h.fail.add('substitutions');
    expect(await store().substitutePlayer(12, byId[17])).toBe(false);
    expect(store().lineup.map((sl) => sl.playerId)).toEqual([10, 11, 12, 13, 14, 15]);
    expect([store().subsUsed, store().subPairs, store().actionHistory]).toEqual([0, {}, []]);
  });
});

describe('UNDO right after the pop-up closes', () => {
  const attack = (result, side) => {
    const s = store();
    store().addPoint(side);
    return store().recordContact({
      player_id: 10, action: 'attack', result, _causedPoint: side,
      rally_number: s.rallyCount, rotation_num: s.rotationNum, serve_side: s.serveSide,
    });
  };

  it.each([0, 5, 15])('leaves no assist or opponent block behind (%i ms)', async (gap) => {
    for (const [result, side, finish] of [
      ['kill',  'us',   (id) => store().finishKill(id, { killType: 'tip', assistId: 12 })],
      ['error', 'them', (id) => store().finishAttackError(id, { errorType: 'blk' })],
    ]) {
      const id = await attack(result, side); await settle();
      const done = finish(id);
      await new Promise((r) => setTimeout(r, gap));
      await store().undoLast();
      await done; await settle();
      expect(rows('contacts')).toEqual([]);
      expect(store().committedContacts).toEqual([]);
      expect(rows('rallies')).toEqual([]);
    }
  });

  it('without an UNDO both stats are saved', async () => {
    const k = await attack('kill', 'us');
    await store().finishKill(k, { assistId: 12 });
    const e = await attack('error', 'them');
    await store().finishAttackError(e, { errorType: 'blk' });
    expect(rows('contacts').map((c) => c.result).sort()).toEqual(['assist', 'error', 'kill', 'solo']);
    expect(store().committedContacts).toHaveLength(4);
  });
});
