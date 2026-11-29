import { describe, it, expect } from 'vitest';
import { yearOptions, schoolYearFor, rosterChoices, winnerIsPlayer } from '../awardWinners';

describe('yearOptions', () => {
  it('goes from next year down to 1990', () => {
    const y = yearOptions(2026);
    expect(y[0]).toBe('2027');
    expect(y[y.length - 1]).toBe('1990');
  });
  it('keeps an old odd value so editing does not lose it', () => {
    expect(yearOptions(2026, '2024-25')[0]).toBe('2024-25');
    expect(yearOptions(2026, '2025').filter(v => v === '2025')).toHaveLength(1);
  });
});

describe('schoolYearFor', () => {
  it('uses the current grade for this season', () => {
    expect(schoolYearFor('Jr', 2026, 2026)).toBe('Junior');
  });
  it('works backwards for older awards', () => {
    expect(schoolYearFor('Sr', 2026, 2024)).toBe('Sophomore');
  });
  it('is blank when it cannot tell', () => {
    expect(schoolYearFor('Fr', 2026, 2024)).toBe('');
    expect(schoolYearFor('', 2026, 2026)).toBe('');
    expect(schoolYearFor('Jr', 2026, '2024-25')).toBe('');
  });
});

describe('rosterChoices', () => {
  const players = [
    { name: 'Zoe Adams', is_active: true },
    { name: 'Amy Brown', is_active: false },
    { name: 'Beth Cole', is_active: true },
    { name: 'Gone Girl', is_active: false, removed: true },
  ];
  it('lists current players first, then past, A to Z, without removed ones', () => {
    expect(rosterChoices(players).map(p => p.name)).toEqual(['Beth Cole', 'Zoe Adams', 'Amy Brown']);
  });
  it('filters by typed name', () => {
    expect(rosterChoices(players, 'bro').map(p => p.name)).toEqual(['Amy Brown']);
  });
});

describe('winnerIsPlayer', () => {
  const jane = { uid: 'u1', name: 'Jane Smith' };
  it('matches linked winners by uid even if the name was typed differently', () => {
    expect(winnerIsPlayer({ player_uid: 'u1', player_name: 'Janie S' }, jane)).toBe(true);
  });
  it('does not match a different linked player with the same name', () => {
    expect(winnerIsPlayer({ player_uid: 'u2', player_name: 'Jane Smith' }, jane)).toBe(false);
  });
  it('still matches old typed-in winners by name', () => {
    expect(winnerIsPlayer({ player_name: ' jane smith ' }, jane)).toBe(true);
  });
});
