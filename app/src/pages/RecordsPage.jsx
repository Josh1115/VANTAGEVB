import { blockTotal } from '../stats/blockRules';
import { useState, useEffect, useMemo, useRef } from 'react';
import { OppLogo } from '../components/shared/OppLogo';
import { isFinalYear, gradeInSeason } from '../utils/seasonUtils';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { deleteRow } from '../stats/deleteMarkers';
import { computeTeamStats, computePlayerStats, countSetsTracked } from '../stats/engine';
import { getContactsForMatches } from '../stats/queries';
import { buildPlayerMaps } from '../utils/players';
import { getEligibleTeams } from '../utils/teams';
import { fmtCount, fmtBlocks, fmtDate, fmtPct, fmtHitting } from '../stats/formatters';
import { MATCH_STATUS } from '../constants';
import { STORAGE_KEYS, getIntStorage } from '../utils/storage';
import { PageHeader } from '../components/layout/PageHeader';
import { Spinner } from '../components/ui/Spinner';
import { EmptyState } from '../components/ui/EmptyState';
import { toTitleArr, ordinal, titlePriority } from '../utils/historyUtils';
import { ChampionshipBannersSection } from '../components/shared/ChampionshipBanner';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { exportTeamLabel, exportHint, exportFilename } from '../utils/exportLabel';
import { PERCENT_STATS, typedRate, rateForForm } from '../utils/seasonRecords';

const RECORD_STATS = [
  { key: 'k',   label: 'Kills',   fmt: fmtCount },
  { key: 'ace', label: 'Aces',    fmt: fmtCount },
  { key: 'blk', label: 'Blocks',  fmt: fmtBlocks },
  { key: 'ast', label: 'Assists', fmt: fmtCount },
  { key: 'dig', label: 'Digs',    fmt: fmtCount },
];

const CAREER_STATS = [
  ...RECORD_STATS,
  { key: 'sp',      label: 'Sets',   fmt: fmtCount   },
  { key: 'hit_pct', label: 'HIT%',   fmt: fmtHitting },
  { key: 'k_pct',   label: 'K%',     fmt: fmtPct     },
  { key: 'ace_pct', label: 'ACE%',   fmt: fmtPct     },
];

const TEAM_SEASON_STATS = [
  ...RECORD_STATS,
  { key: 'k_pct',   label: 'K%',    fmt: fmtPct     },
  { key: 'hit_pct', label: 'HIT%',  fmt: fmtHitting },
  { key: 'si_pct',  label: 'SRV%',  fmt: fmtPct     },
  { key: 'ace_pct', label: 'ACE%',  fmt: fmtPct     },
];

// Stat lists per records tab, shared with the History page's "Records Set" box.
// eslint-disable-next-line react-refresh/only-export-components
export const RECORD_STAT_DEFS = {
  match:       RECORD_STATS,
  team_match:  RECORD_STATS,
  season:      RECORD_STATS,
  team_season: TEAM_SEASON_STATS,
  career:      CAREER_STATS,
};

const TABS = [
  { value: 'season',      label: 'Season'      },
  { value: 'team_season', label: 'Team Season' },
  { value: 'career',      label: 'Career'      },
  { value: 'match',       label: 'Match'        },
  { value: 'team_match',  label: 'Team Match'  },
  { value: 'tourney',     label: 'Tourney'     },
];

const RANK_ICONS = { 1: '🥇', 2: '🥈', 3: '🥉' };

const PRE_VBSTAT_KEY = { k: 'pre_vbstat_k', ace: 'pre_vbstat_ace', blk: 'pre_vbstat_blk', ast: 'pre_vbstat_ast', dig: 'pre_vbstat_dig', sp: 'pre_vbstat_sp' };

// Rate stats need a minimum sample size to qualify for the leaderboard,
// otherwise a 1-for-1 performance posts a 1.000 all-time record.
const RATE_MINIMUMS = {
  career: {
    hit_pct: { field: 'ta', min: 100, label: '100 attack attempts' },
    k_pct:   { field: 'ta', min: 100, label: '100 attack attempts' },
    ace_pct: { field: 'sa', min: 100, label: '100 serve attempts' },
  },
  team_season: {
    hit_pct: { field: 'ta', min: 300, label: '300 team attack attempts' },
    k_pct:   { field: 'ta', min: 300, label: '300 team attack attempts' },
    si_pct:  { field: 'sa', min: 300, label: '300 team serve attempts' },
    ace_pct: { field: 'sa', min: 300, label: '300 team serve attempts' },
  },
};

// ── computation ───────────────────────────────────────────────────────────────

function groupByMatch(contacts) {
  const map = new Map();
  for (const c of contacts) {
    if (!map.has(c.match_id)) map.set(c.match_id, []);
    map.get(c.match_id).push(c);
  }
  return map;
}

function getStatValue(stats, key) {
  if (key === 'blk') return blockTotal(stats) || null;
  return stats[key] ?? null;
}

function mergeAndRank(computed, historical) {
  const all = [
    ...computed.map(r => ({ ...r, historical: false })),
    ...historical.map(r => ({ ...r, historical: true  })),
  ];
  return all
    .filter(e => e.val != null && e.val > 0)
    .sort((a, b) => b.val - a.val)
    .slice(0, 10)
    .map((e, i) => ({ ...e, rank: i + 1 }));
}

function makeHistoricalRows(historicalAll, playerLookup = null) {
  return function historicalRows(statKey) {
    return historicalAll
      .filter(r => r.stat === statKey)
      .map(r => {
        const pid = playerLookup
          ? (r.player_id ?? playerLookup.nameToPlayerId[r.player_name?.toLowerCase().trim() ?? ''])
          : null;
        const activeByRoster = pid ? playerLookup.activePlayerIds.has(pid) : false;
        const csYear = playerLookup?.currentSeasonYear;
        const seasonMatch = csYear != null
          ? String(r.season_year) === String(csYear) && !playerLookup.currentSeasonEnded
          : true;
        return {
          id:                r.id,
          name:              r.player_name ?? '',
          val:               typedRate(statKey, r.value),
          year:              r.season_year ?? '',
          opp:               r.opponent ?? '',
          date:              r.date ?? '',
          class_year:        r.class_year ?? '',
          career_year_start: r.career_year_start ?? null,
          career_year_end:   r.career_year_end   ?? null,
          active:            activeByRoster && seasonMatch,
          player_id:         pid ?? undefined,
        };
      });
  };
}

// The "active" season — used to decide which season records still glow orange
// as current. It's the most recent season not marked ended. The stored
// DEFAULT_SEASON_ID is deliberately NOT consulted here: it tracks which season
// the coach is working in and can point at a past season, which would wrongly
// keep last year's records flagged as active once a new season is underway.
function pickActiveSeason(seasons) {
  return [...seasons]
    .filter(s => s.status !== 'ended')
    .sort((a, b) => String(b.year).localeCompare(String(a.year)))[0] ?? null;
}

