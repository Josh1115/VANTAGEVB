import { describe, it, expect } from 'vitest';
import { returningProgress } from '../setupChecklist';

const season = { id: 2, new_season_changes: { players: [{ id: 1, uid: 'a' }, { id: 2, uid: 'b' }, { id: 3, uid: 'c' }] } };
const rolledOver = [
  { id: 1, uid: 'a', is_active: true },
  { id: 2, uid: 'b', is_active: true },
  { id: 3, uid: 'c', is_active: false }, // graduated senior
];

describe('returningProgress', () => {
  it('nothing done right after Start Season', () => {
    expect(returningProgress(season, rolledOver, [])).toEqual({ roster: false, schedule: false, match: false });
  });
  it('roster done once a NEW player is added', () => {
    expect(returningProgress(season, [...rolledOver, { id: 9, uid: 'z', is_active: true }], []).roster).toBe(true);
  });
  it('a synced player with a different local id but same uid is not "new"', () => {
    expect(returningProgress(season, [{ id: 50, uid: 'a', is_active: true }], []).roster).toBe(false);
  });
  it('an inactive or removed new player does not count', () => {
    expect(returningProgress(season, [...rolledOver, { id: 9, is_active: false }, { id: 10, removed: true }], []).roster).toBe(false);
  });
  it('season made without the wizard: any active player counts', () => {
    expect(returningProgress({ id: 2 }, [{ id: 1, is_active: true }], []).roster).toBe(true);
    expect(returningProgress({ id: 2 }, [], []).roster).toBe(false);
  });
  it('schedule done with any match; match done once one starts or finishes', () => {
    expect(returningProgress(season, rolledOver, [{ status: 'scheduled' }])).toMatchObject({ schedule: true, match: false });
    expect(returningProgress(season, rolledOver, [{ status: 'setup' }]).match).toBe(false);
    expect(returningProgress(season, rolledOver, [{ status: 'in_progress' }]).match).toBe(true);
    expect(returningProgress(season, rolledOver, [{ status: 'complete' }]).match).toBe(true);
  });
});
