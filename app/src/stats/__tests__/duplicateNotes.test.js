import { describe, it, expect } from 'vitest';
import { findDuplicateNotes } from '../autoScout';

const N = (id, match_id, value, created_at, auto) => ({ id, opp_id: 7, match_id, type: 'attack_pattern', value, created_at, auto });

describe('findDuplicateNotes', () => {
  it('drops the later copy and keeps the auto one', () => {
    expect(findDuplicateNotes([N(1, 5, '28 kills', '2026-12-01'), N(2, 5, '28 kills', '2026-11-05', true)])).toEqual([{ id: 1, sameTime: false }]);
    expect(findDuplicateNotes([N(1, 5, 'a', '2026-12-01'), N(2, 5, 'a', '2026-04-26')])).toEqual([{ id: 1, sameTime: false }]);
  });
  it('flags exact twins so the kept copy is not marked deleted', () => {
    expect(findDuplicateNotes([N(2, 5, 'a', 'x', true), N(1, 5, 'a', 'x', true)])).toEqual([{ id: 2, sameTime: true }]);
  });
  it('leaves typed notes, other matches and different text alone', () => {
    expect(findDuplicateNotes([N(1, null, 'a', 'x'), N(2, null, 'a', 'y'), N(3, 5, 'a', 'x'), N(4, 6, 'a', 'x'), N(5, 5, 'b', 'x')])).toEqual([]);
  });
});
