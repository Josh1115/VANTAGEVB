import { describe, it, expect } from 'vitest';
import { teamAccess, teamLimit, suggestedTeam, passReminders, passDaysLeft, passEndIfBoughtNow, passEndLabel, passForTeam, pickWaitingPass, passTeamKey, passTeamLabel, teamEndLine, canFreePass } from '../seasonPasses';

const now = new Date('2026-12-08T18:00:00Z');
const later = '2027-09-09T10:00:00Z'; // last day Sep 8 in Hawaii
const past = '2026-12-01T10:00:00Z';
const team = (id, extra) => ({ id, uid: `t${id}`, orgName: 'Lincoln', name: 'Varsity', gender: 'F', level: 'varsity', ...extra });
const V = team(1), J = team(2, { name: 'JV', level: 'jv' });
const pass = (id, extra) => ({ id, team_uid: null, team_key: null, ends_at: later, removed_at: null, ...extra });
const PACKAGE = { plan: '1_team', plan_expires_at: '2027-01-31T06:00:00Z' };
const EXPIRED = { plan: '1_team', plan_expires_at: past };
const NONE = { plan: 'inactive' };
const ask = (profile, passes, t = V, teams = [V, J]) => {
  const a = teamAccess({ profile, passes, teams, team: t, now });
  return [a.status, a.source, a.matchLimit];
};

describe('who can add a match', () => {
  it('master first, whatever the passes say', () => {
    expect(ask({ plan: 'master' }, null)).toEqual(['ok', 'master', Infinity]);
    expect(ask({ plan: 'master' }, [pass('a', { ends_at: past, team_uid: 't1' })])).toEqual(['ok', 'master', Infinity]);
  });
  it('packages and trials work as before', () => {
    expect(ask(PACKAGE, [])).toEqual(['ok', 'package', 50]);
    expect(ask({ plan: 'trial' }, [])).toEqual(['ok', 'trial', 5]);
    expect(ask(EXPIRED, [])).toEqual(['locked', null, 50]);
  });
  it('a pass covers its own team only, 50 matches a season', () => {
    const p = [pass('a', { team_uid: 't1' })];
    expect(ask(NONE, p, V)).toEqual(['ok', 'pass', 50]);
    expect(ask(NONE, p, J)).toEqual(['locked', null, 50]);
    expect(ask(EXPIRED, p, V)).toEqual(['ok', 'pass', 50]);
  });
  it('ended and refunded passes stop working', () => {
    expect(ask(NONE, [pass('a', { team_uid: 't1', ends_at: past })])[0]).toBe('locked');
    expect(ask(NONE, [pass('a', { team_uid: 't1', removed_at: past })])[0]).toBe('locked');
  });
  it('a waiting pass asks for its team', () => {
    expect(ask(NONE, [pass('a')])[0]).toBe('attach');
    expect(ask({ plan: 'trial' }, [pass('a')])[0]).toBe('attach');
  });
  it('anything it cannot be sure about is allowed', () => {
    expect(ask(NONE, null)).toEqual(['ok', 'unknown', 50]);
    expect(ask(null, [])).toEqual(['ok', 'unknown', 50]);
    expect(ask(NONE, [pass('a', { team_uid: 'gone', team_key: 'x' })])).toEqual(['ok', 'unclear', 50]);
  });
});

describe('recognising the team', () => {
  it('falls back to school, name, gender, level and age when the uid changed', () => {
    const p = pass('a', { team_uid: 'old', team_key: passTeamKey(V) });
    expect(passForTeam(V, [p], [V, J])?.id).toBe('a');
    expect(passForTeam(J, [p], [V, J])).toBe(null);
    expect(passForTeam(V, [p], [V, team(3)])).toBe(null); // two teams fit: unclear
  });
  it('keeps same-named club teams apart by age', () => {
    const a = team(1, { name: 'Elite', level: null, age_group: '16U' }), b = team(2, { name: 'Elite', level: null, age_group: '17U' });
    const p = pass('a', { team_uid: 'old', team_key: passTeamKey(b) });
    expect(passForTeam(a, [p], [a, b])).toBe(null);
    expect(passForTeam(b, [p], [a, b])?.id).toBe('a');
  });
  it('two overlapping passes show the later date', () => {
    const ps = [pass('a', { team_uid: 't1', ends_at: '2027-02-01T10:00:00Z' }), pass('b', { team_uid: 't1' })];
    expect(passForTeam(V, ps, [V])?.id).toBe('b');
  });
});

it('team limits: free setup without a package, package teams plus passes', () => {
  expect(teamLimit(NONE, [], now)).toBe(Infinity);
  expect(teamLimit({ plan: 'trial' }, [], now)).toBe(1);
  expect(teamLimit(PACKAGE, [], now)).toBe(1);
  expect(teamLimit(PACKAGE, [pass('a', { team_uid: 't1' }), pass('b', { team_uid: 't1' }), pass('c')], now)).toBe(3);
});

it('suggests a team only when there is one and nothing covers it', () => {
  const s = (profile, passes, teams) => suggestedTeam({ profile, passes, teams, now })?.id ?? null;
  expect(s(NONE, [pass('a')], [V])).toBe(1);
  expect(s({ plan: 'trial' }, [pass('a')], [V])).toBe(1);
  expect(s(NONE, [pass('a')], [V, J])).toBe(null);
  expect(s(PACKAGE, [pass('a')], [V])).toBe(null);
  expect(s(NONE, [pass('a'), pass('b', { team_uid: 't1' })], [V])).toBe(null);
  expect(s(NONE, [pass('a')], [])).toBe(null);
});

