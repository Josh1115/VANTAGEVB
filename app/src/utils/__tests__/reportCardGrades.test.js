import { describe, it, expect } from 'vitest';
import { notEnoughToGrade, gradeDetails } from '../reportCardGrades';

describe('report card grade minimums', () => {
  it('one kill on one swing gets no grade', () => {
    expect(notEnoughToGrade('Attacking', { ta: 1, k: 1 })).toBe('1 of 20 swings');
  });
  it('grades once the minimum is reached, not before', () => {
    for (const [skill, key, min] of [
      ['Serving', 'sa', 20], ['Passing', 'p2', 20], ['Attacking', 'ta', 20],
      ['Defense', 'sp', 5], ['Blocking', 'sp', 5], ['Setting', 'sp', 5],
    ]) {
      expect(notEnoughToGrade(skill, { [key]: min - 1 })).not.toBeNull();
      expect(notEnoughToGrade(skill, { [key]: min })).toBeNull();
    }
  });
  it('receptions without a rating do not count toward a Passing grade', () => {
    expect(notEnoughToGrade('Passing', { pa: 30, p2: 5 })).toBe('5 of 20 rated passes');
  });
  it('treats missing numbers as zero', () => {
    expect(notEnoughToGrade('Defense', {})).toBe('0 of 5 sets');
  });
  it('lists the numbers behind a grade, blanks as zero', () => {
    expect(gradeDetails('Attacking', { k: 45, ta: 150 })).toEqual([
      { label: 'Kills', value: 45 }, { label: 'Errors', value: 0 }, { label: 'Swings', value: 150 },
    ]);
  });
});
