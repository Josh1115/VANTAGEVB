import { describe, it, expect } from 'vitest';

import { gamesFromRecord } from '../gamesFromRecord';
describe('gamesFromRecord', () => {
  it('adds wins + losses', () => expect(gamesFromRecord('24', '8')).toBe(32));
  it('only wins typed', () => expect(gamesFromRecord('5', '')).toBe(5));
  it('only losses typed', () => expect(gamesFromRecord('', '3')).toBe(3));
  it('0-0 is 0 games', () => expect(gamesFromRecord('0', '0')).toBe(0));
  it('nothing typed = blank', () => expect(gamesFromRecord('', '')).toBe(null));
});