// Also used by the dashboard for all-time ranks; loaded on demand so this page stays lazy.
// eslint-disable-next-line react-refresh/only-export-components
export async function computeLeaderboards(tab, teamId, { excludeMatchId = null } = {}) {
  const statsForTab = tab === 'team_season' ? TEAM_SEASON_STATS : RECORD_STATS;

  const historicalAll = await db.historical_records
    .where('team_id').equals(teamId)
    .filter(r => r.category === tab)
    .toArray();
  // career — compute from all seasons' contacts, with manual historical as offsets
  if (tab === 'career') {
    const players = await db.players.where('team_id').equals(teamId).toArray();
    const playerNamesMap = Object.fromEntries(players.map(p => [p.id, p.name]));
    const nameToPlayerId = Object.fromEntries(
      players.map(p => [p.name?.toLowerCase().trim() ?? '', p.id])
    );
    const positions       = Object.fromEntries(players.map(p => [p.id, p.position]));
    const activePlayerIds = new Set(players.filter(p => p.is_active).map(p => p.id));
    const playerClassYears = Object.fromEntries(players.filter(p => p.year).map(p => [p.id, p.year]));

    const seasons = await db.seasons.where('team_id').equals(teamId).toArray();
    const seasonYearById = Object.fromEntries(seasons.map(s => [s.id, s.year]));
    // A year counts as over once every season in it has been ended.
    const isYearEnded = (year) => {
      const inYear = seasons.filter(s => String(s.year) === String(year));
      return inYear.length > 0 && inYear.every(s => s.status === 'ended');
    };
    const latestYear = seasons.length ? Math.max(...seasons.map(s => Number(s.year)).filter(Number.isFinite)) : null;
    const playerById = Object.fromEntries(players.map(p => [p.id, p]));

    let careerStats = {};
    let playerYearRange = {}; // player_id -> { min, max }

    if (seasons.length) {
      const allMatches = await db.matches
        .where('season_id').anyOf(seasons.map(s => s.id))
        .filter(m => m.status === MATCH_STATUS.COMPLETE && m.match_type !== 'exhibition')
        .toArray();

      if (allMatches.length) {
        const matchIds = allMatches.map(m => m.id);
        const matchSeasonMap = Object.fromEntries(allMatches.map(m => [m.id, m.season_id]));
        const contacts = await getContactsForMatches(matchIds);

        // Sum all contacts across all seasons per player
        careerStats = computePlayerStats(contacts, 1, positions);

        // Derive year range from which seasons each player appeared in
        for (const c of contacts) {
          if (!c.player_id || c.opponent_contact) continue;
          const year = seasonYearById[matchSeasonMap[c.match_id]];
          if (year == null) continue;
          const r = playerYearRange[c.player_id];
          if (!r) { playerYearRange[c.player_id] = { min: year, max: year }; }
          else { r.min = Math.min(r.min, year); r.max = Math.max(r.max, year); }
        }
      }
    }

    // Build pre-VBSTAT baselines from player fields
    const preVbstatByPid = {};
    for (const p of players) {
      const b = {};
      if (p.pre_vbstat_k   != null) b.k   = p.pre_vbstat_k;
      if (p.pre_vbstat_ace != null) b.ace = p.pre_vbstat_ace;
      if (p.pre_vbstat_blk != null) b.blk = p.pre_vbstat_blk;
      if (p.pre_vbstat_ast != null) b.ast = p.pre_vbstat_ast;
      if (p.pre_vbstat_dig != null) b.dig = p.pre_vbstat_dig;
      if (p.pre_vbstat_sp  != null) b.sp  = p.pre_vbstat_sp;
      if (Object.keys(b).length) preVbstatByPid[p.id] = b;
    }

    // For players who have linked historical_records (manually entered before they had a profile)
    // but no pre_vbstat_ fields, use those records as their career baseline offset.
    // pre_vbstat_ always wins over historical to prevent double-counting.
    const BASELINE_KEYS = new Set(['k', 'ace', 'blk', 'ast', 'dig', 'sp']);
    const histOffsetByPid = {};
    const histCareerStartByPid = {};
    for (const r of historicalAll) {
      if (!BASELINE_KEYS.has(r.stat)) continue;
      const pid = r.player_id ?? nameToPlayerId[r.player_name?.toLowerCase().trim() ?? ''];
      if (!pid || !playerNamesMap[pid]) continue; // standalone entries handled separately
      if (!histOffsetByPid[pid]) histOffsetByPid[pid] = {};
      // take max across duplicate entries for the same stat
      histOffsetByPid[pid][r.stat] = Math.max(histOffsetByPid[pid][r.stat] ?? 0, r.value ?? 0);
      // track earliest career_year_start from linked historical records
      if (r.career_year_start != null) {
        histCareerStartByPid[pid] = histCareerStartByPid[pid] != null
          ? Math.min(histCareerStartByPid[pid], r.career_year_start)
          : r.career_year_start;
      }
    }

    // Only pre_vbstat_ fields contribute as offsets on top of in-app contacts.
    // Linked historical_records are NOT added as offsets — they represent career totals
    // entered manually and would double-count stats already captured in contacts.
    const offsetsByPid = preVbstatByPid;

    // Standalone historical = records with no matching in-app player (pure manual entries).
    // Rate records (HIT%, K%, ACE%) can't act as baselines, so they always display
    // directly — even when the name matches a roster player.
    const standaloneHistorical = historicalAll.filter(r => {
      if (!BASELINE_KEYS.has(r.stat)) return true;
      const pid = r.player_id ?? nameToPlayerId[r.player_name?.toLowerCase().trim() ?? ''];
      return !pid || !playerNamesMap[pid];
    });

    // Build player rows: all players with contacts OR with pre-app offsets
    const allPids = new Set([
      ...Object.keys(careerStats).map(Number),
      ...Object.keys(offsetsByPid).map(Number),
    ]);

    const preYearsByPid = Object.fromEntries(
      players.map(p => [p.id, { start: p.pre_vbstat_year_start ?? null, end: p.pre_vbstat_year_end ?? null }])
    );

    return Object.fromEntries(
      CAREER_STATS.map(({ key }) => {
        const rule = RATE_MINIMUMS.career[key];
        const computed = [...allPids]
          .map(pid => {
            if (rule && (careerStats[pid]?.[rule.field] ?? 0) < rule.min) return null;
            const fromContacts = getStatValue(careerStats[pid] ?? {}, key) ?? 0;
            const offset       = offsetsByPid[pid]?.[key] ?? 0;
            const val          = fromContacts + offset;
            if (!val) return null;
            const yearRange   = playerYearRange[pid] ?? null;
            // Glow follows the season, not the roster switch: a senior whose last
            // season ended has graduated; Fr–Jr from the latest season still glow
            // (even if archived by the old "archive everyone" button).
            const player      = playerById[pid];
            const lastYear    = yearRange?.max ?? null;
            // Back on the roster for a newer, still-open season (e.g. a Jr→Sr carried
            // over by Start New Season): not graduated, so the record is active again.
            const returned    = player?.is_active !== false && !player?.removed && lastYear != null && latestYear != null
              && latestYear > Number(lastYear) && !isYearEnded(latestYear);
            const graduated   = isFinalYear(player?.year) && lastYear != null && isYearEnded(lastYear) && !returned;
            const playedLatest = lastYear != null && latestYear != null && Number(lastYear) === latestYear;
            const isActive    = !player?.removed && !graduated && (activePlayerIds.has(pid) || playedLatest || returned);
            const preYears    = preYearsByPid[pid] ?? {};
            const starts      = [yearRange?.min, histCareerStartByPid[pid], preYears.start].filter(v => v != null);
            const ends        = [yearRange?.max, preYears.end].filter(v => v != null);
            return {
              name:              playerNamesMap[pid] ?? '?',
              val,
              // A senior whose last season has ended is assumed graduated: drop "Sr.".
              class_year:        graduated ? '' : (playerClassYears[pid] ?? ''),
              career_year_start: starts.length ? Math.min(...starts) : null,
              career_year_end:   isActive ? null : (ends.length ? Math.max(...ends) : null),
              active:            isActive,
              player_id:         pid,
            };
          })
          .filter(Boolean);

        const historical = makeHistoricalRows(standaloneHistorical, { nameToPlayerId, activePlayerIds })(key);
        return [key, mergeAndRank(computed, historical)];
      })
    );
  }

  const players = await db.players.where('team_id').equals(teamId).toArray();
  const { playerNames } = buildPlayerMaps(players);
  const positions = Object.fromEntries(players.map(p => [p.id, p.position]));
  const activePlayerIds = new Set(players.filter(p => p.is_active).map(p => p.id));
  const nameToPlayerId = Object.fromEntries(players.map(p => [p.name?.toLowerCase().trim() ?? '', p.id]));

  const seasons = await db.seasons.where('team_id').equals(teamId).toArray();
  if (!seasons.length) {
    const historicalRows = makeHistoricalRows(historicalAll, { nameToPlayerId, activePlayerIds });
    return Object.fromEntries(statsForTab.map(s => [s.key, mergeAndRank([], historicalRows(s.key))]));
  }

  // Grade shown on a record = the player's grade in THAT season, not today's.
  const playerById = Object.fromEntries(players.map(p => [p.id, p]));
  const gradeMemo = new Map();
  const gradeAt = (pid, seasonId) => {
    const k = `${pid}:${seasonId}`;
    if (!gradeMemo.has(k)) gradeMemo.set(k, gradeInSeason(playerById[Number(pid)], seasonId, seasons));
    return gradeMemo.get(k);
  };

  const activeSeason       = pickActiveSeason(seasons);
  const currentSeasonId    = activeSeason?.id ?? null;
  const currentSeasonEnded = activeSeason == null; // no open season → nothing is "current"
  const currentSeasonYear  = activeSeason?.year ?? null;
  const playerLookup = { nameToPlayerId, activePlayerIds, currentSeasonYear, currentSeasonEnded };
  const historicalRows = makeHistoricalRows(historicalAll, playerLookup);

  const allMatches = await db.matches
    .where('season_id').anyOf(seasons.map(s => s.id))
    .filter(m => m.status === MATCH_STATUS.COMPLETE && m.match_type !== 'exhibition' && m.id !== excludeMatchId)
    .toArray();

  if (!allMatches.length) return Object.fromEntries(statsForTab.map(s => [s.key, mergeAndRank([], historicalRows(s.key))]));

  const matchIds = allMatches.map(m => m.id);
  const contacts = await getContactsForMatches(matchIds);
  const setsMap = countSetsTracked(matchIds, contacts);
  const byMatch = groupByMatch(contacts);

  // season tab — compute stats per season, track year on each row
  if (tab === 'season') {
    const matchesBySeason = {};
    for (const m of allMatches) {
      if (!matchesBySeason[m.season_id]) matchesBySeason[m.season_id] = [];
      matchesBySeason[m.season_id].push(m);
    }

    const seasonRows = []; // { pid, stats, year }
    for (const season of seasons) {
      const sMatches = matchesBySeason[season.id] ?? [];
      if (!sMatches.length) continue;
      const sContacts = sMatches.flatMap(m => byMatch.get(m.id) ?? []);
      const totalSets = Math.max(1, sMatches.reduce((a, m) => a + (setsMap[m.id] ?? 1), 0));
      const stats = computePlayerStats(sContacts, totalSets, positions);
      for (const [pid, s] of Object.entries(stats)) {
        seasonRows.push({ pid, stats: s, year: season.year, seasonId: season.id });
      }
    }

    return Object.fromEntries(
      RECORD_STATS.map(({ key }) => {
        const computed = seasonRows.map(({ pid, stats, year, seasonId }) => ({
          name:       playerNames[pid] ?? '?',
          val:        getStatValue(stats, key),
          year,
          class_year: gradeAt(pid, seasonId),
          active:     activePlayerIds.has(Number(pid)) && seasonId === currentSeasonId && !currentSeasonEnded,
          player_id:  Number(pid),
        }));
        return [key, mergeAndRank(computed, historicalRows(key))];
      })
    );
  }

  // team_season tab — best team stats aggregated per season
  if (tab === 'team_season') {
    const matchesBySeason = {};
    for (const m of allMatches) {
      if (!matchesBySeason[m.season_id]) matchesBySeason[m.season_id] = [];
      matchesBySeason[m.season_id].push(m);
    }

    const seasonRows = [];
    for (const season of seasons) {
      const sMatches = matchesBySeason[season.id] ?? [];
      if (!sMatches.length) continue;
      const sContacts = sMatches.flatMap(m => byMatch.get(m.id) ?? []);
      const totalSets = Math.max(1, sMatches.reduce((a, m) => a + (setsMap[m.id] ?? 1), 0));
      const ts = computeTeamStats(sContacts, totalSets);
      seasonRows.push({ ts, year: season.year, currentSeason: currentSeasonId != null && season.id === currentSeasonId && !currentSeasonEnded });
    }

    return Object.fromEntries(
      statsForTab.map(({ key }) => {
        const rule = RATE_MINIMUMS.team_season[key];
        const computed = seasonRows.map(({ ts, year, currentSeason }) => ({
          val: rule && (ts[rule.field] ?? 0) < rule.min ? null : getStatValue(ts, key),
          year,
          currentSeason,
        }));
        return [key, mergeAndRank(computed, historicalRows(key))];
      })
    );
  }

  const seasonYearOf = Object.fromEntries(seasons.map(se => [se.id, se.year]));

  // match tab — best single-match individual performance
  if (tab === 'match') {
    const perMatch = allMatches.map(m => ({
      opp:      m.opponent_name ?? 'Unknown',
      away:     m.location === 'away',
      date:     m.date,
      seasonId: m.season_id,
      year:     seasonYearOf[m.season_id] ?? '',
      ps:       computePlayerStats(byMatch.get(m.id) ?? [], setsMap[m.id] || 1, positions),
    }));
    return Object.fromEntries(
      RECORD_STATS.map(({ key }) => {
        const computed = [];
        for (const { opp, away, date, seasonId, year, ps } of perMatch) {
          const isCurrentMatch = seasonId === currentSeasonId && !currentSeasonEnded;
          for (const [pid, s] of Object.entries(ps)) {
            const val = getStatValue(s, key);
            if (val != null) computed.push({ name: playerNames[pid] ?? '?', val, opp, away, date, year, class_year: gradeAt(pid, seasonId), active: activePlayerIds.has(Number(pid)) && isCurrentMatch, player_id: Number(pid) });
          }
        }
        return [key, mergeAndRank(computed, historicalRows(key))];
      })
    );
  }

  // team_match tab — best single-match team performance
  const perMatch = allMatches.map(m => ({
    opp:           m.opponent_name ?? 'Unknown',
    away:          m.location === 'away',
    date:          m.date,
    year:          seasonYearOf[m.season_id] ?? '',
    currentSeason: currentSeasonId != null && m.season_id === currentSeasonId && !currentSeasonEnded,
    ts:            computeTeamStats(byMatch.get(m.id) ?? [], setsMap[m.id] || 1),
  }));
  return Object.fromEntries(
    RECORD_STATS.map(({ key }) => [
      key,
      mergeAndRank(
        perMatch.map(({ opp, away, date, year, currentSeason, ts }) => ({ val: getStatValue(ts, key), opp, away, date, year, currentSeason })),
        historicalRows(key)
      ),
    ])
  );
}

