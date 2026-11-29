import { describe, it, expect } from 'vitest';
import { commitsSummary, awardsSummary, programSummary } from '../historySummary';

describe('History section summaries', () => {
  it('commits', () => {
    expect(commitsSummary([])).toMatch(/^No commits yet/);
    expect(commitsSummary([{ player_name: 'Jane Smith', college: 'Ohio State' }])).toBe('1 commit · Latest: Jane Smith → Ohio State');
    expect(commitsSummary([{ player_name: 'A', college: 'X' }, { player_name: 'B', college: 'Y' }])).toBe('2 commits · Latest: A → X');
  });
  it('awards — newest winner by year, ignores deleted award types', () => {
    const types = [{ id: 1, name: 'Team MVP' }, { id: 2, name: 'All-Conference' }];
    const winners = [
      { id: 5, type_id: 1, player_name: 'Old', year: '2023' },
      { id: 6, type_id: 2, player_name: 'Jane', year: '2026' },
      { id: 7, type_id: 9, player_name: 'Ghost', year: '2030' },
    ];
    expect(awardsSummary(types, winners)).toBe('2 awards · Latest: All-Conference — Jane (2026)');
    expect(awardsSummary(types, [])).toBe('2 awards');
    expect(awardsSummary([], winners)).toMatch(/^No awards yet/);
  });
  it('program history', () => {
    expect(programSummary(0, null)).toMatch(/^No seasons yet/);
    expect(programSummary(1, { wins: 20, losses: 8, total: 28 })).toBe('1 season · 20–8 all-time');
    expect(programSummary(12, { wins: 0, losses: 0, total: 0 })).toBe('12 seasons');
  });
});
