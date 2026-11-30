import { describe, it, expect } from 'vitest';
import { AWARD_PRESETS, availableAwardPresets, suggestAwardPresets, isPresetAward,
  AWARD_PRESTIGE, awardRank, compareAwardPrestige } from '../awardPresets';

describe('awardPresets', () => {
  it('has no duplicate award names', () => {
    const all = AWARD_PRESETS.flatMap(g => g.awards);
    expect(new Set(all).size).toBe(all.length);
  });

  it('returns everything when the team has no awards', () => {
    expect(availableAwardPresets([])).toEqual(AWARD_PRESETS);
  });

  it('hides awards the team already has, ignoring case and spaces', () => {
    const out = availableAwardPresets(['  team mvp ', 'TOURNAMENT MVP']);
    const names = out.flatMap(g => g.awards);
    expect(names).not.toContain('Team MVP');
    expect(names).not.toContain('Tournament MVP');
    expect(names).toContain('All-Tournament Team');
  });

  it('drops a group once all its awards are taken', () => {
    const out = availableAwardPresets(['All-Tournament Team', 'Tournament MVP']);
    expect(out.find(g => g.group === 'Tournament')).toBeUndefined();
  });
});

describe('suggestAwardPresets', () => {
  it('matches partly typed words', () => {
    expect(suggestAwardPresets('all conf')).toContain('All-Conference (1st Team)');
  });
  it('treats first/1st and dashes the same', () => {
    expect(suggestAwardPresets('first team all state')[0]).toBe('All-State (1st Team)');
    expect(suggestAwardPresets('All State 1st')[0]).toBe('All-State (1st Team)');
  });
  it('understands HM', () => {
    expect(suggestAwardPresets('all county hm')[0]).toBe('All-County Honorable Mention');
  });
  it('puts the closest match first', () => {
    expect(suggestAwardPresets('mvp')[0]).toBe('Team MVP');
    expect(suggestAwardPresets('all state')[0]).toBe('All-State');
  });
  it('skips names the team already has', () => {
    expect(suggestAwardPresets('team mvp', { exclude: ['Team MVP'] })).not.toContain('Team MVP');
  });
  it('returns nothing for blank or unrelated text', () => {
    expect(suggestAwardPresets('  ')).toEqual([]);
    expect(suggestAwardPresets('pizza party')).toEqual([]);
  });
  it('knows which names are on the list', () => {
    expect(isPresetAward(' team mvp ')).toBe(true);
    expect(isPresetAward('all conference')).toBe(false);
  });
});

describe('award prestige', () => {
  it('ranks every preset exactly once', () => {
    const all = AWARD_PRESETS.flatMap(g => g.awards).sort();
    expect([...AWARD_PRESTIGE].sort()).toEqual(all);
  });
  it('orders the big ones correctly', () => {
    const list = ['Team MVP', 'All-Conference (1st Team)', 'All-American (1st Team)', 'All-State (1st Team)'];
    expect(list.sort(compareAwardPrestige)).toEqual(['All-American (1st Team)', 'All-State (1st Team)', 'All-Conference (1st Team)', 'Team MVP']);
  });
  it('puts custom awards above team awards but below tournament awards', () => {
    expect(awardRank('Pizza Party Award')).toBeLessThan(awardRank('Team MVP'));
    expect(awardRank('Pizza Party Award')).toBeGreaterThan(awardRank('Player of the Week'));
  });
  it('ignores case and spaces', () => {
    expect(awardRank(' all-state (1st team) ')).toBe(awardRank('All-State (1st Team)'));
  });
});

import { ordinal, leaderPlace, statLeaderName, awardRank as rank2 } from '../awardPresets';
describe('stat leaders', () => {
  it('ordinal', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal))
      .toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st', '111th']);
  });
  it('place must be a whole number 1-999', () => {
    expect(leaderPlace('3')).toBe(3);
    expect([leaderPlace(''), leaderPlace('0'), leaderPlace('1.5'), leaderPlace('abc'), leaderPlace('1000')]).toEqual([null, null, null, null, null]);
  });
  it('builds the name', () => {
    expect(statLeaderName('Kills', 'State', '1')).toBe('1st in State in Kills');
    expect(statLeaderName('Digs', 'Conference', 2)).toBe('2nd in Conference in Digs');
    expect(statLeaderName('Kills', '', '1')).toBe('');
    expect(statLeaderName('Kills', 'State', '')).toBe('');
  });
  it('ranks: state > conference, lower place higher, below All-State 3rd team', () => {
    const s1 = rank2('1st in State in Kills'), s2 = rank2('2nd in State in Kills'), c1 = rank2('1st in Conference in Kills');
    expect(s1).toBeLessThan(s2);
    expect(s2).toBeLessThan(c1);
    expect(rank2('All-State (3rd Team)')).toBeLessThan(s1);
    expect(s1).toBeLessThan(rank2('All-State Honorable Mention'));
    expect(c1).toBeLessThan(rank2('All-Conference Honorable Mention'));
    expect(c1).toBeLessThan(rank2('Team MVP'));
  });
});
