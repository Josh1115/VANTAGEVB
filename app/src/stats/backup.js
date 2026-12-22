import { db } from '../db/schema';
import { STORAGE_KEYS } from '../utils/storage';
import { raiseTrialCreatedFloor } from '../utils/trialMatchCount';
import { supabase } from '../utils/supabase';
import { todayLocalDateStr } from '../utils/matchDate';
import { applyDeletes, readMarkers, deletedTheirTeams, reviveRestoredRows } from './deleteMarkers';
import { parseMergePreviewFromData, executeMerge, autoSyncDecision, tombstoneKeyForMatch, isMatchTombstoneOutdated, dedupeLocalMatches } from './merge';
import { cascadeDeleteMatchRow } from './queries';
import { resetContactCache } from './contactCache';
import { uploadPayloadFile, removePayloadFile, resolveCloudPayload, isStoragePointer } from './cloudPayload';
import { TRIAL_MATCH_LIMIT, AUTO_SYNC_ENABLED } from '../constants';
import { assertLatestApp } from '../utils/appUpdate';

const BACKUP_VERSION = 1;

// Tables that must exist in every backup (present since v1)
const REQUIRED_TABLES = [
  'organizations', 'teams', 'seasons', 'players', 'opponents',
  'matches', 'sets', 'lineups', 'substitutions', 'rallies', 'contacts',
];

// Tables added in later schema versions; absent in older backups → treated as empty
const OPTIONAL_TABLES = [
  'saved_lineups', 'records', 'practice_sessions',
  'opp_tendencies', 'timeouts', 'historical_records', 'season_history',
  'tourney_entries', 'player_commits', 'accolade_types', 'accolade_winners',
  'tombstones',
];

const ALL_TABLES = [...REQUIRED_TABLES, ...OPTIONAL_TABLES];

// localStorage keys left out of backups, and ignored if a backup has them. Account credentials are never
// exported so a shared backup file can't be used to hijack another coach's account.
const BLOCKED_SETTINGS_KEYS = new Set([
  STORAGE_KEYS.ACCOUNT_TOKEN,
  STORAGE_KEYS.ACCOUNT_EMAIL,
  // Season Pass notes belong to this device right now. An old "free this pass" note
  // coming back from a backup would take the pass off its team.
  STORAGE_KEYS.PASSES_CACHE,
  STORAGE_KEYS.PASS_RELEASES,
  STORAGE_KEYS.PASS_FOR_NEW_TEAM,
]);
const SETTINGS_KEYS = Object.values(STORAGE_KEYS).filter((k) => !BLOCKED_SETTINGS_KEYS.has(k));

// ── Migration ──────────────────────────────────────────────────────────────────
// Add cases here as BACKUP_VERSION increases.
function migrateBackup(data) {
  const v = data.version ?? 0;
  if (v > BACKUP_VERSION) {
    throw new Error(
      `This backup was created with a newer version of the app (v${v}). ` +
      `Please update the app before importing.`
    );
  }
  // v1 → current: nothing to migrate yet; future versions go here as:
  //   if (v < 2) { data.newField = data.newField ?? defaultValue; data.version = 2; }
  return data;
}

// ── Shared helpers ─────────────────────────────────────────────────────────────

// Mirrors utils/teams.js's countActiveSeasonTeams(), but works on a raw backup
// payload instead of the live DB: a team only counts against the plan limit
// while it has a season that hasn't been ended, so old/archived teams sitting
// in an otherwise-normal backup shouldn't block a restore.
function activeSeasonTeamCount(data) {
  const seasons = Array.isArray(data.seasons) ? data.seasons : [];
  return new Set(seasons.filter((s) => s.status !== 'ended').map((s) => s.team_id)).size;
}

