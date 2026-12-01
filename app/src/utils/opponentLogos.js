import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { normOppName } from '../stats/queries';

// Live map of uploaded opponent logos keyed by name (ignoring capitals/spaces),
// for screens that only know an opponent by name. Use logoFor(map, name).
export function useOpponentLogos() {
  return useLiveQuery(async () => new Map(
    (await db.opponents.toArray()).filter((o) => o.logo_data_url).map((o) => [normOppName(o.name), o.logo_data_url])
  ), []);
}

export const logoFor = (map, name) => (name ? map?.get(normOppName(name)) ?? null : null);
