import { getIntStorage, STORAGE_KEYS } from './storage';

// The team filter on the Scouting pages. It starts on the dashboard's selected team, and
// changing it only changes Scouting: it must never switch the team a new match records to.
// Kept in memory so it carries from the list to an opponent and back; switching team on
// the dashboard clears it.
let choice = null; // { teamId (null = all teams), dashboardTeamId }

const dashboardTeam = () => getIntStorage(STORAGE_KEYS.DEFAULT_TEAM_ID, null);

export function getScoutTeamId() {
  const now = dashboardTeam();
  return choice && choice.dashboardTeamId === now ? choice.teamId : now;
}

export function setScoutTeamId(teamId) {
  choice = { teamId, dashboardTeamId: dashboardTeam() };
}
