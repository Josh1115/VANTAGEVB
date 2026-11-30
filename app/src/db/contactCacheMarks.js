// Bookkeeping for the per-match saved tap lists (stats/contactCache.js), kept
// free of any database import so db/schema.js can call it from its hooks.
//
// - epoch: a random tag saved on every cached list. A new epoch (after a
//   restore, a sync, or if localStorage was wiped) makes every old list invalid.
// - dirty: matches whose taps changed since their list was saved. Kept in
//   localStorage so it survives the app closing before the list is rebuilt.
// - seq: bumps on every tap write in this tab, so a list read before a change
//   is never saved after it.

const EPOCH_KEY = 'vantage_cc_epoch';
const DIRTY_KEY = 'vantage_cc_dirty';

let seq = 0;
let dirtyMem = null;
let listener = null;

function loadDirty() {
  if (dirtyMem) return dirtyMem;
  try { dirtyMem = new Set(JSON.parse(localStorage.getItem(DIRTY_KEY) || '[]')); } catch { dirtyMem = new Set(); }
  return dirtyMem;
}
function saveDirty() {
  try { localStorage.setItem(DIRTY_KEY, JSON.stringify([...loadDirty()])); } catch { /* storage full/private */ }
}

export function cacheEpoch() {
  try {
    let e = localStorage.getItem(EPOCH_KEY);
    if (!e) { e = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`; localStorage.setItem(EPOCH_KEY, e); }
    return e;
  } catch { return null; } // no localStorage → cacheEpoch() null → nothing is ever trusted
}

export const changeSeq = () => seq;

// Another tab may have marked matches; re-read localStorage on every check.
export function dirtyMatchIds() {
  dirtyMem = null;
  return new Set(loadDirty());
}

export function markContactsChanged(matchId) {
  seq++;
  if (matchId == null) return;
  const d = loadDirty();
  if (!d.has(matchId)) { d.add(matchId); saveDirty(); }
  listener?.(matchId);
}

export function clearDirty(matchIds) {
  dirtyMem = null;
  const d = loadDirty();
  let changed = false;
  for (const id of matchIds) changed = d.delete(id) || changed;
  if (changed) saveDirty();
}

export function resetCacheMarks() {
  seq++;
  dirtyMem = new Set();
  try { localStorage.removeItem(EPOCH_KEY); localStorage.removeItem(DIRTY_KEY); } catch { /* ignore */ }
}

export function onContactsChanged(fn) { listener = fn; }
