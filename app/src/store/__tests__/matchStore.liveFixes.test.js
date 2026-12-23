/**
 * Unit tests for core matchStore actions:
 *   rotateForward, addPoint, undoLast (point_us / point_them / fudge),
 *   recordContact, swapLibero
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mocks ────────────────────────────────────────────────────────────────────

vi.mock('../../db/schema', () => ({
  db: {
    contacts: {
      add:    vi.fn().mockResolvedValue(42),
      delete: vi.fn().mockResolvedValue(undefined),
      update: vi.fn().mockResolvedValue(undefined),
    },
    rallies: {
      add:    vi.fn().mockResolvedValue(99),
      delete: vi.fn().mockResolvedValue(undefined),
    },
    substitutions: {
      add:    vi.fn().mockResolvedValue(7),
      delete: vi.fn().mockResolvedValue(undefined),
      where:  vi.fn(() => ({ equals: () => ({ filter: () => ({ delete: vi.fn().mockResolvedValue(0) }) }) })),
    },
    sets: {
      update: vi.fn().mockResolvedValue(undefined),
    },
  },
}));

vi.mock('../../store/uiStore', () => ({
  useUiStore: {
    getState: () => ({ showToast: vi.fn() }),
  },
}));

vi.mock('../../utils/storage', () => ({
  getIntStorage:  vi.fn().mockReturnValue(NaN),
  getBoolStorageDefaultTrue: vi.fn().mockReturnValue(true),
  STORAGE_KEYS:   { MAX_SUBS: 'vbstat_max_subs', SERVE_ZONE_PROMPT: 'vbstat_serve_zone_prompt' },
}));

// ── Subject under test ───────────────────────────────────────────────────────

import { useMatchStore } from '../matchStore';
import { db } from '../../db/schema';
import { SIDE } from '../../constants';

// ── Helpers ──────────────────────────────────────────────────────────────────

async function initMatch() {
  useMatchStore.getState().resetMatch();
  useMatchStore.getState().setMatch(1, 1, 1, 'best_of_3', 15);
}

/** Build a 6-player lineup with real playerIds (10–15), MB at index 4. */
function makeLineup() {
  return Array.from({ length: 6 }, (_, i) => ({
    position:       i + 1,
    serveOrder:     i + 1,
    playerId:       i + 10,
    playerName:     `Player${i + 1}`,
    jersey:         String(i + 1),
    positionLabel:  i === 4 ? 'MB' : 'OH',
  }));
}

function loadLineup() {
  useMatchStore.getState().setLineup(makeLineup());
}


// ── Fix 1: side-out kill keeps the rotation it happened in ──────────────────
describe('side-out kill — rotation + serve side', () => {
  beforeEach(async () => { vi.clearAllMocks(); await initMatch(); loadLineup(); useMatchStore.setState({ serveSide: SIDE.THEM, rotationNum: 3 }); });

  it('without capture, the stat lands one rotation late (the old bug)', async () => {
    useMatchStore.getState().addPoint(SIDE.US);
    await useMatchStore.getState().recordContact({ player_id: 10, action: 'attack', result: 'kill' });
    expect(db.contacts.add.mock.calls[0][0].rotation_num).toBe(4);
  });

  it('capturing before addPoint (what PlayerTile now does) saves rotation 3 + them serving', async () => {
    const { rotationNum, serveSide } = useMatchStore.getState();
    useMatchStore.getState().addPoint(SIDE.US);
    await useMatchStore.getState().recordContact({ player_id: 10, action: 'attack', result: 'kill', rotation_num: rotationNum, serve_side: serveSide, _causedPoint: SIDE.US });
    const saved = db.contacts.add.mock.calls[0][0];
    expect(saved.rotation_num).toBe(3);
    expect(saved.serve_side).toBe(SIDE.THEM);
    expect(useMatchStore.getState().rotationNum).toBe(4); // court still rotated
  });
});

// ── Fix 2: instant undo waits for the rally row ────────────────────────────
describe('instant undo after a point', () => {
  beforeEach(async () => { vi.clearAllMocks(); await initMatch(); });

  it('deletes the rally row even if undo is tapped before the save finished', async () => {
    let finish;
    db.rallies.add.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    const p = useMatchStore.getState().addPoint(SIDE.THEM);
    const u = useMatchStore.getState().undoLast(); // rallyId still null here
    finish(123);
    await Promise.all([p, u]);
    expect(db.rallies.delete).toHaveBeenCalledWith(123);
    expect(useMatchStore.getState().oppScore).toBe(0);
  });

  it('kill + point undone instantly also deletes the rally row', async () => {
    let finish;
    db.rallies.add.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    const p = useMatchStore.getState().addPoint(SIDE.US);
    await useMatchStore.getState().recordContact({ player_id: 10, action: 'attack', result: 'kill', _causedPoint: SIDE.US });
    const u = useMatchStore.getState().undoLast();
    finish(124);
    await Promise.all([p, u]);
    expect(db.rallies.delete).toHaveBeenCalledWith(124);
    expect(useMatchStore.getState().ourScore).toBe(0);
  });

  it('failed rally save still lets undo fix the score', async () => {
    db.rallies.add.mockRejectedValueOnce(new Error('disk full'));
    await useMatchStore.getState().addPoint(SIDE.US);
    await useMatchStore.getState().undoLast();
    expect(db.rallies.delete).not.toHaveBeenCalled();
    expect(useMatchStore.getState().ourScore).toBe(0);
  });
});

