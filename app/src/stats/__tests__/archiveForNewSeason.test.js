// A newer season files away the team's practice sessions and saved lineups;
// deleting that season puts them back. Other teams and past-year seasons are untouched.
import { it, expect, vi, beforeEach } from 'vitest';

const store = vi.hoisted(() => ({}));
vi.mock('../../db/schema', () => {
  const coll = (n, f) => ({
    toArray: async () => store[n].filter(f),
    filter: (g) => coll(n, (r) => f(r) && g(r)),
  });
  const table = (n) => {
    store[n] ??= [];
    return {
      get: async (id) => store[n].find((r) => r.id === id),
      update: async (id, u) => { const r = store[n].find((x) => x.id === id); if (r) Object.assign(r, u); },
      toArray: async () => store[n], filter: (f) => coll(n, f),
      where: (k) => ({ equals: (v) => coll(n, (r) => r[k] === v) }),
    };
  };
  return { db: new Proxy({}, { get: (_, k) => (k === 'transaction' ? async (...a) => a.at(-1)() : table(k)) }) };
});
const { archiveForNewSeason, undoNewSeasonChanges } = await import('../queries');

beforeEach(() => {
  store.seasons = [{ id: 1, team_id: 7, year: 2026 }, { id: 2, team_id: 7, year: 2027 }, { id: 3, team_id: 8, year: 2027 }];
  store.practice_sessions = [{ id: 10, uid: 'p10', team_id: 7 }, { id: 11, uid: 'p11', team_id: 7, archived: true }, { id: 12, uid: 'p12', team_id: 8 }];
  store.saved_lineups = [{ id: 20, uid: 'l20', team_id: 7 }, { id: 21, uid: 'l21', team_id: 8 }];
  store.players = [];
});
const arch = (n, id) => !!store[n].find((r) => r.id === id).archived;

it('a newer season files away only this team\'s practice and lineups', async () => {
  expect(await archiveForNewSeason(7, 2)).toEqual({ practice: 1, lineups: 1 });
  expect(arch('practice_sessions', 10)).toBe(true);
  expect(arch('saved_lineups', 20)).toBe(true);
  expect(arch('practice_sessions', 12)).toBe(false);
  expect(arch('saved_lineups', 21)).toBe(false);
});

it('the first season, or a season that is not the newest, files nothing away', async () => {
  expect(await archiveForNewSeason(8, 3)).toBe(null);
  expect(await archiveForNewSeason(7, 1)).toBe(null);
  expect(arch('practice_sessions', 10)).toBe(false);
});

it('deleting the new season puts back only what it filed away', async () => {
  await archiveForNewSeason(7, 2);
  await undoNewSeasonChanges(store.seasons.find((s) => s.id === 2));
  expect(arch('practice_sessions', 10)).toBe(false);
  expect(arch('saved_lineups', 20)).toBe(false);
  expect(arch('practice_sessions', 11)).toBe(true); // was archived before: stays archived
});
