import { it, expect } from 'vitest';
import { planEndLine } from '../planEndLine';

const line = (plan, plan_expires_at = null) => planEndLine({ plan, plan_expires_at }, 'Varsity');
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString();

it('shows the last full day of a package', () => {
  expect(line('1_team', '2099-02-01T06:00:00Z')).toEqual({ text: 'Varsity Expires: 01/31/99', tone: 'ok' });
  expect(line('3_teams', '2099-08-01T05:00:00Z').text).toBe('Varsity Expires: 07/31/99');
});
it('turns orange for the last 30 days and red once it ended', () => {
  expect(line('1_team', inDays(29)).tone).toBe('soon');
  expect(line('1_team', inDays(40)).tone).toBe('ok');
  expect(line('1_team', '2026-02-01T06:00:00Z')).toEqual({ text: 'Varsity Expired: 01/31/26', tone: 'ended' });
});
it('master never expires, trial ends after 5 matches, unknown plans show nothing', () => {
  expect(line('master')).toEqual({ text: 'Varsity Expires: ∞', tone: 'ok' });
  expect(line('trial')).toEqual({ text: 'Varsity Expires: After 5th match', tone: 'ok' });
  expect(line('inactive')).toBe(null);
  expect(planEndLine(null, 'Varsity')).toBe(null);
});