// One player's stat line for every tracked match (same matches the Records
// page counts: finished games only, no exhibitions), for double/triple-double
// and VER-tier counts on the player's Awards tab.
// Returns [{ matchId, opp, date, year, ver, stats: { k, ace, blk, ast, dig } }] (ver = VER, not wVER).
// eslint-disable-next-line react-refresh/only-export-components
export async function computePlayerMatchLines(teamId, playerId) {
  const [players, seasons] = await Promise.all([
    db.players.where('team_id').equals(teamId).toArray(),
    db.seasons.where('team_id').equals(teamId).toArray(),
  ]);
  const positions = Object.fromEntries(players.map(p => [p.id, p.position]));
  const yearOf = Object.fromEntries(seasons.map(se => [se.id, se.year]));
  const allMatches = await db.matches
    .where('season_id').anyOf(seasons.map(s => s.id))
    .filter(m => m.status === MATCH_STATUS.COMPLETE && m.match_type !== 'exhibition')
    .toArray();
  if (!allMatches.length) return [];
  const matchIds = allMatches.map(m => m.id);
  const contacts = await getContactsForMatches(matchIds);
  const setsMap = countSetsTracked(matchIds, contacts);
  const byMatch = groupByMatch(contacts);
  const lines = [];
  for (const m of allMatches) {
    const ps = computePlayerStats(byMatch.get(m.id) ?? [], setsMap[m.id] || 1, positions)[playerId];
    if (!ps) continue;
    lines.push({
      matchId: m.id,
      opp:     m.opponent_name ?? 'Unknown',
      away:    m.location === 'away',
      date:    m.date,
      year:    yearOf[m.season_id] ?? '',
      ver:     ps.ver_raw ?? null,
      stats:   Object.fromEntries(RECORD_STATS.map(({ key }) => [key, getStatValue(ps, key) ?? 0])),
      club:    {
        pts: (ps.k ?? 0) + (ps.ace ?? 0) + (ps.bs ?? 0) + (ps.ba ?? 0) * 0.5,
        pa:  ps.pa ?? 0,
        p3:  ps.p3 ?? 0,
        bs:  ps.bs ?? 0,
        sp:  ps.sp ?? 0,
      },
    });
  }
  return lines;
}

// ── Add Record Modal ──────────────────────────────────────────────────────────

const CLASS_YEARS = ['Freshman', 'Sophomore', 'Junior', 'Senior'];
const CLASS_YEAR_ABBR = { Freshman: 'Fr.', Sophomore: 'So.', Junior: 'Jr.', Senior: 'Sr.' };

const EMPTY_FORM = { player_name: '', value: '', opponent: '', date: '', season_year: '', class_year: '', career_year_start: '', career_year_end: '' };

