import { describe, it, expect } from 'vitest';
import { fmtHeight, bioParts, bioLines } from '../playerProfile';

describe('bio line', () => {
  it('formats height', () => {
    expect(fmtHeight(6, 1)).toBe(`6'1"`);
    expect(fmtHeight(5, null)).toBe(`5'0"`);
    expect(fmtHeight(null, null)).toBe(null);
    expect(fmtHeight('', '')).toBe(null);
  });
  it('builds full line', () => {
    const p = { jersey_number: '12', position: 'OH', secondary_position: 'RS', height_ft: 6, height_in: 1, year: 'Jr', is_captain: true };
    expect(bioParts(p, 'Varsity').join(' · ')).toBe(`#12 · OH/RS · 6'1" · Jr · Varsity · Captain`);
  });
  it('skips blanks', () => {
    expect(bioParts({ jersey_number: '', position: 'S' }, null)).toEqual(['S']);
    expect(bioParts(null)).toEqual([]);
  });
  it('splits into two lines', () => {
    const p = { jersey_number: '12', position: 'OH', secondary_position: 'RS', height_ft: 6, height_in: 1, year: 'Jr', is_captain: true };
    expect(bioLines(p, 'Varsity')).toEqual([`#12 · OH/RS · 6'1"`, 'Jr · Varsity · Captain']);
    expect(bioLines({ year: 'Sr' }, null)).toEqual(['Sr']);
    expect(bioLines({ year: 'Sr' }, 'Varsity', { graduated: true })).toEqual(['Sr 🎓 · Varsity']);
  });
});
