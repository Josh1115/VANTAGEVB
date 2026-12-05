import { describe, it, expect } from 'vitest';
import { ourShortName } from '../teamLabel';

describe('ourShortName (replaces "Us")', () => {
  it('uses the team abbreviation', () => { expect(ourShortName({ abbreviation: 'LHS', name: 'Lincoln Varsity' })).toBe('LHS'); });
  it('trims the abbreviation', () => { expect(ourShortName({ abbreviation: '  LHS ' })).toBe('LHS'); });
  it('falls back to the first 3 letters of the name', () => { expect(ourShortName({ abbreviation: '', name: 'lincoln' })).toBe('LIN'); });
  it('no team → empty, so the caller keeps "Us"', () => {
    expect(ourShortName(null)).toBe('');
    expect(ourShortName({})).toBe('');
  });
});
