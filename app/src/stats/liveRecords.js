// Live "close to a school record" alerts. The records are the #1 rows from the
// Records page's Match and Team Match lists, so both always agree.
import { db } from '../db/schema';
import { blockTotal } from './blockRules';

// min = the record must be at least this big before we alert on it (one player /
// whole team), so an early-season "record" of 2 aces doesn't set off alerts.
export const LIVE_RECORD_STATS = [
  { key: 'k',   label: 'Kills',   min: 10, teamMin: 25 },
  { key: 'ace', label: 'Aces',    min: 4,  teamMin: 8  },
  { key: 'blk', label: 'Blocks',  min: 4,  teamMin: 6  },
  { key: 'ast', label: 'Assists', min: 10, teamMin: 25 },
  { key: 'dig', label: 'Digs',    min: 10, teamMin: 30 },
];
// Records from tracked matches need this many earlier matches behind them.
// One the coach typed in counts right away.
export const MIN_PRIOR_MATCHES = 5;

export const MILESTONE_ORDER = ['beat', 'tie', 'one_away', 'pct90', 'pct80'];

export const liveStatValue = (row, key) => (row ? (key === 'blk' ? blockTotal(row) : row[key] ?? 0) : 0);
export const fmtRecordValue = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

// How close `current` is to `record`: beat / tie / one_away / pct90 / pct80, or null.
export function computeMilestone(current, record) {
  if (!Number.isFinite(current) || !Number.isFinite(record) || record <= 0) return null;
  if (current > record) return 'beat';
  if (current === record) return 'tie';
  if (record - current <= 1) return 'one_away';
  if (current >= Math.floor(record * 0.9)) return 'pct90';
  if (current >= Math.floor(record * 0.8)) return 'pct80';
  return null;
}

// boards = { match, team_match } from computeLeaderboards → one record per stat and type.
export function pickLiveRecords(boards, priorMatches) {
  const out = [];
  for (const type of ['match', 'team_match']) {
    for (const s of LIVE_RECORD_STATS) {
      const top = boards?.[type]?.[s.key]?.[0];
      const value = Number(top?.val);
      if (!top || !Number.isFinite(value)) continue;
      if (value < (type === 'match' ? s.min : s.teamMin)) continue;
      if (!top.historical && priorMatches < MIN_PRIOR_MATCHES) continue;
      out.push({
        id: `${type}-${s.key}`, type, stat: s.key, label: s.label, value,
        holder: type === 'match' ? top.name || null : null, year: top.year ? String(top.year) : null,
      });
    }
  }
  return out;
}

// Every player (or the team) that is at 80% or more of a record, closest first.
export function liveRecordAlerts(records, playerStats, teamStats, nameOf = () => null) {
  const alerts = [];
  for (const r of records ?? []) {
    const rows = r.type === 'team_match' ? [[null, teamStats]] : Object.entries(playerStats ?? {});
    for (const [pid, row] of rows) {
      const current = liveStatValue(row, r.stat);
      const milestone = computeMilestone(current, r.value);
      if (!milestone) continue;
      alerts.push({
        key: `${r.id}-${pid ?? 'team'}`, milestone, current, record: r,
        playerId: pid == null ? null : Number(pid), playerName: pid == null ? 'Team' : nameOf(pid) ?? 'Player',
      });
    }
  }
  return alerts.sort((a, b) =>
    MILESTONE_ORDER.indexOf(a.milestone) - MILESTONE_ORDER.indexOf(b.milestone)
    || b.current / b.record.value - a.current / a.record.value);
}

// School records as they stood before this match. Exhibition matches don't count
// on the Records page, so they get no records (and no alerts).
export async function loadLiveRecords(teamId, matchId) {
  const match = await db.matches.get(matchId);
  if (!teamId || !match || match.match_type === 'exhibition') return [];
  const seasonIds = await db.seasons.where('team_id').equals(teamId).primaryKeys();
  const priorMatches = await db.matches.where('season_id').anyOf(seasonIds)
    .filter((m) => m.id !== matchId && m.status === 'complete' && m.match_type !== 'exhibition').count();
  const { computeLeaderboards } = await import('../pages/RecordsPage');
  const opts = { excludeMatchId: matchId };
  const [matchBoard, teamBoard] = await Promise.all([
    computeLeaderboards('match', teamId, opts), computeLeaderboards('team_match', teamId, opts)]);
  return pickLiveRecords({ match: matchBoard, team_match: teamBoard }, priorMatches);
}
