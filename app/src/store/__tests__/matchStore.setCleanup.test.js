// Bugs 4–7: set reset / re-enter / delete clean up fully; opp stats save serve side.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const st = { deleted: [], remainingSets: [] };
  st.whereFor = (table) => (field) => ({
    equals: (val) => ({
      delete:  async () => { st.deleted.push(`${table}:${field}=${val}`); },
      toArray: async () => (table === 'sets' ? st.remainingSets : []),
      filter:  () => ({ delete: async () => 0, toArray: async () => st.remainingSets }),
    }),
  });
  return st;
});

vi.mock('../../db/schema', () => {
  const t = (name, extra = {}) => ({ where: h.whereFor(name), add: vi.fn().mockResolvedValue(1), delete: vi.fn().mockResolvedValue(), update: vi.fn().mockResolvedValue(), ...extra });
  return { db: {
    contacts: t('contacts'), rallies: t('rallies'), substitutions: t('substitutions'),
    timeouts: t('timeouts'), lineups: t('lineups'),
    sets: t('sets', { get: vi.fn().mockResolvedValue({ id: 5, match_id: 9, serving_first: 'us' }) }),
    matches: t('matches', { get: vi.fn().mockResolvedValue({ id: 9, status: 'complete' }) }), players: { bulkGet: vi.fn().mockResolvedValue([]) },
  } };
});
vi.mock('../../store/uiStore', () => ({ useUiStore: { getState: () => ({ showToast: vi.fn() }) } }));
vi.mock('../../utils/storage', () => ({
  getIntStorage: vi.fn().mockReturnValue(NaN), getBoolStorageDefaultTrue: vi.fn().mockReturnValue(true),
  STORAGE_KEYS: { MAX_SUBS: 'm', SERVE_ZONE_PROMPT: 's' },
}));

import { useMatchStore } from '../matchStore';
import { db } from '../../db/schema';
import { SIDE } from '../../constants';

beforeEach(() => {
  vi.clearAllMocks(); h.deleted.length = 0; h.remainingSets = [];
  useMatchStore.getState().resetMatch();
  useMatchStore.getState().setMatch(9, 5, 1, 'best_of_5', 15);
});

describe('Bug 4 — delete set recounts sets won', () => {
  it('writes the new set count onto the match', async () => {
    h.remainingSets = [{ winner: SIDE.US }, { winner: SIDE.US }, { winner: SIDE.US }];
    await useMatchStore.getState().deleteSet(5);
    expect(db.matches.update).toHaveBeenCalledWith(9, expect.objectContaining({ our_sets_won: 3, opp_sets_won: 0, winner: SIDE.US }));
  });
});

describe('delete set during a live match', () => {
  const won = (n) => Array.from({ length: n }, () => ({ status: 'complete', winner: SIDE.US }));
  const statusAfter = async (sets, match) => {
    h.remainingSets = sets;
    db.matches.get.mockResolvedValueOnce(match);
    await useMatchStore.getState().deleteSet(5);
    return db.matches.update.mock.calls.at(-1)[1].status;
  };
  const live = { id: 9, status: 'in_progress', format: 'best_of_3' };
  it('stays open at 1–0 or with a set being played; ends once won', async () => {
    expect(await statusAfter(won(1), live)).toBe('in_progress');
    expect(await statusAfter([...won(1), { status: 'in_progress' }], live)).toBe('in_progress');
    expect(await statusAfter(won(2), live)).toBe('complete');
  });
  it('a finished match stays finished', async () => {
    expect(await statusAfter(won(1), { ...live, status: 'complete' })).toBe('complete');
  });
});

describe('Bug 5 — re-enter clears score fixes', () => {
  it('zeroes our_fudge / opp_fudge', async () => {
    await useMatchStore.getState().reviseSet(5);
    expect(db.sets.update).toHaveBeenCalledWith(5, expect.objectContaining({ our_fudge: 0, opp_fudge: 0 }));
  });
});

describe('Bug 6 — timeouts erased with the set', () => {
  it('reset set', async () => {
    useMatchStore.setState({ currentSetId: 5 });
    await useMatchStore.getState().resetCurrentSet();
    expect(h.deleted).toContain('timeouts:set_id=5');
  });
  it('re-enter set', async () => {
    await useMatchStore.getState().reviseSet(5);
    expect(h.deleted).toContain('timeouts:set_id=5');
  });
  it('delete set', async () => {
    await useMatchStore.getState().deleteSet(5);
    expect(h.deleted).toContain('timeouts:set_id=5');
  });
});

describe('Bug 7 — opponent stats save who was serving', () => {
  it('addOppPoint stores the serve side from before the point', async () => {
    useMatchStore.setState({ serveSide: SIDE.US });
    await useMatchStore.getState().addOppPoint('K');
    const saved = db.contacts.add.mock.calls[0][0];
    expect(saved.serve_side).toBe(SIDE.US);
  });
});
