/**
 * Taps that land while the previous stat is still being saved. The pretend
 * database takes 10 ms per write, so "right away" really is mid-save.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const tables = {}; const fail = new Set(); let nextId = 0;
  const wait = () => new Promise((r) => setTimeout(r, 10));
  const db = {};
  for (const name of ['contacts', 'rallies', 'substitutions', 'sets', 'timeouts', 'matches']) {
    const rows = tables[name] = new Map();
    db[name] = {
      add:    async (r) => { await wait(); if (fail.has(name)) throw new Error('full'); rows.set(++nextId, { ...r }); return nextId; },
      get:    async (id) => rows.get(id),
      delete: async (id) => { await wait(); rows.delete(id); },
      update: async (id, p) => { await wait(); Object.assign(rows.get(id) ?? {}, p); },
    };
  }
  return { tables, fail, db };
});
vi.mock('../../db/schema', () => ({ db: h.db }));
vi.mock('../../store/uiStore', () => ({ useUiStore: { getState: () => ({ showToast: vi.fn() }) } }));
vi.mock('../../utils/storage', () => ({
  getIntStorage: () => NaN, getBoolStorageDefaultTrue: () => false, STORAGE_KEYS: {},
}));

import { useMatchStore } from '../matchStore';

const store  = () => useMatchStore.getState();
const settle = () => new Promise((r) => setTimeout(r, 80));
const types  = () => store().actionHistory.map((a) => a.type);
const rows   = (t) => [...h.tables[t].values()];

const kill = () => {
  const s = store();
  store().addPoint('us');
  return store().recordContact({
    player_id: 10, action: 'attack', result: 'kill', _causedPoint: 'us',
    rally_number: s.rallyCount, rotation_num: s.rotationNum, serve_side: s.serveSide,
  });
};
const block = async () => { await store().tapHblk(10); return store().tapHblk(11); };

beforeEach(() => {
  h.fail.clear();
  Object.values(h.tables).forEach((t) => t.clear());
  store().resetMatch();
  store().setMatch(1, 1, 1, 'best_of_3', 15);
  store().setLineup(Array.from({ length: 6 }, (_, i) => ({
    position: i + 1, serveOrder: i + 1, playerId: i + 10, playerName: `P${i}`, jersey: String(i), positionLabel: 'OH',
  })));
});

describe('UNDO tapped while the stat is still saving', () => {
  it.each([
    ['opponent stat',  () => store().addOppPoint('K')],
    ['our kill',       kill],
    ['rotation error', () => store().recordHomeRotError()],
    ['shared block',   block],
  ])('%s: point and stat both go', async (_, tap) => {
    tap();
    await Promise.resolve(); await Promise.resolve();
    expect(store().ourScore + store().oppScore).toBe(1);
    await store().undoLast();
    await settle();
    expect([store().ourScore, store().oppScore]).toEqual([0, 0]);
    expect(rows('contacts')).toEqual([]);
    expect(rows('rallies')).toEqual([]);
    expect(store().committedContacts).toEqual([]);
    expect(types()).toEqual([]);
  });

  it('timeout: only the timeout goes, not the point before it', async () => {
    await kill(); await settle();
    store().useTimeout('us');
    await store().undoLast();
    await settle();
    expect(store().ourTimeouts).toBe(0);
    expect(rows('timeouts')).toEqual([]);
    expect(store().ourScore).toBe(1);
    expect(types()).toEqual(['contact', 'point_us']);
  });
});

describe('next stat tapped while the last one is still saving', () => {
  it('undo takes them off one at a time, newest first', async () => {
    store().addOppPoint('K');
    kill();
    await settle();
    expect(types()).toEqual(['contact', 'point_us', 'opp_contact', 'point_them']);
    await store().undoLast(); await settle();
    expect([store().ourScore, store().oppScore]).toEqual([0, 1]);
    expect(rows('contacts').map((c) => c.opponent_contact)).toEqual([true]);
    await store().undoLast(); await settle();
    expect([store().ourScore, store().oppScore]).toEqual([0, 0]);
    expect(rows('contacts')).toEqual([]);
  });

  it('a point tapped while a pass saves leaves the next rally ready to serve', async () => {
    store().recordContact({ player_id: 10, action: 'pass', result: '3' });
    store().addPoint('us');
    await settle();
    expect(store().rallyPhase).toBe('pre_serve');
  });
});

describe('a stat that fails to save', () => {
  it.each([['opponent stat', () => store().addOppPoint('K'), 'point_them'], ['shared block', block, 'point_us']])(
    '%s: keeps the point, and undo still removes it', async (_, tap, point) => {
      h.fail.add('contacts');
      await tap(); await settle();
      expect(types()).toEqual([point]);
      await store().undoLast();
      expect(store().ourScore + store().oppScore).toBe(0);
    });
});

describe('"Sub used" tag', () => {
  const sub = (out, inn, opts) => store().substitutePlayer(out, { id: inn, name: `P${inn}`, jersey_number: String(inn), position: 'OH' }, undefined, opts);

  it('tags both players when the starter comes back after a rotation', async () => {
    await sub(12, 30);
    await store().addPoint('them');
    await store().addPoint('us'); // side-out: everyone rotates
    await sub(30, 12);
    expect(store().exhaustedPlayerIds).toEqual([30, 12]);
    await store().undoLast();
    expect(store().exhaustedPlayerIds).toEqual([]);
  });

  it('a lineup fix uses nobody up', async () => {
    await sub(12, 30, { isCorrection: true });
    await sub(30, 12);
    expect(store().exhaustedPlayerIds).toEqual([]);
    expect(store().subsUsed).toBe(1);
  });
});

it('correctSetScore ignores a tie', async () => {
  h.tables.sets.set(1, { our_score: 25, opp_score: 20, winner: 'us' });
  await store().correctSetScore(1, 25, 25);
  expect(rows('sets')[0]).toEqual({ our_score: 25, opp_score: 20, winner: 'us' });
});
