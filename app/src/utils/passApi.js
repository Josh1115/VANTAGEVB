// Talks to the server about Season Passes. Every call gives up after a few seconds:
// gym wifi often connects but never answers, and that must not hold up a match.
import { supabase } from './supabase';
import { getStorageItem, setStorageItem, STORAGE_KEYS } from './storage';

const TIMEOUT_MS = 4000;

// The device knows it has no connection: don't even try (reads retry for 7 seconds).
export const knownOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

export function withTimeout(promise, ms = TIMEOUT_MS) {
  let timer;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms); }),
  ]).finally(() => clearTimeout(timer));
}

function readList(key) {
  try {
    const v = JSON.parse(getStorageItem(key) ?? 'null');
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

export const readCachedPasses = () => readList(STORAGE_KEYS.PASSES_CACHE);

export function cachePasses(passes) {
  setStorageItem(STORAGE_KEYS.PASSES_CACHE, JSON.stringify(passes));
}

// Passes the coach is keeping for a team they haven't made yet.
export const readPassesForNewTeam = () => readList(STORAGE_KEYS.PASS_FOR_NEW_TEAM) ?? [];
export function setPassForNewTeam(passId, on) {
  const rest = readPassesForNewTeam().filter((id) => id !== passId);
  const next = on ? [...rest, passId] : rest;
  setStorageItem(STORAGE_KEYS.PASS_FOR_NEW_TEAM, next.length ? JSON.stringify(next) : null);
}

const readReleases = (key = STORAGE_KEYS.PASS_RELEASES) => readList(key) ?? [];
const freed = (passes, ids) => passes.map((p) => (ids.includes(p.id) ? { ...p, team_uid: null, team_key: null } : p));

// The coach deleted these passes' team (merge = it was a duplicate copy being merged
// away). Remembered on this device until the server has been told, so deleting a team
// offline never costs a pass. The server decides: a pass used for a match, or attached
// more than 24 hours ago, stays with its team unless it's a merge.
export function queueRelease(ids, merge = false) {
  if (!ids.length) return;
  const key = merge ? STORAGE_KEYS.PASS_RELEASES_MERGE : STORAGE_KEYS.PASS_RELEASES;
  setStorageItem(key, JSON.stringify([...new Set([...readReleases(key), ...ids])]));
}

// Tell the server about queued releases. Returns the ids it still hasn't heard about.
async function sendReleases(key, merge) {
  const ids = readReleases(key);
  if (!ids.length) return [];
  const { error } = await withTimeout(supabase.rpc('release_season_passes', { p_pass_ids: ids, p_merge: merge }));
  if (error) return ids;
  const left = readReleases(key).filter((id) => !ids.includes(id));
  setStorageItem(key, left.length ? JSON.stringify(left) : null);
  return [];
}

// This coach's passes, or null when the server couldn't be asked.
export async function loadPasses(userId) {
  if (knownOffline()) return null;
  try {
    // A dead login would be sent as a logged-out visitor, which the server refuses.
    const { data: auth } = await withTimeout(supabase.auth.getSession());
    if (!auth?.session) return null;
    const pending = [
      ...(await sendReleases(STORAGE_KEYS.PASS_RELEASES, false)),
      ...(await sendReleases(STORAGE_KEYS.PASS_RELEASES_MERGE, true)),
    ];
    const { data, error } = await withTimeout(
      supabase.from('season_passes').select('id, team_uid, team_key, starts_at, ends_at, removed_at, attached_at, used_at').eq('user_id', userId),
    );
    if (error || !data) return null;
    const passes = freed(data, pending);
    cachePasses(passes);
    return passes;
  } catch {
    return null;
  }
}

// true = attached, false = the server said no (already used or ended), null = no answer.
export async function attachPass(passId, teamUid, teamKey) {
  try {
    const { data, error } = await withTimeout(
      supabase.rpc('attach_season_pass', { p_pass_id: passId, p_team_uid: teamUid, p_team_key: teamKey }),
    );
    return error ? null : data === true;
  } catch {
    return null;
  }
}
