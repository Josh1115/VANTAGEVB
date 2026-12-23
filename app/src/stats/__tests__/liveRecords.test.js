import { describe, it, expect } from 'vitest';
import { computeMilestone, liveRecordAlerts, liveStatValue, pickLiveRecords } from '../liveRecords';

const board = (key, val, extra = {}) => ({ [key]: [{ val, name: 'Emma', year: 2025, historical: false, ...extra }, { val: 1 }] });

describe('live school record alerts', () => {
  it('says how close a number is to the record', () => {
    expect([21, 20, 19, 18, 16, 15, 0].map((n) => computeMilestone(n, 20))).toEqual(['beat', 'tie', 'one_away', 'pct90', 'pct80', null, null]);
    expect(computeMilestone(5.5, 6)).toBe('one_away'); // half blocks
    expect(computeMilestone(3, 0)).toBe(null);
    expect(computeMilestone(undefined, 5)).toBe(null);
  });
  it('uses the #1 row, needs 5 earlier matches unless the record was typed in', () => {
    const boards = { match: board('k', 20), team_match: board('ace', 15) };
    expect(pickLiveRecords(boards, 4)).toEqual([]);
    expect(pickLiveRecords(boards, 5).map((r) => [r.id, r.value, r.holder, r.year])).toEqual([
      ['match-k', 20, 'Emma', '2025'], ['team_match-ace', 15, null, '2025']]);
    expect(pickLiveRecords({ match: board('k', 20, { historical: true }) }, 0)).toHaveLength(1);
  });
  it('skips records too small to mean anything, and missing lists', () => {
    expect(pickLiveRecords({ match: { ...board('k', 9), ...board('ace', 3) }, team_match: { k: [] } }, 50)).toEqual([]);
    expect(pickLiveRecords(null, 50)).toEqual([]);
  });
  it('alerts for ANY player near the record, not only its holder, closest first', () => {
    const records = pickLiveRecords({ match: { ...board('k', 20), ...board('ace', 5) }, team_match: board('k', 50) }, 9);
    const alerts = liveRecordAlerts(records, { 11: { k: 19 }, 12: { k: 16, ace: 6 }, 13: { k: 2 } }, { k: 50 }, (id) => ({ 11: 'Ana', 12: 'Bea' }[id]));
    expect(alerts.map((a) => [a.playerName, a.record.stat, a.milestone])).toEqual([
      ['Bea', 'ace', 'beat'], ['Team', 'k', 'tie'], ['Ana', 'k', 'one_away'], ['Bea', 'k', 'pct80']]);
  });
  it('counts blocks the same way the Records page does', () => {
    expect(liveStatValue({ bs: 2, ba: 3, blk_tot: 3.5 }, 'blk')).toBe(3.5);
    expect(liveStatValue(null, 'k')).toBe(0);
  });
});
