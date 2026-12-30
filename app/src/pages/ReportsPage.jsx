import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { ourShortName } from '../utils/teamLabel';
import { OppLogo } from '../components/shared/OppLogo';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { buildPlayerMaps } from '../utils/players';
import { useLiveQuery } from 'dexie-react-hooks';
import { getIntStorage, STORAGE_KEYS, getPlayoffLabel } from '../utils/storage';
import { POSITION_MULTIPLIERS } from '../constants';
import { db } from '../db/schema';
import { computeSeasonStats, computePQ, computeSetWinProb, aggregateXKTeamStats, computeRotationContactStats } from '../stats/engine';
import { InsightsPanel } from '../components/stats/InsightsPanel';
import { playerFaults } from '../stats/playerFaults';
import { fmtHitting, fmtPassRating, fmtPct, fmtCount } from '../stats/formatters';
import { VERBadge } from '../components/stats/VERBadge';
import { VER_TIERS, WVER_TIERS } from '../components/stats/verTiers';
import { ROTATION_COLS, ROTATION_STAT_KEYS, withMinMax, SERVING_COLS, TAB_COLUMNS, ISOOS_COLS, ISOOS_STAT_KEYS, TRANS_COLS, TRANS_STAT_KEYS, RUN_COLS, RUN_STAT_KEYS } from '../stats/columns';
import { PageHeader } from '../components/layout/PageHeader';
import { TabBar } from '../components/ui/Tab';
import { Spinner } from '../components/ui/Spinner';
import { EmptyState } from '../components/ui/EmptyState';
import { Button } from '../components/ui/Button';
import { StatTable } from '../components/stats/StatTable';
import { ServeReticlePlot } from '../components/stats/ServeReticlePlot';
import { computeStartRotations } from '../stats/startRotations';
import { RotationSpotlight } from '../components/stats/RotationSpotlight';
import { inSystemLabels, unratedNote } from '../stats/inSystem';
import { PointQualityPanel } from '../components/stats/PointQualityPanel';
import { BREAK_NEUTRAL, SIDEOUT_NEUTRAL, smallAttackSample, timeoutVsNormal } from '../stats/sampleNotes';
import { RatioBar } from '../components/stats/RatioBar';
import { RATIO_EDGE } from '../components/stats/ratioEdge';
import { HittingBarChart } from '../components/charts/HittingBarChart';
import { PassDistributionChart } from '../components/charts/PassDistributionChart';
import { RotationRadarChart } from '../components/charts/RotationRadarChart';
import { SideoutPieChart } from '../components/charts/SideoutPieChart';
import { PlayerTrendsChart } from '../components/charts/PlayerTrendsChart';
import { TeamComparison } from '../components/stats/TeamComparison';
import { SetDistByRotationPanel } from '../components/stats/panels/SetDistByRotationPanel';
import { ShotChartPanel } from '../components/stats/AttackShotChart';

const TABS = [
  { value: 'team',     label: 'Team Stats'        },
  { value: 'players',  label: 'Player Stats'       },
  { value: 'rotation', label: 'Rotation Analysis'  },
  { value: 'trends',   label: 'Trends'             },
  { value: 'insights', label: 'Insights'            },
  { value: 'oppo',     label: 'Opp Stats'          },
];

const TAB_VALUES = TABS.map(t => t.value);

// Each entry uses either `key` (looked up on stats.team) or `get(stats)` for derived/nested values.
const fmtBlocks = (v) => v == null ? '—' : v % 1 === 0 ? String(v) : v.toFixed(1);
const fmtRatio  = (v) => v == null ? '—' : v.toFixed(2);

const TEAM_STAT_SECTIONS = [
  {
    label: 'Serving',
    items: [
      { label: 'Serve %',   key: 'si_pct',  fmt: fmtPct,        isRate: true },
      { label: 'Ace %',     key: 'ace_pct', fmt: fmtPct,        isRate: true },
      { label: 'Serve Att', key: 'sa',      fmt: fmtCount      },
      { label: 'Aces',      key: 'ace',     fmt: fmtCount      },
      { label: 'Net Miss',  key: 'se_net',  fmt: fmtCount      },
      { label: 'OB Miss',   key: 'se_ob',   fmt: fmtCount      },
    ],
  },
  {
    label: 'Attacking',
    items: [
      { label: 'Hit%',      key: 'hit_pct', fmt: fmtHitting,    isRate: true },
      { label: 'K%',        key: 'k_pct',   fmt: fmtPct,        isRate: true },
      { label: 'Atk Att',   key: 'ta',      fmt: fmtCount      },
      { label: 'Kills',     key: 'k',       fmt: fmtCount      },
      { label: 'AE',        key: 'ae',      fmt: fmtCount      },
      { label: 'K:AE',      get: (s) => { const ae = s.team.ae ?? 0; return ae > 0 ? (s.team.k ?? 0) / ae : null; }, fmt: fmtRatio, isRate: true },
    ],
  },
  {
    label: 'Defense',
    items: [
      { label: 'Blocks', get: (s) => { const b = (s.team.bs ?? 0) + (s.team.ba ?? 0) * 0.5; return b; }, fmt: fmtBlocks },
      { label: 'Digs',   key: 'dig',  fmt: fmtCount      },
      { label: 'RECs',   key: 'pa',   fmt: fmtCount      },
      { label: 'APR',    key: 'apr',  fmt: fmtPassRating, isRate: true },
      { label: 'Aced',   key: 'p0',   fmt: fmtCount      },
      { label: 'BHE',    get: (s) => (s.pointQuality?.given?.lift ?? 0) + (s.pointQuality?.given?.dbl ?? 0) + (s.team.bhe ?? 0) + (s.team.fbe ?? 0), fmt: fmtCount },
    ],
  },
];

const fmtAvg1 = (v) => v == null ? '—' : v.toFixed(1);

function getTeamStatDisplay(item, stats, view) {
  const raw = item.key ? stats.team[item.key] : item.get(stats);
  if (item.isRate || view === 'totals') return item.fmt(raw);
  const divisor = view === 'per_set' ? (stats.setsTracked || 1) : (stats.matchesTracked || 1);
  const avg = raw != null ? raw / divisor : null;
  return item.fmt === fmtCount ? fmtAvg1(avg) : item.fmt(avg);
}