// ── Fix 3: two fast taps both stay on the live screens ─────────────────────
describe('two stats tapped at once', () => {
  beforeEach(async () => { vi.clearAllMocks(); await initMatch(); loadLineup(); });

  it('keeps both contacts in the live list and the undo stack', async () => {
    db.contacts.add.mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    await Promise.all([
      useMatchStore.getState().recordContact({ player_id: 10, action: 'dig', result: 'dig' }),
      useMatchStore.getState().recordContact({ player_id: 11, action: 'dig', result: 'dig' }),
    ]);
    const s = useMatchStore.getState();
    expect(s.committedContacts.map((c) => c.id).sort()).toEqual([1, 2]);
    expect(s.actionHistory.filter((a) => a.type === 'contact')).toHaveLength(2);
  });
});

describe('a tap while UNDO is still saving', () => {
  // Holds database deletes open so we can tap in the middle of an undo.
  const holdDelete = (table) => {
    let release;
    db[table].delete.mockImplementationOnce(() => new Promise((ok) => { release = ok; }));
    return () => release();
  };
  const setup = async () => {
    vi.clearAllMocks();
    await initMatch();
    useMatchStore.setState({ lineup: makeLineup(), serveSide: SIDE.US });
  };
  const numbers = () => useMatchStore.getState().committedRallies.map((r) => r.rally_number);

  it('keeps a point tapped right after undoing a point', async () => {
    await setup();
    const { addPoint, undoLast } = useMatchStore.getState();
    await addPoint(SIDE.US);
    await addPoint(SIDE.US);
    const release = holdDelete('rallies');
    const undo = undoLast();
    expect(useMatchStore.getState().ourScore).toBe(1); // the screen changes at once
    await addPoint(SIDE.US);
    await addPoint(SIDE.THEM);
    release();
    await undo;
    const s = useMatchStore.getState();
    expect([s.ourScore, s.oppScore, s.rallyCount]).toEqual([2, 1, 3]);
    expect(numbers()).toEqual([0, 1, 2]); // no repeated point numbers
    expect(s.actionHistory).toHaveLength(3);
    expect(s._undoInFlight).toBe(false);
  });

  it('keeps a point tapped right after undoing a stat that scored', async () => {
    await setup();
    const { addPoint, recordContact, undoLast } = useMatchStore.getState();
    await addPoint(SIDE.US);
    await recordContact({ player_id: 10, action: 'attack', result: 'kill', _causedPoint: SIDE.US });
    const release = holdDelete('contacts');
    const undo = undoLast();
    await addPoint(SIDE.THEM);
    await vi.waitFor(() => expect(db.contacts.delete).toHaveBeenCalledTimes(1));
    release();
    await undo;
    const s = useMatchStore.getState();
    expect([s.ourScore, s.oppScore]).toEqual([0, 1]);
    expect(numbers()).toEqual([0]);
    expect(db.rallies.delete).toHaveBeenCalledTimes(1); // the undone point is still deleted
  });

  it('undo still works again after a failed save', async () => {
    await setup();
    const { addPoint, undoLast } = useMatchStore.getState();
    await addPoint(SIDE.US);
    db.rallies.delete.mockRejectedValueOnce(new Error('disk'));
    await undoLast();
    const s = useMatchStore.getState();
    expect([s.ourScore, s._undoInFlight]).toEqual([0, false]);
  });
});

describe('a tap while a libero swap is still saving', () => {
  const libero = { id: 20, name: 'Lib Ero', jersey_number: '9' };
  // Holds the swap's save open so we can tap in the middle of it.
  const setup = async () => {
    vi.clearAllMocks();
    await initMatch();
    useMatchStore.setState({ lineup: makeLineup(), serveSide: SIDE.THEM });
    await useMatchStore.getState().addPoint(SIDE.THEM);
    let release, fail;
    db.substitutions.add.mockImplementationOnce(() => new Promise((ok, no) => { release = () => ok(55); fail = () => no(new Error('disk')); }));
    const swap = useMatchStore.getState().swapLibero(libero, 4);
    return { swap, release, fail };
  };
  const onCourt = () => useMatchStore.getState().lineup.map((sl) => sl.playerId);

  it('instant UNDO takes the libero back out, not the last point', async () => {
    const { swap, release } = await setup();
    expect(onCourt()).toContain(20);
    const undo = useMatchStore.getState().undoLast();
    release();
    await Promise.all([swap, undo]);
    const s = useMatchStore.getState();
    expect(s.oppScore).toBe(1);
    expect(s.liberoOnCourt).toBe(false);
    expect(onCourt()).not.toContain(20);
    expect(db.substitutions.delete).toHaveBeenCalledWith(55);
    expect(s.actionHistory.map((a) => a.type)).toEqual(['point_them']);
  });

  it('a point tapped mid-save goes on top, so UNDO removes the point first', async () => {
    const { swap, release } = await setup();
    const point = useMatchStore.getState().addPoint(SIDE.THEM);
    release();
    await Promise.all([swap, point]);
    expect(useMatchStore.getState().actionHistory.map((a) => a.type)).toEqual(['point_them', 'libero_swap', 'point_them']);
    await useMatchStore.getState().undoLast();
    expect(useMatchStore.getState().oppScore).toBe(1);
    expect(onCourt()).toContain(20);
    await useMatchStore.getState().undoLast();
    expect(onCourt()).not.toContain(20);
    expect(db.substitutions.delete).toHaveBeenCalledWith(55);
  });

  it('a failed save puts the court back and leaves nothing to undo', async () => {
    const { swap, fail } = await setup();
    fail();
    await swap;
    const s = useMatchStore.getState();
    expect(onCourt()).not.toContain(20);
    expect(s.actionHistory.map((a) => a.type)).toEqual(['point_them']);
  });
});
