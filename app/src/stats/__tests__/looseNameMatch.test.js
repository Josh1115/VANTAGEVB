import { describe, it, expect } from 'vitest';
import { looseNameMatch, pickExistingOrg, pickExistingTeam } from '../merge';

describe('looseNameMatch', () => {
  const orgs = [{ id: 1, name: 'Lakes High School' }, { id: 2, name: 'Grayslake North' }];
  it('matches a rename where one name is inside the other', () => {
    expect(looseNameMatch('Lakes', orgs)?.id).toBe(1);
    expect(looseNameMatch('Lakes Community High School', [{ id: 1, name: 'Lakes' }])?.id).toBe(1);
  });
  it('never guesses between two fits, or on partial words', () => {
    expect(looseNameMatch('Lake', orgs)).toBeUndefined();
    expect(looseNameMatch('North', [{ id: 1, name: 'Grayslake North' }, { id: 2, name: 'Stevenson North' }])).toBeUndefined();
    expect(looseNameMatch('Fremd', orgs)).toBeUndefined();
  });
  it('ignores exact matches (handled by the normal key) and tiny names', () => {
    expect(looseNameMatch('lakes high school', orgs)).toBeUndefined();
    expect(looseNameMatch('HS', [{ id: 1, name: 'Lakes HS' }])).toBeUndefined();
  });
});

describe('pickExistingOrg / pickExistingTeam', () => {
  const exOrgs = [{ id: 1, name: 'Lakes High School' }];
  it('exact first, loose fallback, taken rows skipped', () => {
    const byKey = new Map([['lakes high school', exOrgs[0]]]);
    expect(pickExistingOrg({ name: 'Lakes High School' }, new Map(), byKey, exOrgs, new Set())?.id).toBe(1);
    expect(pickExistingOrg({ name: 'Lakes' }, new Map(), new Map(), exOrgs, new Set())?.id).toBe(1);
    expect(pickExistingOrg({ name: 'Lakes' }, new Map(), new Map(), exOrgs, new Set([1]))).toBeUndefined();
  });
  it('team loose match needs same org, gender and level', () => {
    const exTeams = [
      { id: 10, org_id: 1, name: 'Lakes Varsity', gender: 'girls', level: 'varsity' },
      { id: 11, org_id: 1, name: 'Lakes JV', gender: 'girls', level: 'jv' },
    ];
    const pick = (t) => pickExistingTeam(t, 1, new Map(), new Map(), exTeams, new Set())?.id;
    expect(pick({ name: 'Varsity', gender: 'girls', level: 'varsity' })).toBe(10);
    expect(pick({ name: 'Varsity', gender: 'boys', level: 'varsity' })).toBeUndefined();
    expect(pickExistingTeam({ name: 'Varsity', gender: 'girls', level: 'varsity' }, 2, new Map(), new Map(), exTeams, new Set())).toBeUndefined();
  });
});