// Whether a backup payload exceeds the plan's match allowance. Every paid plan
// allows N matches per season — the same basis live match creation enforces —
// so restore must compare against the biggest single season, not the grand
// total (a multi-season coach can legitimately be well over N overall). The
// trial allowance is a whole-account total (server-enforced via
// profiles.matches_created), so for trial it stays a total.
// Returns { count, perSeason } when over the limit, else null.
function matchLimitOverage(data, matchLimit) {
  if (!isFinite(matchLimit)) return null; // master / inactive — no cap
  const matches = Array.isArray(data.matches) ? data.matches : [];
  const perSeason = matchLimit !== TRIAL_MATCH_LIMIT;
  if (!perSeason) {
    return matches.length > matchLimit ? { count: matches.length, perSeason } : null;
  }
  const bySeason = new Map();
  for (const m of matches) bySeason.set(m.season_id, (bySeason.get(m.season_id) ?? 0) + 1);
  const peak = bySeason.size ? Math.max(...bySeason.values()) : 0;
  return peak > matchLimit ? { count: peak, perSeason } : null;
}

function matchLimitError(over, matchLimit, verb) {
  return new Error(over.perSeason
    ? `This backup has a season with ${over.count} matches; your plan allows ${matchLimit} per season. Upgrade before ${verb}.`
    : `This backup has ${over.count} matches; your plan allows ${matchLimit}. Upgrade before ${verb}.`);
}

async function collectBackupData() {
  const data = { version: BACKUP_VERSION, exportedAt: new Date().toISOString() };
  for (const table of ALL_TABLES) {
    data[table] = await db[table].toArray();
  }
  const settings = {};
  for (const key of SETTINGS_KEYS) {
    const v = localStorage.getItem(key);
    if (v !== null) settings[key] = v;
  }
  data.settings = settings;
  return data;
}

async function applyBackupData(data) {
  // Full restore/import replaces every table wholesale — capture this device's
  // own deletion history first so it survives the wipe even if the incoming
  // payload predates it and doesn't know about it yet.
  const localTombstones = await db.tombstones.toArray();
  const markers = await readMarkers();

  await db.transaction('rw', db.tables, async () => {
    for (const table of [...ALL_TABLES].reverse()) {
      await db[table].clear();
    }
    for (const table of ALL_TABLES) {
      const rows = data[table];
      if (Array.isArray(rows) && rows.length > 0) {
        await db[table].bulkAdd(rows);
      }
    }
    for (const t of localTombstones) {
      const exists = await db.tombstones.where('[type+key]').equals([t.type, t.key]).first();
      if (!exists) await db.tombstones.add({ type: t.type, key: t.key, deleted_at: t.deleted_at });
    }
  });

  // An explicit restore/import trusts the payload's match list: any match that
  // came back in the backup wins over a stale local delete-marker for it, so
  // drop those markers before enforcement runs. Markers for matches NOT in the
  // payload stay — those are real deletions still propagating from a device that
  // hasn't uploaded yet.
  await dropTombstonesForPresentMatches();

  // Now that every known deletion (local + incoming) is recorded, remove any
  // match the payload brought back that this device had already deleted.
  await removeTombstonedMatches();
  await reviveRestoredRows(markers);

  if (data.settings && typeof data.settings === 'object') {
    for (const [key, value] of Object.entries(data.settings)) {
      if (typeof value === 'string' && !BLOCKED_SETTINGS_KEYS.has(key)) localStorage.setItem(key, value);
    }
  }
}

// Maps each match to its tombstone key (org name | team nk | season year | opp | date).
async function matchTombstoneKeys(matches) {
  const [orgs, teams, seasons] = await Promise.all([
    db.organizations.toArray(), db.teams.toArray(), db.seasons.toArray(),
  ]);
  const orgById    = new Map(orgs.map(o => [o.id, o]));
  const teamById   = new Map(teams.map(t => [t.id, t]));
  const seasonById = new Map(seasons.map(s => [s.id, s]));
  const keys = new Set();
  for (const m of matches) {
    const season = seasonById.get(m.season_id);
    const team   = season ? teamById.get(season.team_id) : null;
    const org    = team ? orgById.get(team.org_id) : null;
    if (!season || !team || !org) continue;
    keys.add(tombstoneKeyForMatch(org.name, team, season.year, m));
  }
  return keys;
}

