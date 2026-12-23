// "Milestone Watch" on Match Preview: players close to their next career
// milestone. Same totals and tiers as the Career Club medals on player pages.
import { blockTotal } from '../stats/blockRules';
import { CAREER_CLUB_TIERS, preAppTotal } from './seasonRecords';

const WATCH_STATS = [
  { key: 'k', label: 'kills' }, { key: 'ast', label: 'assists' }, { key: 'dig', label: 'digs' },
  { key: 'ace', label: 'aces' }, { key: 'blk', label: 'blocks' },
];
const valueOf = (row, key) => (row ? (key === 'blk' ? blockTotal(row) : row[key] ?? 0) : 0);

// { [playerId]: matches they recorded something in }
export function matchesPlayed(contacts) {
  const seen = {};
  for (const c of contacts ?? []) {
    if (!c.player_id || c.opponent_contact) continue;
    (seen[c.player_id] ??= new Set()).add(c.match_id);
  }
  return Object.fromEntries(Object.entries(seen).map(([pid, s]) => [pid, s.size]));
}

/**
 * players = roster rows. career / season = { stats: { [pid]: engine row }, played: matchesPlayed() }.
 * Pace = average per match this season (career average until their first match of the season).
 * Listed when 3 average matches or fewer would get there; `tonight` = within 1.5x an
 * average match. Closest first: [{ pid, name, jersey, key, label, total, target, need, tonight, matches }]
 */
export function milestoneWatch(players, career, season, limit = 6) {
  const out = [];
  for (const p of players ?? []) {
    if (p.is_active === false || p.is_active === 0 || p.removed) continue;
    const pace = season?.played?.[p.id] ? season : career;
    const played = pace?.played?.[p.id] ?? 0;
    if (!played) continue;
    for (const { key, label } of WATCH_STATS) {
      const total = valueOf(career?.stats?.[p.id], key) + preAppTotal(key, p);
      const target = CAREER_CLUB_TIERS[key].find((t) => total < t);
      const avg = valueOf(pace.stats?.[p.id], key) / played;
      if (!target || !(avg > 0)) continue;
      const need = target - total;
      const away = need / avg;
      if (away > 3) continue;
      out.push({ pid: p.id, name: p.name ?? '—', jersey: p.jersey_number ?? null, key, label, total, target, need, tonight: away <= 1.5, matches: Math.ceil(away), away });
    }
  }
  return out.sort((a, b) => a.away - b.away || b.target - a.target).slice(0, limit);
}