// Sortable table for rotation breakdowns — total row always pinned at bottom
function MiniTable({ cols, rows }) {
  const [sortKey, setSortKey] = useState(cols[1]?.key ?? cols[0].key);
  const [desc,    setDesc]    = useState(true);

  if (!rows.length) return null;

  const dataRows  = rows.filter(r => !r.isTotal);
  const totalRows = rows.filter(r =>  r.isTotal);

  const sorted = [...dataRows].sort((a, b) => {
    if (sortKey === 'name') {
      return desc
        ? (b.name ?? '').localeCompare(a.name ?? '')
        : (a.name ?? '').localeCompare(b.name ?? '');
    }
    const av = a[sortKey] ?? -Infinity;
    const bv = b[sortKey] ?? -Infinity;
    return desc ? bv - av : av - bv;
  });

  function handleSort(key) {
    if (sortKey === key) setDesc(d => !d);
    else { setSortKey(key); setDesc(true); }
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-slate-700">
            {cols.map((c) => (
              <th
                key={c.key}
                onClick={() => handleSort(c.key)}
                className={`px-2 py-1.5 font-semibold whitespace-nowrap cursor-pointer select-none ${
                  c.key === 'name' ? 'text-left' : 'text-right'
                } ${sortKey === c.key ? 'text-primary' : 'text-slate-400'}`}
              >
                {c.label}
                {sortKey === c.key && (
                  <span className="ml-0.5 text-[10px]">{desc ? '↓' : '↑'}</span>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row, i) => (
            <tr key={row.rot} className={`border-b border-slate-800/60 ${i % 2 !== 0 ? 'bg-slate-900/30' : ''}`}>
              {cols.map((c) => (
                <td
                  key={c.key}
                  className={`px-2 py-1.5 tabular-nums ${c.key === 'name' ? 'text-left text-slate-300' : `text-right ${c.cellClass ? c.cellClass(row[c.key], row) : 'text-slate-300'}`}`}
                >
                  {c.fmt ? c.fmt(row[c.key]) : (row[c.key] ?? '—')}
                </td>
              ))}
            </tr>
          ))}
          {totalRows.map(row => (
            <tr key={row.rot} className="border-t border-slate-600 font-semibold text-white">
              {cols.map((c) => (
                <td
                  key={c.key}
                  className={`px-2 py-1.5 tabular-nums ${c.key === 'name' ? 'text-left' : 'text-right'}`}
                >
                  {c.fmt ? c.fmt(row[c.key]) : (row[c.key] ?? '—')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function XPassRatingTable({ title, rows, cols }) {
  const [sortKey, setSortKey] = useState(null);
  const [desc,    setDesc]    = useState(true);

  function handleSort(key) {
    if (sortKey === key) setDesc(d => !d);
    else { setSortKey(key); setDesc(true); }
  }

  const sorted = sortKey
    ? [...rows].sort((a, b) => {
        if (sortKey === 'name') {
          return desc
            ? (b.name ?? '').localeCompare(a.name ?? '')
            : (a.name ?? '').localeCompare(b.name ?? '');
        }
        const av = a[sortKey] ?? -Infinity;
        const bv = b[sortKey] ?? -Infinity;
        return desc ? bv - av : av - bv;
      })
    : rows;

  return (
    <div className="bg-surface rounded-xl p-3">
      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3">{title}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-700">
              <th
                onClick={() => handleSort('name')}
                className={`px-2 py-1.5 text-left font-semibold cursor-pointer select-none whitespace-nowrap ${sortKey === 'name' ? 'text-primary' : 'text-slate-400'}`}
              >
                Player{sortKey === 'name' && <span className="ml-0.5 text-[10px]">{desc ? '↓' : '↑'}</span>}
              </th>
              {cols.map(c => (
                <th
                  key={c.key}
                  onClick={() => handleSort(c.key)}
                  className={`px-2 py-1.5 text-right font-semibold cursor-pointer select-none whitespace-nowrap ${sortKey === c.key ? 'text-primary' : 'text-slate-400'}`}
                >
                  {c.label}{sortKey === c.key && <span className="ml-0.5 text-[10px]">{desc ? '↓' : '↑'}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r, i) => (
              <tr key={r.id} className={`border-b border-slate-800/60 ${i % 2 !== 0 ? 'bg-slate-900/30' : ''}`}>
                <td className="px-2 py-1.5 text-slate-300">{r.name}</td>
                {cols.map(c => (
                  <td key={c.key} className="px-2 py-1.5 text-right tabular-nums text-slate-300">
                    {c.fmt(r[c.key])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SectionHeader({ children }) {
  return <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wide mb-2">{children}</h3>;
}

function AprByRotationChart({ rotationContactStats }) {
  const aprs = [1,2,3,4,5,6].map(r => rotationContactStats[r]?.apr ?? null);
  const pas  = [1,2,3,4,5,6].map(r => rotationContactStats[r]?.pa  ?? 0);
  const valid = aprs.filter(v => v != null);
  if (valid.length === 0) return null;
  const maxApr = Math.max(...valid);
  const minApr = Math.min(...valid);
  return (
    <div className="bg-surface rounded-xl p-3">
      <SectionHeader>APR by Rotation</SectionHeader>
      <p className="text-[11px] text-slate-500 -mt-1 mb-3">Average pass rating (0–3) in each rotation. Higher is better.</p>
      <div className="grid grid-cols-6 gap-px bg-slate-700 rounded-lg overflow-hidden text-center text-xs">
        {[1,2,3,4,5,6].map(r => (
          <div key={r} className="bg-slate-800 py-1.5 text-[10px] font-semibold text-slate-400 uppercase tracking-wide">R{r}</div>
        ))}
        {aprs.map((apr, i) => (
          <div
            key={i + 1}
            className={`py-2 font-black tabular-nums flex flex-col items-center gap-0.5 ${
              apr == null              ? 'bg-slate-900 text-slate-700'
            : maxApr === minApr       ? 'bg-slate-900 text-slate-200'
            : apr === minApr          ? 'bg-red-900/30 text-red-400'
            : apr === maxApr          ? 'bg-emerald-900/40 text-emerald-300'
            :                           'bg-slate-900 text-slate-200'
            }`}
          >
            <span>{apr != null ? apr.toFixed(2) : '—'}</span>
            {pas[i] > 0 && (
              <span className="text-[9px] font-semibold opacity-60 tabular-nums">{pas[i]}att</span>
            )}
          </div>
        ))}
      </div>
      <p className="text-[10px] text-slate-600 text-center mt-2">Green = best · Red = worst</p>
    </div>
  );
}

const CHIP = 'px-3 py-1 rounded-full text-xs font-semibold transition-colors';
const chipClass = (active) =>
  active ? `${CHIP} bg-primary text-white` : `${CHIP} bg-surface text-slate-400 hover:text-white`;

export function ReportsPage() {
  const navigate = useNavigate();
  const playoffLabel = getPlayoffLabel();
  const [tab, setTab] = useState(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    return TAB_VALUES.includes(t) ? t : 'team';
  });
  const [teamView,              setTeamView]              = useState('totals');
  const [playerStatView,        setPlayerStatView]        = useState('serving');
  const [playerServeView,       setPlayerServeView]       = useState('all');
  const [selectedGender,   setSelectedGender]   = useState('');
  const [selectedTeamId,   setSelectedTeamId]   = useState(() => getIntStorage(STORAGE_KEYS.DEFAULT_TEAM_ID,   null) ?? '');
  const [selectedSeasonId, setSelectedSeasonId] = useState(() => getIntStorage(STORAGE_KEYS.DEFAULT_SEASON_ID, null) ?? '');
  const [selectedMatchIds, setSelectedMatchIds] = useState(null); // null = all matches
  const [conference, setConference] = useState('');
  const [location,   setLocation]   = useState('');
  const [matchTypes, setMatchTypes] = useState([]);
  const [searchParams, setSearchParams] = useSearchParams();
  const [result,     setResult]     = useState(() => searchParams.get('result') ?? '');
  const [stats, setStats] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [showAllMatches, setShowAllMatches] = useState(false);
  const [prodSort, setProdSort] = useState({ key: 'ptPct', dir: 'desc' });
  const [oppView,  setOppView]  = useState('totals');
  const statsDebounceRef = useRef(null);
  const statsRequestRef = useRef(0);
  const genderInitRef = useRef(false);

  const GENDER_LABELS = { F: 'Girls', M: 'Boys', Mixed: 'Mixed' };

  // Filter data
  const teams   = useLiveQuery(() => db.teams.toArray(), []);
  const orgs    = useLiveQuery(() => db.organizations.toArray(), []);
  // Org name for the header: the selected team's school, else the only school.
  const orgName = useMemo(() => {
    if (!orgs?.length) return '';
    const team = (teams ?? []).find(t => String(t.id) === String(selectedTeamId));
    const org = team ? orgs.find(o => o.id === team.org_id) : (orgs.length === 1 ? orgs[0] : null);
    return org?.name ?? '';
  }, [orgs, teams, selectedTeamId]);
  const orgLogo = useMemo(() => {
    if (!orgs?.length) return null;
    const team = (teams ?? []).find(t => String(t.id) === String(selectedTeamId));
    const org = team ? orgs.find(o => o.id === team.org_id) : (orgs.length === 1 ? orgs[0] : null);
    return org?.logo_data_url || null;
  }, [orgs, teams, selectedTeamId]);

  // Auto-select when only one team or season exists and nothing is chosen yet
  useEffect(() => {
    if (selectedTeamId || !teams?.length) return;
    if (teams.length === 1) setSelectedTeamId(String(teams[0].id));
  }, [teams]); // eslint-disable-line react-hooks/exhaustive-deps
  const genderOptions = useMemo(() => {
    const seen = new Set((teams ?? []).map(t => t.gender ?? '').filter(Boolean));
    return [...seen].sort();
  }, [teams]);
  const multiGender = genderOptions.length > 1;
  const filteredTeams = useMemo(() => {
    if (!selectedGender) return teams ?? [];
    return (teams ?? []).filter(t => t.gender === selectedGender);
  }, [teams, selectedGender]);
  const seasons = useLiveQuery(
    () => selectedTeamId
      ? db.seasons.where('team_id').equals(Number(selectedTeamId)).toArray()
      : Promise.resolve([]),
    [selectedTeamId]
  );

  useEffect(() => {
    if (selectedSeasonId || !seasons?.length) return;
    if (seasons.length === 1) setSelectedSeasonId(String(seasons[0].id));
  }, [seasons]); // eslint-disable-line react-hooks/exhaustive-deps

  // Matches for the selected season (for the match picker)
  const seasonMatches = useLiveQuery(
    () => selectedSeasonId
      ? db.matches.where('season_id').equals(Number(selectedSeasonId)).sortBy('date')
      : Promise.resolve([]),
    [selectedSeasonId]
  );

  // Timeouts for the selected season — used for pattern analytics
  const seasonTimeouts = useLiveQuery(
    async () => {
      if (!selectedSeasonId) return [];
      const ids = (seasonMatches ?? [])
        .filter(m => m.status !== 'scheduled')
        .map(m => m.id);
      if (!ids.length) return [];
      return db.timeouts.where('match_id').anyOf(ids).toArray();
    },
    [selectedSeasonId, seasonMatches]
  );

  // Players for the selected team
  const players = useLiveQuery(
    () => selectedTeamId
      ? db.players.where('team_id').equals(Number(selectedTeamId)).toArray()
      : Promise.resolve([]),
    [selectedTeamId]
  );
  const { playerNames } = useMemo(() => buildPlayerMaps(players), [players]);
  const shotPlayerNames = useMemo(() => Object.fromEntries((players ?? []).map((p) =>
    [p.id, `${p.jersey_number ? `#${p.jersey_number} ` : ''}${p.name?.split(' ').pop() ?? ''}`.trim()])), [players]);
  const positionMap = useMemo(() => players
    ? Object.fromEntries((Array.isArray(players) ? players : Object.values(players)).map(p => [p.id, p.position]))
    : {}, [players]);

  function handleTabChange(newTab) {
    setTab(newTab);
    setSearchParams(prev => { const n = new URLSearchParams(prev); n.set('tab', newTab); return n; }, { replace: true });
  }

  function handleGenderChange(e) {
    setSelectedGender(e.target.value);
    setSelectedTeamId('');
    setSelectedSeasonId('');
    setSelectedMatchIds(null);
    setStats(null);
    setContacts([]);
  }

  // Reset everything when team changes
  function handleTeamChange(e) {
    setSelectedTeamId(e.target.value);
    setSelectedSeasonId('');
    setSelectedMatchIds(null);
    setStats(null);
    setContacts([]);
  }

  // Reset match selection when season changes
  function handleSeasonChange(e) {
    setSelectedSeasonId(e.target.value);
    setSelectedMatchIds(null);
    setStats(null);
    setContacts([]);
  }

  // Toggle an individual match on/off; deselecting the last one goes back to "All"
  function toggleMatch(id) {
    setSelectedMatchIds(prev => {
      const current = prev ?? [];
      const next = current.includes(id) ? current.filter(x => x !== id) : [...current, id];
      return next.length === 0 ? null : next;
    });
  }

  // When specific matches are selected OR L5/L10/H1/H2 is active, conference/site/type chips are hidden
  const showChipFilters = !selectedMatchIds?.length && result !== 'l5' && result !== 'l10' && result !== 'h1' && result !== 'h2';

  // Build active filters object. L5/L10, H1/H2, and individual match selection are mutually
  // exclusive with the conf/location/type chip filters — they use matchIds only.
  const activeFilters = {};
  if (selectedMatchIds?.length) {
    activeFilters.matchIds = selectedMatchIds;
  } else if (result === 'l5' || result === 'l10') {
    const n = result === 'l10' ? 10 : 5;
    const lastN = (seasonMatches ?? [])
      .filter((m) => m.status === 'complete' && m.match_type !== 'exhibition')
      .slice(-n)
      .map((m) => m.id);
    activeFilters.matchIds = lastN.length ? lastN : [-1];
  } else if (result === 'h1' || result === 'h2') {
    const played = (seasonMatches ?? []).filter((m) => m.status === 'complete' && m.match_type !== 'exhibition');
    const mid = Math.ceil(played.length / 2);
    const halfIds = result === 'h1'
      ? played.slice(0, mid).map((m) => m.id)
      : played.slice(mid).map((m) => m.id);
    activeFilters.matchIds = halfIds.length ? halfIds : [-1];
  } else {
    if (conference) activeFilters.conference = conference;
    if (location)   activeFilters.location   = location;
    if (matchTypes.length) activeFilters.matchType = matchTypes;
    if (result)     activeFilters.result     = result;
  }
  const hasFilters = Object.keys(activeFilters).length > 0;

  // Short label for the Insights panel's middle column, describing whatever
  // filter is currently active on the page so Insights matches what's on screen.
  const insightsLabel = selectedMatchIds?.length ? 'SELECTED'
    : result === 'l5'   ? 'LAST 5'
    : result === 'l10'  ? 'LAST 10'
    : result === 'h1'   ? '1ST HALF'
    : result === 'h2'   ? '2ND HALF'
    : result === 'win'  ? 'WINS'
    : result === 'loss' ? 'LOSSES'
    : conference === 'conference' ? 'CONFERENCE'
    : conference === 'non-con'    ? 'NON-CONF'
    : location ? location.toUpperCase()
    : matchTypes.length ? 'FILTERED'
    : 'THIS SEASON';

  // Short date label for match chips — "3/15". Parse date parts directly to avoid UTC-to-local
  // timezone shift that causes date-only ISO strings (midnight UTC) to display one day early.
  const fmtShortDate = (iso) => {
    if (!iso) return '';
    const [, m, d] = iso.split('T')[0].split('-');
    return `${Number(m)}/${Number(d)}`;
  };

  // Seed gender from the default team on first load (teams arrive async from Dexie)
  useEffect(() => {
    if (genderInitRef.current || !teams?.length || !selectedTeamId) return;
    const team = teams.find(t => t.id === Number(selectedTeamId));
    if (team?.gender) setSelectedGender(team.gender);
    genderInitRef.current = true;
  }, [teams, selectedTeamId]);

  // Load season stats when season, match selection, or chip filters change.
  // Debounced 150ms so rapid filter taps don't fire multiple expensive scans.
  useEffect(() => {
    if (!selectedSeasonId) {
      statsRequestRef.current++; // invalidate any in-flight compute
      setLoading(false);
      setStats(null);
      setContacts([]);
      return;
    }
    setLoading(true);
    clearTimeout(statsDebounceRef.current);
    statsDebounceRef.current = setTimeout(() => {
      const requestId = ++statsRequestRef.current;
      const isCurrent = () => requestId === statsRequestRef.current;
      computeSeasonStats(Number(selectedSeasonId), activeFilters)
        .then((s) => { if (isCurrent()) { setStats(s); setContacts(s?.contacts ?? []); } })
        .catch(() => { if (isCurrent()) setStats(null); })
        .finally(() => { if (isCurrent()) setLoading(false); });
    }, 150);
    return () => clearTimeout(statsDebounceRef.current);
  }, [selectedSeasonId, selectedMatchIds, conference, location, matchTypes, result, seasonMatches]); // eslint-disable-line react-hooks/exhaustive-deps

  const playerRows = useMemo(() =>
    stats && !stats.empty
      ? Object.entries(stats.players).map(([pid, s]) => ({
          id: pid,
          name: playerNames[pid] ?? `#${pid}`,
          ...s,
          srv_pt:   stats.servingPoints?.[pid] ?? 0,
          att_pt:   (() => { const sp = stats.servingPoints?.[pid] ?? 0; return sp > 0 ? s.sa / sp : null; })(),
          f_se_pct: s.f_sa > 0 ? s.f_se / s.f_sa : null,
          t_se_pct: s.t_sa > 0 ? s.t_se / s.t_sa : null,
        }))
      : [],
    [stats, playerNames]
  );

  const handlePlayerClick = useCallback((row) => {
    if (!selectedTeamId || !selectedSeasonId || row.id === '__totals__') return;
    navigate(`/teams/${selectedTeamId}/players/${row.id}?season=${selectedSeasonId}`);
  }, [navigate, selectedTeamId, selectedSeasonId]);

  const xkTeam = useMemo(() => aggregateXKTeamStats(playerRows), [playerRows]);

  const teamViewDivisor = useMemo(() => {
    if (!stats || teamView === 'totals') return 1;
    return teamView === 'per_set' ? (stats.setsTracked || 1) : (stats.matchesTracked || 1);
  }, [stats, teamView]);

  const playerTotalsRow = useMemo(() => {
    if (!stats?.team) return null;
    const t = stats.team;
    return {
      id:        '__totals__',
      name:      'Totals',
      ...t,
      srv_pt:    Object.values(stats.servingPoints ?? {}).reduce((a, b) => a + b, 0),
      att_pt:    (() => { const totalSrvPt = Object.values(stats.servingPoints ?? {}).reduce((a, b) => a + b, 0); return totalSrvPt > 0 ? (t.sa / totalSrvPt) : null; })(),
      f_se_pct:  t.f_sa > 0 ? t.f_se / t.f_sa : null,
      t_se_pct:  t.t_sa > 0 ? t.t_se / t.t_sa : null,
      sp:        stats.setsPlayed ?? null,
      mp:        stats.matchCount  ?? null,
      pos_label: null,
      ver:       null,
    };
  }, [stats]);

  const hittingBarData = useMemo(() =>
    playerRows.filter(r => r.ta > 0).map(r => ({ name: r.name, hit_pct: r.hit_pct })),
    [playerRows]
  );

  const rotationRows = useMemo(() => {
    if (!stats || stats.empty) return [];
    const rows = Object.entries(stats.rotation.rotations).map(([n, r]) => ({
      id: n,
      name: `R${n}`,
      ...r,
    }));
    return withMinMax(rows, ROTATION_STAT_KEYS);
  }, [stats]);
  const startRotations = useMemo(() => computeStartRotations(rotationRows), [rotationRows]);

  const rotationContactStats = useMemo(
    () => computeRotationContactStats(contacts),
    [contacts]
  );

  // IS/OOS rows for per-rotation MiniTable
  const isOosRows = useMemo(() => {
    if (!stats?.isOos) return [];
    const { byRotation, total } = stats.isOos;
    const toRow = (rot, label, d) => ({
      rot,
      name:        label,
      is_ta:       d.is.ta,
      is_k_pct:    d.is.k_pct,
      is_hit_pct:  d.is.hit_pct,
      is_win_pct:  d.is.win_pct,
      oos_ta:      d.oos.ta,
      oos_k_pct:   d.oos.k_pct,
      oos_hit_pct: d.oos.hit_pct,
      oos_win_pct: d.oos.win_pct,
    });
    const rows = [
      ...Object.entries(byRotation).map(([r, d]) => toRow(r, `R${r}`, d)),
      { ...toRow('total', 'Total', total), isTotal: true },
    ];
    withMinMax(rows.filter(r => !r.isTotal), ISOOS_STAT_KEYS);
    return rows;
  }, [stats]);

  // Transition / free-ball rows for per-rotation MiniTable
  const transRows = useMemo(() => {
    if (!stats?.transitionAttack) return [];
    const { free, transition } = stats.transitionAttack;
    const emptyRot = { ta: 0, k_pct: null, hit_pct: null, win_pct: null };
    const toRow = (rot, label, f, t) => ({
      rot,
      name:          label,
      free_ta:       f.ta,
      free_k_pct:    f.k_pct,
      free_hit_pct:  f.hit_pct,
      free_win_pct:  f.win_pct,
      trans_ta:      t.ta,
      trans_k_pct:   t.k_pct,
      trans_hit_pct: t.hit_pct,
      trans_win_pct: t.win_pct,
    });
    const rows = [];
    for (let r = 1; r <= 6; r++) {
      rows.push(toRow(String(r), `R${r}`, free.byRotation[r] ?? emptyRot, transition.byRotation[r] ?? emptyRot));
    }
    rows.push({ ...toRow('total', 'Total', free.total, transition.total), isTotal: true });
    withMinMax(rows.filter(r => !r.isTotal), TRANS_STAT_KEYS);
    return rows;
  }, [stats]);

  // Scoring run rows for per-rotation MiniTable
  const runRows = useMemo(() => {
    if (!stats?.runs) return [];
    const { byRotation, total } = stats.runs;
    const toRow = (rot, label, d) => ({
      rot,
      name:       label,
      max_run:    d.max_run > 0 ? d.max_run : null,
      avg_run:    d.avg_run,
      avg_stint:  d.avg_stint,
      total_runs: d.total_runs,
      runs_3plus: d.runs_3plus,
      runs_5plus: d.runs_5plus,
      runs_7plus: d.runs_7plus,
      runs_9plus: d.runs_9plus,
    });
    const rows = [
      ...Object.entries(byRotation).map(([r, d]) => toRow(r, `R${r}`, d)),
      { ...toRow('total', 'Total', total), isTotal: true },
    ];
    withMinMax(rows.filter(r => !r.isTotal), RUN_STAT_KEYS);
    return rows;
  }, [stats]);

  const timeoutPatterns = useMemo(() => {
    const ours = (seasonTimeouts ?? []).filter(t => t.side === 'us');
    if (!ours.length) return null;
    const total    = ours.length;
    const trailing = ours.filter(t => t.our_score < t.opp_score).length;
    const tied     = ours.filter(t => t.our_score === t.opp_score).length;
    const leading  = ours.filter(t => t.our_score > t.opp_score).length;
    const avgDiff  = ours.reduce((s, t) => s + (t.our_score - t.opp_score), 0) / total;
    return { total, trailing, tied, leading, avgDiff };
  }, [seasonTimeouts]);

  const selectClass = 'bg-surface border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-primary';

  return (
    <div>
      <header className="sticky top-0 z-20 bg-bg border-b border-slate-800 px-4 pb-3 pt-safe flex flex-col items-center gap-0.5">
        <div className="relative mx-auto" style={{ width: 'min(52vw, 260px)' }}>
          <img
            src="/logo.png"
            alt="VANTAGE"
            className="h-auto w-full block"
          />
          <span className="absolute text-slate-400 select-none" style={{ top: '6%', right: '-1%', fontSize: 'min(2.2vw, 11px)' }}>™</span>
        </div>
        <span className="text-lg font-bold text-white tracking-wide">
          {orgName ? `Stats — ${orgName}` : 'Stats'}
        </span>
      </header>

      {/* Filters */}
      <div className="px-4 pt-4 pb-2 flex gap-3 flex-wrap">
        {multiGender && (
          <select className={selectClass} value={selectedGender} onChange={handleGenderChange}>
            <option value="">All Genders</option>
            {genderOptions.map(g => (
              <option key={g} value={g}>{GENDER_LABELS[g] ?? g}</option>
            ))}
          </select>
        )}
        <select className={selectClass} value={selectedTeamId} onChange={handleTeamChange}>
          <option value="">Select Team</option>
          {filteredTeams.map(t => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </select>

        <select
          className={selectClass}
          value={selectedSeasonId}
          onChange={handleSeasonChange}
          disabled={!selectedTeamId}
        >
          <option value="">Select Season</option>
          {[...(seasons ?? [])].sort((a, b) => String(b.year ?? b.name ?? '').localeCompare(String(a.year ?? a.name ?? ''))).map(s => (
            <option key={s.id} value={s.id}>{s.year ?? s.name ?? `Season ${s.id}`}</option>
          ))}
        </select>
      </div>

      {/* Match picker — individual match chips, shown once a season is selected */}
      {selectedSeasonId && (seasonMatches ?? []).length > 0 && (() => {
        const all = (seasonMatches ?? []).filter(m => m.status !== 'scheduled');
        const SHOW = 8;
        const visible = showAllMatches ? all : all.slice(0, SHOW);
        const hasMore = all.length > SHOW;
        return (
          <div className="px-4 pb-2">
            <div className="flex gap-1.5 items-center flex-wrap pb-1">
              <span className="text-[10px] text-slate-500 uppercase tracking-wide shrink-0 mr-1">Match</span>
              <button
                onClick={() => setSelectedMatchIds(null)}
                className={chipClass(!selectedMatchIds?.length) + ' shrink-0'}
              >
                All
              </button>
              {visible.map(m => (
                <button
                  key={m.id}
                  onClick={() => toggleMatch(m.id)}
                  className={chipClass(selectedMatchIds?.includes(m.id)) + ' shrink-0'}
                >
                  <OppLogo name={m.opponent_name} className="h-4 w-auto max-w-[1.5rem] align-[-3px] mr-1" />{m.opponent_name || 'Opp'}{m.date ? ` · ${fmtShortDate(m.date)}` : ''}
                </button>
              ))}
              {hasMore && (
                <button
                  onClick={() => setShowAllMatches((v) => !v)}
                  className="text-[11px] text-primary font-semibold shrink-0 px-1"
                >
                  {showAllMatches ? 'Show less' : `+${all.length - SHOW} more`}
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {/* Conf / site / type chip filters — hidden when specific matches or L5 selected */}
      {selectedSeasonId && (
        <div className="px-4 pb-3 space-y-2">
          {showChipFilters && (
            <>
              <div className="flex gap-1.5 flex-wrap items-center">
                <span className="text-[10px] text-slate-500 uppercase tracking-wide mr-1">Conf</span>
                {[['', 'All'], ['conference', 'Conference'], ['non-con', 'Non-Con']].map(([val, label]) => (
                  <button key={val} onClick={() => setConference(val)} className={chipClass(conference === val)}>{label}</button>
                ))}
              </div>
              <div className="flex gap-1.5 flex-wrap items-center">
                <span className="text-[10px] text-slate-500 uppercase tracking-wide mr-1">Location</span>
                {[['', 'All'], ['home', 'Home'], ['away', 'Away'], ['neutral', 'Neutral']].map(([val, label]) => (
                  <button key={val} onClick={() => setLocation(val)} className={chipClass(location === val)}>{label}</button>
                ))}
              </div>
              <div className="flex gap-1.5 flex-wrap items-center">
                <span className="text-[10px] text-slate-500 uppercase tracking-wide mr-1">Type</span>
                <button onClick={() => setMatchTypes([])} className={chipClass(matchTypes.length === 0)}>All</button>
                {[['reg-season', 'Reg Season'], ['tourney', 'Tourney'], ['ihsa-playoffs', playoffLabel], ['exhibition', 'Exhibition']].map(([val, label]) => (
                  <button
                    key={val}
                    onClick={() => {
                      if (val === 'reg-season') {
                        setMatchTypes(prev =>
                          prev.includes('reg-season')
                            ? prev.filter(v => v !== 'reg-season')
                            : [...new Set([...prev, 'reg-season', 'tourney'])]
                        );
                      } else {
                        setMatchTypes(prev =>
                          prev.includes(val) ? prev.filter(v => v !== val) : [...prev, val]
                        );
                      }
                    }}
                    className={chipClass(matchTypes.includes(val))}
                  >{label}</button>
                ))}
              </div>
            </>
          )}
          {!selectedMatchIds?.length && (
            <div className="flex gap-1.5 flex-wrap items-center">
              <span className="text-[10px] text-slate-500 uppercase tracking-wide mr-1">Result</span>
              {[['', 'All'], ['win', 'Win'], ['loss', 'Loss'], ['l5', 'L5'], ['l10', 'L10'], ['h1', '1st Half'], ['h2', '2nd Half']].map(([val, label]) => (
                <button key={val} onClick={() => setResult(val)} className={chipClass(result === val)}>{label}</button>
              ))}
            </div>
          )}
          {hasFilters && (
            <div className="flex justify-end">
              <button
                onClick={() => { setConference(''); setLocation(''); setMatchTypes([]); setResult(''); setSelectedMatchIds(null); }}
                className="text-[11px] text-slate-500 hover:text-primary transition-colors"
              >
                × Reset all filters
              </button>
            </div>
          )}
        </div>
      )}

      {/* No selection state */}
      {!selectedSeasonId && !loading && (
        <EmptyState icon="📊" title="Select a team and season" description="Choose filters above to view analytics" />
      )}

      {/* Loading */}
      {loading && (
        <div className="flex justify-center py-16"><Spinner size="lg" /></div>
      )}

      {/* No matches in season */}
      {!loading && selectedSeasonId && stats === null && (
        <EmptyState
          icon="📋"
          title="No matches yet this season"
          description="Once you finish a match, this page fills in with rotation, serving, passing and attacking breakdowns."
          action={<Button onClick={() => navigate(selectedSeasonId ? `/matches/new?season=${selectedSeasonId}` : '/matches/new')}>Start a Match</Button>}
        />
      )}

      {/* Filters excluded all matches */}
      {!loading && stats?.empty && (
        <EmptyState
          icon="🔍"
          title={hasFilters ? 'No matches for this filter' : 'No finished matches yet'}
          description={stats.unfinished.length > 0 ? 'Season stats show up here once a match is finished. Open the unfinished match to see its stats.' : !hasFilters && !stats.exhibitionsSkipped ? 'Season stats show up here after your first finished match.' : stats.exhibitionsSkipped > 0 ? 'Only exhibition matches here, and they don\'t count toward season stats. Pick Exhibition under Type to see them.' : `${stats.totalMatchCount} match${stats.totalMatchCount !== 1 ? 'es' : ''} in this season — none match the current filters`}
          action={
            <button
              onClick={() => { setConference(''); setLocation(''); setMatchTypes([]); setResult(''); setSelectedMatchIds(null); }}
              className="mt-1 text-primary text-sm underline underline-offset-2"
            >
              Clear filters
            </button>
          }
        />
      )}

      {/* Stats loaded */}
      {!loading && stats && !stats.empty && (
        <>
          {/* Summary strip */}
          <div className="mx-4 mb-1 bg-surface rounded-xl p-3 grid grid-cols-3 gap-2 text-center text-sm">
            <div>
              <div className="text-xs text-slate-400">Matches</div>
              <div className="font-bold text-primary">
                {hasFilters && stats.totalMatchCount > stats.matchCount
                  ? <>{stats.matchCount}<span className="text-slate-500 font-normal text-[10px]">/{stats.totalMatchCount}</span></>
                  : stats.matchCount}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Record</div>
              <div className="font-bold">
                <span className="text-emerald-400">{stats.wins ?? 0}</span>
                <span className="text-slate-500 font-normal">–</span>
                <span className="text-red-400">{stats.losses ?? 0}</span>
                {stats.ties > 0 && <span className="text-slate-300"><span className="text-slate-500 font-normal">–</span>{stats.ties}</span>}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Sets</div>
              <div className="font-bold">{stats.setsPlayed}</div>
            </div>
            {stats.unfinished.length > 0 && (
              <p className="col-span-3 text-xs text-slate-400">
                Not counted because {stats.unfinished.length === 1 ? 'it was' : 'they were'} never finished: {stats.unfinished.slice(0, 3).map((m) => `${m.opponent_name || 'Opponent'}${m.date ? ` ${fmtShortDate(m.date)}` : ''}`).join(', ')}
                {stats.unfinished.length > 3 && ` and ${stats.unfinished.length - 3} more`}. Finish or delete {stats.unfinished.length === 1 ? 'it' : 'them'} on the Season page.
              </p>
            )}
            {stats.exhibitionsSkipped > 0 && (
              <p className="col-span-3 text-xs text-slate-400">
                {stats.exhibitionsSkipped === 1 ? '1 exhibition match is' : `${stats.exhibitionsSkipped} exhibition matches are`} not counted. Pick Exhibition under Type to see {stats.exhibitionsSkipped === 1 ? 'it' : 'them'}.
              </p>
            )}
          </div>

          <TabBar tabs={TABS} active={tab} onChange={handleTabChange} />

          <div key={tab} className="p-4 md:p-6 space-y-6 animate-slide-up-fade">

            {/* ── Team Stats ──────────────────────────────────────────── */}
            {tab === 'team' && (
              <>
                {/* View toggle */}
                <div className="flex gap-2">
                  {[
                    { value: 'totals',    label: 'Totals'      },
                    { value: 'per_set',   label: 'Avg / Set'   },
                    { value: 'per_match', label: 'Avg / Match' },
                  ].map(({ value, label }) => (
                    <button key={value} onClick={() => setTeamView(value)} className={chipClass(teamView === value)}>
                      {label}
                    </button>
                  ))}
                </div>

                {/* Stat grid */}
                <div className="space-y-2">
                  {TEAM_STAT_SECTIONS.map(({ label: sectionLabel, items }, sIdx) => (
                    <div key={sectionLabel} className="animate-slide-up-fade" style={{ animationDelay: `${sIdx * 50}ms` }}>
                      <SectionHeader>{sectionLabel}</SectionHeader>
                      <div className="grid grid-cols-3 gap-1.5">
                        {items.map((item) => (
                          <div key={item.label} className="bg-surface rounded-lg px-1 py-1 text-center">
                            <div className="text-[11.5px] text-slate-400 leading-none">{item.label}</div>
                            <div className="text-[18.5px] font-bold text-primary mt-0.5 leading-none">
                              {getTeamStatDisplay(item, stats, teamView)}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Attack by Pass Rating */}
                {(xkTeam.xk1 != null || xkTeam.xk2 != null || xkTeam.xk3 != null) && (() => {
                  const d = teamViewDivisor;
                  const sc = (v) => d === 1 ? fmtCount(v ?? 0) : v != null ? (v / d).toFixed(1) : '—';
                  const hitColor = (hp) => hp == null ? 'text-slate-400' : hp > 0.250 ? 'text-emerald-400' : hp > 0.150 ? 'text-amber-400' : 'text-red-400';
                  const badges = [
                    { label: 'Pass 1', badge: 'P1', badgeCls: 'bg-red-900/60 text-red-400',   hit: xkTeam.xhit1, kpct: xkTeam.xk1, ta: xkTeam.xk1_ta },
                    { label: 'Pass 2', badge: 'P2', badgeCls: 'bg-amber-900/60 text-amber-400', hit: xkTeam.xhit2, kpct: xkTeam.xk2, ta: xkTeam.xk2_ta },
                    { label: 'Pass 3', badge: 'P3', badgeCls: 'bg-emerald-900/60 text-emerald-400', hit: xkTeam.xhit3, kpct: xkTeam.xk3, ta: xkTeam.xk3_ta },
                  ];
                  return (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Attack by Pass Rating</p>
                      <div className="grid grid-cols-3 gap-2">
                        {badges.map(({ badge, badgeCls, hit, kpct, ta }) => (
                          <div key={badge} className="bg-surface rounded-xl p-3 text-center space-y-2">
                            <span className={`inline-block text-[10px] font-black px-1.5 py-0.5 rounded tracking-wide ${badgeCls}`}>{badge}</span>
                            <div>
                              <div className={`text-2xl font-black tabular-nums ${hitColor(hit)}`}>{fmtHitting(hit)}</div>
                              <div className="text-[10px] text-slate-500 uppercase tracking-wide">HIT%</div>
                            </div>
                            <div className="grid grid-cols-2 gap-1 pt-2 border-t border-slate-700/50">
                              {[['K%', fmtPct(kpct)], ['ATK', sc(ta)]].map(([lbl, val]) => (
                                <div key={lbl}>
                                  <div className="text-[10px] text-slate-500">{lbl}</div>
                                  <div className="text-sm font-bold text-white">{val}</div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* Point Quality — mirrors the Scoring tab in Match Summary */}
                {stats.pointQuality && (
                  <PointQualityPanel
                    pq={stats.pointQuality}
                    ourScored={stats.points?.us}
                    oppScored={stats.points?.them}
                    divisor={teamViewDivisor}
                    scoreDivisor={teamView === 'per_set' ? (stats.setsPlayed || 1) : teamView === 'per_match' ? (stats.matchCount || 1) : 1}
                    gaps={stats.pointGaps}
                    setLabel={(s) => {
                      const m = (seasonMatches ?? []).find((x) => x.id === s.match_id);
                      return `${m?.opponent_name || 'Opp'}${m?.date ? ` ${fmtShortDate(m.date)}` : ''} Set ${s.set_number}`;
                    }}
                  />
                )}

                {/* In System / Out of System */}
                {stats.isOos && (stats.isOos.total.is.ta > 0 || stats.isOos.total.oos.ta > 0) && (() => {
                  const d = teamViewDivisor;
                  const sc = (v) => d === 1 ? fmtCount(v) : v != null ? (v / d).toFixed(1) : '—';
                  const hitColor = (hp) => hp == null ? 'text-slate-400' : hp > 0.250 ? 'text-emerald-400' : hp > 0.150 ? 'text-amber-400' : 'text-red-400';
                  const StatBox = ({ title, sub, edge, ta, k_pct, win_pct, hit_pct }) => (
                    <div className={`bg-surface rounded-xl p-3 text-center space-y-2 ${edge}`}>
                      <div>
                        <SectionHeader>{title}</SectionHeader>
                        <div className="text-xs text-slate-500">{sub}</div>
                      </div>
                      <div>
                        <div className={`text-3xl font-black tabular-nums ${hitColor(hit_pct)}`}>{fmtHitting(hit_pct)}</div>
                        <div className="text-[10px] text-slate-500 uppercase tracking-wide">HIT%</div>
                      </div>
                      <div className="grid grid-cols-3 gap-1 pt-2 border-t border-slate-700/50">
                        {[['ATK', sc(ta)], ['K%', fmtPct(k_pct)], ['WIN%', fmtPct(win_pct)]].map(([lbl, val]) => (
                          <div key={lbl}>
                            <div className="text-[10px] text-slate-500">{lbl}</div>
                            <div className="text-sm font-bold text-white">{val}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                  const unrated = stats.isOos.total.unrated;
                  const isTa = stats.isOos.total.is.ta;
                  const oosTa = stats.isOos.total.oos.ta;
                  return (
                    <div className="space-y-2">
                      <RatioBar left={isTa} right={oosTa} leftName="In System" rightName="Out of System" />
                      <div className="grid grid-cols-2 gap-3">
                        <StatBox title="In System"     sub={inSystemLabels().is}  edge={RATIO_EDGE.left} ta={isTa}  k_pct={stats.isOos.total.is.k_pct}  win_pct={stats.isOos.total.is.win_pct}  hit_pct={stats.isOos.total.is.hit_pct} />
                        <StatBox title="Out of System" sub={inSystemLabels().oos} edge={RATIO_EDGE.right} ta={oosTa} k_pct={stats.isOos.total.oos.k_pct} win_pct={stats.isOos.total.oos.win_pct} hit_pct={stats.isOos.total.oos.hit_pct} />
                      </div>
                      {unrated > 0 && <p className="text-xs text-slate-400 text-center">{unratedNote(unrated)}</p>}
                    </div>
                  );
                })()}

                {/* Free Ball / Transition */}
                {stats.transitionAttack && (stats.transitionAttack.free.total.ta > 0 || stats.transitionAttack.transition.total.ta > 0) && (() => {
                  const d = teamViewDivisor;
                  const sc = (v) => d === 1 ? fmtCount(v) : v != null ? (v / d).toFixed(1) : '—';
                  const hitColor = (hp) => hp == null ? 'text-slate-400' : hp > 0.250 ? 'text-emerald-400' : hp > 0.150 ? 'text-amber-400' : 'text-red-400';
                  const StatBox = ({ title, edge, ta, k_pct, win_pct, hit_pct }) => (
                    <div className={`bg-surface rounded-xl p-3 text-center space-y-2 ${edge}`}>
                      <SectionHeader>{title}</SectionHeader>
                      <div>
                        <div className={`text-3xl font-black tabular-nums ${hitColor(hit_pct)}`}>{fmtHitting(hit_pct)}</div>
                        <div className="text-[10px] text-slate-500 uppercase tracking-wide">HIT%</div>
                        {smallAttackSample(ta) && <div className="text-[11px] font-semibold text-amber-500 mt-0.5">Small sample: {fmtCount(ta)} attack{ta === 1 ? '' : 's'}</div>}
                      </div>
                      <div className="grid grid-cols-3 gap-1 pt-2 border-t border-slate-700/50">
                        {[['ATK', sc(ta)], ['K%', fmtPct(k_pct)], ['WIN%', fmtPct(win_pct)]].map(([lbl, val]) => (
                          <div key={lbl}>
                            <div className="text-[10px] text-slate-500">{lbl}</div>
                            <div className="text-sm font-bold text-white">{val}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                  const fbTa = stats.transitionAttack.free.total.ta;
                  const trTa = stats.transitionAttack.transition.total.ta;
                  return (
                    <div className="space-y-2">
                      <RatioBar left={fbTa} right={trTa} leftName="Free Ball" rightName="Transition" />
                      <div className="grid grid-cols-2 gap-3">
                        <StatBox title="Free Ball"  edge={RATIO_EDGE.left} ta={fbTa} k_pct={stats.transitionAttack.free.total.k_pct}       win_pct={stats.transitionAttack.free.total.win_pct}       hit_pct={stats.transitionAttack.free.total.hit_pct} />
                        <StatBox title="Transition" edge={RATIO_EDGE.right} ta={trTa} k_pct={stats.transitionAttack.transition.total.k_pct} win_pct={stats.transitionAttack.transition.total.win_pct} hit_pct={stats.transitionAttack.transition.total.hit_pct} />
                      </div>
                    </div>
                  );
                })()}

                {/* Hitting bar */}
                {hittingBarData.length > 0 && (
                  <div>
                    <SectionHeader>Player Hitting%</SectionHeader>
                    <HittingBarChart data={hittingBarData} />
                  </div>
                )}

                {/* Offensive Production */}
                {playerRows.length > 0 && stats.ourScored > 0 && (() => {
                  const teamPts = stats.ourScored ?? 0;
                  const oppPts  = stats.oppScored  ?? 0;
                  const toggleSort = (key) => setProdSort(s =>
                    s.key === key ? { key, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'name' ? 'asc' : 'desc' }
                  );
                  const sortArrow = (key) => prodSort.key === key ? (prodSort.dir === 'desc' ? ' ↓' : ' ↑') : '';
                  const rows = playerRows
                    .filter(r => (r.sp ?? 0) > 0)
                    .map(r => {
                      const pPts   = (r.k ?? 0) + (r.ace ?? 0) + (r.blk ?? 0); // half blocks = 0.5 on every date, so players add up to the team
                      const pFault = playerFaults(r);
                      const ptPct    = teamPts > 0 ? (pPts   / teamPts) * 100 : null;
                      const faultPct = oppPts  > 0 ? (pFault / oppPts)  * 100 : null;
                      return {
                        id: r.id, name: r.name,
                        pPts, pFault,
                        ptPct, faultPct,
                        netPct: ptPct != null ? ptPct - (faultPct ?? 0) : null,
                      };
                    })
                    .sort((a, b) => {
                      const { key, dir } = prodSort;
                      const mul = dir === 'desc' ? -1 : 1;
                      if (key === 'name') return mul * a.name.localeCompare(b.name);
                      return mul * ((a[key] ?? -1) - (b[key] ?? -1));
                    });
                  const hdrCls = (key) =>
                    `cursor-pointer select-none transition-colors ${prodSort.key === key ? 'text-white' : 'text-slate-500 hover:text-slate-300'}`;
                  return (
                    <div className="bg-surface rounded-xl p-3 space-y-2">
                      <SectionHeader>Offensive Production</SectionHeader>
                      <div className="flex items-center gap-2 px-1 text-[10px] font-semibold uppercase tracking-wide mb-0.5">
                        <button className={`flex-1 text-left ${hdrCls('name')}`} onClick={() => toggleSort('name')}>
                          Player{sortArrow('name')}
                        </button>
                        <div className="grid grid-cols-3 gap-4 shrink-0 w-[300px]">
                          <button className={`text-right ${hdrCls('ptPct')}`} onClick={() => toggleSort('ptPct')}>
                            % Team Pts{sortArrow('ptPct')}
                          </button>
                          <button className={`text-right ${hdrCls('faultPct')}`} onClick={() => toggleSort('faultPct')}>
                            % Opp Pts{sortArrow('faultPct')}
                          </button>
                          <button className={`text-right ${hdrCls('netPct')}`} onClick={() => toggleSort('netPct')}>
                            Net %{sortArrow('netPct')}
                          </button>
                        </div>
                      </div>
                      {rows.map(r => (
                        <div key={r.id} className="flex items-center gap-2 px-1">
                          <span className="flex-1 text-xs text-slate-300 truncate">{r.name}</span>
                          <div className="grid grid-cols-3 gap-4 shrink-0 w-[300px]">
                            <div className="text-right">
                              <span className="text-xs font-bold text-emerald-400">
                                {r.ptPct != null ? r.ptPct.toFixed(1) + '%' : '—'}
                              </span>
                              <span className="text-[10px] text-slate-500 ml-1 tabular-nums">
                                {r.pPts}/{teamPts}
                              </span>
                            </div>
                            <div className="text-right">
                              <span className="text-xs font-bold text-red-400">
                                {r.faultPct != null ? r.faultPct.toFixed(1) + '%' : '—'}
                              </span>
                              <span className="text-[10px] text-slate-500 ml-1 tabular-nums">
                                {r.pFault}/{oppPts}
                              </span>
                            </div>
                            <div className="text-right">
                              <span className={`text-xs font-bold ${r.netPct >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                {r.netPct != null ? (r.netPct > 0 ? '+' : '') + r.netPct.toFixed(1) + '%' : '—'}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                      <p className="text-[10px] text-slate-600 text-center pt-1">
                        Team Pts: K+ACE+BLK &nbsp;·&nbsp; Opp Pts: SE+AE+NET+L+DBL+BHE+DROP+P0+FREE 0 &nbsp;·&nbsp; Net %: Team − Opp
                      </p>
                    </div>
                  );
                })()}

                {/* Win Probability */}
                {stats.rallies?.length > 0 && (() => {
                  const { p, q } = computePQ(stats.rallies);
                  const pct = (v) => Math.round(v * 100);
                  const expectedWin = computeSetWinProb(p, q, 0, 0, 'them', false);
                  const txtColor = (v, hi, mid) => v >= hi ? 'text-emerald-400' : v >= mid ? 'text-amber-400' : 'text-red-400';
                  const barColor = (v, hi, mid) => v >= hi ? 'bg-emerald-500' : v >= mid ? 'bg-amber-500' : 'bg-red-500';
                  const InputCard = ({ label, sub, value, neutralPct }) => {
                    const v = pct(value);
                    const hi = neutralPct + 5; const mid = neutralPct - 5;
                    return (
                      <div className="bg-slate-800/60 rounded-xl p-3 text-center space-y-1.5">
                        <div className="text-[10px] font-semibold text-primary uppercase tracking-wide">{label}</div>
                        <div className={`text-2xl font-black tabular-nums ${txtColor(value, hi/100, mid/100)}`}>{v}%</div>
                        <div className="text-[9px] text-slate-500">{sub}</div>
                        <div className="relative h-1.5 bg-slate-700 rounded-full overflow-hidden">
                          <div className={`h-full rounded-full transition-all ${barColor(value, hi/100, mid/100)}`} style={{ width: `${v}%` }} />
                          <div className="absolute top-0 bottom-0 w-px bg-slate-400/50" style={{ left: `${neutralPct}%` }} />
                        </div>
                        <div className="text-[9px] text-slate-600">{neutralPct}% typical</div>
                      </div>
                    );
                  };
                  const wv = pct(expectedWin);
                  const wTxt = txtColor(expectedWin, 0.55, 0.45);
                  const wBar = barColor(expectedWin, 0.55, 0.45);
                  return (
                    <div className="bg-surface rounded-xl p-3 space-y-3">
                      <SectionHeader>Win Probability Model</SectionHeader>

                      {/* Inputs row */}
                      <div className="grid grid-cols-2 gap-2">
                        <InputCard label="Sideout%" sub="when receiving" value={p} neutralPct={SIDEOUT_NEUTRAL} />
                        <InputCard label="Break%"   sub="when serving"   value={q} neutralPct={BREAK_NEUTRAL} />
                      </div>

                      {/* Conclusion — full width */}
                      <div className="bg-slate-800/60 rounded-xl p-4 text-center space-y-2">
                        <div className="text-[10px] font-semibold text-primary uppercase tracking-wide">Projected Set Win</div>
                        <div className={`text-4xl font-black tabular-nums ${wTxt}`}>{wv}%</div>
                        <div className="relative h-2 bg-slate-700 rounded-full overflow-hidden">
                          <div className={`h-full rounded-full transition-all ${wBar}`} style={{ width: `${wv}%` }} />
                          <div className="absolute top-0 bottom-0 w-px bg-slate-400/60" style={{ left: '50%' }} />
                        </div>
                        <div className="flex justify-between text-[9px] text-slate-600 px-0.5">
                          <span>0%</span><span className="text-slate-500">50% neutral</span><span>100%</span>
                        </div>
                        <div className="text-[10px] text-slate-500">Based on {stats.rallies.length} recorded rallies</div>
                      </div>
                    </div>
                  );
                })()}

                {/* Timeout Effectiveness */}
                {(() => {
                  const EMPTY = { count: 0, win3: 0, total3: 0, win_pct: null };
                  const te = stats.timeoutEffect ?? { us: EMPTY, them: EMPTY };
                  const noData = te.us.count === 0 && te.them.count === 0;
                  const basePct = te.base_pct != null ? Math.round(te.base_pct * 100) : null;
                  return (
                    <div className="bg-surface rounded-xl p-3 space-y-3">
                      <div>
                        <SectionHeader>Timeout Effectiveness</SectionHeader>
                        <p className="text-[11px] text-slate-500 -mt-1">Our win % in the 3 rallies after each timeout{basePct != null && <>, next to our normal {basePct}% of all rallies</>}</p>
                      </div>
                      {noData ? (
                        <p className="text-xs text-slate-500 text-center py-2">No timeout data in selected matches</p>
                      ) : (
                        <div className="grid grid-cols-2 gap-3">
                          {[
                            { label: 'After Our TOs',   sub: 'we called',   d: te.us   },
                            { label: 'After Their TOs',  sub: 'they called',  d: te.them },
                          ].map(({ label, d }) => {
                            const pct      = d.win_pct != null ? Math.round(d.win_pct * 100) : null;
                            const barPct   = pct ?? 0;
                            const limited  = d.count > 0 && d.count < 3;
                            const vs       = timeoutVsNormal(pct, basePct);
                            const txtColor = { good: 'text-emerald-400', same: 'text-amber-400', bad: 'text-red-400' }[vs?.tone] ?? 'text-slate-400';
                            const barColor = { good: 'bg-emerald-500', same: 'bg-amber-500', bad: 'bg-red-500' }[vs?.tone] ?? 'bg-slate-600';
                            return (
                              <div key={label} className="bg-slate-800/60 rounded-xl p-3 text-center space-y-2">
                                {/* Header: label then TO count below */}
                                <div className="flex flex-col items-center gap-1">
                                  <span className="text-[11px] font-semibold text-primary">{label}</span>
                                  {d.count > 0 && (
                                    <span className="text-[10.5px] font-black px-1.5 py-0.5 rounded bg-slate-700 text-white tracking-wide">
                                      {d.count} TO{d.count !== 1 ? 's' : ''}
                                    </span>
                                  )}
                                </div>

                                {/* Hero percentage */}
                                <div className={`text-3xl font-black tabular-nums ${txtColor}`}>
                                  {pct != null ? `${pct}%` : '—'}
                                </div>
                                {vs && <div className={`text-xs font-bold -mt-1 ${txtColor}`}>{vs.text}</div>}

                                {/* Fill bar with a marker at our normal rally win % */}
                                <div className="relative h-2 bg-slate-700 rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                                    style={{ width: `${barPct}%` }}
                                  />
                                  {basePct != null && <div className="absolute top-0 bottom-0 w-px bg-white" style={{ left: `${basePct}%` }} />}
                                </div>
                                <div className="text-[9px] text-slate-600 -mt-1 flex justify-between px-0.5">
                                  <span>0%</span>{basePct != null && <span className="text-slate-500">line = normal {basePct}%</span>}<span>100%</span>
                                </div>

                                {/* Rally breakdown */}
                                {d.total3 > 0 && (
                                  <div className="text-[10px] text-slate-500">
                                    {d.win3} of {d.total3} rallies won
                                  </div>
                                )}

                                {/* Limited data warning */}
                                {limited && (
                                  <div className="text-[9px] font-semibold text-amber-500/80 tracking-wide">
                                    limited data
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Timeout Patterns — score situation when timeouts were called */}
                {timeoutPatterns && (
                  <div className="bg-surface rounded-xl p-3 space-y-3">
                    <div>
                      <SectionHeader>Timeout Patterns</SectionHeader>
                      <p className="text-[11px] text-slate-500 -mt-1">Score situation when you called a timeout (full season)</p>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      {[
                        { label: 'Trailing', count: timeoutPatterns.trailing, color: 'text-red-400' },
                        { label: 'Tied',     count: timeoutPatterns.tied,     color: 'text-amber-400' },
                        { label: 'Leading',  count: timeoutPatterns.leading,  color: 'text-emerald-400' },
                      ].map(({ label, count, color }) => (
                        <div key={label} className="bg-slate-800/60 rounded-xl p-2 space-y-1">
                          <div className={`text-2xl font-black tabular-nums ${color}`}>
                            {Math.round(count / timeoutPatterns.total * 100)}%
                          </div>
                          <div className="text-[10px] font-semibold text-slate-400">{label}</div>
                          <div className="text-[9px] text-slate-600">{count} TO{count !== 1 ? 's' : ''}</div>
                        </div>
                      ))}
                    </div>
                    <p className="text-center text-[11px] text-slate-500">
                      Avg score at timeout: {timeoutPatterns.avgDiff > 0 ? '+' : ''}{timeoutPatterns.avgDiff.toFixed(1)} &nbsp;·&nbsp; {timeoutPatterns.total} total TOs
                    </p>
                  </div>
                )}

                {/* Team vs Opponents comparison */}
                {stats.opp && (
                  <div>
                    <SectionHeader>Team vs Opponents</SectionHeader>
                    <TeamComparison
                      team={stats.team}
                      opp={stats.opp}
                      teamName={teams?.find(t => t.id === Number(selectedTeamId))?.name ?? 'Us'}
                      oppName="Opponents"
                      divisor={teamViewDivisor}
                    />
                  </div>
                )}
              </>
            )}

            {/* ── Player Stats ─────────────────────────────────────────── */}
            {tab === 'players' && (
              <>
                {/* Stat category sub-toggle */}
                <div className="flex gap-1.5 flex-wrap">
                  {[
                    { value: 'serving',   label: 'Serving'   },
                    { value: 'passing',   label: 'Passing'   },
                    { value: 'attacking', label: 'Attacking' },
                    { value: 'setting',   label: 'Setting'   },
                    { value: 'blocking',  label: 'Blocking'  },
                    { value: 'defense',   label: 'Defense'   },
                    { value: 'ver',       label: 'VER'       },
                  ].map(({ value, label }) => (
                    <button
                      key={value}
                      onClick={() => setPlayerStatView(value)}
                      className={chipClass(playerStatView === value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Serve type sub-toggle (only when serving is active) */}
                {playerStatView === 'serving' && (
                  <div className="flex gap-1.5 flex-wrap mt-1">
                    {[
                      { value: 'all',   label: 'All'       },
                      { value: 'float', label: 'Float'     },
                      { value: 'top',   label: 'Top Spin'  },
                    ].map(({ value, label }) => (
                      <button
                        key={value}
                        onClick={() => { setPlayerServeView(value); }}
                        className={chipClass(playerServeView === value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                {/* Stat table for active view */}
                {playerStatView === 'serving' && (
                  <>
                    <StatTable
                      columns={SERVING_COLS[playerServeView]}
                      rows={playerRows}
                      totalsRow={playerTotalsRow}
                      onNameClick={handlePlayerClick}
                      showGlossary
                    />
                    <ServeReticlePlot contacts={contacts} serveType={playerServeView} playerNames={shotPlayerNames} />
                  </>
                )}
                {playerStatView === 'passing' && (
                  <>
                    <StatTable columns={TAB_COLUMNS.passing} rows={playerRows} totalsRow={playerTotalsRow} onNameClick={handlePlayerClick} showGlossary />
                    <AprByRotationChart rotationContactStats={rotationContactStats} />
                    <PassDistributionChart totals={playerTotalsRow} />
                  </>
                )}
                {playerStatView === 'attacking' && (
                  <>
                    <StatTable columns={TAB_COLUMNS.attacking} rows={playerRows} totalsRow={playerTotalsRow} onNameClick={handlePlayerClick} showGlossary />
                    {/* Attack shot chart (hit-from → landing spot) for the current filter */}
                    {contacts.length > 0 && (
                      <div className="bg-slate-900/60 border border-slate-700/60 rounded-xl p-3">
                        <p className="text-xs font-black uppercase tracking-wider text-white text-center mb-2">Shot Chart</p>
                        <ShotChartPanel contacts={contacts} playerNames={shotPlayerNames} usLabel={ourShortName((teams ?? []).find(t => String(t.id) === String(selectedTeamId)))} usLogo={orgLogo} />
                      </div>
                    )}
                    {(() => {
                      const POS_ORDER  = ['OH', 'MB', 'OPP', 'S'];
                      const POS_LABELS = { OH: 'Outside', MB: 'Middle', OPP: 'Opposite/RS', S: 'Setter' };
                      const normalizePos = (pos) => pos === 'RS' ? 'OPP' : pos;
                      const groups = {};
                      for (const row of playerRows) {
                        const pos = normalizePos(row.pos_label);
                        if (!POS_ORDER.includes(pos)) continue;
                        groups[pos] ??= { ta: 0, k: 0, ae: 0 };
                        groups[pos].ta += row.ta ?? 0;
                        groups[pos].k  += row.k  ?? 0;
                        groups[pos].ae += row.ae ?? 0;
                      }
                      const totalTA = POS_ORDER.reduce((s, p) => s + (groups[p]?.ta ?? 0), 0);
                      if (totalTA === 0) return null;
                      const maxTA = Math.max(...POS_ORDER.map(p => groups[p]?.ta ?? 0));
                      return (
                        <div className="bg-surface rounded-xl p-3">
                          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3">Set Distribution</p>
                          <div className="space-y-3">
                            {POS_ORDER.map(pos => {
                              const g = groups[pos];
                              if (!g || g.ta === 0) return null;
                              const sharePct = Math.round(g.ta / totalTA * 100);
                              const kW      = g.ta > 0 ? (g.k  / g.ta) * 100 : 0;
                              const eW      = g.ta > 0 ? (g.ae / g.ta) * 100 : 0;
                              const inPlayW = Math.max(0, 100 - kW - eW);
                              const barW    = (g.ta / maxTA) * 100;
                              const hitting = g.ta > 0 ? (g.k - g.ae) / g.ta : null;
                              return (
                                <div key={pos}>
                                  <div className="flex items-center justify-between mb-1">
                                    <span className="text-xs font-semibold text-slate-300">
                                      {POS_LABELS[pos]}
                                      <span className="ml-1.5 text-slate-500 font-normal">{sharePct}%</span>
                                    </span>
                                    <span className="text-xs text-slate-400 tabular-nums">
                                      {g.ta} TA · {g.k} K · {g.ae} AE · {hitting !== null ? fmtHitting(hitting) : '—'}
                                    </span>
                                  </div>
                                  <div className="w-full bg-slate-800 rounded-full h-4 overflow-hidden">
                                    <div className="h-full flex rounded-full overflow-hidden" style={{ width: `${barW}%` }}>
                                      <div className="bg-emerald-500 h-full" style={{ width: `${kW}%` }} />
                                      <div className="bg-slate-600 h-full"   style={{ width: `${inPlayW}%` }} />
                                      <div className="bg-red-500 h-full"     style={{ width: `${eW}%` }} />
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                            <div className="flex gap-4 pt-1">
                              {[['bg-emerald-500','Kill'],['bg-slate-600','In Play'],['bg-red-500','Error']].map(([cls,lbl]) => (
                                <span key={lbl} className="flex items-center gap-1 text-[10px] text-slate-500">
                                  <span className={`w-2 h-2 rounded-sm ${cls} inline-block`} />{lbl}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                    {(() => {
                      const xkRows = playerRows.filter(r => (r.xk1_ta ?? 0) > 0 || (r.xk2_ta ?? 0) > 0 || (r.xk3_ta ?? 0) > 0);
                      if (!xkRows.length) return null;
                      return (
                        <>
                          <XPassRatingTable
                            title="Kill% by Pass Rating (xK%)"
                            rows={xkRows}
                            cols={[
                              { key: 'xk1', label: 'xK1%',  fmt: fmtPct     },
                              { key: 'xk2', label: 'xK2%',  fmt: fmtPct     },
                              { key: 'xk3', label: 'xK3%',  fmt: fmtPct     },
                            ]}
                          />
                          <XPassRatingTable
                            title="Hit% by Pass Rating (xHIT%)"
                            rows={xkRows}
                            cols={[
                              { key: 'xhit1', label: 'xHIT1', fmt: fmtHitting },
                              { key: 'xhit2', label: 'xHIT2', fmt: fmtHitting },
                              { key: 'xhit3', label: 'xHIT3', fmt: fmtHitting },
                            ]}
                          />
                        </>
                      );
                    })()}
                    {(() => {
                      const dtk = stats?.digToKill;
                      if (!dtk || dtk.team.dg === 0) return null;
                      const dgRows = playerRows.filter(r => (r.dg ?? 0) > 0);
                      return (
                        <div className="bg-surface rounded-xl p-3 space-y-3">
                          <SectionHeader>Dig-to-Kill%</SectionHeader>
                          <div className="grid grid-cols-3 gap-3">
                            {[
                              { label: 'DIG',     val: fmtCount(dtk.team.dg) },
                              { label: 'DG K%',   val: fmtPct(dtk.team.dg_k_pct) },
                              { label: 'DG Win%', val: fmtPct(dtk.team.dg_win_pct) },
                            ].map(({ label, val }) => (
                              <div key={label}>
                                <div className="text-xs text-slate-400">{label}</div>
                                <div className="text-lg font-bold text-primary">{val}</div>
                              </div>
                            ))}
                          </div>
                          {dgRows.length > 0 && (
                            <XPassRatingTable
                              title="By Player"
                              rows={dgRows}
                              cols={[
                                { key: 'dg',        label: 'DIG',    fmt: (v) => v ?? 0 },
                                { key: 'dg_k_pct',  label: 'DG K%',  fmt: fmtPct },
                                { key: 'dg_win_pct',label: 'DG Win%',fmt: fmtPct },
                              ]}
                            />
                          )}
                        </div>
                      );
                    })()}
                  </>
                )}
                {playerStatView === 'setting' && (
                  <StatTable columns={TAB_COLUMNS.setting} rows={playerRows} totalsRow={playerTotalsRow} onNameClick={handlePlayerClick} showGlossary />
                )}
                {playerStatView === 'blocking' && (
                  <StatTable columns={TAB_COLUMNS.blocking} rows={playerRows} totalsRow={playerTotalsRow} onNameClick={handlePlayerClick} showGlossary />
                )}
                {playerStatView === 'defense' && (
                  <StatTable columns={TAB_COLUMNS.defense} rows={playerRows} totalsRow={playerTotalsRow} onNameClick={handlePlayerClick} showGlossary />
                )}
                {playerStatView === 'ver' && (
                  <>
                    <StatTable columns={TAB_COLUMNS.ver} rows={playerRows} totalsRow={playerTotalsRow} onNameClick={handlePlayerClick} showGlossary />
                    <div className="bg-surface rounded-xl p-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-2 pr-3 border-r border-slate-700/40">
                          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">VER Tiers</p>
                          <div className="space-y-1.5">
                            {VER_TIERS.map(({ label, min, cls }, i) => (
                              <div key={label} className="flex items-center gap-2">
                                <span className={`text-[9px] font-bold px-1.5 py-px rounded border w-14 text-center shrink-0 ${cls}`}>{label}</span>
                                <span className="text-[11px] text-slate-400 tabular-nums">
                                  {min === -Infinity
                                    ? '< 0'
                                    : i === 0
                                      ? `≥ ${min.toFixed(2)}`
                                      // Upper bound derived from the tier above rather than hardcoded,
                                      // so this can't go stale if the tier boundaries ever change.
                                      : `${min.toFixed(2)} – ${(VER_TIERS[i - 1].min - 0.01).toFixed(2)}`}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                        <div className="space-y-2">
                          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">wVER Tiers</p>
                          <div className="space-y-1.5">
                            {WVER_TIERS.map(({ label, min, cls }, i) => (
                              <div key={label} className="flex items-center gap-2">
                                <span className={`text-[9px] font-bold px-1.5 py-px rounded border w-14 text-center shrink-0 ${cls}`}>{label}</span>
                                <span className="text-[11px] text-slate-400 tabular-nums">
                                  {min === -Infinity
                                    ? '< 0'
                                    : i === 0
                                      ? `≥ ${min.toFixed(2)}`
                                      : `${min.toFixed(2)} – ${(WVER_TIERS[i - 1].min - 0.01).toFixed(2)}`}
                                </span>
                              </div>
                            ))}
                          </div>
                          <div className="pt-1.5 mt-1.5 border-t border-slate-700/40 space-y-1 text-[10px] text-slate-400 leading-relaxed">
                            <p>Position multiplier (wVER = VER × mult):</p>
                            <div className="flex flex-wrap gap-1.5">
                              {[
                                ['OH/OPP/RS', POSITION_MULTIPLIERS.OH],
                                ['MB',        POSITION_MULTIPLIERS.MB],
                                ['S',         POSITION_MULTIPLIERS.S],
                                ['DS',        POSITION_MULTIPLIERS.DS],
                                ['L',         POSITION_MULTIPLIERS.L],
                              ].map(([pos, mult]) => (
                                <span key={pos} className="inline-flex items-center gap-1 bg-slate-800/60 rounded px-1.5 py-0.5">
                                  <span className="text-slate-300 font-bold">{pos}</span>
                                  <span className="text-slate-500 tabular-nums">{mult.toFixed(2)}×</span>
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </>
            )}

            {/* ── Rotation Analysis ────────────────────────────────────── */}
            {tab === 'rotation' && (
              <>
                <div className="flex items-end gap-2">
                  <div className="flex-1 min-w-0">
                    <SideoutPieChart so_pct={stats.rotation.so_pct} label="Sideout" />
                  </div>
                  <div className="flex-[1.4] min-w-0">
                    <RotationRadarChart rotationStats={stats.rotation} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <SideoutPieChart so_pct={stats.rotation.bp_pct} label="Serving Point" />
                  </div>
                </div>
                <RotationSpotlight rows={rotationRows} />

                {/* Every starting rotation — same calculation as the Best Rotation cards above */}
                {startRotations && (
                  <div className="bg-surface rounded-xl p-3">
                    <SectionHeader>Win Chance & Expected Pts by Starting Rotation</SectionHeader>
                    <p className="text-[11px] text-slate-500 -mt-1 mb-3">Your chance to win the set, and your projected points, if it starts in each rotation.</p>
                    <div className="grid grid-cols-3 gap-px bg-slate-700 rounded-lg overflow-hidden text-center text-xs">
                      {['Rot', 'Serving', 'Receiving'].map((label) => (
                        <div key={label} className="bg-slate-800 py-1.5 text-[10px] font-semibold text-slate-400 uppercase tracking-wide">{label}</div>
                      ))}
                      {[0, 1, 2, 3, 4, 5].map((i) => (
                        <React.Fragment key={i}>
                          <div className="bg-slate-900 py-2 font-bold text-slate-300">R{i + 1}</div>
                          {[startRotations.serve, startRotations.receive].map((s, col) => {
                            const { rot, win, pts } = s.all[i];
                            const tone = s.best.length < 6 && s.best.some((b) => b.rot === rot) ? 'bg-emerald-900/40 text-emerald-300'
                              : s.worst === rot ? 'bg-red-900/30 text-red-400'
                              : 'bg-slate-900 text-slate-200';
                            return (
                              <div key={col} className={`py-2 tabular-nums ${tone}`}>
                                <span className="font-black">{Math.round(win * 100)}%</span>
                                <span className="ml-1.5 text-[11px] text-slate-400">{pts.toFixed(1)} pts</span>
                              </div>
                            );
                          })}
                        </React.Fragment>
                      ))}
                    </div>
                    <p className="text-[10px] text-slate-600 text-center mt-2">Green = best rotation · Red = worst rotation</p>
                  </div>
                )}

                {/* APR by Rotation */}
                <AprByRotationChart rotationContactStats={rotationContactStats} />

                <StatTable columns={ROTATION_COLS} rows={rotationRows} />

                {/* IS vs OOS by Rotation */}
                {isOosRows.length > 0 && (
                  <div className="bg-surface rounded-xl p-3">
                    <SectionHeader>In System ({inSystemLabels().is}) vs Out of System ({inSystemLabels().oos}) by Rotation</SectionHeader>
                    <MiniTable cols={ISOOS_COLS} rows={isOosRows} />
                  </div>
                )}

                {/* Transition & Free Ball by Rotation */}
                {transRows.length > 0 && (
                  <div className="bg-surface rounded-xl p-3">
                    <SectionHeader>Free Ball &amp; Transition Offense by Rotation</SectionHeader>
                    <MiniTable cols={TRANS_COLS} rows={transRows} />
                  </div>
                )}

                {/* Scoring Runs by Rotation */}
                {runRows.length > 0 && (
                  <div className="bg-surface rounded-xl p-3">
                    <SectionHeader>Scoring Runs by Rotation</SectionHeader>
                    <p className="text-xs text-slate-500 mb-2">Runs of 2+ consecutive points, grouped by the rotation where the run started.</p>
                    <MiniTable cols={RUN_COLS} rows={runRows} />
                  </div>
                )}

                {(() => {
                  const POS_ORDER  = ['OH', 'MB', 'OPP', 'S'];
                  const POS_LABELS = { OH: 'Outside', MB: 'Middle', OPP: 'Opposite/RS', S: 'Setter' };
                  const normalizePos = (pos) => pos === 'RS' ? 'OPP' : pos;
                  const groups = {};
                  for (const c of contacts) {
                    if (c.opponent_contact || c.action !== 'attack') continue;
                    const rawPos = positionMap[c.player_id] ?? positionMap[Number(c.player_id)];
                    const pos = normalizePos(rawPos);
                    if (!POS_ORDER.includes(pos)) continue;
                    groups[pos] ??= { ta: 0, k: 0, ae: 0 };
                    const n = c.count ?? 1; // corrections can be negative, box scores hold totals
                    groups[pos].ta += n;
                    if (c.result === 'kill')  groups[pos].k += n;
                    if (c.result === 'error') groups[pos].ae += n;
                  }
                  const totalTA = POS_ORDER.reduce((s, p) => s + (groups[p]?.ta ?? 0), 0);
                  if (totalTA === 0) return null;
                  const maxTA = Math.max(...POS_ORDER.map(p => groups[p]?.ta ?? 0));
                  return (
                    <div className="bg-surface rounded-xl p-3">
                      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3">Set Distribution by Position</p>
                      <div className="space-y-3">
                        {POS_ORDER.map(pos => {
                          const g = groups[pos];
                          if (!g || g.ta <= 0) return null;
                          const sharePct = Math.round(g.ta / totalTA * 100);
                          const kW      = g.ta > 0 ? (g.k  / g.ta) * 100 : 0;
                          const eW      = g.ta > 0 ? (g.ae / g.ta) * 100 : 0;
                          const inPlayW = Math.max(0, 100 - kW - eW);
                          const barW    = (g.ta / maxTA) * 100;
                          const hitting = g.ta > 0 ? (g.k - g.ae) / g.ta : null;
                          return (
                            <div key={pos}>
                              <div className="flex items-center justify-between mb-1">
                                <span className="text-xs font-semibold text-slate-300">
                                  {POS_LABELS[pos]}
                                  <span className="ml-1.5 text-slate-500 font-normal">{sharePct}%</span>
                                </span>
                                <span className="text-xs text-slate-400 tabular-nums">
                                  {g.ta} TA · {g.k} K · {g.ae} AE · {hitting !== null ? fmtHitting(hitting) : '—'}
                                </span>
                              </div>
                              <div className="w-full bg-slate-800 rounded-full h-4 overflow-hidden">
                                <div className="h-full flex rounded-full overflow-hidden" style={{ width: `${barW}%` }}>
                                  <div className="bg-emerald-500 h-full" style={{ width: `${kW}%` }} />
                                  <div className="bg-slate-600 h-full"   style={{ width: `${inPlayW}%` }} />
                                  <div className="bg-red-500 h-full"     style={{ width: `${eW}%` }} />
                                </div>
                              </div>
                            </div>
                          );
                        })}
                        <div className="flex gap-4 pt-1">
                          {[['bg-emerald-500','Kill'],['bg-slate-600','In Play'],['bg-red-500','Error']].map(([cls,lbl]) => (
                            <span key={lbl} className="flex items-center gap-1 text-[10px] text-slate-500">
                              <span className={`w-2 h-2 rounded-sm ${cls} inline-block`} />{lbl}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <SetDistByRotationPanel contacts={contacts} positionMap={positionMap} />

                {/* Optimizer CTA */}
                {selectedTeamId && (
                  <div className="bg-surface rounded-xl p-4 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white">Rotation Optimizer</p>
                      <p className="text-xs text-slate-400 mt-0.5">Build optimal lineups based on season rotation data.</p>
                    </div>
                    <button
                      onClick={() => navigate(`/teams/${selectedTeamId}/optimizer`)}
                      className="shrink-0 px-4 py-2 rounded-xl bg-primary text-white text-xs font-black tracking-wide active:brightness-90 transition-all"
                    >
                      Open →
                    </button>
                  </div>
                )}
              </>
            )}

            {/* ── Trends ───────────────────────────────────────────────── */}
            {tab === 'trends' && (
              <div className="bg-surface rounded-xl p-4">
                <SectionHeader>Player Trends by Match</SectionHeader>
                {(stats.trends?.matches.length ?? 0) < 2 ? (
                  <EmptyState
                    icon="📈"
                    title="Not enough data yet"
                    description="Record at least 2 complete matches in this season to see player trend charts."
                  />
                ) : (
                  <PlayerTrendsChart trends={stats.trends} playerNames={playerNames} />
                )}
              </div>
            )}

            {/* ── Opp Stats ────────────────────────────────────────────── */}
            {tab === 'insights' && (
              <InsightsPanel
                seasonId={selectedSeasonId}
                currentStats={stats}
                currentLabel={insightsLabel}
                filters={activeFilters}
                playerNames={playerNames}
                battlesFirst
                trainView
              />
            )}

            {tab === 'oppo' && stats?.opp && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-slate-400">Opponent performance across selected matches</p>
                  <div className="flex gap-1.5">
                    {[
                      { value: 'totals',    label: 'Totals'      },
                      { value: 'per_set',   label: 'Avg / Set'   },
                      { value: 'per_match', label: 'Avg / Match' },
                    ].map(({ value, label }) => (
                      <button key={value} onClick={() => setOppView(value)} className={chipClass(oppView === value)}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  {[
                    { label: 'ACE',  raw: stats.opp.ace,  desc: 'Aces vs us'          },
                    { label: 'SE',   raw: stats.opp.se,   desc: 'Serve errors'         },
                    { label: 'K',    raw: stats.opp.k,    desc: 'Kills'                },
                    { label: 'AE',   raw: stats.opp.ae,   desc: 'Attack errors'        },
                    { label: 'BLK',  raw: stats.opp.blk,  desc: 'Blocks vs us'         },
                    { label: 'ERR',  raw: stats.opp.errs, desc: 'Ball handling errors' },
                  ].map(({ label, raw, desc }) => {
                    const divisor = oppView === 'per_set' ? (stats.setsTracked || 1) : oppView === 'per_match' ? (stats.matchesTracked || 1) : 1;
                    const val = oppView === 'totals' ? raw : raw != null ? (raw / divisor).toFixed(1) : '—';
                    return (
                      <div key={label} className="bg-surface rounded-xl p-3 text-center">
                        <div className="text-xs text-slate-400 mb-1">{desc}</div>
                        <div className="text-2xl font-black text-primary">{val}</div>
                        <div className="text-xs font-bold text-slate-300 mt-0.5">{label}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
