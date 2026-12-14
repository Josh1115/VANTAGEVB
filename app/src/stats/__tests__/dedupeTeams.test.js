import { describe, it, expect, vi } from 'vitest';
vi.mock('../../db/schema', () => ({ db: {} }));
vi.mock('../queries', () => ({ cascadeDeleteMatchRow: () => {} }));
import { groupDuplicateTeams } from '../dedupe';

const team = (id, extra = {}) => ({ id, org_id: 1, name: 'Eagles', gender: 'F', level: 'varsity', age_group: null, ...extra });
const ids = (out) => out.map((g) => g.teams.map((t) => t.id).sort());

describe('groupDuplicateTeams', () => {
  it('never pairs Varsity with JV, girls with boys, or 14U with 15U', () => {
    const teams = [team(1), team(2, { level: 'jv' }), team(3, { gender: 'M' }),
      team(4, { level: 'club', age_group: '14U' }), team(5, { level: 'club', age_group: '15U' })];
    expect(groupDuplicateTeams({ teams, seasons: [] })).toEqual([]);
  });
  it('still finds a real copy (same details, shared player)', () => {
    const teams = [team(1), team(2)];
    const players = [{ team_id: 1, name: 'Amy Lee' }, { team_id: 2, name: ' amy lee ' }];
    const out = groupDuplicateTeams({ teams, seasons: [], players });
    expect(ids(out)).toEqual([[1, 2]]);
    expect(out[0].safeToMerge).toBe(true);
  });
  it('rosters with nobody in common are different teams', () => {
    const teams = [team(1), team(2)];
    const players = [{ team_id: 1, name: 'Amy Lee' }, { team_id: 2, name: 'Zoe King' }];
    expect(groupDuplicateTeams({ teams, seasons: [], players })).toEqual([]);
  });
  it('schedules with no opponent in common are different teams', () => {
    const teams = [team(1), team(2)];
    const seasons = [{ id: 10, team_id: 1, year: 2025 }, { id: 20, team_id: 2, year: 2026 }];
    const opponents = [{ id: 7, name: 'Hawks' }, { id: 8, name: 'Lions' }];
    const matches = [{ season_id: 10, opponent_id: 7 }, { season_id: 20, opponent_id: 8 }];
    expect(groupDuplicateTeams({ teams, seasons, matches, opponents })).toEqual([]);
  });
  it('an empty copy still pairs, and shared season years stay not-safe', () => {
    const teams = [team(1), team(2)];
    const seasons = [{ id: 10, team_id: 1, year: 2026 }, { id: 20, team_id: 2, year: 2026 }];
    const out = groupDuplicateTeams({ teams, seasons, players: [{ team_id: 1, name: 'Amy Lee' }] });
    expect(ids(out)).toEqual([[1, 2]]);
    expect(out[0].safeToMerge).toBe(false);
  });
  it('splits a group of three: two copies plus one different team', () => {
    const teams = [team(1), team(2), team(3)];
    const players = [{ team_id: 1, name: 'Amy' }, { team_id: 2, name: 'Amy' }, { team_id: 3, name: 'Zoe' }];
    expect(ids(groupDuplicateTeams({ teams, seasons: [], players }))).toEqual([[1, 2]]);
  });
});
