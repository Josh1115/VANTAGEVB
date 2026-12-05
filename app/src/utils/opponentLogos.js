import { useSyncExternalStore } from 'react';
import { ourShortName } from './teamLabel';
import { liveQuery } from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { normOppName } from '../stats/queries';
import { findMatchOpponent } from './shrinkLogo';

// One shared, live map of uploaded opponent logos keyed by name (ignoring
// capitals/spaces). Every screen shares a single database watcher, so long
// lists (records, reports) don't each query the database.
let current;
let subscription = null;
const listeners = new Set();
function ensureWatching() {
  if (subscription) return;
  subscription = liveQuery(async () => new Map(
    (await db.opponents.toArray()).filter((o) => o.logo_data_url).map((o) => [normOppName(o.name), o.logo_data_url])
  )).subscribe({
    next: (map) => { current = map; listeners.forEach((l) => l()); },
    error: () => {},
  });
}
const subscribe = (l) => { ensureWatching(); listeners.add(l); return () => listeners.delete(l); };

export function useOpponentLogos() {
  return useSyncExternalStore(subscribe, () => current);
}

export const logoFor = (map, name) => (name ? map?.get(normOppName(name)) ?? null : null);

// Both logos for one match: { ours, theirs } (either may be null).
export function useMatchLogos(matchId) {
  return useLiveQuery(async () => {
    if (matchId == null) return { ours: null, theirs: null };
    const match = await db.matches.get(matchId);
    if (!match) return { ours: null, theirs: null };
    const season = match.season_id ? await db.seasons.get(match.season_id) : null;
    const team = season?.team_id ? await db.teams.get(season.team_id) : null;
    const org = team?.org_id ? await db.organizations.get(team.org_id) : null;
    const opp = await findMatchOpponent(db, match).catch(() => null);
    return { ours: org?.logo_data_url || null, theirs: opp?.logo_data_url || null, away: match.location === 'away', ourName: ourShortName(team) };
  }, [matchId]) ?? { ours: null, theirs: null };
}
