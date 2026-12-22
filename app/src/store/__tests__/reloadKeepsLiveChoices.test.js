// Things a coach does live that have no row of their own must survive a reload.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const setRow = { id: 1, set_number: 1, serving_first: 'us' };
let startZone = 1;
let subs = [], rallies = [], contacts = [], nextId = 1;
vi.mock('../../db/schema', () => {
  const rows = (get, put) => ({
    add: async (r) => { const id = nextId++; put([...get(), { ...r, id }]); return id; },
    delete: async (id) => { put(get().filter((r) => r.id !== id)); },
    where: () => ({ equals: () => ({ filter: (f) => ({ delete: async () => put(get().filter((r) => !f(r))) }) }) }),
  });
  return { db: {
    sets: { update: async (_id, patch) => { Object.assign(setRow, patch); } },
    contacts: { ...rows(() => contacts, (v) => { contacts = v; }), update: async (id, patch) => { contacts = contacts.map((c) => (c.id === id ? { ...c, ...patch } : c)); } },
    lineups: { where: () => ({ equals: () => ({ toArray: async () => base.map((b) => ({ position: b.position, serve_order: ((b.position - startZone + 6) % 6) + 1, player_id: b.playerId, position_label: b.positionLabel })) }) }) },
    players: { bulkGet: async (ids) => ids.map((id) => byId[id]) },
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
  subs = []; rallies = []; contacts = []; for (const k of ['libero_pending', 'manual_rotation', 'lineup_reset_at', 'our_fudge', 'opp_fudge']) delete setRow[k];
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

describe('live stat phase', () => {
  const score = () => [S().ourScore, S().oppScore];

  it('undoes a double block and its point together, leaving the earlier point alone', async () => {
    await S().addOppPoint('K');
    const before = { score: score(), history: S().actionHistory.length };
    await S().tapHblk(3); await S().tapHblk(4);
    expect(score()).toEqual([1, 1]);
    expect(contacts.filter((c) => c.result === 'block_assist' || c.result === 'assist').length + contacts.filter((c) => c.action === 'block').length).toBeGreaterThan(1);
    expect(contacts.filter((c) => c.action === 'block').map((c) => c.rally_number)).toEqual([1, 1]);
    await S().undoLast();
    expect(score()).toEqual(before.score);
    expect(S().actionHistory.length).toBe(before.history);
    expect(contacts.filter((c) => c.action === 'block')).toEqual([]);
    expect(rallies).toHaveLength(1);
  });

  it('drops a half-finished double block when the rally ends', async () => {
    await S().tapHblk(3);
    await S().addPoint('them');
    expect(S().pendingHblk).toBe(null);
  });

  it('files the opponent block in the same rally as the attack error', async () => {
    const at = { rally_number: S().rallyCount, rotation_num: S().rotationNum, serve_side: S().serveSide };
    const point = S().addPoint('them');
    const id = await S().recordContact({ player_id: 3, action: 'attack', result: 'error', ...at, _causedPoint: 'them' });
    await point;
    await S().recordOppBlock(id);
    expect(contacts.find((c) => c.opponent_contact)).toMatchObject(at);
    await S().undoLast();
    expect(contacts).toEqual([]);
    expect(score()).toEqual([0, 0]);
  });

  it('undoing the point from a free ball rated 0 clears the 0', async () => {
    const id = await S().recordContact({ player_id: 3, action: 'dig', result: 'freeball' });
    await S().scoreZeroRating(id);
    expect(score()).toEqual([0, 1]);
    expect(contacts[0].dig_rating).toBe(0);
    await S().undoLast();
    expect(score()).toEqual([0, 0]);
    expect(contacts[0].dig_rating).toBe(null);
  });

  it('Reset to Rotation keeps starters, serve and subs used after a reload', async () => {
    await S().substitutePlayer(2, byId[8], 'OH');
    expect(court(reloaded())).toContain('8');
    await new Promise((r) => setTimeout(r, 5));
    await S().resetToRotation(3, false);
    const same = () => { const r = reloaded(); expect(court(r)).toBe(court(S())); expect(r).toMatchObject({ rotationNum: S().rotationNum, serveSide: S().serveSide, subsUsed: S().subsUsed }); };
    same();
    expect(S().subsUsed).toBe(1);
    await S().addPoint('us'); same(); // side-out from there
    await new Promise((r) => setTimeout(r, 5));
    await S().substitutePlayer(3, byId[8], 'MB'); same(); // a later sub still counts
  });

  it('Reset to Rotation is right when the set started in another rotation', async () => {
    startZone = 5; // first server starts in zone 5 = rotation 3
    try {
      await S().resetToRotation(3, true);
      expect(court(S())).toBe('1,2,3,4,5,6'); // the starting spots
      await S().resetToRotation(1, true);
      expect(S().lineup[0].playerId).toBe(5); // first server back in the serving spot
    } finally { startZone = 1; }
  });
});
