import { it, expect } from 'vitest';
import { planEndLine } from '../planEndLine';

const line = (plan, plan_expires_at = null) => planEndLine({ plan, plan_expires_at }, 'Varsity');
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString();

it('shows the last full day of a package', () => {
  expect(line('1_team', '2099-02-01T06:00:00Z')).toEqual({ text: 'Varsity: active until Jan 31, 2099', tone: 'ok' });
  expect(line('3_teams', '2099-08-01T05:00:00Z').text).toBe('Varsity: active until Jul 31, 2099');
});
it('turns orange for the last 30 days and red once it ended', () => {
  expect(line('1_team', inDays(29)).tone).toBe('soon');
  expect(line('1_team', inDays(40)).tone).toBe('ok');
  expect(line('1_team', '2026-02-01T06:00:00Z')).toEqual({ text: 'Varsity: plan ended Jan 31, 2026', tone: 'ended' });
});
it('master never expires; trial and unknown plans show nothing', () => {
  expect(line('master')).toEqual({ text: 'Varsity: no expiration (Master)', tone: 'ok' });
  expect(line('trial')).toBe(null);
  expect(line('inactive')).toBe(null);
  expect(planEndLine(null, 'Varsity')).toBe(null);
});
