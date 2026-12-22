// Whether this device's saved data could be opened. Kept outside React (and out
// of the database itself) so the app can show the repair screen when it can't.
//
// Nothing here ever deletes data: the first failure just reloads once, because
// some failures are temporary (iPads can lose the storage connection for a
// moment). If it fails again, the coach decides on the repair screen.
//
// State: null = fine · { kind: 'damaged', error } = won't open ·
// { kind: 'restoring' } = damaged data was cleared at the coach's request and
// the cloud copy still has to be loaded (survives closing the app midway).
const RETRY_KEY = 'vbstat_db_retry';
const RESTORE_KEY = 'vbstat_db_restore_pending'; // holds the database's name, so it's per coach

let state = null;
const listeners = new Set();
function setState(next) {
  state = next;
  listeners.forEach((fn) => fn());
}

export const getRepairState = () => state;
export function subscribeRepairState(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function markRestorePending(dbName) { localStorage.setItem(RESTORE_KEY, dbName); }
export function clearRestorePending() {
  try { localStorage.removeItem(RESTORE_KEY); } catch { /* private mode */ }
  setState(null);
}

// teamCount guards the pending restore: if there is data here after all, the old
// database came back to life, so keep it and forget the restore.
export function dbOpened(dbName, teamCount) {
  try {
    sessionStorage.removeItem(RETRY_KEY);
    if (localStorage.getItem(RESTORE_KEY) !== dbName) return;
    if (teamCount === 0) setState({ kind: 'restoring' });
    else localStorage.removeItem(RESTORE_KEY);
  } catch { /* private mode */ }
}

export function dbOpenFailed(err, reload = () => window.location.reload()) {
  let canRetry = false;
  try {
    canRetry = sessionStorage.getItem(RETRY_KEY) !== '1';
    if (canRetry) sessionStorage.setItem(RETRY_KEY, '1');
  } catch { canRetry = false; } // can't remember the retry: never risk a reload loop
  if (canRetry) { reload(); return; }
  setState({ kind: 'damaged', error: err ?? new Error('Database could not be opened') });
}
