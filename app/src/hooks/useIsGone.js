import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';

// true once we know this row isn't on the device (deleted, or a bad link).
// undefined while still checking, so pages never flash "not found" while loading.
export function useIsGone(table, id) {
  return useLiveQuery(async () => !Number.isFinite(id) || !(await db.table(table).get(id)), [table, id]);
}
