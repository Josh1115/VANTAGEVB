import { describe, it, expect } from 'vitest';
import { gradeIndex, nextGrade, gradeForNewSeason } from '../seasonUtils';

describe('grade bump', () => {
  it('recognises grade spellings', () => {
    expect(gradeIndex('Freshman')).toBe(0);
    expect(gradeIndex('so')).toBe(1);
    expect(gradeIndex('JR.')).toBe(2);
    expect(gradeIndex('12th')).toBe(3);
    expect(gradeIndex('16U')).toBe(null);
    expect(gradeIndex('')).toBe(null);
  });
  it('moves up one grade in the same style', () => {
    expect(nextGrade('Freshman')).toBe('Sophomore');
    expect(nextGrade('Junior')).toBe('Senior');
    expect(nextGrade('Jr')).toBe('Sr');
    expect(nextGrade('SO.')).toBe('JR.');
    expect(nextGrade('9')).toBe('10');
    expect(nextGrade('11th')).toBe('12th');
  });
  it('leaves seniors and unknown grades alone', () => {
    expect(nextGrade('Senior')).toBe(null);
    expect(nextGrade('16U')).toBe(null);
    expect(gradeForNewSeason({ year: 'Senior' }, 2027)).toBe('Senior');
    expect(gradeForNewSeason({ year: null }, 2027)).toBe(null);
  });
  it('never bumps the same player twice for one season', () => {
    expect(gradeForNewSeason({ year: 'Junior' }, 2027)).toBe('Senior');
    expect(gradeForNewSeason({ year: 'Senior', grade_year: 2027 }, 2027)).toBe('Senior');
    expect(gradeForNewSeason({ year: 'Sophomore', grade_year: 2026 }, 2027)).toBe('Junior');
  });
});

import { gradeInSeason } from '../seasonUtils';
describe('gradeInSeason (grade shown on past records)', () => {
  const joshua = { id: 7, uid: 'j', year: 'Junior' };
  const s2025 = { id: 1, year: 2025 };
  const s2026 = { id: 2, year: 2026, new_season_changes: { players: [{ id: 7, uid: 'j', year: 'Sophomore' }] } };
  it('last season record shows the grade he had then', () => {
    expect(gradeInSeason(joshua, 1, [s2025, s2026])).toBe('Sophomore');
  });
  it('current season record shows his current grade', () => {
    expect(gradeInSeason(joshua, 2, [s2025, s2026])).toBe('Junior');
  });
  it('two seasons back walks through each Start Season', () => {
    const sr = { id: 7, uid: 'j', year: 'Senior' };
    const s2027 = { id: 3, year: 2027, new_season_changes: { players: [{ id: 7, uid: 'j', year: 'Junior' }] } };
    expect(gradeInSeason(sr, 1, [s2027, s2025, s2026])).toBe('Sophomore');
    expect(gradeInSeason(sr, 2, [s2025, s2026, s2027])).toBe('Junior');
    expect(gradeInSeason(sr, 3, [s2025, s2026, s2027])).toBe('Senior');
  });
  it('player untouched by a roll-over keeps the grade through it', () => {
    const other = { id: 9, year: 'Freshman' };
    expect(gradeInSeason(other, 1, [s2025, s2026])).toBe('Freshman');
  });
  it('matches a synced player by uid', () => {
    expect(gradeInSeason({ id: 70, uid: 'j', year: 'Junior' }, 1, [s2025, s2026])).toBe('Sophomore');
  });
  it('later season made without Start Season → blank, not a guess', () => {
    expect(gradeInSeason(joshua, 1, [s2025, { id: 2, year: 2026 }])).toBe('');
  });
  it('unknown player or season → blank', () => {
    expect(gradeInSeason(null, 1, [s2025])).toBe('');
    expect(gradeInSeason(joshua, 99, [s2025])).toBe('');
  });
});
