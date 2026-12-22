// Makes deletes stick on every device.
//
// Sync adds together what each device has, so something deleted on one iPad used
// to come back from the other. Deleting now also leaves a marker (a `tombstones`
// row, type 'row-uid', key "<table>:<uid>"). Markers travel with the sync, and
// every device then removes that exact item.
//
// Safety rules:
//   - matched by permanent uid, never by name, so a look-alike is never removed
//   - anything changed after the delete wins and stays
//   - a restored backup beats the markers (reviveRestoredRows)
import { db } from '../db/schema';
import { STORAGE_KEYS, getIntStorage, setStorageItem } from '../utils/storage';

const ROW  = 'row-uid';
const NOTE = 'note'; // scouting notes have no uid; keyed by their content + creation time

const TEAM_TABLES = [
  'saved_lineups', 'historical_records', 'season_history', 'tourney_entries',
  'player_commits', 'practice_sessions', 'accolade_types', 'accolade_winners',
];
const MARKED_TABLES = [...TEAM_TABLES, 'organizations', 'teams', 'seasons', 'opponents'];
const READ_TABLES   = [...MARKED_TABLES, 'players', 'matches', 'opp_tendencies'];

const rowKey  = (table, uid) => `${table}:${uid}`;
const noteKey = (note, oppName) =>
  JSON.stringify([String(oppName ?? '').trim().toLowerCase(), note.type, note.value, note.created_at ?? '']);
const isMarker = (t) => t.type === ROW || t.type === NOTE;

// Deleting something twice (it was restored in between) must move the time forward.
async function putMarker(type, key, deletedAt = new Date().toISOString()) {
  const ex = await db.tombstones.where('[type+key]').equals([type, key]).first();
  if (!ex) await db.tombstones.add({ type, key, deleted_at: deletedAt });
  else if (deletedAt > (ex.deleted_at ?? '')) await db.tombstones.update(ex.id, { deleted_at: deletedAt });
}

export async function markDeleted(table, rows) {
  for (const r of rows) if (r?.uid) await putMarker(ROW, rowKey(table, r.uid));
}

// Delete one coach-entered row (record, award, saved lineup…) everywhere.
export async function deleteRow(table, id) {
  await db.transaction('rw', db[table], db.accolade_winners, db.tombstones, async () => {
    const row = await db[table].get(id);
    if (!row) return;
    if (table === 'accolade_types') {
      const winners = await db.accolade_winners.where('type_id').equals(id).toArray();
      await markDeleted('accolade_winners', winners);
      await db.accolade_winners.bulkDelete(winners.map((w) => w.id));
    }
    await markDeleted(table, [row]);
    await db[table].delete(id);
  });
}

export async function deleteNote(id) {
  await db.transaction('rw', db.opp_tendencies, db.opponents, db.tombstones, async () => {
    const note = await db.opp_tendencies.get(id);
    if (!note) return;
    await putMarker(NOTE, noteKey(note, (await db.opponents.get(note.opp_id))?.name));
    await db.opp_tendencies.delete(id);
  });
}

// Past games keep the opponent's name; only the opponent page and notes go.
async function removeOpponents(ids) {
  await db.opp_tendencies.where('opp_id').anyOf(ids).delete();
  await db.matches.where('opponent_id').anyOf(ids).modify({ opponent_id: null });
  await db.opponents.bulkDelete(ids);
}
export async function deleteOpponent(id) {
  await db.transaction('rw', db.opponents, db.opp_tendencies, db.matches, db.tombstones, async () => {
    const opp = await db.opponents.get(id);
    await removeOpponents([id]);
    await markDeleted('opponents', [opp]);
  });
}

// Removes seasons and all their games. Call inside a transaction on db.tables.
async function removeSeasons(seasonIds) {
  const matchIds = await db.matches.where('season_id').anyOf(seasonIds).primaryKeys();
  const setIds   = await db.sets.where('match_id').anyOf(matchIds).primaryKeys();
  for (const t of ['contacts', 'rallies', 'lineups', 'substitutions']) await db[t].where('set_id').anyOf(setIds).delete();
  await db.sets.bulkDelete(setIds);
  await db.opp_tendencies.where('match_id').anyOf(matchIds).delete();
  await db.timeouts.where('match_id').anyOf(matchIds).delete();
  await db.matches.bulkDelete(matchIds);
  await db.seasons.bulkDelete(seasonIds);
}

