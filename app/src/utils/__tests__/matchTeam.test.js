import { describe, it, expect } from 'vitest';
import { pickMatchSeasonId, matchTeamLabel } from '../matchTeam';

const seasons = [
  { id: 1, team_id: 1, year: 2026 }, { id: 11, team_id: 1, year: 2027 }, // Boys
  { id: 3, team_id: 3, year: 2026 },                                    // Girls
];
const pick = (o) => pickMatchSeasonId({ seasons, ...o });

describe('which team a new match is for', () => {
  it('uses the selected team and its newest season', () => {
    expect(pick({ selectedTeamId: 3 })).toBe(3);
    expect(pick({ selectedTeamId: 1 })).toBe(11);
  });
  it('a season in the link beats the selected team', () => {
    expect(pick({ selectedTeamId: 3, requestedSeasonId: '1' })).toBe(1);
    expect(pick({ selectedTeamId: 3, requestedSeasonId: '999' })).toBe(3);
  });
  it('a match that already exists always keeps its own team', () => {
    expect(pick({ selectedTeamId: 3, requestedSeasonId: '3', startingMatch: { season_id: 1 } })).toBe(1);
  });
  it('never guesses between teams, but fills in an only team', () => {
    expect(pick({ selectedTeamId: null })).toBeNull();
    expect(pick({ selectedTeamId: 99 })).toBeNull();
    expect(pickMatchSeasonId({ seasons: [seasons[2]] })).toBe(3);
    expect(pickMatchSeasonId({ seasons: [] })).toBeNull();
  });
  it('says boys or girls, once', () => {
    expect(matchTeamLabel({ name: 'Varsity', gender: 'F' })).toBe('Girls Varsity');
    expect(matchTeamLabel({ name: 'Boys JV', gender: 'M' })).toBe('Boys JV');
    expect(matchTeamLabel({ name: 'Varsity', gender: 'M' }, 'Lake Zurich')).toBe('Lake Zurich Boys Varsity');
  });
});
