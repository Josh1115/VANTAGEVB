// A coach can always load their own cloud data, whatever their plan.
import { describe, it, expect, vi, beforeEach } from 'vitest';
const mem = {};
globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
const store = {};
const table = n => ({ name: n, toArray: async () => store[n] ?? [], count: async () => (store[n] ?? []).length,
  clear: async () => { store[n] = []; }, add: async r => { (store[n] ??= []).push(r); },
  bulkAdd: async r => { (store[n] ??= []).push(...r); }, bulkPut: async r => { (store[n] ??= []).push(...r); },
  where: () => ({ equals: () => ({ first: async () => undefined, toArray: async () => [], delete: async () => {} }), anyOf: () => ({ toArray: async () => [], delete: async () => {} }) }),
  bulkDelete: async () => {}, orderBy: () => ({ toArray: async () => [] }),
  toCollection: () => ({ toArray: async () => store[n] ?? [] }) });
vi.mock('../../db/schema', () => ({ db: new Proxy({}, { get: (_, k) => k === 'tables' ? [] : k === 'transaction' ? async (...a) => a.at(-1)() : table(k) }) }));
vi.mock('../../utils/supabase', () => ({ supabase: {} }));
vi.mock('../../utils/appUpdate', () => ({ assertLatestApp: async () => {}, APP_UPDATE_ERROR: 'x' }));
vi.mock('../merge', () => ({ parseMergePreviewFromData: vi.fn(), executeMerge: vi.fn(), autoSyncDecision: vi.fn(), tombstoneKeyForMatch: vi.fn(), isMatchTombstoneOutdated: vi.fn(), dedupeLocalMatches: vi.fn(async () => {}) }));
vi.mock('../queries', () => ({ cascadeDeleteMatchRow: vi.fn() }));
const { syncWithCloud, restoreFromCloud } = await import('../backup');
const { resolvePlanFromProfile, matchesLockedForProfile } = await import('../../utils/planLimits');
const payload = status => ({ version: 1, organizations: [{ id: 1, name: 'Test HS' }], teams: [{ id: 1, org_id: 1, name: 'Varsity' }],
  seasons: [{ id: 1, team_id: 1, year: 2026, status }], players: [{ id: 1, team_id: 1, name: 'A' }], opponents: [],
  matches: [{ id: 1, season_id: 1, status: 'complete' }], sets: [], lineups: [], substitutions: [], rallies: [], contacts: [] });
const client = p => ({ from: () => { const q = { select: () => q, update: () => q, eq: () => q, single: async () => ({ data: { payload: p, created_at: 't' }, error: null }), then: r => Promise.resolve({ error: null }).then(r) }; return q; } });
const session = { user: { id: 'u' } };
const plans = {
  active: { plan: '1_team', plan_expires_at: '2099-01-31T00:00:00Z' },
  expired: { plan: '1_team', plan_expires_at: '2020-01-31T00:00:00Z' },
  inactive: { plan: 'inactive', plan_expires_at: null },
};

describe('loading cloud data onto an empty device', () => {
  beforeEach(() => { for (const k in store) delete store[k]; });
  for (const [name, profile] of Object.entries(plans)) {
    for (const status of [undefined, 'ended']) {
      const opts = { session, ...resolvePlanFromProfile(profile) };
      it(`Sync Now: ${name} plan, ${status ?? 'unfinished'} season`, async () => {
        await syncWithCloud(client(payload(status)), session, opts);
        expect(store.teams).toHaveLength(1);
        expect(store.matches).toHaveLength(1);
      });
      it(`Restore from Cloud: ${name} plan, ${status ?? 'unfinished'} season`, async () => {
        await restoreFromCloud(client(payload(status)), opts);
        expect(store.teams).toHaveLength(1);
        expect(store.matches).toHaveLength(1);
      });
    }
  }
  it('an expired plan still cannot add or start matches', () => {
    expect(matchesLockedForProfile(plans.expired)).toBe(true);
    expect(matchesLockedForProfile(plans.active)).toBe(false);
  });
});