// Removes teams and everything under them. Call inside a transaction on db.tables.
export async function removeTeams(teamIds) {
  await removeSeasons(await db.seasons.where('team_id').anyOf(teamIds).primaryKeys());
  const typeIds = await db.accolade_types.where('team_id').anyOf(teamIds).primaryKeys();
  await db.accolade_winners.where('type_id').anyOf(typeIds).delete();
  for (const t of ['players', ...TEAM_TABLES]) await db[t].where('team_id').anyOf(teamIds).delete();
  await db.teams.bulkDelete(teamIds);
}

// ── Which rows do the markers remove? ─────────────────────────────────────────
// Pure: `data` is { table: rows[] } (this device's, or the cloud copy's).
// Returns { table: Set(ids) }.
export function findDeleted(data, markers) {
  const at   = new Map(markers.filter(isMarker).map((t) => [`${t.type}::${t.key}`, t.deleted_at ?? '']));
  const rows = (t) => data[t] ?? [];
  const time = (table, r) => (r.uid ? at.get(`${ROW}::${rowKey(table, r.uid)}`) : undefined);
  const after = (t) => (r) => (r.updated_at ?? '') > t;
  const dead = Object.fromEntries(READ_TABLES.map((t) => [t, new Set()]));

  // Stats tapped after the delete also count as "changed since".
  const playedSince = (matches, t) => {
    if (matches.some(after(t))) return true;
    const ids = new Set(matches.map((m) => m.id));
    const ms  = Date.parse(t);
    return rows('contacts').some((c) => ids.has(c.match_id) && c.timestamp > ms);
  };

  for (const team of rows('teams')) {
    const t = time('teams', team);
    if (t === undefined || after(t)(team)) continue;
    const mine    = (r) => r.team_id === team.id;
    const seasons = rows('seasons').filter(mine);
    const ids     = new Set(seasons.map((s) => s.id));
    if (seasons.some(after(t))) continue;
    if (['players', ...TEAM_TABLES].some((k) => rows(k).some((r) => mine(r) && after(t)(r)))) continue;
    if (playedSince(rows('matches').filter((m) => ids.has(m.season_id)), t)) continue;
    dead.teams.add(team.id);
  }
  for (const org of rows('organizations')) {
    const t = time('organizations', org);
    if (t === undefined || after(t)(org)) continue;
    if (rows('teams').every((x) => x.org_id !== org.id || dead.teams.has(x.id))) dead.organizations.add(org.id);
  }
  for (const s of rows('seasons')) {
    const t = time('seasons', s);
    if (dead.teams.has(s.team_id)
      || (t !== undefined && !after(t)(s) && !playedSince(rows('matches').filter((m) => m.season_id === s.id), t))) dead.seasons.add(s.id);
  }
  for (const m of rows('matches')) if (dead.seasons.has(m.season_id)) dead.matches.add(m.id);
  for (const p of rows('players')) if (dead.teams.has(p.team_id)) dead.players.add(p.id);
  for (const table of TEAM_TABLES) {
    for (const r of rows(table)) {
      const t = time(table, r);
      const marked = t !== undefined && !after(t)(r)
        && !(table === 'accolade_types' && rows('accolade_winners').some((w) => w.type_id === r.id && after(t)(w)));
      if (marked || dead.teams.has(r.team_id)) dead[table].add(r.id);
    }
  }
  for (const w of rows('accolade_winners')) if (dead.accolade_types.has(w.type_id)) dead.accolade_winners.add(w.id);

  const oppName = new Map(rows('opponents').map((o) => [o.id, o.name]));
  for (const o of rows('opponents')) {
    const t = time('opponents', o);
    if (t === undefined || after(t)(o)) continue;
    if (!rows('matches').some((m) => m.opponent_id === o.id && !dead.matches.has(m.id) && after(t)(m))) dead.opponents.add(o.id);
  }
  for (const n of rows('opp_tendencies')) {
    if (at.has(`${NOTE}::${noteKey(n, oppName.get(n.opp_id))}`) || dead.opponents.has(n.opp_id) || dead.matches.has(n.match_id)) dead.opp_tendencies.add(n.id);
  }
  return dead;
}

