import { describe, it, expect, vi, beforeEach } from 'vitest';

// Tiny in-memory stand-in for the two Dexie tables the converter touches.
const tables = { accolade_types: [], accolade_winners: [] };
let nextId = 100;
function table(name) {
  return {
    where: (f) => ({ equals: (v) => ({ toArray: async () => tables[name].filter(r => r[f] === v).map(r => ({ ...r })) }) }),
    add: async (row) => { const id = nextId++; tables[name].push({ ...row, id }); return id; },
    update: async (id, mods) => { Object.assign(tables[name].find(r => r.id === id), mods); },
    delete: async (id) => { tables[name] = tables[name].filter(r => r.id !== id); },
  };
}
vi.mock('../../db/schema', () => ({
  db: {
    accolade_types: table('accolade_types'),
    accolade_winners: table('accolade_winners'),
    transaction: async (_m, _t, fn) => fn(),
  },
}));

import { leaderTypeName, parseLeaderType, winnerAwardName, compareAwardPrestige, parseOldLeaderName } from '../awardPresets';
import { convertLeaderAwards } from '../convertLeaderAwards';

describe('stat-leader award names', () => {
  it('one award per stat + level', () => {
    expect(leaderTypeName('Kills', 'Conference')).toBe('Conference Kills Leader');
    expect(leaderTypeName('Kills', '')).toBe('');
    expect(parseLeaderType('conference kills leader')).toEqual({ level: 'Conference', stat: 'Kills' });
    expect(parseLeaderType('All-Conference')).toBeNull();
  });
  it('winner shows full place text', () => {
    expect(winnerAwardName('State Kills Leader', 19)).toBe('19th in State in Kills');
    expect(winnerAwardName('State Kills Leader', null)).toBe('State Kills Leader');
    expect(winnerAwardName('All-Conference', 2)).toBe('All-Conference');
  });
  it('parses old names', () => {
    expect(parseOldLeaderName('2nd in Conference in Kills')).toEqual({ place: 2, level: 'Conference', stat: 'Kills' });
  });
  it('ranks: 1st above 2nd, place-less award just below them, above HM', () => {
    const list = ['All-Conference Honorable Mention', 'Conference Kills Leader', '2nd in Conference in Kills', '1st in Conference in Kills'];
    expect([...list].sort(compareAwardPrestige)).toEqual(['1st in Conference in Kills', '2nd in Conference in Kills', 'Conference Kills Leader', 'All-Conference Honorable Mention']);
  });
});

describe('convertLeaderAwards', () => {
  beforeEach(() => {
    tables.accolade_types = [
      { id: 1, team_id: 7, name: '2nd in Conference in Kills', sort_order: 5 },
      { id: 2, team_id: 7, name: '19th in Conference in Kills', sort_order: 6 },
      { id: 3, team_id: 7, name: 'All-Conference', sort_order: 1 },
      { id: 4, team_id: 8, name: '1st in State in Aces', sort_order: 1 },
    ];
    tables.accolade_winners = [
      { id: 11, type_id: 1, team_id: 7, player_name: 'Amy', year: '2026' },
      { id: 12, type_id: 2, team_id: 7, player_name: 'Bea', year: '2026' },
      { id: 13, type_id: 3, team_id: 7, player_name: 'Amy', year: '2026' },
    ];
  });
  it('folds per-place awards into one and moves place onto winners', async () => {
    expect(await convertLeaderAwards(7)).toBe(2);
    const t7 = tables.accolade_types.filter(t => t.team_id === 7).map(t => t.name).sort();
    expect(t7).toEqual(['All-Conference', 'Conference Kills Leader']);
    const lead = tables.accolade_types.find(t => t.name === 'Conference Kills Leader');
    const w = tables.accolade_winners.filter(x => x.type_id === lead.id).map(x => [x.player_name, x.place]);
    expect(w).toEqual([['Amy', 2], ['Bea', 19]]);
    expect(tables.accolade_winners.find(x => x.id === 13).place).toBeUndefined();
    expect(tables.accolade_types.find(t => t.id === 4)).toBeTruthy(); // other team untouched
  });
  it('running again does nothing', async () => {
    await convertLeaderAwards(7);
    expect(await convertLeaderAwards(7)).toBe(0);
    expect(tables.accolade_winners).toHaveLength(3);
  });
});
