// Helpers for the History page "Add Winner" pop-up: roster picker,
// year list, and matching a winner back to a player.
import { gradeIndex } from './seasonUtils';

export const SCHOOL_YEARS = ['Freshman', 'Sophomore', 'Junior', 'Senior'];

const norm = (s) => String(s ?? '').trim().toLowerCase();

// Year Won choices: next year down to 1990, newest first. A value already
// saved in another style (e.g. "2024-25") is kept at the top so edits
// don't lose it.
export function yearOptions(nowYear, current) {
  const list = [];
  for (let y = nowYear + 1; y >= 1990; y--) list.push(String(y));
  const cur = String(current ?? '').trim();
  if (cur && !list.includes(cur)) list.unshift(cur);
  return list;
}

// Year in School for an award won in `awardYear`, worked out from the
// player's current grade. `gradeYear` = the season that grade belongs to.
// Blank when it can't be worked out (unknown grade, or before 9th / after 12th).
export function schoolYearFor(grade, gradeYear, awardYear) {
  const i = gradeIndex(grade);
  const g = Number(gradeYear), a = Number(awardYear);
  if (i == null || !Number.isFinite(g) || !Number.isFinite(a)) return '';
  const idx = i - (g - a);
  return idx >= 0 && idx <= 3 ? SCHOOL_YEARS[idx] : '';
}

// Roster players for the picker: removed players left out, current players
// first, then past players, A→Z. `query` filters by name (every typed word).
export function rosterChoices(players, query = '') {
  const words = norm(query).split(/\s+/).filter(Boolean);
  return (players ?? [])
    .filter(p => !p.removed && norm(p.name))
    .filter(p => words.every(w => norm(p.name).includes(w)))
    .map(p => ({ ...p, past: !p.is_active }))
    .sort((a, b) => (a.past - b.past) || String(a.name).localeCompare(String(b.name)));
}

// Is this award winner this player? Linked winners (player_uid) match by uid
// only; older typed-in winners match by name.
export function winnerIsPlayer(w, player) {
  if (!w || !player) return false;
  if (w.player_uid) return !!player.uid && w.player_uid === player.uid;
  return !!norm(player.name) && norm(w.player_name) === norm(player.name);
}
