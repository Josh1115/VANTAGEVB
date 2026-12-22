import { describe, it, expect } from 'vitest';
import { varsityYearForNewSeason } from '../seasonUtils';
import { bioRows } from '../playerProfile';

describe('varsity year', () => {
  it('moves up one, stops at 4, and leaves blanks blank', () => {
    expect(varsityYearForNewSeason({ varsity_year: 2, grade_year: 2026 }, 2027)).toBe(3);
    expect(varsityYearForNewSeason({ varsity_year: 4 }, 2027)).toBe(4);
    expect(varsityYearForNewSeason({ varsity_year: null }, 2027)).toBe(null);
    expect(varsityYearForNewSeason({}, 2027)).toBe(null);
  });
  it('never moves up twice for the same season', () => {
    expect(varsityYearForNewSeason({ varsity_year: 3, grade_year: 2027 }, 2027)).toBe(3);
  });
  it('shows on the profile only for varsity teams with a value', () => {
    expect(bioRows({ varsity_year: 3 }, { varsity: true })).toEqual([{ label: 'EXP VAR', short: 'EXP VAR', value: '3 yrs' }]);
    expect(bioRows({ varsity_year: 3 })).toEqual([]);
    expect(bioRows({}, { varsity: true })).toEqual([]);
  });
});
