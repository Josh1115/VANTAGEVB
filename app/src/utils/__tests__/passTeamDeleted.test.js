// A pass whose team was deleted must not unlock every other team.
import { describe, it, expect, vi } from 'vitest';
vi.mock('../../db/schema', () => ({ db: {} }));
import { teamAccess, passTeamKey, passTeamDeleted } from '../seasonPasses';
import { tombstoneKeyForTeam, tombstoneKeyForOrg } from '../../stats/merge';

const now = new Date('2026-12-08T18:00:00Z');
const later = '2027-09-09T10:00:00Z';
const NONE = { plan: 'inactive' };
const team = (id, extra) => ({ id, uid: `t${id}`, orgName: 'Lincoln HS', name: 'Eagles', gender: 'F', level: 'varsity', age_group: null, ...extra });
const paidTeam = team(9);                       // deleted from the device
const other = team(2, { name: 'Hawks', level: 'jv' });
const pass = { id: 'a', team_uid: 't9', team_key: passTeamKey(paidTeam), ends_at: later, removed_at: null };
const keys = (teamKeys = [], orgKeys = []) => ({
  team: new Set(teamKeys.map((k) => k.toLowerCase())), organization: new Set(orgKeys.map((k) => k.toLowerCase())),
});
const ask = (deleted) => teamAccess({ profile: NONE, passes: [pass], teams: [other], team: other, deleted, now }).status;

describe('Season Pass whose team was deleted', () => {
  it('locks other teams once the paid team was deleted (real deletion key format)', () => {
    expect(ask(keys([tombstoneKeyForTeam('Lincoln HS', paidTeam)]))).toBe('locked');
  });
  it('locks other teams when the whole school was deleted', () => {
    expect(ask(keys([], [tombstoneKeyForOrg('Lincoln HS')]))).toBe('locked');
  });
  it('club team: matches its age group', () => {
    const club = team(9, { level: 'club', age_group: '14U' });
    const p = { ...pass, team_key: passTeamKey(club) };
    expect(passTeamDeleted(p, keys([tombstoneKeyForTeam('Lincoln HS', club)]))).toBe(true);
    expect(passTeamDeleted(p, keys([tombstoneKeyForTeam('Lincoln HS', { ...club, age_group: '15U' })]))).toBe(false);
  });
  it('team not deleted, just not synced here yet: still allowed (unchanged)', () => {
    expect(ask(keys([tombstoneKeyForTeam('Lincoln HS', other)]))).toBe('ok');
    expect(ask(null)).toBe('ok');
  });
});