// Fix for the tombstone-wipe class of bug: after an explicit restore/import the
// local match table IS the payload, so any match-tombstone whose key matches a
// match sitting there is stale by definition — the user chose to restore this
// data. Drop those markers so removeTombstonedMatches() doesn't immediately
// re-delete a match the user just restored. Tombstones for matches absent from
// the payload are untouched (a real cross-device delete still in flight).
async function dropTombstonesForPresentMatches() {
  const matchTombs = await db.tombstones.where('type').equals('match').toArray();
  if (!matchTombs.length) return;
  const presentKeys = await matchTombstoneKeys(await db.matches.toArray());
  for (const t of matchTombs) {
    if (presentKeys.has(t.key)) await db.tombstones.delete(t.id);
  }
}

async function removeTombstonedMatches() {
  const tombstones = await db.tombstones.where('type').equals('match').toArray();
  if (!tombstones.length) return;
  const tombByKey = new Map(tombstones.map(t => [t.key, t]));

  const [orgs, teams, seasons, matches] = await Promise.all([
    db.organizations.toArray(), db.teams.toArray(), db.seasons.toArray(), db.matches.toArray(),
  ]);
  const orgById    = new Map(orgs.map(o => [o.id, o]));
  const teamById   = new Map(teams.map(t => [t.id, t]));
  const seasonById = new Map(seasons.map(s => [s.id, s]));

  for (const m of matches) {
    const season = seasonById.get(m.season_id);
    const team   = season ? teamById.get(season.team_id) : null;
    const org    = team ? orgById.get(team.org_id) : null;
    if (!season || !team || !org) continue;
    const tomb = tombByKey.get(tombstoneKeyForMatch(org.name, team, season.year, m));
    if (!tomb) continue;
    // The game was re-created after this delete — drop the stale marker, keep it.
    if (isMatchTombstoneOutdated(tomb, m)) { await db.tombstones.delete(tomb.id); continue; }
    // Enforce the existing delete-marker WITHOUT writing a fresh one. deleteMatch()
    // records a new tombstone every call, so using it here stamped a new marker
    // (deleted_at = now) on every sync/restore — a self-feeding loop that made
    // tombstones pile up and, because the new timestamp always beat the match's
    // updated_at, permanently buried matches that should have healed.
    await cascadeDeleteMatchRow(m.id);
  }
}

// ── Export ────────────────────────────────────────────────────────────────────

