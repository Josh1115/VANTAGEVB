import { describe, it, expect } from 'vitest';
import { upgradePrice } from '../planLimits';

describe('upgradePrice (Upgrade for $X)', () => {
  it('charges only the difference to a bigger plan', () => {
    expect(upgradePrice('1_team', '2_teams')).toEqual({ cents: 6000, label: '$60' });
    expect(upgradePrice('2_teams', '3_teams')).toEqual({ cents: 5000, label: '$50' });
    expect(upgradePrice('2_teams', '4_teams')).toEqual({ cents: 9000, label: '$90' });
    expect(upgradePrice('4_teams', '5plus_teams')).toEqual({ cents: 3000, label: '$30' });
    expect(upgradePrice('1_team', '5plus_teams').cents).toBe(18000);
  });
  it('is not an upgrade for same, smaller, trial, expired or master plans', () => {
    expect(upgradePrice('2_teams', '2_teams')).toBe(null);
    expect(upgradePrice('3_teams', '1_team')).toBe(null);
    expect(upgradePrice('trial', '2_teams')).toBe(null);
    expect(upgradePrice('inactive', '2_teams')).toBe(null);
    expect(upgradePrice('master', '2_teams')).toBe(null);
  });
});
