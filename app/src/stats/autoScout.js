// Automatic opponent scouting: as soon as a match is finished, its stats are
// turned into scouting notes on that opponent's Scout tab, with no page visit
// needed. Duplicate-safe: one set of auto notes per match, ever (checked here
// on this device and again inside sync, see stats/merge.js).
import { db } from '../db/schema';
import { MATCH_STATUS } from '../constants';
import { computeMatchStats } from './engine';
import { findMatchOpponent } from '../utils/shrinkLogo';
import { deleteNote } from './deleteMarkers';

export const scoutFlagKey = (matchId) => `vbstat_scout_${matchId}`;

export function generateScoutingSuggestions(stats) {
  const suggestions = [];
  if (!stats) return suggestions;

  const opp  = stats.opp  ?? {};
  const rots = stats.rotation?.rotations ?? {};

  // Attack output
  if ((opp.k ?? 0) > 0 || (opp.ae ?? 0) > 0) {
    const aeStr = (opp.ae ?? 0) > 0 ? `, ${opp.ae} AE` : '';
    suggestions.push({ type: 'attack_pattern', value: `${opp.k ?? 0} kills${aeStr}` });
  }

  // Block presence
  if ((opp.blk ?? 0) >= 2) {
    suggestions.push({ type: 'defense_style', value: `${opp.blk} solo block${opp.blk !== 1 ? 's' : ''}` });
  }

  // Serving aces / errors
  if ((opp.ace ?? 0) >= 1) {
    const seStr = (opp.se ?? 0) > 0 ? `, ${opp.se} serve err` : '';
    suggestions.push({ type: 'serve_target', value: `${opp.ace} ace${opp.ace !== 1 ? 's' : ''} on us${seStr}` });
  }

  // Rotation strength / weakness (need ≥ 3 serve-receive opportunities)
  const rotRows = Object.entries(rots)
    .map(([n, r]) => ({ n, ...r }))
    .filter(r => (r.so_opp ?? 0) >= 3);

  if (rotRows.length >= 2) {
    const sorted = [...rotRows].sort((a, b) => (a.so_pct ?? 0) - (b.so_pct ?? 0));
    const worst  = sorted[0];
    const best   = sorted[sorted.length - 1];

    if (worst.so_pct != null) {
      const pct = Math.round(worst.so_pct * 100);
      suggestions.push({ type: 'rotation_strength', value: `R${worst.n} held us to ${pct}% SR (${worst.so_win}/${worst.so_opp})` });
    }
    if (best.n !== worst.n && best.so_pct != null) {
      const pct = Math.round(best.so_pct * 100);
      suggestions.push({ type: 'rotation_weakness', value: `R${best.n} — we sideout ${pct}% (${best.so_win}/${best.so_opp})` });
    }
  }

  return suggestions;
}

const running = new Set(); // match ids being scouted right now (no double runs)

// Adds auto scouting notes for one finished match. Returns true if notes were added.
// Skips (no duplicates) when: the match isn't finished, has no opponent, already has
// any scouting notes (auto or hand-entered, from any device), or was done before.
export async function autoScoutMatch(matchId) {
  if (matchId == null || running.has(matchId)) return false;
  running.add(matchId);
  try {
    if (localStorage.getItem(scoutFlagKey(matchId))) return false;
    const match = await db.matches.get(matchId);
    if (!match || match.status !== MATCH_STATUS.COMPLETE) return false;
    const opp = await findMatchOpponent(db, match).catch(() => null);
    const oppId = match.opponent_id ?? opp?.id ?? null;
    if (oppId == null) return false;
    if ((await db.opp_tendencies.where('match_id').equals(matchId).count()) > 0) {
      localStorage.setItem(scoutFlagKey(matchId), '1');
      return false;
    }
    const stats = await computeMatchStats(matchId);
    const suggestions = generateScoutingSuggestions(stats);
    if (!suggestions.length) return false;
    // Re-check right before writing in case another run finished meanwhile.
    if ((await db.opp_tendencies.where('match_id').equals(matchId).count()) > 0) return false;
    // created_at from the match date: two devices that both auto-scout before
    // syncing make identical rows, which sync then recognizes as the same.
    const day = String(match.date ?? '').slice(0, 10);
    const createdAt = /^\d{4}-\d{2}-\d{2}$/.test(day) ? `${day}T12:00:00.000Z` : new Date().toISOString();
    await db.opp_tendencies.bulkAdd(suggestions.map((sg) => ({
      opp_id: oppId, match_id: matchId, type: sg.type, value: sg.value.trim(), created_at: createdAt, auto: true,
    })));
    localStorage.setItem(scoutFlagKey(matchId), '1');
    return true;
  } catch {
    return false; // best effort; the catch-up sweep will try again later
  } finally {
    running.delete(matchId);
  }
}

// Which notes are extra copies: same match, category and text. Keeps the auto one, then
// the oldest, so every device picks the same copy. Notes a coach typed on the Scout tab
// have no match, so they are never touched.
export function findDuplicateNotes(notes) {
  const groups = new Map();
  for (const n of notes) {
    if (n.match_id == null) continue;
    const key = JSON.stringify([n.opp_id, n.match_id, n.type, String(n.value ?? '').trim()]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(n);
  }
  const extras = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const [keep, ...rest] = list.sort((a, b) =>
      (b.auto ? 1 : 0) - (a.auto ? 1 : 0)
      || String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''))
      || a.id - b.id);
    for (const n of rest) extras.push({ id: n.id, sameTime: (n.created_at ?? '') === (keep.created_at ?? '') });
  }
  return extras;
}

export async function removeDuplicateNotes() {
  const extras = findDuplicateNotes(await db.opp_tendencies.toArray());
  for (const { id, sameTime } of extras) {
    // A delete marker matches on creation time, so for an exact twin it would remove
    // the copy we keep too. Sync already treats exact twins as one note.
    if (sameTime) await db.opp_tendencies.delete(id);
    else await deleteNote(id);
  }
  return extras.length;
}

// Catch-up: scouts every finished match that doesn't have notes yet (older
// games, box-score entries, games finished on another device). One at a time.
let sweeping = false;
export async function autoScoutAll() {
  if (sweeping) return 0;
  sweeping = true;
  let added = 0;
  try {
    await removeDuplicateNotes();
    const done = (await db.matches.toArray()).filter((m) => m.status === MATCH_STATUS.COMPLETE);
    for (const m of done) {
      if (localStorage.getItem(scoutFlagKey(m.id))) continue;
      if (await autoScoutMatch(m.id)) added++;
      await new Promise((r) => setTimeout(r, 50)); // stay out of the way of the UI
    }
  } finally {
    sweeping = false;
  }
  return added;
}
