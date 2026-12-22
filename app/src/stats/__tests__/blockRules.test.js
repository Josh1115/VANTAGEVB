import { describe, it, expect } from 'vitest';
import { computePlayerStats, computeTeamStats } from '../engine';
import { BLOCK_HALF_FROM, blockTotal } from '../blockRules';
import { fmtBlocks } from '../formatters';
import { buildBoxScoreRows } from '../export';

const block = (result, timestamp, extra = {}) =>
  ({ player_id: 1, match_id: 1, set_id: 1, action: 'block', result, timestamp, ...extra });
const OLD = BLOCK_HALF_FROM - 1, NEW = BLOCK_HALF_FROM;
const five = (ts) => [...Array(5)].map(() => block('solo', ts)).concat([...Array(5)].map(() => block('assist', ts)));

describe('half-block rule', () => {
  it('before the change: page totals stay as they were', () => {
    const s = computePlayerStats(five(OLD))[1];
    expect([blockTotal(s), s.blk]).toEqual([10, 7.5]);
    expect(fmtBlocks(s.blk, s)).toBe('8');
  });
  it('no timestamp counts as before the change', () => {
    expect(blockTotal(computeTeamStats(five(undefined)))).toBe(10);
  });
  it('after the change: solo 1, assist 0.5, same number everywhere', () => {
    const s = computePlayerStats(five(NEW))[1];
    expect([blockTotal(s), s.blk]).toEqual([7.5, 7.5]);
    expect(fmtBlocks(s.blk, s)).toBe('7.5');
    expect(blockTotal(computeTeamStats([block('assist', NEW), block('assist', NEW, { player_id: 2 })]))).toBe(1);
  });
  it('a season with both adds old and new correctly', () => {
    expect(blockTotal(computeTeamStats([...five(OLD), ...five(NEW)]))).toBe(17.5);
  });
  it('typed-in box scores and corrections (count) follow the rule', () => {
    expect(blockTotal(computeTeamStats([block('assist', NEW, { count: 3 })]))).toBe(1.5);
    expect(blockTotal(computeTeamStats([block('assist', OLD, { count: 3 })]))).toBe(3);
  });
  it('box score PDF shows halves', () => {
    const c = five(NEW);
    const { team } = buildBoxScoreRows([], {}, computeTeamStats(c));
    expect(team.cells[9]).toBe('7.5');
  });
});
