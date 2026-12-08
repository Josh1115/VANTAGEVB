import { it, expect } from 'vitest';
import { isBiggerPlan } from '../planLimits';

it('an active paid plan is not offered a bigger one', () => {
  expect(isBiggerPlan('1_team', '2_teams')).toBe(true);
  expect(isBiggerPlan('4_teams', '5plus_teams')).toBe(true);
  expect(isBiggerPlan('2_teams', '2_teams')).toBe(false);
  expect(isBiggerPlan('3_teams', '1_team')).toBe(false);
});
it('everyone else can buy any size', () => {
  for (const plan of ['trial', 'inactive', 'master', undefined]) expect(isBiggerPlan(plan, '5plus_teams')).toBe(false);
});
