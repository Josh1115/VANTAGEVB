// Things a coach does live that have no row of their own must survive a reload.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const setRow = { id: 1, set_number: 1, serving_first: 'us' };
let subs = [], rallies = [], nextId = 1;
vi.mock('../../db/schema', () => {
  const rows = (get, put) => ({
    add: async (r) => { const id = nextId++; put([...get(), { ...r, id }]); return id; },
    delete: async (id) => { put(get().filter((r) => r.id !== id)); },
    where: () => ({ equals: () => ({ filter: (f) => ({ delete: async () => put(get().filter((r) => !f(r))) }) }) }),
  });
  return { db: {
    sets: { update: async (_id, patch) => { Object.assign(setRow, patch); } },
    substitutions: rows(() => subs, (v) => { subs = v; }),
    rallies: rows(() => rallies, (v) => { rallies = v; }),
  } };
});
const mem = {};
globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; }, removeItem: (k) => { delete mem[k]; } };
const { useMatchStore, reconstructSetState } = await import('../matchStore');

const pos = ['S', 'OH', 'MB', 'OPP', 'OH', 'MB', 'L', 'L'];
const byId = Object.fromEntries(pos.map((position, i) => [i + 1, { id: i + 1, name: `P${i + 1}`, jersey_number: String(i + 1), position }]));
const base = [1, 2, 3, 4, 5, 6].map((id) => ({ position: id, serveOrder: id, playerId: id, playerName: `P${id}`, jersey: String(id), positionLabel: pos[id - 1] }));
const S = () => useMatchStore.getState();
const reloaded = (libero2Id = null) => reconstructSetState({ setRow, allSets: [setRow], rallies, timeoutRows: [], subRows: subs, baseLineup: base, baseRotation: 1, playersById: byId, format: 'best_of_3', lastSetScore: 15, libero1Id: 7, libero2Id });
const court = (st) => st.lineup.map((sl) => sl.playerId).join();

beforeEach(() => {
  subs = []; rallies = []; for (const k of ['libero_pending', 'manual_rotation']) delete setRow[k];
  S().resetMatch(); S().setLineup(base, 1); S().setLibero(7, 'P7', '7'); S().setMatch(1, 1, 1, 'best_of_3', 15);
});

describe('reload mid-set', () => {
  it('keeps ROT FWD / ROT BACK tapped before the next point', async () => {
    S().rotateForward();
    expect(reloaded().rotationNum).toBe(2);
    expect(court(reloaded())).toBe(court(S()));
    await S().addPoint('them'); await S().addPoint('us'); // side-out: rotation 3
    expect(reloaded().rotationNum).toBe(3);
    S().rotateBackward();
    expect(reloaded().rotationNum).toBe(2);
    await S().undoLast();
    expect(reloaded().rotationNum).toBe(3);
  });

  it('keeps a libero queued for a front-row player', async () => {
    await S().swapLibero(byId[7], 2); // P3 is in the front row
    expect(S().liberoOnCourt).toBe(false);
    expect(reloaded()).toMatchObject({ liberoOnCourt: false, liberoReplacedPlayerId: 3, liberoReplacedName: 'P3', liberoReplacedPositionLabel: 'MB' });
    useMatchStore.setState(reloaded());
    for (let i = 0; i < 2; i++) { await S().addPoint('them'); await S().addPoint('us'); }
    expect(S().liberoOnCourt).toBe(true); // P3 reached the back row
  });

  it('undoing the queue forgets it, also after a reload', async () => {
    await S().swapLibero(byId[7], 2);
    await S().undoLast();
    expect(S().liberoReplacedPlayerId).toBe(null);
    expect(reloaded().liberoReplacedPlayerId).toBe(null);
  });

  it('queueing the second libero keeps both dressed', async () => {
    S().setLibero2(8, 'P8', '8');
    await S().swapLibero(byId[8], 2);
    expect(reloaded(8)).toMatchObject({ liberoId: 8, libero2Id: 7, liberoReplacedPlayerId: 3 });
  });
});
