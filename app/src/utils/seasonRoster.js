import { db } from '../db/schema';
import { getContactsForMatches } from '../stats/queries';

// The roster for one season of a team, the same list the Roster page shows.
// Past or ended seasons: the roster saved when the season was ended
// (season.roster_uids), plus anyone who recorded a stat that season. Seasons
// ended before roster snapshots existed fall back to all archived players.
// Returns null for the current season (most recent and not yet ended): the
// caller then shows active players.
export async function loadSeasonRoster(teamId, seasonId) {
  if (!seasonId) return null;
  // Check freshly whether this is the most recent season
  const allSeasons = await db.seasons.where('team_id').equals(teamId).toArray();
  const latest = allSeasons.sort((a, b) => b.year - a.year)[0];
  if (seasonId === latest?.id && latest.status !== 'ended') return null; // current season — skip
  const season = allSeasons.find(s => s.id === seasonId);
  const snapshot = Array.isArray(season?.roster_uids) ? new Set(season.roster_uids) : null;
  const [matches, rosterPlayers] = await Promise.all([
    db.matches.where('season_id').equals(seasonId).toArray(),
    snapshot
      ? db.players.where('team_id').equals(teamId).filter(p => snapshot.has(p.uid)).toArray()
      : db.players.where('team_id').equals(teamId).filter(p => !p.is_active).toArray(),
  ]);
  // Skip deleted players, and anyone already listed (same row, same
  // synced uid, or same name — duplicate copies of one player).
  const seen = new Set();
  const all = [];
  const add = (p) => {
    if (!p || p.removed) return;
    const keys = [`id:${p.id}`, p.uid && `uid:${p.uid}`, p.name?.trim() && `name:${p.name.trim().toLowerCase()}`].filter(Boolean);
    if (keys.some(k => seen.has(k))) return;
    keys.forEach(k => seen.add(k));
    all.push(p);
  };
  rosterPlayers.forEach(add);
  if (matches.length) {
    const matchIds = matches.map(m => m.id);
    const contacts = await getContactsForMatches(matchIds);
    const contactIds = [...new Set(contacts.map(c => c.player_id).filter(Boolean))];
    const contactPlayers = await db.players.bulkGet(contactIds);
    contactPlayers.forEach(add);
  }
  return all.sort((a, b) => Number(a.jersey_number) - Number(b.jersey_number));
}
