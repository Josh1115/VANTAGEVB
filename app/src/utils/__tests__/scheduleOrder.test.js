import { describe, it, expect } from 'vitest';
import { newestFirst, isPostseasonBoundary } from '../seasonSummary';
const m = (id, date, type = 'reg-season', time) => ({ id, date, match_type: type, match_time: time });
describe('schedule order + postseason divider', () => {
  const list = newestFirst([
    m(1, '2026-09-01'), m(2, '2026-09-10', 'tourney', '09:00'), m(3, '2026-09-10', 'tourney', '11:00'),
    m(4, '2026-10-20', 'ihsa-playoffs'), m(5, '2026-10-24', 'ihsa-playoffs'), m(6, '2026-10-15'),
  ]);
  it('newest first, same-day games latest time first', () => {
    expect(list.map(x => x.id)).toEqual([5, 4, 6, 3, 2, 1]);
  });
  it('divider only before the first regular-season card after postseason', () => {
    expect(list.map((_, i) => isPostseasonBoundary(list, i))).toEqual([false, false, true, false, false, false]);
  });
  it('no postseason games = no divider', () => {
    const reg = newestFirst([m(1, '2026-09-01'), m(2, '2026-09-02')]);
    expect(reg.some((_, i) => isPostseasonBoundary(reg, i))).toBe(false);
  });
});
