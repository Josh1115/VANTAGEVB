// Pure helpers for the Match Preview page (future/scheduled matches).
// Kept free of the database so they can be unit tested.
import { MATCH_STATUS } from '../constants';
import { sortByDateTime } from './seasonSummary';

const normName = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

export const isWin  = (m) => (m.our_sets_won ?? 0) > (m.opp_sets_won ?? 0);
export const isLoss = (m) => (m.our_sets_won ?? 0) < (m.opp_sets_won ?? 0);

// True when `m` is a game against the same opponent as `target`
// (same opponent row, or the same name typed in).
export function sameOpponent(m, target, oppId = null) {
  if (oppId != null && m.opponent_id === oppId) return true;
  const a = normName(m.opponent_name);
  return a !== '' && a === normName(target?.opponent_name);
}

// Season W–L, counting finished non-exhibition games only.
export function seasonRecord(matches) {
  const done = matches.filter(m => m.status === MATCH_STATUS.COMPLETE && m.match_type !== 'exhibition');
  return { wins: done.filter(isWin).length, losses: done.filter(isLoss).length };
}

// Last `n` finished games, newest first.
export function lastN(matches, n = 5) {
  return matches
    .filter(m => m.status === MATCH_STATUS.COMPLETE)
    .sort(sortByDateTime)
    .slice(-n)
    .reverse();
}

// Finished games vs this opponent (any season of this team), newest first,
// plus the all-time series record.
export function headToHead(matches, target, oppId = null) {
  const games = matches
    .filter(m => m.id !== target.id && m.status === MATCH_STATUS.COMPLETE && sameOpponent(m, target, oppId))
    .sort(sortByDateTime)
    .reverse();
  return { games, wins: games.filter(isWin).length, losses: games.filter(isLoss).length };
}

// "Lead 2–1" / "Trail 0–1" / "Tied 1–1" / "First meeting"
export function seriesLabel({ wins, losses }) {
  if (!wins && !losses) return 'First meeting';
  const rec = `${wins}–${losses}`;
  if (wins > losses) return `Lead series ${rec}`;
  if (wins < losses) return `Trail series ${rec}`;
  return `Series tied ${rec}`;
}

// Best and worst rotation by side-out %, ignoring rotations with too few
// receive chances to mean anything. Returns null when there isn't enough data.
export function rotationWatch(rotStats, minOpp = 10) {
  const rows = Object.entries(rotStats?.rotations ?? {})
    .filter(([, r]) => (r.so_opp ?? 0) >= minOpp && r.so_pct != null)
    .map(([n, r]) => ({ rot: Number(n), so_pct: r.so_pct, so_opp: r.so_opp }));
  if (rows.length < 2) return null;
  const sorted = [...rows].sort((a, b) => b.so_pct - a.so_pct);
  return { best: sorted[0], worst: sorted[sorted.length - 1] };
}

// Top player for one stat. getValue(ps) -> number. Ignores zeros.
export function topPlayer(playerStats, getValue) {
  let best = null;
  for (const [id, ps] of Object.entries(playerStats ?? {})) {
    const val = getValue(ps) ?? 0;
    if (val > 0 && (!best || val > best.val)) best = { id: Number(id), val };
  }
  return best;
}

// Share of the bar for side A when comparing a vs b (higher is better unless
// lowerIsBetter). Returns 0.5 when either side is missing.
export function barShare(a, b, lowerIsBetter = false) {
  if (a == null || b == null || isNaN(a) || isNaN(b)) return 0.5;
  let x = a, y = b;
  if (lowerIsBetter) { x = b; y = a; }
  // Shift so negatives (e.g. hitting %) still compare sensibly.
  const lo = Math.min(x, y, 0);
  x -= lo; y -= lo;
  if (x + y === 0) return 0.5;
  return x / (x + y);
}