export function withoutDeleted(data, markers) {
  const dead = findDeleted(data, markers);
  const out  = { ...data };
  for (const [t, ids] of Object.entries(dead)) if (ids.size) out[t] = data[t].filter((r) => !ids.has(r.id));
  return out;
}

async function readLocal() {
  const data = {};
  for (const t of READ_TABLES) data[t] = await db[t].toArray();
  return data;
}

// Sync step, before the cloud copy is merged in: learn the other devices' deletes,
// apply them here, and return the cloud copy without anything deleted.
export async function applyDeletes(cloudData) {
  const incoming = (cloudData.tombstones ?? []).filter(isMarker);
  const local    = (await db.tombstones.toArray()).filter(isMarker);
  if (!incoming.length && !local.length) return cloudData;

  let markers = local;
  await db.transaction('rw', db.tables, async () => {
    for (const t of incoming) await putMarker(t.type, t.key, t.deleted_at);
    markers = (await db.tombstones.toArray()).filter(isMarker);
    const data = await readLocal();
    let dead = findDeleted(data, markers);
    if (dead.teams.size || dead.seasons.size) { // about to remove games: check for newer taps too
      data.contacts = await db.contacts.toArray();
      dead = findDeleted(data, markers);
    }
    if (dead.teams.size)     await removeTeams([...dead.teams]);
    if (dead.seasons.size)   await removeSeasons([...dead.seasons]);
    if (dead.opponents.size) await removeOpponents([...dead.opponents]);
    for (const t of ['organizations', 'opp_tendencies', ...TEAM_TABLES]) if (dead[t].size) await db[t].bulkDelete([...dead[t]]);
    if (dead.teams.size || dead.seasons.size) await fixDefaults();
  });
  return withoutDeleted(cloudData, markers);
}

// Don't leave the default team/season pointing at something that's gone.
async function fixDefaults() {
  const teamId = getIntStorage(STORAGE_KEYS.DEFAULT_TEAM_ID);
  let team = teamId ? await db.teams.get(teamId) : null;
  if (teamId && !team) {
    team = (await db.teams.toArray())[0] ?? null;
    setStorageItem(STORAGE_KEYS.DEFAULT_TEAM_ID, team?.id ?? null);
  }
  const seasonId = getIntStorage(STORAGE_KEYS.DEFAULT_SEASON_ID);
  if (!seasonId || await db.seasons.get(seasonId)) return;
  const seasons = team ? await db.seasons.where('team_id').equals(team.id).toArray() : [];
  const latest  = seasons.sort((a, b) => Number(b.year) - Number(a.year))[0];
  setStorageItem(STORAGE_KEYS.DEFAULT_SEASON_ID, latest?.id ?? null);
}

export const readMarkers = async () => (await db.tombstones.toArray()).filter(isMarker);

// The coach emptied this device on purpose (deleted their last team), as opposed to
// a brand-new device: sync must not load everything back.
export const deletedTheirTeams = (markers) => markers.some((t) => t.type === ROW && t.key.startsWith('teams:'));

// After a restore or import: whatever it brought back stays. The markers go, and the
// rows count as changed now, so devices that still hold a marker keep them too.
// `markers` = this device's markers from before the restore.
export async function reviveRestoredRows(markers) {
  if (!markers.length) return;
  const now = new Date().toISOString();
  await db.transaction('rw', db.tables, async () => {
    const dead = findDeleted(await readLocal(), markers);
    for (const t of MARKED_TABLES) {
      for (const id of dead[t]) {
        const row = await db[t].get(id);
        await db[t].update(id, { updated_at: now });
        if (row.uid) await db.tombstones.where('[type+key]').equals([ROW, rowKey(t, row.uid)]).delete();
      }
    }
    const names = new Map((await db.opponents.toArray()).map((o) => [o.id, o.name]));
    for (const id of dead.opp_tendencies) {
      const n = await db.opp_tendencies.get(id);
      await db.tombstones.where('[type+key]').equals([NOTE, noteKey(n, names.get(n.opp_id))]).delete();
    }
  });
}
