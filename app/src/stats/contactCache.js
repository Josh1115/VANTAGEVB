// Fast "all taps for these matches": reads one saved list per finished match
// (contact_cache) instead of every tap row, which is what made Records, player
// Awards and the dashboard slow once a team had a few seasons.
//
// The taps in `contacts` stay the only source of truth. A saved list is used
// only when it has this device's current epoch and its match isn't marked as
// changed (db/contactCacheMarks.js); otherwise the taps are read directly and
// the list is rebuilt. Output is identical to
// db.contacts.where('match_id').anyOf(ids).toArray(): same rows, same order.
import Dexie from 'dexie';
import { db } from '../db/schema';
import { MATCH_STATUS } from '../constants';
import { cacheEpoch, changeSeq, dirtyMatchIds, clearDirty, resetCacheMarks, onContactsChanged } from '../db/contactCacheMarks';

// A changed match's saved list is deleted soon after, so open pages that read it
// refresh (their live queries watch contact_cache).
let pendingDrop = new Set();
let dropTimer = null;
onContactsChanged((matchId) => {
  pendingDrop.add(matchId);
  if (dropTimer) return;
  dropTimer = setTimeout(() => {
    const ids = [...pendingDrop];
    pendingDrop = new Set();
    dropTimer = null;
    Dexie.ignoreTransaction(() => db.contact_cache.bulkDelete(ids)).catch(() => {});
  }, 300);
});

const byKey = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export async function getContactsForMatches(matchIds) {
  const ids = [...new Set((matchIds ?? []).filter((id) => id != null))];
  if (!ids.length) return [];
  ids.sort(byKey); // anyOf() returns rows sorted by match_id, then id

  const seqAtStart = changeSeq();
  const epoch = cacheEpoch();
  const dirty = dirtyMatchIds();
  let rows = [];
  if (epoch) {
    try { rows = await db.contact_cache.bulkGet(ids); } catch { rows = []; }
  }

  const byMatch = new Map();
  const missing = [];
  ids.forEach((id, i) => {
    const r = rows[i];
    if (r && r.epoch === epoch && !dirty.has(id) && Array.isArray(r.contacts)) byMatch.set(id, r.contacts);
    else missing.push(id);
  });

  if (missing.length) {
    const fresh = await db.contacts.where('match_id').anyOf(missing).toArray();
    const groups = new Map(missing.map((id) => [id, []]));
    for (const c of fresh) groups.get(c.match_id)?.push(c);
    for (const [id, cs] of groups) byMatch.set(id, cs);
    if (epoch) saveLater(groups, epoch, seqAtStart);
  }

  const out = [];
  for (const id of ids) for (const c of byMatch.get(id) ?? []) out.push(c);
  return out;
}

// Save rebuilt lists for finished matches, outside the caller's (often
// read-only live-query) context. Skipped if any tap changed since the read.
function saveLater(groups, epoch, seqAtStart) {
  const snap = [...groups].map(([id, cs]) => [id, cs.map((c) => ({ ...c }))]);
  setTimeout(() => {
    Dexie.ignoreTransaction(async () => {
      if (changeSeq() !== seqAtStart || cacheEpoch() !== epoch) return;
      const matches = await db.matches.bulkGet(snap.map(([id]) => id));
      const keep = snap.filter((_, i) => matches[i]?.status === MATCH_STATUS.COMPLETE);
      if (!keep.length) return;
      await db.transaction('rw', db.contact_cache, async () => {
        if (changeSeq() !== seqAtStart) return;
        await db.contact_cache.bulkPut(keep.map(([match_id, contacts]) => ({ match_id, epoch, contacts })));
      });
      if (changeSeq() === seqAtStart) clearDirty(keep.map(([id]) => id));
    }).catch(() => {});
  }, 0);
}

// After a restore or sync rewrote the database: forget every saved list.
export async function resetContactCache() {
  resetCacheMarks();
  try { await Dexie.ignoreTransaction(() => db.contact_cache.clear()); } catch { /* rebuilt lazily anyway */ }
}
