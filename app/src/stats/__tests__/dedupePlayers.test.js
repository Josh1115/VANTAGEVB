// Merging duplicate players must carry every id stored on a set over to the kept one.
import { describe, it, expect, vi } from 'vitest';
const data = {
  sets: [
    { id: 1, libero_player_id: 6, libero2_player_id: 7, planned_subs: [{ rotation: 2, player_in_id: 6 }, { rotation: 3, player_in_id: 8 }], libero_pending: { libero_id: 7, player_id: 6, label: 'MB', at: 1 } },
    { id: 2, libero_player_id: 8, libero2_player_id: null },
  ],
  saved_lineups: [{ id: 1, serve_order: ['6', '8'], libero_player_id: 7, planned_subs: [{ rotation: 1, player_in_id: 6 }] }],
  substitutions: [], players: [{ id: 6 }, { id: 7 }, { id: 8 }, { id: 60 }],
};
const updated = [];
const table = (n) => ({
  toArray: async () => data[n],
  update: async (id, patch) => { updated.push(`${n} ${id}`); Object.assign(data[n].find((r) => r.id === id), patch); },
  bulkDelete: async (ids) => { data[n] = data[n].filter((r) => !ids.includes(r.id)); },
  where: () => ({ anyOf: () => ({ modify: async () => {} }) }),
});
vi.mock('../../db/schema', () => ({ db: new Proxy({}, { get: (_, k) => (k === 'transaction' ? async (...a) => a.at(-1)() : table(k)) }) }));
vi.mock('../queries', () => ({ cascadeDeleteMatchRow: () => {} }));
const { mergePlayerGroup } = await import('../dedupe');

describe('mergePlayerGroup', () => {
  it('moves liberos, queued libero and planned subs to the kept player', async () => {
    await mergePlayerGroup([{ id: 6 }, { id: 60 }], 60);
    expect(data.sets[0]).toMatchObject({
      libero_player_id: 60, libero2_player_id: 7,
      planned_subs: [{ rotation: 2, player_in_id: 60 }, { rotation: 3, player_in_id: 8 }],
      libero_pending: { libero_id: 7, player_id: 60, label: 'MB', at: 1 },
    });
    expect(data.saved_lineups[0]).toMatchObject({ serve_order: [60, '8'], libero_player_id: 7, planned_subs: [{ rotation: 1, player_in_id: 60 }] });
    expect(updated).not.toContain('sets 2'); // untouched sets aren't rewritten
  });
});
