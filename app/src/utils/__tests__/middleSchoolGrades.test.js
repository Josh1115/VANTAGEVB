import { describe, it, expect } from 'vitest';
import { nextGrade, gradeForNewSeason, isEighthGradeYear, isFinalYear, isSeniorYear } from '../seasonUtils';

describe('middle school grades', () => {
  it('moves 6th and 7th up one, same style', () => {
    expect(nextGrade('6th Grade')).toBe('7th Grade');
    expect(nextGrade('7th Grade')).toBe('8th Grade');
    expect(nextGrade('6th')).toBe('7th');
    expect(nextGrade('7')).toBe('8');
    expect(nextGrade('Gr 6')).toBe('Gr 7');
    expect(nextGrade('7TH GRADE')).toBe('8TH GRADE');
  });
  it('leaves 8th graders alone (they move up to high school)', () => {
    expect(nextGrade('8th Grade')).toBe(null);
    expect(gradeForNewSeason({ year: '8th Grade' }, 2027)).toBe('8th Grade');
  });
  it('recognises 8th graders as final year, not seniors', () => {
    for (const y of ['8th Grade', '8', '8th', 'Gr 8', 'grade 8']) expect(isEighthGradeYear(y)).toBe(true);
    expect(isEighthGradeYear('18U')).toBe(false);
    expect(isEighthGradeYear('7th Grade')).toBe(false);
    expect(isFinalYear('8th Grade')).toBe(true);
    expect(isFinalYear('Senior')).toBe(true);
    expect(isFinalYear('Junior')).toBe(false);
    expect(isSeniorYear('8th Grade')).toBe(false);
  });
  it('high school grades unchanged', () => {
    expect(nextGrade('Freshman')).toBe('Sophomore');
    expect(nextGrade('9')).toBe('10');
    expect(nextGrade('16U')).toBe(null);
  });
});
