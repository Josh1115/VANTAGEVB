// Deleting one of two matches against the same opponent on the same day must only
// mark that match, or the next sync on another device deletes both.
import { it, expect, vi, beforeEach } from 'vitest';

const store = vi.hoisted(() => ({}));
vi.mock('../../db/schema', () => {
  const coll = (n, f) => ({
    toArray: async () => store[n].filter(f), first: async () => store[n].find(f), count: async () => store[n].filter(f).length,
    delete: async () => { store[n] = store[n].filter((r) => !f(r)); }, primaryKeys: async () => store[n].filter(f).map((r) => r.id),
  });
  const table = (n) => {
    store[n] ??= [];
    return {
      get: async (id) => store[n].find((r) => r.id === id), add: async (r) => { store[n].push(r); },
      delete: async (id) => { store[n] = store[n].filter((r) => r.id !== id); },
      toArray: async () => store[n], filter: (f) => coll(n, f),
      where: (k) => ({
        equals: (v) => coll(n, (r) => (k === '[type+key]' ? r.type === v[0] && r.key === v[1] : r[k] === v)),
        anyOf: (v) => coll(n, (r) => v.includes(r[k])),
      }),
    };
  };
  return { db: new Proxy({}, { get: (_, k) => (k === 'transaction' ? async (...a) => a.at(-1)() : k === 'tables' ? [] : table(k)) }) };
});
const { deleteMatch } = await import('../queries');

const team = (id, extra) => ({ id, org_id: 1, name: 'Elite', gender: 'F', level: null, ...extra });
const match = (id, season_id, extra) => ({ id, uid: `m${id}`, season_id, opponent_name: 'Rival', date: '2026-11-20T12:00:00Z', ...extra });
function setup(teams, matches) {
  store.organizations = [{ id: 1, name: 'Club' }];
  store.teams = teams;
  store.seasons = teams.map((t) => ({ id: t.id, team_id: t.id, year: 2027 }));
  store.matches = matches;
}
const marks = () => store.tombstones.map((t) => `${t.type}:${t.key}`);
const NATURAL = 'match:club|elite|F||2027|rival|2026-11-20';
beforeEach(() => { for (const k in store) store[k] = []; });

it('same opponent twice in a day: marks only the deleted match', async () => {
  setup([team(1)], [match(1, 1), match(2, 1)]);
  await deleteMatch(1);
  expect(marks()).toEqual(['match-uid:m1']);
  expect(store.matches.map((m) => m.uid)).toEqual(['m2']);
});
it('same-named club teams, same opponent and day: marks only the deleted match', async () => {
  setup([team(1, { age_group: '16U' }), team(2, { age_group: '17U' })], [match(1, 1), match(2, 2)]);
  await deleteMatch(1);
  expect(marks()).toEqual(['match-uid:m1']);
});
it('an ordinary delete is recorded as before', async () => {
  setup([team(1)], [match(1, 1), match(2, 1, { date: '2026-11-21T12:00:00Z' }), match(3, 1, { opponent_name: 'Other' })]);
  await deleteMatch(1);
  expect(marks()).toEqual([NATURAL]);
});
it('varsity and JV against the same school are not confused', async () => {
  setup([team(1, { level: 'varsity' }), team(2, { level: 'jv' })], [match(1, 1), match(2, 2)]);
  await deleteMatch(1);
  expect(marks()).toEqual([NATURAL.replace('|F||', '|F|varsity|')]);
});
