import { describe, it, expect } from 'vitest';
import { fmtHeight, bioParts, bioRows } from '../playerProfile';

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
  it('builds labeled rows', () => {
    const p = { jersey_number: '12', position: 'OH', secondary_position: 'RS', height_ft: 6, height_in: 1, year: 'Jr', is_captain: true };
    expect(bioRows(p)).toEqual([
      { label: 'NUMBER', short: 'NO', value: '#12' }, { label: 'HEIGHT', short: 'HT', value: `6'1"` }, { label: 'POSITION', short: 'POS', value: 'OH/RS' },
      { label: 'YEAR', value: 'Jr' }, { label: '', value: 'Captain' },
    ]);
    expect(bioRows({ year: 'Sr' })).toEqual([{ label: 'YEAR', value: 'Sr' }]);
    expect(bioRows({ year: 'Sr' }, { graduated: true })).toEqual([{ label: 'YEAR', value: 'Sr 🎓' }]);
  });
});
