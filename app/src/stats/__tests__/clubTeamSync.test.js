import { describe, it, expect } from 'vitest';
import { pickExistingTeam, indexTeamsByKey, isTeamTombstoned, tombstoneKeyForTeam } from '../merge';

const team = (id, age_group, extra = {}) => ({ id, org_id: 1, uid: `t${id}`, name: 'Elite', gender: 'F', level: null, age_group, updated_at: '2026-11-01', ...extra });
const pick = (incoming, local, taken = []) => pickExistingTeam(
  incoming, 1, new Map(local.map((t) => [t.uid, t])), indexTeamsByKey(local), local, new Set(taken))?.id;
const other = (age_group, extra) => team(99, age_group, extra);

describe('club teams with the same name', () => {
  it('different age groups are never matched, even with a longer name', () => {
    expect(pick(other('17U'), [team(1, '16U')])).toBeUndefined();
    expect(pick(other('17U', { name: 'Elite Blue' }), [team(1, '16U')])).toBeUndefined();
  });
  it('finds its own age group among several', () => {
    expect(pick(other('16U'), [team(1, '16U'), team(2, '17U')])).toBe(1);
    expect(pick(other('17U'), [team(1, '16U'), team(2, '17U')])).toBe(2);
  });
  it('the same team still matches after its age group changes', () => {
    expect(pick(team(1, '17U'), [team(1, '16U')])).toBe(1);
  });
  it('a copy with no age group matches only when there is one free candidate', () => {
    expect(pick(other('16U'), [team(1, null)])).toBe(1);
    expect(pick(other(null), [team(1, '16U')])).toBe(1);
    expect(pick(other('16U'), [team(1, null)], [1])).toBeUndefined();
    expect(pick(other(null), [team(1, '16U'), team(2, '17U')])).toBeUndefined();
  });
});

describe('school teams match as before', () => {
  it('by name, gender and level', () => {
    const local = [team(1, null, { level: 'varsity' }), team(2, null, { level: 'jv' })];
    expect(pick(other(null, { level: 'jv' }), local)).toBe(2);
    expect(pick(other(null, { level: 'freshman' }), local)).toBeUndefined();
  });
});

describe('deleted teams', () => {
  const tombs = (key) => new Map([[key, { key, deleted_at: '2026-11-05' }]]);
  it('deleting 16U blocks 16U but not 17U', () => {
    const t = tombs(tombstoneKeyForTeam('Club', team(1, '16U')));
    expect(isTeamTombstoned(t, 'Club', team(1, '16U'))).toBe(true);
    expect(isTeamTombstoned(t, 'Club', team(2, '17U'))).toBe(false);
  });
  it('a delete from before this fix still counts, unless the team was edited later', () => {
    const t = tombs('club|elite|F|');
    expect(isTeamTombstoned(t, 'Club', team(1, '16U'))).toBe(true);
    expect(isTeamTombstoned(t, 'Club', team(2, '17U', { updated_at: '2026-11-06' }))).toBe(false);
  });
  it('school deletes keep the same key as before', () => {
    expect(tombstoneKeyForTeam('Lakes', { name: 'Girls', gender: 'F', level: 'jv', age_group: null })).toBe('lakes|girls|F|jv');
  });
});