export async function exportBackup() {
  const data = await collectBackupData();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `vantage-backup-${todayLocalDateStr()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

// ── Auto-save ─────────────────────────────────────────────────────────────────

const MAX_AUTO_BACKUPS = 5;
// Safety copies taken right before a cloud sync / restore changes local data.
// Kept separately (newest 2) so frequent syncs never push out match-end saves.
export const SAFETY_LABELS = ['before_sync', 'before_restore'];
const MAX_SAFETY_BACKUPS = 2;
// Taken before a finished set is erased to be redone. Own quota, so the next couple
// of syncs can't push out the only copy of those stats.
export const REDO_LABEL = 'before_redo';

// Local snapshot of the whole database into auto_backups, then prune.
export async function saveLocalSnapshot(label, data) {
  data = data ?? await collectBackupData();
  await db.auto_backups.add({ created_at: new Date().toISOString(), label, data });
  const all = await db.auto_backups.orderBy('created_at').toArray();
  const safety = all.filter((b) => SAFETY_LABELS.includes(b.label));
  const redo    = all.filter((b) => b.label === REDO_LABEL);
  const regular = all.filter((b) => !SAFETY_LABELS.includes(b.label) && b.label !== REDO_LABEL);
  const toDelete = [
    ...safety.slice(0, Math.max(0, safety.length - MAX_SAFETY_BACKUPS)),
    ...redo.slice(0, Math.max(0, redo.length - MAX_SAFETY_BACKUPS)),
    ...regular.slice(0, Math.max(0, regular.length - MAX_AUTO_BACKUPS)),
  ].map((b) => b.id);
  if (toDelete.length) await db.auto_backups.bulkDelete(toDelete);
}

// Never let a failed safety copy (e.g. storage full) block the sync itself.
async function safetySnapshot(label, data) {
  try {
    if ((await db.teams.count()) > 0) await saveLocalSnapshot(label, data);
  } catch (e) {
    console.warn(`[backup] ${label} snapshot failed`, e);
  }
}

export async function autoSaveBackup(label = 'auto', { session, teamsAllowed, matchLimit, isMaster } = {}) {
  await saveLocalSnapshot(label);

  // Automatic sync is disabled while cloud sync is being diagnosed. The local
  // auto-backup above still runs; cloud sync now only happens on an explicit
  // "Save to Cloud" tap. Re-enable via AUTO_SYNC_ENABLED in constants.
  if (AUTO_SYNC_ENABLED) {
    syncWithCloud(supabase, session, { teamsAllowed, matchLimit, isMaster }).catch(() => {});
  }
}

export async function restoreAutoBackup(backupId) {
  const backup = await db.auto_backups.get(backupId);
  if (!backup) throw new Error('Auto-backup not found.');
  let data = migrateBackup({ ...backup.data });

  const missingTables = REQUIRED_TABLES.filter((t) => !Array.isArray(data[t]));
  if (missingTables.length > 0) {
    throw new Error(`Backup is missing required tables: ${missingTables.join(', ')}`);
  }

  // No plan limits here: a coach can always load their own saved data, even on
  // an expired plan. Adding and starting matches is limited separately.

  const markers = await readMarkers();
  const tablesForTx = db.tables.filter((t) => t.name !== 'auto_backups');
  await db.transaction('rw', tablesForTx, async () => {
    for (const table of [...ALL_TABLES].reverse()) {
      await db[table].clear();
    }
    for (const table of ALL_TABLES) {
      const rows = data[table];
      if (Array.isArray(rows) && rows.length > 0) {
        await db[table].bulkAdd(rows);
      }
    }
  });
  await reviveRestoredRows(markers);

  if (data.settings && typeof data.settings === 'object') {
    for (const [key, value] of Object.entries(data.settings)) {
      if (typeof value === 'string' && !BLOCKED_SETTINGS_KEYS.has(key)) localStorage.setItem(key, value);
    }
  }
}

// ── Import ────────────────────────────────────────────────────────────────────

export async function importBackup(file, { teamsAllowed = Infinity, matchLimit = Infinity } = {}) {
  if (file.size > 50 * 1024 * 1024) {
    throw new Error('Backup file is too large (max 50 MB). Export a fresh backup and try again.');
  }
  const text = await file.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Invalid file — could not parse JSON.');
  }

  if (!data.version) {
    throw new Error('Invalid backup: missing version field.');
  }

  data = migrateBackup(data);

  const missingTables = REQUIRED_TABLES.filter((t) => !Array.isArray(data[t]));
  if (missingTables.length > 0) {
    throw new Error(`Invalid backup: missing required tables: ${missingTables.join(', ')}`);
  }

  const backupTeamCount = activeSeasonTeamCount(data);
  if (teamsAllowed < 99 && backupTeamCount > teamsAllowed) {
    throw new Error(`Backup has ${backupTeamCount} active teams but your plan allows ${teamsAllowed}. Upgrade before importing.`);
  }
  const over = matchLimitOverage(data, matchLimit);
  if (over) throw matchLimitError(over, matchLimit, 'importing');

  await applyBackupData(data);
  await resetContactCache();
}

// ── Cloud sync ────────────────────────────────────────────────────────────────

// Tiny read of the cloud row: its timestamp + which file it points to (no data).
async function readCloudMeta(supabase, userId) {
  const { data, error } = await supabase
    .from('backups')
    .select('created_at, path:payload->>storage_path')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

// Uploads `payload` (default: everything on this device) — as a compressed file
// when cloud file storage is available, otherwise inline in the row (old way).
// `expectCreatedAt` (optional) = the cloud row's created_at this device last
// read. When given, the upload only goes through if nobody else uploaded since
// (optimistic lock): null = "there was no row", so insert; a string = update
// only if created_at still matches. Returns false when another device got
// there first (caller re-pulls and merges); true when saved. Without it, a
// plain overwrite (used when clearing all data).
// `previousPath` = the file the row pointed to before; removed once replaced.
export async function saveToCloud(supabase, session, { expectCreatedAt, payload, previousPath, onProgress } = {}) {
  const user = session?.user;
  if (!user) throw new Error('Not signed in');
  payload = payload ?? await collectBackupData();
  onProgress?.('uploading');

  if (previousPath === undefined && expectCreatedAt === undefined) {
    previousPath = (await readCloudMeta(supabase, user.id).catch(() => null))?.path ?? null;
  }

  let rowPayload = payload;
  let newPath = null;
  try {
    rowPayload = await uploadPayloadFile(supabase, user.id, payload);
    newPath = rowPayload.storage_path;
  } catch (e) {
    // File storage not set up / unavailable — fall back to the old inline row.
    console.warn('[backup] file upload failed, saving inline', e);
    rowPayload = payload;
  }

  const row = { user_id: user.id, label: 'manual', payload: rowPayload, created_at: new Date().toISOString() };
  let saved;
  try {
    saved = await writeCloudRow(supabase, user, row, expectCreatedAt);
  } catch (e) {
    await removePayloadFile(supabase, newPath);
    throw e;
  }
  if (!saved) {
    await removePayloadFile(supabase, newPath); // lost the race — our file is unused
    return false;
  }
  if (previousPath && previousPath !== newPath) await removePayloadFile(supabase, previousPath);
  await rememberUpload(user.id, row.created_at, payload);
  return true;
}

async function writeCloudRow(supabase, user, row, expectCreatedAt) {
  if (expectCreatedAt === undefined) {
    const { error } = await supabase.from('backups').upsert(row, { onConflict: 'user_id' });
    if (error) throw error;
    return true;
  }
  if (expectCreatedAt === null) {
    const { error } = await supabase.from('backups').insert(row);
    if (error?.code === '23505') return false; // another device created the row first
    if (error) throw error;
    return true;
  }
  const { data, error } = await supabase
    .from('backups')
    .update(row)
    .eq('user_id', user.id)
    .eq('created_at', expectCreatedAt)
    .select('user_id');
  if (error) throw error;
  return Array.isArray(data) && data.length > 0;
}

// ── "What changed since last sync" ────────────────────────────────────────────
// After each successful upload, remember a fingerprint (SHA-256) of exactly
// what was uploaded plus the cloud row's timestamp. Next sync:
//   • cloud timestamp unchanged + same fingerprint → nothing to do at all
//   • cloud timestamp unchanged, local changed     → cloud is just our last
//     upload, so skip the download + merge and only upload
//   • cloud timestamp changed (another device)     → full download + merge
const SYNC_FP_PREFIX = 'vbstat_sync_fp_';
// Settings that change on their own (not coach data) — ignored by the fingerprint.
const FP_IGNORED_SETTINGS = [STORAGE_KEYS.LAST_CLOUD_SYNC, STORAGE_KEYS.PROFILE_CACHE];

async function fingerprint(payload) {
  const { exportedAt: _skip, settings = {}, ...rest } = payload;
  const kept = { ...settings };
  for (const k of FP_IGNORED_SETTINGS) delete kept[k];
  const bytes = new TextEncoder().encode(JSON.stringify({ ...rest, settings: kept }));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Supabase returns timestamps as "+00:00" while we write "Z" — compare as times.
const sameTime = (a, b) => a != null && b != null && Date.parse(a) === Date.parse(b);

function lastUpload(userId) {
  try { return JSON.parse(localStorage.getItem(SYNC_FP_PREFIX + userId) || 'null'); } catch { return null; }
}

async function rememberUpload(userId, createdAt, payload) {
  try {
    localStorage.setItem(SYNC_FP_PREFIX + userId, JSON.stringify({ createdAt, fp: await fingerprint(payload) }));
  } catch { /* shortcut is optional — a full sync still works without it */ }
}

function forgetUpload(userId) {
  try { localStorage.removeItem(SYNC_FP_PREFIX + userId); } catch { /* ignore */ }
}

// ── Timeout retry ─────────────────────────────────────────────────────────────
// A server timeout cancels the request, so retrying after a short wait is safe
// (the optimistic lock still protects other devices' uploads).
export const SYNC_TIMEOUT_RETRY_MS = [3000, 6000];
function isTimeoutError(e) {
  const msg = String(e?.message ?? '').toLowerCase();
  const status = Number(e?.status ?? e?.statusCode ?? 0);
  return e?.code === '57014' || status === 504 || status === 408
    || msg.includes('timeout') || msg.includes('timed out') || msg.includes('statement canceled');
}
function isMissingFileError(e) {
  const status = Number(e?.status ?? e?.statusCode ?? e?.originalError?.status ?? 0);
  return status === 404 || status === 400 || /not.?found/i.test(String(e?.message ?? ''));
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export const SYNC_RACE_MESSAGE = 'Another device was syncing at the same time. Nothing was lost — tap Sync again.';
const SYNC_ATTEMPTS = 3;

// Downloads this account's cloud copy and checks it's readable. Changes nothing here.
export async function downloadCloudBackup(supabase, { session, onProgress } = {}) {
  await assertLatestApp();
  const user = session?.user;
  if (!user) throw new Error('Not signed in');
  onProgress?.('downloading');
  const { data, error } = await supabase
    .from('backups')
    .select('payload, created_at')
    .eq('user_id', user.id)
    .single();
  if (error) throw error;
  const payload = migrateBackup(await resolveCloudPayload(supabase, data.payload));
  const missingTables = REQUIRED_TABLES.filter((t) => !Array.isArray(payload[t]));
  if (missingTables.length > 0) {
    throw new Error(`Cloud backup is missing required tables: ${missingTables.join(', ')}`);
  }
  return payload;
}

export async function restoreFromCloud(supabase, { session, onProgress } = {}) {
  const payload = await downloadCloudBackup(supabase, { session, onProgress });
  const user = session.user;

  // No plan limits here: a coach can always load their own saved data, even on
  // an expired plan. Adding and starting matches is limited separately.

  onProgress?.('merging');
  // Undo point: a local copy of this device's data before the cloud copy replaces it.
  await safetySnapshot('before_restore');
  await applyBackupData(payload);
  await resetContactCache();
  forgetUpload(user.id); // local data was replaced — next sync does a full check

  // A cloud payload written by a device from before the placeholder-dedup fix
  // can itself contain duplicate scheduled entries — clean them up on the way in.
  await dedupeLocalMatches();

  // Sync the server-side trial counter (a whole-account total) to the restored
  // data so trial limits stay accurate after a restore.
  const totalMatches = Array.isArray(payload.matches) ? payload.matches.length : 0;
  await supabase
    .from('profiles')
    .update({ matches_created: totalMatches })
    .eq('id', user.id);
  // Never let a restore lower the local "trial matches ever created" tally.
  raiseTrialCreatedFloor(totalMatches);
}

// Merge the cloud backup into this device (never deleting local rows), then push the
// combined result back up. Used instead of a plain overwrite so two coaches signed into
// the same account on different devices (e.g. Varsity + JV) don't erase each other's data
// when they sync — each device's new/unique records are additive, matched by team/season/
// opponent/date rather than by row id, so two different games are always kept as two rows.
//
// Returns 'unchanged' (already in sync, nothing sent) or 'synced'.
// `onProgress(step)` gets 'checking' | 'downloading' | 'merging' | 'uploading'.
// Tapping Sync again while a sync is still running joins that same sync.
export const SYNC_STEP_LABELS = {
  checking: 'Checking…', downloading: 'Downloading…', merging: 'Merging…', uploading: 'Uploading…',
};
let syncInFlight = null;
export function syncWithCloud(supabase, session, opts = {}) {
  if (syncInFlight) return syncInFlight;
  syncInFlight = runSync(supabase, session, opts).finally(() => { syncInFlight = null; });
  return syncInFlight;
}

async function runSync(supabase, session, { matchLimit = Infinity, isMaster = false, onProgress } = {}) {
  const user = session?.user;
  if (!user) throw new Error('Not signed in');
  await assertLatestApp();

  const localTeamCount = await db.teams.count();
  if (localTeamCount === 0 && !deletedTheirTeams(await readMarkers())) {
    // Nothing local to merge with — behave like a plain restore.
    await restoreFromCloud(supabase, { session, onProgress });
    return 'synced';
  }

  onProgress?.('checking');
  // Gather this device's data once; reused for the check, the safety copy and the upload.
  let local = await collectBackupData();
  const fp = await fingerprint(local);
  const last = lastUpload(user.id);
  let meta = null;
  try { meta = await readCloudMeta(supabase, user.id); } catch { /* full sync below */ }
  // Cloud still holds exactly what this device uploaded last time.
  const cloudIsOurs = !!(last?.fp && meta && sameTime(meta.created_at, last.createdAt));
  if (cloudIsOurs && fp === last.fp) return 'unchanged';

  // Undo point: a local copy before the cloud merge changes anything here
  // (Settings → Auto-Saves → BEFORE SYNC).
  await safetySnapshot('before_sync', local);

  // Pull → merge → upload, but the upload only lands if no other device
  // uploaded in between (otherwise it would erase that device's new data).
  // Lost the race → pull again and merge their changes in, up to 3 tries.
  // Server timed out → wait a few seconds and try again (up to 2 more times).
  let skipPull = cloudIsOurs;
  let races = 0;
  let timeouts = 0;
  for (;;) {
    let saved;
    try {
      saved = await syncOnce(supabase, session, user, { matchLimit, isMaster, onProgress, skipPull, local, meta });
    } catch (e) {
      if (isTimeoutError(e) && timeouts < SYNC_TIMEOUT_RETRY_MS.length) {
        await wait(SYNC_TIMEOUT_RETRY_MS[timeouts++]);
        continue;
      }
      throw e;
    }
    if (saved) return 'synced';
    skipPull = false; // someone else uploaded — must pull their changes now
    local = null;
    if (++races >= SYNC_ATTEMPTS) throw new Error(SYNC_RACE_MESSAGE);
  }
}

async function syncOnce(supabase, session, user, { matchLimit, isMaster, onProgress, skipPull, local, meta }) {
  let expectCreatedAt;
  let previousPath;
  let changed = !local;

  if (skipPull) {
    // Cloud = this device's last upload, which local already contains.
    expectCreatedAt = meta.created_at;
    previousPath = meta.path ?? null;
  } else {
    onProgress?.('downloading');
    const { data: cloudRow, error } = await supabase
      .from('backups')
      .select('payload, created_at')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) throw error;
    expectCreatedAt = cloudRow?.created_at ?? null;
    previousPath = isStoragePointer(cloudRow?.payload) ? cloudRow.payload.storage_path : null;

    if (cloudRow?.payload) {
      let resolved;
      try {
        resolved = await resolveCloudPayload(supabase, cloudRow.payload);
      } catch (e) {
        // The file vanished between reading the row and downloading it: another
        // device just uploaded a newer one (and removed this one). Treat it like
        // a lost race — the caller re-reads the row and tries again.
        if (isStoragePointer(cloudRow.payload) && isMissingFileError(e)) return false;
        throw e;
      }
      onProgress?.('merging');
      const cloudData = await applyDeletes(migrateBackup({ ...resolved }));
      const preview = await parseMergePreviewFromData(cloudData);
      if (!preview.valid) {
        // Don't silently fall through to uploading local-only data — that would
        // overwrite the cloud copy with a snapshot that never merged in whatever
        // was already there (e.g. another device's match). Stop and surface it.
        throw new Error(`Cloud sync failed (${preview.error || 'could not read cloud backup'}) — nothing was uploaded. Try again, or contact support if this keeps happening.`);
      }
      // No one is present to resolve conflicts during an automatic sync — see
      // autoSyncDecision for the rules (local wins unless it's an untouched
      // scheduled placeholder and the incoming copy is further along or newer).
      const decisions = {};
      for (const c of preview.conflicts) decisions[c.importedId] = autoSyncDecision(c);
      await executeMerge(preview, decisions, { isMaster, matchLimit });
      await resetContactCache();
      changed = true;
    }
  }

  // Collapse duplicate / left-over "scheduled" placeholder matches (e.g. the
  // same game scheduled independently on two devices, or a schedule entry left
  // behind after the game was played) into the single real game, so every
  // device converges on one match per game. Only ever removes a scheduled match
  // with no recorded stats.
  if ((await dedupeLocalMatches()) > 0) changed = true;

  // Re-gather only if the merge/clean-up actually changed local data.
  const payload = changed ? await collectBackupData() : local;
  return saveToCloud(supabase, session, { expectCreatedAt, payload, previousPath, onProgress });
}
