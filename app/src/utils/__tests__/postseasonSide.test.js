import { describe, it, expect } from 'vitest';
import { postseasonSide } from '../seasonSummary';

const R = { match_type: 'regular' };
const P = { match_type: 'ihsa-playoffs' };
const lines = (list) => list.map((_, i) => postseasonSide(list, i));

describe('postseasonSide', () => {
  it('oldest first: line before the first playoff game, arrows down', () => {
    expect(lines([R, R, P, P])).toEqual([null, null, 'below', null]);
  });
  it('newest first: line after the last playoff game, arrows up', () => {
    expect(lines([P, P, R, R])).toEqual([null, null, 'above', null]);
  });
  it('no line when all regular or all playoffs', () => {
    expect(lines([R, R, R])).toEqual([null, null, null]);
    expect(lines([P, P])).toEqual([null, null]);
  });
  it('only one line even if a later switch happens', () => {
    expect(lines([R, P, R, P])).toEqual([null, 'below', null, null]);
  });
});