it('reminds for the last 30 days, not after an early rebuy', () => {
  const soon = pass('a', { team_uid: 't1', ends_at: '2026-12-20T10:00:00Z' });
  expect(passReminders([soon], [V, J], now).map((r) => [r.team.id, r.daysLeft])).toEqual([[1, 11]]);
  expect(passReminders([soon, pass('b', { team_uid: 't1' })], [V, J], now)).toEqual([]);
});

it('shows the last day it works, not the day after', () => {
  expect(passEndLabel(pass('a'))).toBe('Sep 8, 2027');
});

it('counts calendar days to the last day', () => {
  const at = (d, h) => passDaysLeft(pass('a'), new Date(2027, 8, d, h)); // last day Sep 8
  expect([at(6, 13), at(7, 13), at(7, 23), at(8, 1), at(8, 13)]).toEqual([2, 1, 1, 0, 0]);
});

it('keeps a pass meant for a new team apart from the others', () => {
  const [a, b] = [pass('a'), pass('b')];
  expect(pickWaitingPass([a, b], ['a'])).toBe(b);
  expect(pickWaitingPass([a, b], ['a'], true)).toBe(a);
  expect(pickWaitingPass([a], ['a'])).toBe(a); // only one left: still usable
  expect(pickWaitingPass([], [])).toBe(null);
});

it('same-named teams never look the same', () => {
  const a = team(1, { name: 'Eagles' }), b = team(2, { name: 'Eagles', level: 'jv' }), c = team(3, { name: 'Eagles', level: 'jv', gender: 'M' });
  expect([a, b].map((t) => passTeamLabel(t, [a, b]))).toEqual(['Eagles · Varsity', 'Eagles · JV']);
  expect(new Set([a, b, c].map((t) => passTeamLabel(t, [a, b, c]))).size).toBe(3);
  const x = team(1, { name: 'Elite', level: null, age_group: '16U' }), y = team(2, { name: 'Elite', level: null, age_group: '17U' });
  expect(passTeamLabel(x, [x, y])).toBe('Elite · 16U');
  expect(passTeamLabel(V, [V, J])).toBe('Varsity');
});

describe("the dashboard's end date", () => {
  const line = (profile, passes, t = V) => teamEndLine({ profile, passes, teams: [V, J], team: t, now })?.text ?? null;
  const JAN = { plan: '1_team', plan_expires_at: '2027-02-01T06:00:00Z' };
  it('package coaches see their date', () => {
    expect(line(JAN, [])).toBe('Varsity Expires: 01/31/27');
    expect(line(EXPIRED, [])).toMatch(/^Varsity Expired: (11\/30|12\/01)\/26$/);
  });
  it('shows each team its own pass, the later date when both cover it', () => {
    const p = [pass('a', { team_uid: 't1' })];
    expect(line(NONE, p)).toBe('Varsity Expires: 09/08/27');
    expect(line(NONE, p, J)).toBe('JV: no Season Pass yet');
    expect(line(JAN, p)).toBe('Varsity Expires: 09/08/27');
    expect(line(JAN, p, J)).toBe('JV Expires: 01/31/27');
    expect(line(NONE, [pass('a', { team_uid: 't1', ends_at: past })])).toBe('Varsity Expired: 11/30/26');
  });
  it('master, trial, and nothing when there is no date', () => {
    expect(line({ plan: 'master' }, null)).toBe('Varsity Expires: ∞');
    expect(line({ plan: 'trial' }, [])).toBe('Varsity Expires: After 5th match');
    expect(line(null, null)).toBe(null);
    expect(line(NONE, null)).toBe(null);
  });
});

it('the date shown before paying matches what the server gives', () => {
  const on = (iso) => passEndIfBoughtNow(new Date(iso));
  expect(on('2026-12-08T18:00:00Z')).toBe('Sep 8, 2027');
  expect(on('2026-12-09T03:00:00Z')).toBe('Sep 8, 2027'); // still Dec 8 in Chicago
  expect(on('2026-11-30T18:00:00Z')).toBe('Aug 30, 2027');
  expect(on('2027-05-31T18:00:00Z')).toBe('Feb 29, 2028'); // leap year
  expect(on('2026-05-31T18:00:00Z')).toBe('Feb 28, 2027');
});

describe('canFreePass (24-hour lock)', () => {
  const now = Date.parse('2026-12-09T12:00:00Z');
  const hoursAgo = (h) => new Date(now - h * 3600 * 1000).toISOString();
  it('frees a pass chosen less than 24 hours ago and never used', () => {
    expect(canFreePass({ team_uid: 't', attached_at: hoursAgo(23), used_at: null }, now)).toBe(true);
  });
  it('keeps a pass chosen 24+ hours ago', () => {
    expect(canFreePass({ team_uid: 't', attached_at: hoursAgo(24), used_at: null }, now)).toBe(false);
  });
  it('keeps a pass used for a match, even inside 24 hours', () => {
    expect(canFreePass({ team_uid: 't', attached_at: hoursAgo(1), used_at: hoursAgo(0.5) }, now)).toBe(false);
  });
  it('keeps a pass with no attach time (old copy on the device)', () => {
    expect(canFreePass({ team_uid: 't', attached_at: undefined }, now)).toBe(false);
  });
});
