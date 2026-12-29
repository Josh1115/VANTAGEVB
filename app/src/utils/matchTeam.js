import { exportTeamLabel } from './exportLabel';

// Which team/season a new match belongs to. Recording to the wrong team is costly to
// undo, so this never guesses between teams: it returns null and the coach picks.
export function pickMatchSeasonId({ seasons, startingMatch = null, requestedSeasonId = null, selectedTeamId = null }) {
  const has = (id) => seasons.some((s) => s.id === Number(id));
  // A match that already exists keeps its own team, whatever is selected.
  if (startingMatch) return has(startingMatch.season_id) ? startingMatch.season_id : null;
  if (requestedSeasonId && has(requestedSeasonId)) return Number(requestedSeasonId);
  const teamIds = [...new Set(seasons.map((s) => s.team_id))];
  const teamId  = teamIds.includes(selectedTeamId) ? selectedTeamId : teamIds.length === 1 ? teamIds[0] : null;
  // Newest season, same rule as the dashboard (ties on year → most recently created).
  return seasons
    .filter((s) => s.team_id === teamId)
    .sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0) || b.id - a.id)[0]?.id ?? null;
}

// "Girls Varsity" — two teams are often both just named "Varsity".
export const matchTeamLabel = (team, orgName = null) =>
  [orgName, team ? exportTeamLabel(team, team.gender) : '?'].filter(Boolean).join(' ');
