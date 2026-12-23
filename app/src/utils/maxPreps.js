// MaxPreps Team ID lives on each team (synced), since Varsity and JV have
// different MaxPreps IDs. Older installs kept one ID in this device's
// localStorage — it still counts for the dashboard's default team only.
import { STORAGE_KEYS, getStorageItem, getIntStorage } from './storage';

export function legacyMaxPrepsId() {
  return String(getStorageItem(STORAGE_KEYS.MAXPREPS_TEAM_ID, '') ?? '').trim();
}

export function getMaxPrepsTeamId(team) {
  const own = String(team?.maxpreps_team_id ?? '').trim();
  if (own) return own;
  if (team && team.id === getIntStorage(STORAGE_KEYS.DEFAULT_TEAM_ID, null)) return legacyMaxPrepsId();
  return '';
}

// Plain-English reasons MaxPreps would reject the file; [] when it looks fine.
export function maxPrepsProblems(teamId, playerIds, playerNames, playerJerseys) {
  const problems = [];
  if (!teamId) problems.push('No MaxPreps Team ID is saved for this team (Settings → Data).');
  const noJersey = playerIds
    .filter((id) => String(playerJerseys[id] ?? '').trim() === '')
    .map((id) => playerNames[id] ?? 'Unknown player');
  if (noJersey.length) problems.push(`Missing jersey number: ${noJersey.join(', ')}. Add numbers on the team roster.`);
  return problems;
}

export const teamDisplayLabel = (t) =>
  [t?.name, t?.gender === 'F' ? 'Girls' : t?.gender === 'M' ? 'Boys' : null].filter(Boolean).join(' ');

// Sets each player was actually in, for the MaxPreps file: { [playerId]: count }.
// A set counts if they started it, came in as a sub or libero, or recorded a stat.
// A "lineup mistake" correction takes back the credit of the player taken out.
// Video corrections are all filed under the first set, so they don't show who
// played it; anyone with a stat still gets at least 1.
export function setsByPlayer({ sets, lineups, subs, contacts }) {
  const setIds = new Set(sets
    .filter((s) => s.status === 'complete' || s.status === 'in_progress')
    .map((s) => s.id));
  const credit = {}; // { [setId]: { [playerId]: number } }
  const add = (setId, pid, n) => {
    if (!pid || !setIds.has(setId)) return;
    const c = (credit[setId] ??= {});
    c[pid] = (c[pid] ?? 0) + n;
  };
  for (const l of lineups) add(l.set_id, l.player_id, 1);
  for (const r of subs) {
    add(r.set_id, r.player_in, 1);
    if (r.is_correction) add(r.set_id, r.player_out, -1);
  }
  const withStats = new Set();
  for (const c of contacts) {
    if (!c.player_id || c.opponent_contact) continue;
    withStats.add(c.player_id);
    if (c.source !== 'video_correction') add(c.set_id, c.player_id, Infinity); // a stat always wins
  }
  const out = {};
  for (const players of Object.values(credit)) {
    for (const [pid, n] of Object.entries(players)) if (n > 0) out[pid] = (out[pid] ?? 0) + 1;
  }
  for (const pid of withStats) out[pid] ??= 1;
  return out;
}

// Player rows for the MaxPreps file: everyone with a stat, plus an empty line for
// rostered players who got in but recorded nothing. servingPoints = { [playerId]: n }
// from computeServingPoints; MaxPreps counts every team point won on a player's serve.
export function withNoStatPlayers(playerStats, setCounts, playerNames, servingPoints = {}) {
  const extra = Object.keys(setCounts).filter((id) => !playerStats[id] && playerNames[id] != null);
  const ids = [...Object.keys(playerStats), ...extra];
  return Object.fromEntries(ids.map((id) => [id, { ...playerStats[id], srv_pt: servingPoints[id] ?? 0 }]));
}
