// Pure helpers for the dashboard season box.

import { MATCH_STATUS } from '../constants';
import { matchResult } from './matchResult';

// Sort matches by date, breaking same-day ties with match_time ("HH:MM" 24h). No time = sorts last within the day.
export function sortByDateTime(a, b) {
  const da    = a.date?.slice(0, 10) ?? '';
  const dateB = b.date?.slice(0, 10) ?? '';
  if (da !== dateB) return da < dateB ? -1 : 1;
  const ta = a.match_time ?? '99:99';
  const tb = b.match_time ?? '99:99';
  return ta < tb ? -1 : ta > tb ? 1 : 0;
}

// Current streak from completed matches: { win, count } or null if none played or the last one was a tie.
export function currentStreak(completed) {
  const byNewest = [...completed].sort(sortByDateTime).reverse();
  if (!byNewest.length) return null;
  const { label } = matchResult(byNewest[0]);
  if (label === 'T') return null; // a tie ends any streak
  let count = 0;
  for (const m of byNewest) { if (matchResult(m).label === label) count++; else break; }
  return { win: label === 'W', count };
}

// Earliest not-yet-played match with a date, or null.
export function seasonOpener(allMatches, completeStatus) {
  return allMatches
    .filter((m) => m.status !== completeStatus && m.date)
    .sort((a, b) => new Date(a.date) - new Date(b.date))[0] ?? null;
}

// Finished matches that count toward the season (no exhibitions), oldest first.
export const countedInOrder = (matches) => (matches ?? [])
  .filter((m) => m.status === MATCH_STATUS.COMPLETE && m.match_type !== 'exhibition')
  .sort(sortByDateTime);

// Schedule list order: newest first (same-day games by time, latest first).
export const newestFirst = (matches) => [...(matches ?? [])].sort(sortByDateTime).reverse();

// In a newest-first list, true on the first regular-season card that follows
// a postseason card — that's where the POSTSEASON divider goes.
export const isPlayoffMatch = (m) => m?.match_type === 'ihsa-playoffs';
// Either order: 'above' / 'below' (where the postseason games are) when the
// line goes right before list[i] — the first switch between regular season and
// postseason — else null.
export function postseasonSide(list, i) {
  const l = list ?? [];
  if (i <= 0 || i !== l.findIndex((m, j) => j > 0 && isPlayoffMatch(l[j - 1]) !== isPlayoffMatch(m))) return null;
  return isPlayoffMatch(l[i - 1]) ? 'above' : 'below';
}
export function isPostseasonBoundary(list, i) {
  return i > 0 && i === (list ?? []).findIndex((m, j) => j > 0 && isPlayoffMatch(list[j - 1]) && !isPlayoffMatch(m));
}

// Sort order for seasons, newest first. Goes by year, not by which was added
// last (a past season can be added later).
export const newestSeasonFirst = (a, b) => String(b.year ?? '').localeCompare(String(a.year ?? '')) || b.id - a.id;

// Season progress bar: regular-season and tourney matches only (no exhibitions or playoffs).
export function seasonProgress(matches, completeStatus) {
  const counted = (matches ?? []).filter((m) => m.match_type === 'reg-season' || m.match_type === 'tourney');
  return { completed: counted.filter((m) => m.status === completeStatus).length, total: counted.length };
}