function AddRecordModal({ teamId, tab, statKey, onClose, recordId, initialData }) {
  const [form, setForm] = useState(initialData ?? EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [teamPlayers, setTeamPlayers] = useState(null);
  const firstInputRef = useRef(null);

  // Roster loaded so career entries matching a current player are disclosed
  // as baseline updates instead of silently rerouting the save.
  useEffect(() => {
    if (tab !== 'career' || recordId || !teamId) return;
    db.players.where('team_id').equals(teamId).toArray().then(setTeamPlayers);
  }, [tab, recordId, teamId]);

  const baselineKey = tab === 'career' && !recordId ? PRE_VBSTAT_KEY[statKey] : null;
  const typedName = form.player_name.toLowerCase().trim();
  const matchedPlayer = (baselineKey && typedName && teamPlayers
    ? teamPlayers.find(p => p.name?.toLowerCase().trim() === typedName)
    : null) ?? null;

  const isIndividual   = tab !== 'team_match' && tab !== 'team_season';
  const needsOpponent  = tab === 'match' || tab === 'team_match';
  const needsSeason    = tab === 'season' || tab === 'team_season';
  const needsClassYear  = isIndividual && (tab === 'season' || tab === 'match');
  const needsCareerYears = tab === 'career';

  function set(field, val) {
    setForm(f => ({ ...f, [field]: val }));
    setError('');
  }

  function buildFields(val) {
    return {
      team_id:           teamId,
      category:          tab,
      stat:              statKey,
      player_name:       form.player_name.trim() || null,
      value:             val,
      opponent:          form.opponent.trim()    || null,
      date:              form.date               || null,
      season_year:       form.season_year.trim() || null,
      class_year:        form.class_year         || null,
      career_year_start: form.career_year_start ? Number(form.career_year_start) : null,
      career_year_end:   form.career_year_end   ? Number(form.career_year_end)   : null,
    };
  }

  function validate() {
    const val = parseFloat(form.value);
    if (isNaN(val) || val <= 0)                    { setError('Enter a valid value greater than 0.'); return null; }
    if (isIndividual && !form.player_name.trim())   { setError('Player name is required.'); return null; }
    if (needsOpponent && !form.opponent.trim())     { setError('Opponent is required.'); return null; }
    if (needsSeason   && !form.season_year.trim())  { setError('Season year is required.'); return null; }
    return val;
  }

  // Baseline update carries the typed career years so they aren't discarded
  function buildBaselineUpdate(val) {
    return {
      [baselineKey]: val,
      ...(form.career_year_start ? { pre_vbstat_year_start: Number(form.career_year_start) } : {}),
      ...(form.career_year_end   ? { pre_vbstat_year_end:   Number(form.career_year_end)   } : {}),
    };
  }

  async function handleSave() {
    const val = validate();
    if (val === null) return;
    setSaving(true);
    try {
      if (matchedPlayer) {
        await db.players.update(matchedPlayer.id, buildBaselineUpdate(val));
        onClose(true);
      } else if (recordId) {
        await db.historical_records.update(recordId, buildFields(val));
        onClose();
      } else {
        await db.historical_records.add(buildFields(val));
        onClose();
      }
    } catch {
      setError('Failed to save. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveAndAdd() {
    const val = validate();
    if (val === null) return;
    setSaving(true);
    try {
      if (matchedPlayer) {
        await db.players.update(matchedPlayer.id, buildBaselineUpdate(val));
      } else {
        await db.historical_records.add(buildFields(val));
      }
      setForm(EMPTY_FORM);
      setError('');
      setTimeout(() => firstInputRef.current?.focus(), 0);
    } catch {
      setError('Failed to save. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  const inputCls = 'w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-primary';
  const labelCls = 'block text-xs font-semibold text-slate-400 mb-1';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-100">{recordId ? 'Edit Record' : 'Add Historical Record'}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-xl leading-none">✕</button>
        </div>

        <div className="space-y-3">
          {isIndividual && (
            <div className={needsClassYear ? 'grid grid-cols-2 gap-2' : ''}>
              <div>
                <label className={labelCls}>Player Name</label>
                <input ref={firstInputRef} className={inputCls} placeholder="Jane Smith" value={form.player_name} onChange={e => set('player_name', e.target.value)} />
              </div>
              {needsClassYear && (
                <div>
                  <label className={labelCls}>Class Year</label>
                  <select className={inputCls} value={form.class_year} onChange={e => set('class_year', e.target.value)}>
                    <option value="">— optional —</option>
                    {CLASS_YEARS.map(y => <option key={y} value={y}>{y}</option>)}
                  </select>
                </div>
              )}
            </div>
          )}

          {matchedPlayer && (
            <div className="rounded-lg bg-sky-900/30 border border-sky-700/40 px-3 py-2 text-[11px] text-sky-200 leading-relaxed">
              <span className="font-bold">{matchedPlayer.name}</span> is on your roster, so this saves as their
              pre-Vantage {CAREER_STATS.find(s => s.key === statKey)?.label ?? statKey} baseline. It's added on top of
              app-recorded stats — enter only stats earned <span className="font-bold">before</span> using Vantage.
              {matchedPlayer[baselineKey] != null && (
                <span> Current baseline: <span className="font-bold">{matchedPlayer[baselineKey]}</span> — saving will replace it.</span>
              )}
            </div>
          )}

          {needsCareerYears && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Active From</label>
                <input className={inputCls} type="number" placeholder="2019" min="1900" max="2100" value={form.career_year_start} onChange={e => set('career_year_start', e.target.value)} />
              </div>
              <div>
                <label className={labelCls}>Active To <span className="text-slate-600 font-normal">(leave blank if active)</span></label>
                <input className={inputCls} type="number" placeholder="2023" min="1900" max="2100" value={form.career_year_end} onChange={e => set('career_year_end', e.target.value)} />
              </div>
            </div>
          )}

          <div>
            <label className={labelCls}>Value</label>
            <input ref={isIndividual ? undefined : firstInputRef} className={inputCls} type="number" step="any" placeholder={PERCENT_STATS.has(statKey) ? 'ex: 38 for 38%' : 'ex: 24'} value={form.value} onChange={e => set('value', e.target.value)} />
          </div>

          {needsSeason && (
            <div>
              <label className={labelCls}>Season Year</label>
              <input className={inputCls} placeholder="2023" value={form.season_year} onChange={e => set('season_year', e.target.value)} />
            </div>
          )}

          {needsOpponent && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Opponent</label>
                <input className={inputCls} placeholder="Lincoln High" value={form.opponent} onChange={e => set('opponent', e.target.value)} />
              </div>
              <div>
                <label className={labelCls}>Date</label>
                <input className={inputCls} type="date" value={form.date} onChange={e => set('date', e.target.value)} />
              </div>
            </div>
          )}
        </div>

        {error && <p className="text-xs text-red-400">{error}</p>}

        <div className={recordId ? '' : 'grid grid-cols-2 gap-2'}>
          {!recordId && (
            <button
              onClick={handleSaveAndAdd}
              disabled={saving}
              className="w-full py-2.5 rounded-xl border border-primary text-primary text-sm font-bold active:scale-95 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save & Add Another'}
            </button>
          )}
          <button
            onClick={handleSave}
            disabled={saving}
            className="w-full py-2.5 rounded-xl bg-primary text-white text-sm font-bold active:scale-95 disabled:opacity-50"
          >
            {saving ? 'Saving…' : recordId ? 'Save Changes' : matchedPlayer ? 'Save Baseline' : 'Save Record'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── EditCareerBaselineModal ───────────────────────────────────────────────────

const BASELINE_FIELDS = [
  { key: 'pre_vbstat_k',   label: 'Kills'   },
  { key: 'pre_vbstat_ace', label: 'Aces'    },
  { key: 'pre_vbstat_blk', label: 'Blocks'  },
  { key: 'pre_vbstat_ast', label: 'Assists' },
  { key: 'pre_vbstat_dig', label: 'Digs'    },
  { key: 'pre_vbstat_sp',  label: 'Sets'    },
];

function EditCareerBaselineModal({ playerId, onClose, onSaved }) {
  const [form, setForm]           = useState(null);
  const [playerName, setPlayerName] = useState('');
  const [saving, setSaving]       = useState(false);
  const [error, setError]         = useState('');

  useEffect(() => {
    db.players.get(playerId).then(p => {
      if (!p) { onClose(); return; }
      setPlayerName(p.name ?? '');
      setForm({
        pre_vbstat_k:   p.pre_vbstat_k   != null ? String(p.pre_vbstat_k)   : '',
        pre_vbstat_ace: p.pre_vbstat_ace != null ? String(p.pre_vbstat_ace) : '',
        pre_vbstat_blk: p.pre_vbstat_blk != null ? String(p.pre_vbstat_blk) : '',
        pre_vbstat_ast: p.pre_vbstat_ast != null ? String(p.pre_vbstat_ast) : '',
        pre_vbstat_dig: p.pre_vbstat_dig != null ? String(p.pre_vbstat_dig) : '',
        pre_vbstat_sp:  p.pre_vbstat_sp  != null ? String(p.pre_vbstat_sp)  : '',
      });
    });
  }, [playerId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleSave() {
    if (!form) return;
    const updates = {};
    for (const { key } of BASELINE_FIELDS) {
      if (form[key] === '') { updates[key] = null; continue; }
      const val = Number(form[key]);
      if (isNaN(val) || val < 0) { setError('All values must be non-negative numbers.'); return; }
      updates[key] = val;
    }
    setSaving(true);
    try {
      await db.players.update(playerId, updates);
      onSaved?.();
      onClose();
    } catch {
      setError('Failed to save. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  const inputCls = 'w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-primary';
  const labelCls = 'block text-xs font-semibold text-slate-400 mb-1';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-100">Pre-Vantage Career Stats</h2>
            {playerName && <p className="text-xs text-slate-400 mt-0.5">{playerName}</p>}
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-xl leading-none">✕</button>
        </div>

        <p className="text-xs text-slate-500 leading-relaxed">
          Enter career totals earned before Vantage. These are added on top of app-recorded stats for the career leaderboard. Leave blank for zero.
        </p>

        {!form ? (
          <div className="flex justify-center py-4"><Spinner /></div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {BASELINE_FIELDS.map(({ key, label }) => (
              <div key={key}>
                <label className={labelCls}>{label}</label>
                <input
                  className={inputCls}
                  type="number"
                  min="0"
                  step="1"
                  placeholder="0"
                  value={form[key]}
                  onChange={e => { setForm(f => ({ ...f, [key]: e.target.value })); setError(''); }}
                />
              </div>
            ))}
          </div>
        )}

        {error && <p className="text-xs text-red-400">{error}</p>}

        <button
          onClick={handleSave}
          disabled={saving || !form}
          className="w-full py-2.5 rounded-xl bg-primary text-white text-sm font-bold active:scale-95 disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save Baseline'}
        </button>
      </div>
    </div>
  );
}

// ── LeaderboardRow ────────────────────────────────────────────────────────────

function LeaderboardRow({ row, tab, fmt, onEdit, onDelete, onEditBaseline, onDeleteBaseline, teamId }) {
  const navigate  = useNavigate();
  const [swiped, setSwiped] = useState(false);
  const startX = useRef(0);
  const showPlayer = tab !== 'team_match' && tab !== 'team_season';
  const canLink = !!row.player_id && !!teamId;
  const showRight  = tab === 'match' || tab === 'team_match';
  const canEditBaseline = tab === 'career' && !row.historical && !!row.player_id && !!onEditBaseline;
  const swipeable = row.historical || canEditBaseline;

  const bgCls = row.rank === 1 ? 'bg-[#555232]'
    : row.rank === 2 ? 'bg-[#424b5a]'
    : row.rank === 3 ? 'bg-[#472f2f]'
    : 'bg-slate-800';

  // Both swipeable cases (historical, career baseline) now reveal 2 buttons (Edit + Delete)
  const swipeTranslate = swipeable ? '-translate-x-32' : '';

  const inner = (
    <div
      className={`flex items-center gap-3 px-3 py-2.5 ${bgCls} ${
        swipeable
          ? `transition-transform duration-200 ${swiped ? swipeTranslate : 'translate-x-0'}`
          : 'rounded-lg'
      }`}
      onTouchStart={swipeable ? e => { startX.current = e.touches[0].clientX; } : undefined}
      onTouchEnd={swipeable ? e => {
        const delta = e.changedTouches[0].clientX - startX.current;
        if (delta < -40) setSwiped(true);
        else if (delta > 20) setSwiped(false);
      } : undefined}
    >
      <span className="w-10 flex items-center justify-center shrink-0">
        {RANK_ICONS[row.rank]
          ? <span className="text-4xl leading-none inline-block animate-medal-pulse">{RANK_ICONS[row.rank]}</span>
          : <span className="text-sm font-bold text-slate-500">{row.rank}</span>}
      </span>

      <span className="flex-1 min-w-0 flex items-center gap-2">
        {showPlayer && (
          <span className="truncate min-w-0 flex items-baseline gap-0">
            {canLink ? (
              <button
                onClick={e => { e.stopPropagation(); navigate(`/teams/${teamId}/players/${row.player_id}`); }}
                className={`text-sm font-bold underline decoration-dotted underline-offset-2 decoration-slate-500 hover:text-primary transition-colors ${row.rank <= 3 ? 'text-white' : 'text-slate-200'}`}
              >
                {row.name}
              </button>
            ) : (
              <span className={`text-sm ${row.rank <= 3 ? 'text-white font-bold' : 'text-slate-200'}`}>
                {row.name}
              </span>
            )}
            {tab === 'season' && row.year && (
              <span className="ml-1.5 text-xs text-slate-500">· {row.year}</span>
            )}
            {row.class_year && (
              <span className="ml-1.5 text-xs text-slate-500">· {CLASS_YEAR_ABBR[row.class_year] ?? row.class_year}</span>
            )}
            {(row.career_year_start || row.career_year_end) && (
              <span className="ml-1.5 text-xs text-slate-500">
                · {row.career_year_start === row.career_year_end
                    ? row.career_year_start
                    : `${row.career_year_start ?? '?'}–${row.career_year_end ?? 'present'}`}
              </span>
            )}
          </span>
        )}
        <span className={`font-black tabular-nums text-primary shrink-0 ${row.rank <= 3 ? 'text-lg' : 'text-base'}`}>
          {fmt(row.val)}
        </span>
        {tab === 'team_season' && row.year && (
          <span className="text-xs text-white font-semibold">{row.year}</span>
        )}
      </span>

      {showRight && (
        <span className="text-right text-xs text-white shrink-0 leading-tight">
          <span className="flex items-center justify-end gap-1"><OppLogo name={row.opp} className="h-4 w-auto max-w-[1.5rem]" />{row.opp}</span>
          <span className="block">{row.date ? fmtDate(row.date) : ''}</span>
        </span>
      )}

      {/* Mouse-clickable equivalents of the swipe-to-reveal buttons below (desktop has no touch to swipe with) */}
      {canEditBaseline && (
        <span className="flex items-center gap-1 shrink-0">
          <button onClick={e => { e.stopPropagation(); onEditBaseline(row); }} aria-label="Edit" className="w-6 h-6 flex items-center justify-center rounded text-slate-400 hover:text-primary hover:bg-slate-700/60 transition-colors">✎</button>
          {onDeleteBaseline && (
            <button onClick={e => { e.stopPropagation(); onDeleteBaseline(row); }} aria-label="Delete" className="w-6 h-6 flex items-center justify-center rounded text-slate-400 hover:text-red-400 hover:bg-slate-700/60 transition-colors">🗑</button>
          )}
        </span>
      )}
      {row.historical && (
        <span className="flex items-center gap-1 shrink-0">
          <button onClick={e => { e.stopPropagation(); onEdit(row); }} aria-label="Edit" className="w-6 h-6 flex items-center justify-center rounded text-slate-400 hover:text-primary hover:bg-slate-700/60 transition-colors">✎</button>
          <button onClick={e => { e.stopPropagation(); onDelete(row); }} aria-label="Delete" className="w-6 h-6 flex items-center justify-center rounded text-slate-400 hover:text-red-400 hover:bg-slate-700/60 transition-colors">🗑</button>
        </span>
      )}
    </div>
  );

  const isActive = row.active || row.currentSeason;

  if (!row.historical) {
    if (canEditBaseline) {
      return (
        <div className={`relative overflow-hidden rounded-lg ${isActive ? 'border border-orange-400 animate-active-record-glow' : ''}`}>
          <div className="absolute inset-y-0 right-0 flex">
            <button
              onClick={() => { setSwiped(false); onEditBaseline(row); }}
              className="w-16 flex items-center justify-center bg-blue-600 text-white text-xs font-bold"
            >
              Edit
            </button>
            {onDeleteBaseline && (
              <button
                onClick={() => { setSwiped(false); onDeleteBaseline(row); }}
                className="w-16 flex items-center justify-center bg-red-600 text-white text-xs font-bold"
              >
                Delete
              </button>
            )}
          </div>
          {inner}
        </div>
      );
    }
    if (isActive) {
      return (
        <div className="relative rounded-lg overflow-hidden border border-orange-400 animate-active-record-glow">
          {inner}
        </div>
      );
    }
    return inner;
  }

  const medalBorder = row.rank === 1 ? 'border border-yellow-400/30'
    : row.rank === 2 ? 'border border-zinc-300/20'
    : row.rank === 3 ? 'border border-orange-600/25'
    : null;
  const borderCls = medalBorder
    ? `${medalBorder}${isActive ? ' animate-active-record-glow' : ''}`
    : isActive ? 'border border-orange-400 animate-active-record-glow'
    : 'border border-slate-700/50';

  return (
    <div className={`relative overflow-hidden rounded-lg ${borderCls}`}>
      <div className="absolute inset-y-0 right-0 flex">
        <button
          onClick={() => { setSwiped(false); onEdit(row); }}
          className="w-16 flex items-center justify-center bg-blue-600 text-white text-xs font-bold"
        >
          Edit
        </button>
        <button
          onClick={() => { setSwiped(false); onDelete(row); }}
          className="w-16 flex items-center justify-center bg-red-600 text-white text-xs font-bold"
        >
          Delete
        </button>
      </div>
      {inner}
    </div>
  );
}

// ── Tourney helpers ───────────────────────────────────────────────────────────

const EMPTY_MATCH = () => ({ opponent: '', phase: 'pool', result: 'W', sets: [{ our: '', their: '' }] });
const EMPTY_TOURNEY = { name: '', year: '', seed: '', placing: '', matches: [EMPTY_MATCH()] };

function TourneyEntryModal({ teamId, onClose, entryId, initialData }) {
  const [form, setForm] = useState(() => initialData ?? { ...EMPTY_TOURNEY, matches: [EMPTY_MATCH()] });
  const [saving, setSaving] = useState(false);
  const [error,  setError]  = useState('');

  function setField(field, val) { setForm(f => ({ ...f, [field]: val })); setError(''); }

  function setMatch(i, field, val) {
    setForm(f => {
      const matches = f.matches.map((m, idx) => idx === i ? { ...m, [field]: val } : m);
      return { ...f, matches };
    });
  }

  function setSet(mi, si, field, val) {
    setForm(f => {
      const matches = f.matches.map((m, idx) => {
        if (idx !== mi) return m;
        const sets = m.sets.map((s, sidx) => sidx === si ? { ...s, [field]: val } : s);
        return { ...m, sets };
      });
      return { ...f, matches };
    });
  }

  function addSet(mi) {
    setForm(f => {
      const matches = f.matches.map((m, idx) =>
        idx === mi ? { ...m, sets: [...m.sets, { our: '', their: '' }] } : m
      );
      return { ...f, matches };
    });
  }

  function removeSet(mi, si) {
    setForm(f => {
      const matches = f.matches.map((m, idx) =>
        idx === mi ? { ...m, sets: m.sets.filter((_, sidx) => sidx !== si) } : m
      );
      return { ...f, matches };
    });
  }

  function addMatch() { setForm(f => ({ ...f, matches: [...f.matches, EMPTY_MATCH()] })); }

  function removeMatch(i) {
    setForm(f => ({ ...f, matches: f.matches.filter((_, idx) => idx !== i) }));
  }

  async function handleSave() {
    if (!form.name.trim())       { setError('Tournament name is required.'); return; }
    if (!form.year)               { setError('Year is required.'); return; }
    if (!form.placing)            { setError('Placing is required.'); return; }
    for (const m of form.matches) {
      if (!m.opponent.trim())     { setError('All matches need an opponent.'); return; }
      for (const s of m.sets) {
        if (s.our === '' || s.their === '') { setError('All set scores must be filled in.'); return; }
      }
    }
    setSaving(true);
    const doc = {
      team_id: teamId,
      name:    form.name.trim(),
      year:    Number(form.year),
      seed:    form.seed ? Number(form.seed) : null,
      placing: Number(form.placing),
      matches: form.matches.map(m => ({
        opponent: m.opponent.trim(),
        phase:    m.phase,
        result:   m.result,
        sets:     m.sets.map(s => ({ our: Number(s.our), their: Number(s.their) })),
      })),
    };
    try {
      if (entryId) { await db.tourney_entries.update(entryId, doc); }
      else         { await db.tourney_entries.add(doc); }
      onClose();
    } catch { setError('Failed to save. Please try again.'); }
    finally { setSaving(false); }
  }

  const inputCls = 'w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-primary';
  const labelCls = 'block text-xs font-semibold text-slate-400 mb-1';
  const toggleBase = 'px-2.5 py-1 rounded text-xs font-bold transition-colors';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-100">{entryId ? 'Edit Tournament' : 'Add Tournament'}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-xl leading-none">✕</button>
        </div>

        <div className="space-y-3">
          <div>
            <label className={labelCls}>Tournament Name</label>
            <input className={inputCls} placeholder="ex: Southside Classic" value={form.name} onChange={e => setField('name', e.target.value)} />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className={labelCls}>Year</label>
              <input className={inputCls} type="number" placeholder="2024" min="1900" max="2100" value={form.year} onChange={e => setField('year', e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Seed</label>
              <input className={inputCls} type="number" placeholder="—" min="1" value={form.seed} onChange={e => setField('seed', e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Placing {form.placing ? `(${ordinal(Number(form.placing))})` : ''}</label>
              <input className={inputCls} type="number" placeholder="1" min="1" value={form.placing} onChange={e => setField('placing', e.target.value)} />
            </div>
          </div>

          <div className="border-t border-slate-700 pt-3 space-y-4">
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Matches</p>
            {form.matches.map((m, mi) => (
              <div key={mi} className="bg-slate-800 rounded-xl p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    className="flex-1 bg-slate-700 border border-slate-600 rounded-lg px-3 py-1.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-primary"
                    placeholder="Opponent"
                    value={m.opponent}
                    onChange={e => setMatch(mi, 'opponent', e.target.value)}
                  />
                  {form.matches.length > 1 && (
                    <button onClick={() => removeMatch(mi)} className="text-slate-500 hover:text-red-400 text-lg leading-none shrink-0">✕</button>
                  )}
                </div>

                <div className="flex gap-2">
                  <div className="flex rounded-lg overflow-hidden border border-slate-600">
                    {['pool', 'playoffs'].map(p => (
                      <button key={p} onClick={() => setMatch(mi, 'phase', p)}
                        className={`${toggleBase} ${m.phase === p ? 'bg-primary text-white' : 'bg-slate-700 text-slate-400'}`}>
                        {p === 'pool' ? 'Pool' : 'Playoffs'}
                      </button>
                    ))}
                  </div>
                  <div className="flex rounded-lg overflow-hidden border border-slate-600">
                    {['W', 'L'].map(r => (
                      <button key={r} onClick={() => setMatch(mi, 'result', r)}
                        className={`${toggleBase} ${m.result === r ? (r === 'W' ? 'bg-emerald-700 text-white' : 'bg-red-700 text-white') : 'bg-slate-700 text-slate-400'}`}>
                        {r}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  {m.sets.map((s, si) => (
                    <div key={si} className="flex items-center gap-2">
                      <span className="text-xs text-slate-500 w-10 shrink-0">Set {si + 1}</span>
                      <input type="number" min="0" max="99" placeholder="Us"
                        className="w-14 bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm text-slate-100 text-center focus:outline-none focus:border-primary"
                        value={s.our} onChange={e => setSet(mi, si, 'our', e.target.value)} />
                      <span className="text-slate-500 text-xs">–</span>
                      <input type="number" min="0" max="99" placeholder="Them"
                        className="w-14 bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm text-slate-100 text-center focus:outline-none focus:border-primary"
                        value={s.their} onChange={e => setSet(mi, si, 'their', e.target.value)} />
                      {m.sets.length > 1 && (
                        <button onClick={() => removeSet(mi, si)} className="text-slate-600 hover:text-red-400 text-sm leading-none">✕</button>
                      )}
                    </div>
                  ))}
                  <button onClick={() => addSet(mi)} className="text-xs text-primary hover:brightness-110 font-semibold">+ Add Set</button>
                </div>
              </div>
            ))}
            <button onClick={addMatch} className="w-full py-2 rounded-xl border border-dashed border-slate-600 text-xs text-slate-400 hover:text-slate-200 hover:border-slate-400 transition-colors">
              + Add Match
            </button>
          </div>
        </div>

        {error && <p className="text-xs text-red-400">{error}</p>}

        <button onClick={handleSave} disabled={saving}
          className="w-full py-2.5 rounded-xl bg-primary text-white text-sm font-bold active:scale-95 disabled:opacity-50">
          {saving ? 'Saving…' : entryId ? 'Save Changes' : 'Save Tournament'}
        </button>
      </div>
    </div>
  );
}

function TourneyEntryCard({ entry, onEdit, onDelete }) {
  const [swiped, setSwiped] = useState(false);
  const startX = useRef(0);

  const placingLabel = ordinal(entry.placing);
  const isChamp  = entry.placing === 1;
  const isSilver = entry.placing === 2;
  const isBronze = entry.placing === 3;

  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-700/50">
      <div className="absolute inset-y-0 right-0 flex">
        <button onClick={() => { setSwiped(false); onEdit(entry); }}
          className="w-16 flex items-center justify-center bg-blue-600 text-white text-xs font-bold">Edit</button>
        <button onClick={() => { setSwiped(false); onDelete(entry); }}
          className="w-16 flex items-center justify-center bg-red-600 text-white text-xs font-bold">Delete</button>
      </div>
      <div
        className={`bg-slate-800 p-3 space-y-2 transition-transform duration-200 ${swiped ? '-translate-x-32' : 'translate-x-0'}`}
        onTouchStart={e => { startX.current = e.touches[0].clientX; }}
        onTouchEnd={e => {
          const delta = e.changedTouches[0].clientX - startX.current;
          if (delta < -40) setSwiped(true);
          else if (delta > 20) setSwiped(false);
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-sm font-bold text-white truncate">{entry.name}</span>
            <span className="text-xs text-slate-500 shrink-0">{entry.year}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {entry.seed != null && (
              <span className="text-xs bg-slate-700 text-slate-300 px-1.5 py-0.5 rounded font-semibold">{entry.seed} seed</span>
            )}
            <span className={`text-xs px-2 py-0.5 rounded font-bold border ${
              isChamp
                ? 'bg-yellow-500/20 text-yellow-300 border-yellow-500/40'
                : isSilver
                ? 'bg-slate-400/20 text-slate-200 border-slate-400/50'
                : isBronze
                ? 'bg-amber-800/20 text-amber-500 border-amber-700/50'
                : 'bg-slate-700/40 text-slate-400 border-slate-600/40'
            }`}>
              {placingLabel}{isChamp ? ' 🏆' : isSilver ? ' 🥈' : isBronze ? ' 🥉' : ''}
            </span>
            {/* Mouse-clickable equivalents of the swipe-to-reveal Edit/Delete above (desktop has no touch to swipe with) */}
            <button onClick={() => onEdit(entry)} aria-label="Edit" className="w-6 h-6 flex items-center justify-center rounded text-slate-500 hover:text-primary hover:bg-slate-700/60 transition-colors">✎</button>
            <button onClick={() => onDelete(entry)} aria-label="Delete" className="w-6 h-6 flex items-center justify-center rounded text-slate-500 hover:text-red-400 hover:bg-slate-700/60 transition-colors">🗑</button>
          </div>
        </div>

        <div className="space-y-1">
          {entry.matches.map((m, i) => {
            const setStr = m.sets.map(s => `${s.our}–${s.their}`).join(', ');
            return (
              <div key={i} className="flex items-center gap-2 text-xs">
                <span className={`w-5 text-center font-bold rounded px-0.5 ${m.result === 'W' ? 'text-emerald-400' : 'text-red-400'}`}>{m.result}</span>
                <span className={`px-1.5 py-px rounded text-[10px] font-bold uppercase tracking-wide ${
                  m.phase === 'pool' ? 'bg-blue-900/50 text-blue-300' : 'bg-purple-900/50 text-purple-300'
                }`}>{m.phase === 'pool' ? 'Pool' : 'Playoffs'}</span>
                <span className="text-slate-300 truncate">{m.opponent}</span>
                <span className="text-slate-500 shrink-0 ml-auto">{setStr}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ── Current season leaders (shown below record board on Season tab) ───────────

const SEASON_STAT_KEYS = new Set(['k', 'ace', 'blk', 'ast', 'dig']);

function CurrentSeasonLeaders({ leaders, statKey, statDef }) {
  if (!leaders || !SEASON_STAT_KEYS.has(statKey)) return null;

  const sorted = leaders.players
    .map(p => ({ ...p, val: p[statKey] }))
    .filter(p => p.val > 0)
    .sort((a, b) => b.val - a.val);

  if (!sorted.length) return null;

  const fmt = statDef?.fmt ?? fmtCount;

  return (
    <div className="space-y-1.5 pt-2">
      <p className="text-xs font-black uppercase tracking-widest text-slate-500">
        {leaders.year} · This Season
      </p>
      {sorted.map((p, i) => (
        <div key={p.pid} className="flex items-center gap-3 bg-slate-800 rounded-xl px-4 py-2.5">
          <span className="text-xs font-bold text-slate-600 w-5 text-right tabular-nums">{i + 1}</span>
          <span className="flex-1 text-sm text-slate-100 font-medium">{p.name}</span>
          <span className="text-sm font-black tabular-nums text-primary">{fmt(p.val)}</span>
        </div>
      ))}
    </div>
  );
}

// ── page ─────────────────────────────────────────────────────────────────────

export function RecordsPage() {
  const [orgId,   setOrgId]   = useState(null);
  const [gender,  setGender]  = useState(null);
  const [teamId,  setTeamId]  = useState(null);
  const [tab,     setTab]     = useState('season');
  const [statKey, setStatKey] = useState('k');
  const [boards,     setBoards]     = useState(null);
  const [loading,    setLoading]    = useState(false);
  const [showAdd,             setShowAdd]             = useState(false);
  const [editRow,             setEditRow]             = useState(null);
  const [editTourney,         setEditTourney]         = useState(null);
  const [editBaselinePlayerId, setEditBaselinePlayerId] = useState(null);
  const [refreshKey,          setRefreshKey]          = useState(0);
  const [confirmDeleteRecord,   setConfirmDeleteRecord]   = useState(null);
  const [confirmDeleteTourney,  setConfirmDeleteTourney]  = useState(null);
  const [confirmDeleteBaseline, setConfirmDeleteBaseline] = useState(null); // row being cleared, or null
  const [computeError,         setComputeError]         = useState(false);
  const [exporting,            setExporting]            = useState(false);

  const orgs = useLiveQuery(
    () => db.organizations.toArray().then(o => o.sort((a, b) => a.name?.localeCompare(b.name))),
    []
  );
  const orgTeams = useLiveQuery(
    () => orgId ? db.teams.where('org_id').equals(orgId).toArray() : Promise.resolve([]),
    [orgId]
  );
  const historicalCount = useLiveQuery(
    () => teamId ? db.historical_records.where('team_id').equals(teamId).count() : Promise.resolve(0),
    [teamId]
  );
  const seasonHistories = useLiveQuery(
    () => teamId
      ? db.season_history.where('team_id').equals(teamId).toArray()
          .then(rows => rows.sort((a, b) => String(b.year).localeCompare(String(a.year))))
      : Promise.resolve([]),
    [teamId]
  );
  const tourneyEntries = useLiveQuery(
    () => teamId
      ? db.tourney_entries.where('team_id').equals(teamId).toArray()
          .then(rows => rows.sort((a, b) => b.year - a.year))
      : Promise.resolve([]),
    [teamId]
  );

  const currentSeasonLeaders = useLiveQuery(async () => {
    if (!teamId || tab !== 'season') return null;

    const allSeasons = await db.seasons.where('team_id').equals(teamId).toArray();
    if (!allSeasons.length) return null;
    // Same rule as the record highlight (pickActiveSeason): newest un-ended
    // season, ignoring the stored default which can point at a past season.
    const season = pickActiveSeason(allSeasons);
    if (!season) return null;
    const seasonId = season.id;

    const matches = await db.matches
      .where('season_id').equals(seasonId)
      .filter(m => m.status === MATCH_STATUS.COMPLETE && m.match_type !== 'exhibition')
      .toArray();
    if (!matches.length) return { year: season.year, players: [] };

    const matchIds = matches.map(m => m.id);
    const contacts = await getContactsForMatches(matchIds);
    const setsMap = countSetsTracked(matchIds, contacts);
    const totalSets = Math.max(1, matches.reduce((a, m) => a + (setsMap[m.id] ?? 1), 0));

    const players = await db.players.where('team_id').equals(teamId).toArray();
    const { playerNames } = buildPlayerMaps(players);
    const positions = Object.fromEntries(players.map(p => [p.id, p.position]));

    const stats = computePlayerStats(contacts, totalSets, positions);
    const playerRows = Object.entries(stats).map(([pid, s]) => ({
      pid: Number(pid),
      name: playerNames[pid] ?? '?',
      k:   s.k   ?? 0,
      ace: s.ace  ?? 0,
      blk: blockTotal(s),
      ast: s.ast  ?? 0,
      dig: s.dig  ?? 0,
    }));

    return { year: season.year, players: playerRows };
  }, [teamId, tab]);

  useEffect(() => {
    if (orgs?.length === 1 && !orgId) setOrgId(orgs[0].id);
  }, [orgs, orgId]);

  const genderTeams = useMemo(() => {
    const org = (orgs ?? []).find(o => o.id === orgId) ?? null;
    const eligible = getEligibleTeams(org, orgTeams);
    return {
      F: eligible.filter(t => t.gender === 'F'),
      M: eligible.filter(t => t.gender === 'M'),
    };
  }, [orgTeams, orgs, orgId]);

  useEffect(() => {
    if (!orgTeams?.length) return;
    const hasF = genderTeams.F.length > 0;
    const hasM = genderTeams.M.length > 0;
    if (hasF && !hasM && gender !== 'F') setGender('F');
    if (hasM && !hasF && gender !== 'M') setGender('M');
  }, [genderTeams, orgTeams?.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!gender) { setTeamId(null); return; }
    const matching = genderTeams[gender] ?? [];
    if (matching.length === 0) { setTeamId(null); return; }
    // Multiple teams for this gender (e.g. several club age groups) — default
    // to the top level instead of forcing a manual pick: varsity for schools,
    // else the oldest club age group (18U), else just the first one.
    const top = matching.find(t => t.level === 'varsity') ?? matching.find(t => t.age_group === '18U') ?? matching[0];
    setTeamId(top.id);
  }, [gender, genderTeams]);

  // One-time auto-select: jump to the default team when page opens with nothing selected
  const defaultTeamId = useMemo(() => getIntStorage(STORAGE_KEYS.DEFAULT_TEAM_ID), []);
  useEffect(() => {
    if (!defaultTeamId || orgId) return;
    db.teams.get(defaultTeamId).then(team => {
      if (!team) return;
      setOrgId(team.org_id);
      setGender(team.gender ?? null);
      setTeamId(team.id);
    });
  }, [defaultTeamId]); // eslint-disable-line react-hooks/exhaustive-deps -- run only on mount

  useEffect(() => {
    setBoards(null);
  }, [teamId]);

  useEffect(() => {
    if (!teamId || tab === 'tourney') return;
    let cancelled = false;
    setLoading(true);
    setBoards(null);
    setComputeError(false);
    computeLeaderboards(tab, teamId)
      .then(result => { if (!cancelled) setBoards(result); })
      .catch(() => { if (!cancelled) setComputeError(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [tab, teamId, historicalCount, refreshKey]);

  async function doDeleteRecord(row) {
    try {
      await deleteRow('historical_records', row.id);
    } catch {
      // best-effort delete
    }
    setConfirmDeleteRecord(null);
  }

  async function doDeleteTourney(entry) {
    try {
      await deleteRow('tourney_entries', entry.id);
    } catch {
      // best-effort delete
    }
    setConfirmDeleteTourney(null);
  }

  async function doDeleteBaseline(row) {
    try {
      await db.players.update(row.player_id, {
        pre_vbstat_k: null, pre_vbstat_ace: null, pre_vbstat_blk: null,
        pre_vbstat_ast: null, pre_vbstat_dig: null, pre_vbstat_sp: null,
      });
      setRefreshKey(k => k + 1);
    } catch {
      // best-effort delete
    }
    setConfirmDeleteBaseline(null);
  }

  const visibleStats = tab === 'team_season' ? TEAM_SEASON_STATS
    : tab === 'career' ? CAREER_STATS
    : RECORD_STATS;
  const statDef      = visibleStats.find(s => s.key === statKey);
  const rows      = boards?.[statKey] ?? [];
  const tabDef    = TABS.find(t => t.value === tab);
  const multiTeam = gender ? (genderTeams[gender]?.length ?? 0) > 1 : false;
  const orgName   = orgs?.find(o => o.id === orgId)?.name ?? '';
  const orgLogo   = orgs?.find(o => o.id === orgId)?.logo_data_url ?? null;

  const currentOrg  = useMemo(() => (orgs ?? []).find(o => o.id === orgId) ?? null, [orgs, orgId]);
  const orgColors   = Array.isArray(currentOrg?.colors) ? currentOrg.colors : [];
  const currentTeam = useMemo(() => (orgTeams ?? []).find(t => t.id === teamId) ?? null, [orgTeams, teamId]);

  const titledSeasons = useMemo(() => {
    const orgType  = currentOrg?.type;
    const isCollege = orgType === 'college';
    const isHS      = orgType === 'high_school' || orgType === 'school';
    const stateName = currentOrg?.state ?? currentTeam?.state ?? currentOrg?.state_division ?? '';
    const divLabel  = currentOrg?.division ?? currentOrg?.state_division ?? '';
    const items = [];
    for (const h of (seasonHistories ?? [])) {
      for (const t of toTitleArr(h.title)) {
        items.push({ year: String(h.year), title: t, priority: titlePriority(t) });
      }
    }
    for (const t of (tourneyEntries ?? [])) {
      const isState = t.name?.toLowerCase().includes('state');
      if (isState) {
        const placingLabel = ordinal(t.placing);
        let label;
        if (isCollege && divLabel)   label = `${placingLabel} in ${divLabel}`;
        else if (isHS && stateName)  label = `${placingLabel} State ${stateName}`;
        else                         label = `${placingLabel} — ${t.name}`;
        items.push({ year: String(t.year), title: label, priority: 5 });
      } else if (t.placing === 1) {
        items.push({ year: String(t.year), title: `${t.name} Champions`, priority: 0 });
      }
    }
    // Oldest year first; within a year: tourney/other → conference → regional → sectional → super sectional → state
    return items.sort((a, b) => a.year.localeCompare(b.year) || a.priority - b.priority);
  }, [seasonHistories, tourneyEntries, currentOrg, currentTeam]);

  const exportLabel = exportTeamLabel(currentTeam, gender);
  const exportNote  = exportHint(gender, genderTeams, 'records');

  const handleExport = async () => {
    if (!teamId || exporting) return;
    setExporting(true);
    try {
      const sections = [];
      for (const t of TABS) {
        if (t.value === 'tourney') continue;
        sections.push({
          label:  t.label,
          stats:  RECORD_STAT_DEFS[t.value],
          boards: await computeLeaderboards(t.value, teamId),
        });
      }
      const { exportRecordsCSV } = await import('../stats/export');
      exportRecordsCSV(sections, tourneyEntries ?? [], exportFilename('Records', orgName, currentTeam?.name));
    } catch (err) {
      console.error('Records export failed', err);
      alert('Export failed. Please try again.');
    } finally {
      setExporting(false);
    }
  };

  const teamPrimaryColor   = orgColors[0] ?? currentTeam?.team_jersey_color?.[0] ?? null;
  const teamSecondaryColor = orgColors[1] ?? currentTeam?.team_jersey_color?.[1] ?? null;

  const selectCls = 'w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-primary';

  const GenderPill = ({ value, label }) => {
    const available = (genderTeams[value]?.length ?? 0) > 0;
    return (
      <button
        disabled={!available}
        onClick={() => { if (value === gender) return; setGender(value); setTeamId(null); setBoards(null); }}
        className={`flex-1 py-2 rounded-lg text-sm font-bold transition-colors ${
          gender === value ? 'bg-primary text-white'
            : available ? 'text-slate-400 hover:text-slate-200'
            : 'text-slate-700 cursor-not-allowed'
        }`}
      >
        {label}
      </button>
    );
  };

  return (
    <div className="pb-24">
      <header className="sticky top-0 z-20 bg-bg border-b border-slate-800 px-4 pb-3 pt-safe flex flex-col items-center gap-0.5">
        <div className="relative mx-auto" style={{ width: 'min(52vw, 260px)' }}>
          <img
            src="/logo.png"
            alt="VANTAGE"
            className="h-auto w-full block"
          />
          <span className="absolute text-slate-400 select-none" style={{ top: '6%', right: '-1%', fontSize: 'min(2.2vw, 11px)' }}>™</span>
        </div>
        <div className="relative w-full flex items-center justify-center">
          <span className="text-lg font-bold text-white tracking-wide">
            {orgName ? `Records — ${orgName}` : 'Records'}
          </span>
          <div className="absolute right-0 top-1/2 -translate-y-1/2">
            {teamId && (
              <button onClick={() => setShowAdd(true)} className="px-3 py-1 rounded-lg bg-primary text-white text-sm font-bold record-btn-pulse">
                + Entry
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="p-4 space-y-4">
        {orgs && orgs.length > 1 && (
          <select value={orgId ?? ''} onChange={e => { setOrgId(Number(e.target.value)); setGender(null); setTeamId(null); setBoards(null); }} className={selectCls}>
            <option value="">Select a school…</option>
            {orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        )}

        {!orgId ? (
          <EmptyState icon="🏆" title="Select a school" description="Choose a school to view records" />
        ) : (
          <>
            <div className="flex bg-slate-800 rounded-xl p-1 gap-1">
              <GenderPill value="F" label="Girls" />
              <GenderPill value="M" label="Boys" />
            </div>

            {multiTeam && (
              <select
                value={teamId ?? ''}
                onChange={e => { setTeamId(Number(e.target.value)); setBoards(null); }}
                className={selectCls}
              >
                <option value="">Select a team…</option>
                {(genderTeams[gender] ?? []).map(t => (
                  <option key={t.id} value={t.id}>
                    {t.name}{t.age_group ? ` (${t.age_group})` : ''}
                  </option>
                ))}
              </select>
            )}

            {!teamId ? (
              <EmptyState icon="📋" title={gender ? 'Select a team' : 'Select Girls or Boys'} description="" />
            ) : (
              <>
                <ChampionshipBannersSection
                  titledSeasons={titledSeasons}
                  orgName={orgName}
                  logoUrl={orgLogo}
                  primaryColorId={teamPrimaryColor}
                  secondaryColorId={teamSecondaryColor}
                  bannerClassName="w-[104px]"
                />

                <div className="flex bg-slate-800 rounded-xl p-1 gap-1">
                  {TABS.map(t => (
                    <button
                      key={t.value}
                      onClick={() => {
                        if (t.value === tab) return;
                        setTab(t.value);
                        if (t.value !== 'tourney') {
                          const newStats = t.value === 'team_season' ? TEAM_SEASON_STATS
                            : t.value === 'career' ? CAREER_STATS
                            : RECORD_STATS;
                          if (!newStats.some(s => s.key === statKey)) setStatKey(newStats[0].key);
                          setBoards(null);
                          setLoading(true);
                        }
                      }}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                        tab === t.value ? 'bg-primary text-white' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {tab === 'tourney' ? (
                  tourneyEntries === undefined ? (
                    <div className="flex justify-center py-10"><Spinner /></div>
                  ) : tourneyEntries.length === 0 ? (
                    <EmptyState icon="🏆" title="No tournaments yet" description="Tap + Entry in the top right to log your first tournament" />
                  ) : (
                    <div className="space-y-2">
                      {tourneyEntries.map(entry => (
                        <TourneyEntryCard
                          key={entry.id}
                          entry={entry}
                          onEdit={e => setEditTourney(e)}
                          onDelete={setConfirmDeleteTourney}
                        />
                      ))}
                    </div>
                  )
                ) : (
                  <>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {visibleStats.map(s => (
                        <button
                          key={s.key}
                          onClick={() => setStatKey(s.key)}
                          className={`shrink-0 px-3 py-1 rounded-full text-xs font-bold transition-colors ${
                            statKey === s.key ? 'bg-primary text-white' : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>

                    {loading ? (
                      <div className="flex justify-center py-10"><Spinner /></div>
                    ) : computeError ? (
                      <EmptyState icon="⚠️" title="Failed to load records" description="Something went wrong computing the leaderboard. Try switching tabs or reloading." />
                    ) : rows.length === 0 ? (
                      <EmptyState icon="📋" title="No records yet" description="Records fill in automatically from finished matches. Tap + Entry to add records from before Vantage." />
                    ) : (
                      <div className="space-y-1.5">
                        <p className="text-xs font-black uppercase tracking-widest text-slate-500 mb-3">
                          Top {rows.length} — {statDef?.label} · {tabDef?.label}
                        </p>
                        {rows.map((row, idx) => (
                          <LeaderboardRow
                            key={row.id ?? `live-${row.player_id ?? 'team'}-${row.year ?? ''}-${row.opp ?? ''}-${row.date ?? ''}-${idx}`}
                            row={row}
                            tab={tab}
                            fmt={statDef?.fmt ?? fmtCount}
                            onEdit={setEditRow}
                            onDelete={setConfirmDeleteRecord}
                            onEditBaseline={tab === 'career' ? row => setEditBaselinePlayerId(row.player_id) : undefined}
                            onDeleteBaseline={tab === 'career' ? row => setConfirmDeleteBaseline(row) : undefined}
                            teamId={teamId}
                          />
                        ))}
                      </div>
                    )}

                    {!loading && RATE_MINIMUMS[tab]?.[statKey] && (
                      <p className="text-[10px] text-slate-600 text-center">
                        Minimum {RATE_MINIMUMS[tab][statKey].label} to qualify
                      </p>
                    )}

                    <CurrentSeasonLeaders
                      leaders={currentSeasonLeaders}
                      statKey={statKey}
                      statDef={statDef}
                    />
                  </>
                )}
              </>
            )}
          </>
        )}

        {teamId && (
          <div className="pt-8 flex flex-col items-center gap-1">
            <button
              data-tip="records-export"
              onClick={handleExport}
              disabled={exporting}
              className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-500 hover:text-slate-300 disabled:opacity-50"
            >
              {exporting ? 'Exporting…' : `Export ${exportLabel} records (CSV)`}
            </button>
            <p className="text-[10px] text-slate-600 text-center">{exportNote}</p>
          </div>
        )}
      </div>

      {showAdd && teamId && tab !== 'tourney' && (
        <AddRecordModal teamId={teamId} tab={tab} statKey={statKey} onClose={(needsRefresh) => { setShowAdd(false); if (needsRefresh) setRefreshKey(k => k + 1); }} />
      )}
      {showAdd && teamId && tab === 'tourney' && (
        <TourneyEntryModal teamId={teamId} onClose={() => setShowAdd(false)} />
      )}
      {editTourney && teamId && (
        <TourneyEntryModal
          teamId={teamId}
          entryId={editTourney.id}
          initialData={{
            name:    editTourney.name,
            year:    String(editTourney.year),
            seed:    editTourney.seed != null ? String(editTourney.seed) : '',
            placing: String(editTourney.placing),
            matches: editTourney.matches.map(m => ({
              ...m,
              sets: m.sets.map(s => ({ our: String(s.our), their: String(s.their) })),
            })),
          }}
          onClose={() => setEditTourney(null)}
        />
      )}

      {editBaselinePlayerId && (
        <EditCareerBaselineModal
          playerId={editBaselinePlayerId}
          onClose={() => setEditBaselinePlayerId(null)}
          onSaved={() => setRefreshKey(k => k + 1)}
        />
      )}

      {confirmDeleteRecord && (
        <ConfirmDialog
          title="Delete Record"
          message={`Delete ${confirmDeleteRecord.name ? `${confirmDeleteRecord.name}'s ` : ''}${confirmDeleteRecord.val} record? This cannot be undone.`}
          confirmLabel="Delete"
          danger
          onConfirm={() => doDeleteRecord(confirmDeleteRecord)}
          onCancel={() => setConfirmDeleteRecord(null)}
        />
      )}

      {confirmDeleteBaseline && (
        <ConfirmDialog
          title="Clear Baseline"
          message={`Clear ${confirmDeleteBaseline.name ? `${confirmDeleteBaseline.name}'s ` : ''}pre-Vantage baseline stats? This cannot be undone.`}
          confirmLabel="Clear"
          danger
          onConfirm={() => doDeleteBaseline(confirmDeleteBaseline)}
          onCancel={() => setConfirmDeleteBaseline(null)}
        />
      )}

      {confirmDeleteTourney && (
        <ConfirmDialog
          title="Delete Tournament"
          message={`Delete "${confirmDeleteTourney.name}" (${confirmDeleteTourney.year}) and all its match results? This cannot be undone.`}
          confirmLabel="Delete"
          danger
          onConfirm={() => doDeleteTourney(confirmDeleteTourney)}
          onCancel={() => setConfirmDeleteTourney(null)}
        />
      )}

      {editRow && teamId && (
        <AddRecordModal
          teamId={teamId}
          tab={tab}
          statKey={statKey}
          recordId={editRow.id}
          initialData={{
            player_name:       editRow.name ?? '',
            value:             rateForForm(statKey, editRow.val),
            opponent:          editRow.opp  ?? '',
            date:              editRow.date  ?? '',
            season_year:       editRow.year  ?? '',
            class_year:        editRow.class_year ?? '',
            career_year_start: editRow.career_year_start != null ? String(editRow.career_year_start) : '',
            career_year_end:   editRow.career_year_end   != null ? String(editRow.career_year_end)   : '',
          }}
          onClose={() => { setEditRow(null); setRefreshKey(k => k + 1); }}
        />
      )}
    </div>
  );
}
