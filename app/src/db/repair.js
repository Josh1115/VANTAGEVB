import Dexie from 'dexie';
import { db } from './schema';
import { markRestorePending } from './openState';

const DELETE_WAIT_MS = 10000;
export const NO_CLOUD_DATA_MESSAGE = "your cloud backup doesn't have any teams in it. Nothing on this device was changed.";
export const OTHER_TAB_MESSAGE = 'your cloud backup is fine, but Vantage is open in another tab. Close the other tabs, then try again.';

// Clears a database that won't open. The caller must pass the coach's cloud copy,
// already downloaded; an empty one is refused and nothing is touched. Reload
// afterwards: a Dexie connection that failed to open can't be reused, so the cloud
// copy is loaded by the fresh page (openState's 'restoring').
export async function clearDamagedDb(cloudPayload, waitMs = DELETE_WAIT_MS) {
  if (!cloudPayload?.teams?.length) throw new Error(NO_CLOUD_DATA_MESSAGE);
  // Marked first: a delete held up by another tab can still go through later.
  markRestorePending(db.name);
  db.close();
  let timer;
  const tooLong = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(OTHER_TAB_MESSAGE)), waitMs);
  });
  try {
    await Promise.race([Dexie.delete(db.name), tooLong]);
  } finally {
    clearTimeout(timer);
  }
}
