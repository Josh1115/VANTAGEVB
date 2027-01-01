import { playerFaults } from '../stats/playerFaults';
import { blockTotal } from '../stats/blockRules';
import { useState, useEffect, useMemo } from 'react';
import { ourShortName } from '../utils/teamLabel';
import { TeamLogo } from '../components/shared/TeamLogo';
import { normOppName } from '../stats/queries';
import { isFinalYear } from '../utils/seasonUtils';
import { useParams, useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  RadarChart, Radar, PolarGrid, PolarAngleAxis,
  PolarRadiusAxis, Tooltip, ResponsiveContainer,
  LineChart, Line, XAxis, YAxis, CartesianGrid,
} from 'recharts';
import { db } from '../db/schema';
import { SCHOOL_YEAR_CLS, ORG_COLOR_HEX } from '../constants';
import { recordsForPlayer, countDoubles, careerClub, comboClubs, CAREER_CLUB_TIERS } from '../utils/seasonRecords';
import { computePlayerStats, computePlayerTrends, computeTeamStats, computePlayerWPA, wpaSetInfo, computePQ, computePlayerRotationPassing } from '../stats/engine';
import {
  getContactsForMatches,
  getBatchSetsPlayedCount,
  getSetsForMatches,
  getPlayerPositionsForMatches,
  getOurScoredForMatches,
  getOppScoredForMatches,
  getRalliesForMatchesWithMatchId,
} from '../stats/queries';
import { TAB_COLUMNS, SERVING_COLS } from '../stats/columns';
import { fmt, fmtBlocks, fmtCount, fmtHitting, fmtPassRating, fmtPct, fmtVER } from '../stats/formatters';
import { PROJECTION_MIN_MATCHES, projectionLength, buildProjectedRow, buildCareerProjectedRow, SEASONS_LEFT_BY_GRADE } from '../stats/projection';
import { useProjectedSeasonMatches } from '../hooks/useSettingsStorage';
import { PageHeader } from '../components/layout/PageHeader';
import { TabBar } from '../components/ui/Tab';

const AWARDS_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'awards', label: 'Awards' },
  { value: 'records', label: 'Records' },
  { value: 'career', label: 'Career' },
  { value: 'milestones', label: 'Milestones' },
];
import { StatTable } from '../components/stats/StatTable';
import { Spinner } from '../components/ui/Spinner';
import { EmptyState } from '../components/ui/EmptyState';
import { GoneNotice } from '../components/ui/GoneNotice';
import { useIsGone } from '../hooks/useIsGone';
import { PlayerShotChartBox } from '../components/stats/AttackShotChart';
import { ServeReticlePlot } from '../components/stats/ServeReticlePlot';
import { PlayerHero } from '../components/player/PlayerHero';
import { TeammateSwitcher } from '../components/player/TeammateSwitcher';
import { PlayerOverview } from '../components/player/PlayerOverview';
import { PlayerSplits } from '../components/player/PlayerSplits';
import { PlayerPhotoEditor } from '../components/player/PlayerPhotoEditor';
import { PlayerShareButton } from '../components/player/PlayerShareCard';
import { useAuth } from '../contexts/AuthContext';
import { compareAwardPrestige, winnerAwardName } from '../utils/awardPresets';
import { winnerIsPlayer } from '../utils/awardWinners';
import { hasResult, matchResult, lastGames, seasonSnapshot, buildCareerTable, seasonHighs, computeSplits, achievementsFeed, gameHighTags } from '../utils/playerProfile';
import { notEnoughToGrade, gradeDetails } from '../utils/reportCardGrades';
import { VER_TIERS, WVER_TIERS } from '../components/stats/verTiers';
import { newestSeasonFirst, sortByDateTime } from '../utils/seasonSummary';


// ── Per-game trend chart ──────────────────────────────────────────────────────

function calcLinearTrend(data, key) {
  const pts = data.map((d, i) => [i, d[key]]).filter(([, y]) => y != null);
  if (pts.length < 2) return null;
  const n    = pts.length;
  const sumX  = pts.reduce((s, [x])    => s + x,     0);
  const sumY  = pts.reduce((s, [, y])  => s + y,     0);
  const sumXY = pts.reduce((s, [x, y]) => s + x * y, 0);
  const sumX2 = pts.reduce((s, [x])    => s + x * x, 0);
  const denom = n * sumX2 - sumX * sumX;
  if (!denom) return null;
  const m = (n * sumXY - sumX * sumY) / denom;
  const b = (sumY - m * sumX) / n;
  return (i) => m * i + b;
}

const TREND_OPTS = {
  serving: {
    all:   [
      { key: 'ace',     label: 'ACE',  color: '#22c55e' },
      { key: 'se',      label: 'SE',   color: '#ef4444' },
      { key: 'sa',      label: 'SA',   color: '#94a3b8' },
      { key: 'ace_pct', label: 'ACE%', color: '#e8530b', fmt: fmtPct },
      { key: 'si_pct',  label: 'S%',   color: '#38bdf8', fmt: fmtPct },
    ],
    float: [
      { key: 'f_ace',     label: 'ACE',  color: '#22c55e' },
      { key: 'f_se',      label: 'SE',   color: '#ef4444' },
      { key: 'f_sa',      label: 'SA',   color: '#94a3b8' },
      { key: 'f_ace_pct', label: 'ACE%', color: '#e8530b', fmt: fmtPct },
      { key: 'f_si_pct',  label: 'S%',   color: '#38bdf8', fmt: fmtPct },
    ],
    top: [
      { key: 't_ace',     label: 'ACE',  color: '#22c55e' },
      { key: 't_se',      label: 'SE',   color: '#ef4444' },
      { key: 't_sa',      label: 'SA',   color: '#94a3b8' },
      { key: 't_ace_pct', label: 'ACE%', color: '#e8530b', fmt: fmtPct },
      { key: 't_si_pct',  label: 'S%',   color: '#38bdf8', fmt: fmtPct },
    ],
  },
  passing: [
    { key: 'apr',    label: 'APR',   color: '#e8530b', fmt: v => Number(v).toFixed(2) },
    { key: 'pp_pct', label: '3OPT%', color: '#22c55e', fmt: fmtPct },
    { key: 'pa',     label: 'PA',    color: '#94a3b8' },
    { key: 'p3',     label: 'P3',    color: '#22c55e' },
    { key: 'p0',     label: 'P0',    color: '#ef4444' },
    { key: 'rot1_apr', label: 'R1 APR', color: '#f97316', fmt: v => Number(v).toFixed(2) },
    { key: 'rot2_apr', label: 'R2 APR', color: '#eab308', fmt: v => Number(v).toFixed(2) },
    { key: 'rot3_apr', label: 'R3 APR', color: '#22c55e', fmt: v => Number(v).toFixed(2) },
    { key: 'rot4_apr', label: 'R4 APR', color: '#38bdf8', fmt: v => Number(v).toFixed(2) },
    { key: 'rot5_apr', label: 'R5 APR', color: '#818cf8', fmt: v => Number(v).toFixed(2) },
    { key: 'rot6_apr', label: 'R6 APR', color: '#e879f9', fmt: v => Number(v).toFixed(2) },
  ],
  attacking: [
    { key: 'k',       label: 'K',    color: '#22c55e' },
    { key: 'ae',      label: 'AE',   color: '#ef4444' },
    { key: 'ta',      label: 'ATT',  color: '#94a3b8' },
    { key: 'hit_pct', label: 'HIT%', color: '#e8530b', fmt: fmtHitting },
  ],
  blocking: [
    { key: 'blks', label: 'BLK',  color: '#a78bfa' },
    { key: 'bs',   label: 'Solo', color: '#7c3aed' },
    { key: 'ba',   label: 'Ast',  color: '#c4b5fd' },
  ],
  setting: [
    { key: 'ast', label: 'AST', color: '#38bdf8' },
    { key: 'bhe', label: 'BHE', color: '#ef4444' },
  ],
  defense: [
    { key: 'dig', label: 'DIG', color: '#34d399' },
    { key: 'de',  label: 'DE',  color: '#ef4444' },
  ],
  ver: [
    { key: 'ver',     label: 'wVER', color: '#e8530b', fmt: fmtVER },
    { key: 'wpa',     label: 'WPA',  color: '#3b82f6', fmt: fmtVER },
    { key: 'wpa_pos', label: 'WPA+', color: '#22c55e', fmt: fmtVER },
    { key: 'wpa_neg', label: 'WPA−', color: '#ef4444', fmt: fmtVER },
  ],
};

function PerGameTrendGraph({ rows, statTab, serveView, initialKey }) {
  const opts = statTab === 'serving'
    ? (TREND_OPTS.serving[serveView] ?? TREND_OPTS.serving.all)
    : (TREND_OPTS[statTab] ?? []);

  const [selectedKey, setSelectedKey] = useState(
    (initialKey && opts.some(o => o.key === initialKey)) ? initialKey : (opts[0]?.key ?? null)
  );

  if (!opts.length || !rows.length) return null;

  const sel = opts.find(o => o.key === selectedKey) ?? opts[0];

  const baseData = rows.map(r => ({
    label: r.oppAbbr || r.date,
    opp:   r.opp,
    [sel.key]: r[sel.key] ?? null,
  }));

  const hasData = baseData.some(d => d[sel.key] != null && d[sel.key] !== 0);
  if (!hasData) return null;

  const trendFn  = calcLinearTrend(baseData, sel.key);
  const chartData = trendFn
    ? baseData.map((d, i) => ({ ...d, _trend: trendFn(i) }))
    : baseData;

  return (
    <div className="mx-2 mb-3 bg-surface rounded-xl p-3">
      <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Per Game Trend</p>
      <div className="flex gap-1.5 flex-wrap mb-3">
        {opts.map(o => (
          <button
            key={o.key}
            onClick={() => setSelectedKey(o.key)}
            className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${
              sel.key === o.key ? 'text-white' : 'bg-slate-700 text-slate-400 hover:text-white'
            }`}
            style={sel.key === o.key ? { background: o.color } : undefined}
          >
            {o.label}
          </button>
        ))}
      </div>
      <ResponsiveContainer width="100%" height={440}>
        <LineChart data={chartData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
          <XAxis dataKey="label" tick={{ fill: '#64748b', fontSize: 10 }} tickLine={false} axisLine={false} />
          <YAxis domain={sel.key === 'apr' || sel.key.endsWith('_apr') ? [0, 3] : ['auto', 'auto']} tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} />
          <Tooltip
            contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8, fontSize: 12 }}
            labelFormatter={(_, payload) => payload?.[0]?.payload?.opp ?? ''}
            formatter={(v, name) => name === '_trend'
              ? [sel.fmt ? sel.fmt(v) : Number(v).toFixed(2), 'Trend']
              : [sel.fmt ? sel.fmt(v) : v, sel.label]
            }
          />
          <Line
            type="monotone"
            dataKey={sel.key}
            name={sel.label}
            stroke={sel.color}
            strokeWidth={2}
            dot={{ r: 3, fill: sel.color, strokeWidth: 0 }}
            activeDot={{ r: 5 }}
            connectNulls={false}
          />
          {trendFn && (
            <Line
              type="linear"
              dataKey="_trend"
              name="_trend"
              stroke={sel.color}
              strokeWidth={1.5}
              strokeDasharray="5 4"
              strokeOpacity={0.45}
              dot={false}
              activeDot={false}
              connectNulls
            />
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

// ── Report Card ──────────────────────────────────────────────────────────────

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function gradeScore(score) {
  if (score >= 85) return { letter: 'A', color: 'text-emerald-400' };
  if (score >= 70) return { letter: 'B', color: 'text-blue-400'    };
  if (score >= 50) return { letter: 'C', color: 'text-yellow-400'  };
  if (score >= 30) return { letter: 'D', color: 'text-orange-400'  };
  return                  { letter: 'F', color: 'text-red-400'     };
}

// rank: 1 = best. higher value = better rank (used for VER and ptShare).
// lower value = better rank (used for faultShare — fewer faults is better).
function rankAmong(value, allValues, higherIsBetter = true) {
  if (value == null) return null;
  const valid = allValues.filter(v => v != null);
  if (!valid.length) return null;
  const rank = valid.filter(v => higherIsBetter ? v > value : v < value).length + 1;
  return { rank, total: valid.length };
}

function PlayerReportCard({ row, allRows = [], teamPoints = 0, oppPoints = 0 }) {
  // Offensive production share
  const playerPts   = (row.k ?? 0) + (row.ace ?? 0) + blockTotal(row);
  const playerFault = playerFaults(row);
  const ptSharePct    = teamPoints > 0 ? (playerPts / teamPoints) * 100 : null;
  const faultSharePct = oppPoints  > 0 ? (playerFault / oppPoints) * 100 : null;

  // Rankings among teammates (players with sp > 0)
  const verRank      = rankAmong(row.ver, allRows.map(r => r.ver), true);
  const ptRank       = rankAmong(playerPts, allRows.map(r =>
    (r.k ?? 0) + (r.ace ?? 0) + blockTotal(r)), true);
  const faultRank    = rankAmong(playerFault, allRows.map(playerFaults), false);
  const tiles = [
    row.sa > 0 && {
      label: 'Serving',
      display: fmtPct(row.ace_pct),
      sub: 'ACE%',
      score: clamp(((row.ace_pct ?? 0) / 0.12) * 100, 0, 100),
      radar: clamp(((row.ace_pct ?? 0) / 0.12) * 100, 0, 100),
    },
    row.pa > 0 && {
      label: 'Passing',
      display: fmtPassRating(row.apr),
      sub: 'APR',
      score: clamp(((row.apr ?? 0) / 2.5) * 100, 0, 100),
      radar: clamp(((row.apr ?? 0) / 2.5) * 100, 0, 100),
    },
    row.ta > 0 && {
      label: 'Attacking',
      display: fmtHitting(row.hit_pct),
      sub: 'HIT%',
      score: clamp((((row.hit_pct ?? -0.1) + 0.1) / 0.45) * 100, 0, 100),
      radar: clamp((((row.hit_pct ?? -0.1) + 0.1) / 0.45) * 100, 0, 100),
    },
    row.dig > 0 && {
      label: 'Defense',
      display: fmt(row.dips, (v) => v.toFixed(1)),
      sub: 'DIG/Set',
      score: clamp(((row.dips ?? 0) / 4) * 100, 0, 100),
      radar: clamp(((row.dips ?? 0) / 4) * 100, 0, 100),
    },
    (row.bs > 0 || row.ba > 0) && {
      label: 'Blocking',
      display: fmt(row.bps, (v) => v.toFixed(2)),
      sub: 'BLK/Set',
      score: clamp(((row.bps ?? 0) / 1.5) * 100, 0, 100),
      radar: clamp(((row.bps ?? 0) / 1.5) * 100, 0, 100),
    },
    row.ast > 0 && {
      label: 'Setting',
      display: fmt(row.aps, (v) => v.toFixed(1)),
      sub: 'AST/Set',
      score: clamp(((row.aps ?? 0) / 10) * 100, 0, 100),
      radar: clamp(((row.aps ?? 0) / 10) * 100, 0, 100),
    },
  ].filter(Boolean).map((t) => ({ ...t, needs: notEnoughToGrade(t.label, row) }));

  // row.ver is wVER (position-weighted), so it is graded on the wVER scale.
  // Reuses WVER_TIERS' own thresholds (rather than separate hardcoded numbers) so this
  // color scale can never drift out of sync with the tier badge shown right below it.
  const eliteTier = WVER_TIERS.find(t => t.label === 'GREAT');
  const avgTier   = WVER_TIERS.find(t => t.label === 'AVG');
  const verColor = row.ver == null            ? 'text-slate-400'
    : row.ver >= eliteTier.min ? 'text-emerald-400'
    : row.ver >= avgTier.min   ? 'text-blue-400'
    : row.ver >= 0             ? 'text-yellow-400'
    : 'text-red-400';

  const verTier = row.ver != null ? WVER_TIERS.find(t => row.ver >= t.min) : null;

  // Skills without a grade yet stay off the chart too: same small-sample problem.
  const radarData = tiles.filter((t) => !t.needs).map(t => ({ dim: t.label, score: Math.round(t.radar) }));

  return (
    <div className="p-4 space-y-4">
      {/* VER hero */}
      <div className="bg-surface rounded-xl p-4 text-center">
        <div className="text-xs text-slate-400 uppercase tracking-wide mb-1">Weighted Volleyball Efficiency Rating (wVER)</div>
        <div className={`text-5xl font-black ${verColor}`}>
          {row.ver != null ? fmtVER(row.ver) : '—'}
        </div>
        {verTier && (
          <div className={`inline-flex items-center px-2.5 py-0.5 rounded border text-xs font-bold mt-2 ${verTier.cls}`}>
            {verTier.label}
          </div>
        )}
        <div className="text-xs text-slate-500 mt-1">{row.sp ?? 0} sets played · {row.mp ?? 0} matches</div>
        {verRank && (
          <div className="text-xs text-slate-500 mt-0.5">
            Ranked <span className="text-white font-semibold">{verRank.rank}</span> of {verRank.total} on team
          </div>
        )}
      </div>

      {/* Stat tiles */}
      {tiles.length > 0 && (
        <div className="grid grid-cols-1 gap-2">
          {tiles.map((t) => {
            const { letter, color } = t.needs ? { letter: '—', color: 'text-slate-600' } : gradeScore(t.score);
            return (
              <div key={t.label} className="bg-surface rounded-xl p-3 flex items-center gap-3">
                <div className={`text-3xl font-black w-10 text-center shrink-0 ${color}`}>{letter}</div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">{t.label}</div>
                  <div className="text-xs text-slate-400 truncate">
                    {t.display} <span className="text-slate-500">{t.sub}</span>
                    {t.needs && <span className="text-slate-500"> · {t.needs}</span>}
                  </div>
                </div>
                {/* Fixed-width columns so the numbers line up from box to box */}
                <div className="ml-auto shrink-0 flex">
                  {gradeDetails(t.label, row).map((d) => (
                    <div key={d.label} className="w-12 sm:w-20 text-center">
                      <div className="text-sm font-semibold text-white tabular-nums">{fmtCount(d.value)}</div>
                      <div className="text-[10px] leading-4 text-slate-400">{d.label}</div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Offensive Production */}
      {(ptSharePct !== null || faultSharePct !== null) && (
        <div className="bg-surface rounded-xl p-4">
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3">Offensive Production</p>
          <div className="grid grid-cols-2 gap-3">
            <div className="text-center">
              <div className="text-3xl font-black text-emerald-400">
                {ptSharePct !== null ? ptSharePct.toFixed(1) + '%' : '—'}
              </div>
              <div className="text-xs text-slate-400 mt-1">of Team Points</div>
              <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">{playerPts} / {teamPoints} pts</div>
              <div className="text-[10px] text-slate-600 mt-0.5">K + ACE + BLK</div>
              {ptRank && (
                <div className="text-[10px] text-slate-500 mt-1">
                  <span className="text-slate-300 font-semibold">{ptRank.rank}</span> of {ptRank.total} on team
                </div>
              )}
            </div>
            <div className="text-center">
              <div className="text-3xl font-black text-red-400">
                {faultSharePct !== null ? faultSharePct.toFixed(1) + '%' : '—'}
              </div>
              <div className="text-xs text-slate-400 mt-1">of Opp Points</div>
              <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">{playerFault} / {oppPoints} pts</div>
              <div className="text-[10px] text-slate-600 mt-0.5">SE + AE + NET + L + DBL + BHE + DROP + P0 + FREE 0</div>
              {faultRank && (
                <div className="text-[10px] text-slate-500 mt-1">
                  <span className="text-slate-300 font-semibold">{faultRank.rank}</span> of {faultRank.total} on team
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Radar chart */}
      {radarData.length >= 3 && (
        <div className="bg-surface rounded-xl p-3">
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-2">Skill Profile</p>
          <ResponsiveContainer width="100%" height={240}>
            <RadarChart data={radarData} margin={{ top: 8, right: 28, left: 28, bottom: 8 }}>
              <PolarGrid stroke="#334155" />
              <PolarAngleAxis dataKey="dim" tick={{ fill: '#94a3b8', fontSize: 11 }} />
              <PolarRadiusAxis angle={90} domain={[0, 100]} tick={false} axisLine={false} />
              <Radar dataKey="score" stroke="#e8530b" fill="#e8530b" fillOpacity={0.25} dot={{ r: 3, fill: '#e8530b' }} />
              <Tooltip
                contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8, fontSize: 12 }}
                formatter={(v) => [`${v}/100`]}
              />
            </RadarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

const CHIP = 'px-3 py-1 rounded-full text-xs font-semibold transition-colors';
const chipClass = (active) =>
  active
    ? `${CHIP} bg-primary text-white`
    : `${CHIP} bg-surface text-slate-400 hover:text-white`;

const STAT_PARAM_MAP = {
  k:   { statTab: 'attacking', trendKey: 'k'    },
  ace: { statTab: 'serving',   trendKey: 'ace'  },
  blk: { statTab: 'blocking',  trendKey: 'blks' },
  dig: { statTab: 'defense',   trendKey: 'dig'  },
  ast: { statTab: 'setting',   trendKey: 'ast'  },
  rec: { statTab: 'passing',   trendKey: 'pa'   },
  apr: { statTab: 'passing',   trendKey: 'apr'  },
};

const STAT_TABS = [
  { value: 'serving',   label: 'Serving'   },
  { value: 'passing',   label: 'Passing'   },
  { value: 'attacking', label: 'Attacking' },
  { value: 'blocking',  label: 'Blocking'  },
  { value: 'setting',   label: 'Setting'   },
  { value: 'defense',   label: 'Defense'   },
  { value: 'ver',       label: 'VER'       },
];

// Build By Game table rows from computePlayerTrends output.
function buildByGameRows(trends, wpaByMatch = {}, pid) {
  const trendRows = trends?.byPlayer?.[pid];
  if (!trendRows) return [];
  return trends.matches.map((m, i) => {
    const row    = trendRows[i];
    const wpa    = wpaByMatch[m.id];
    const d      = m.date ? new Date(m.date) : null;
    const dateStr  = d ? `${d.getMonth() + 1}/${d.getDate()}` : '—';
    const day      = d ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()] : null; // shown before the date in Game Log / Recent Matches
    const opp      = m.opponentName || '—';
    const oppAbbr  = m.opponentAbbr || m.opponentName?.slice(0, 4).toUpperCase() || dateStr;
    // A match still being played has no result yet (sets can be 1-0 mid-match).
    const wpaFields = { wpa: wpa?.wpa ?? null, wpa_pos: wpa?.wpa_pos ?? null, wpa_neg: wpa?.wpa_neg ?? null, playoff: m.matchType === 'ihsa-playoffs', away: m.location === 'away', ...(m.status === 'in_progress' ? null : matchResult(m.ourSets, m.oppSets)) };
    if (!row) return { _key: m.id, date: dateStr, day, opp, oppAbbr, si_pct: null, ace: null, se: null, k: null, ae: null, hit_pct: null, blks: null, apr: null, dig: null, ast: null, ver: null, ...wpaFields };
    return { _key: m.id, date: dateStr, day, opp, oppAbbr, ...row, blks: blockTotal(row), ...wpaFields };
  });
}

// Load + compute By Game rows for a season other than the one on screen.
async function loadSeasonGameRows(seasonId, pid) {
  const ms = await db.matches.where('season_id').equals(seasonId)
    .filter(m => m.match_type !== 'exhibition' && m.status !== 'scheduled')
    .toArray().then(ms => ms.sort(sortByDateTime));
  if (!ms.length) return [];
  const ids = ms.map(m => m.id);
  const [contacts, setsPerMatch, positions, rallies, sets] = await Promise.all([
    getContactsForMatches(ids),
    getBatchSetsPlayedCount(ids),
    getPlayerPositionsForMatches(ids),
    getRalliesForMatchesWithMatchId(ids),
    getSetsForMatches(ids),
  ]);
  const trends = computePlayerTrends(ms, contacts, setsPerMatch, positions);
  const pq = computePQ(rallies);
  const setInfo = wpaSetInfo(ms, sets);
  const contactByMatch = {};
  for (const c of contacts) (contactByMatch[c.match_id] ??= []).push(c);
  const rallyByMatch = {};
  for (const r of rallies) (rallyByMatch[r.match_id] ??= []).push(r);
  const wpaByMatch = {};
  for (const m of ms) {
    const wpa = computePlayerWPA(contactByMatch[m.id] ?? [], rallyByMatch[m.id] ?? [], pq, setInfo);
    wpaByMatch[m.id] = wpa[String(pid)] ?? null;
  }
  return buildByGameRows(trends, wpaByMatch, pid);
}

const BY_GAME_COLS = [
  { key: 'date',    label: 'Date'  },
  { key: 'result',  label: 'Result' },
  { key: 'opp',    label: 'Opp'   },
  { key: 'si_pct', label: 'S%',   fmt: fmtPct      },
  { key: 'ace',    label: 'ACE',  fmt: fmtCount     },
  { key: 'se',     label: 'SE',   fmt: fmtCount     },
  { key: 'k',      label: 'K',    fmt: fmtCount     },
  { key: 'ae',     label: 'AE',   fmt: fmtCount     },
  { key: 'hit_pct',label: 'HIT%', fmt: fmtHitting   },
  { key: 'blks',   label: 'BLKS', fmt: fmtBlocks    },
  { key: 'apr',    label: 'APR',  fmt: fmtPassRating },
  { key: 'dig',    label: 'DIG',  fmt: fmtCount     },
  { key: 'ast',    label: 'AST',  fmt: fmtCount     },
  { key: 'ver',    label: 'wVER', fmt: fmtVER       },
  { key: 'wpa',    label: 'WPA',  fmt: fmtVER       },
];

// Left-aligned words, not numbers: tapping these goes back to date order.
const BY_GAME_TEXT_COLS = new Set(['date', 'result', 'opp']);

// Sort By Game rows by one stat column; blanks ("—") always last. sort=null keeps date order.
function sortStatRows(rows, sort) {
  if (!sort) return rows;
  const { key, dir } = sort;
  return [...rows].sort((a, b) => {
    const av = a[key], bv = b[key];
    const aNull = av == null || Number.isNaN(av), bNull = bv == null || Number.isNaN(bv);
    if (aNull || bNull) return aNull === bNull ? 0 : aNull ? 1 : -1;
    return dir === 'asc' ? av - bv : bv - av;
  });
}

// Strip the 'name' column — player identity is already in the page header
function withoutNameCol(cols) {
  return cols.filter((c) => c.key !== 'name');
}

const CAREER_STAT_NAME = { k: 'Kills', dig: 'Digs', ast: 'Assists', ace: 'Aces', blk: 'Blocks', pts: 'Points', pa: 'Serve Receive', p3: 'Perfect Passes', bs: 'Solo Blocks', sp: 'Sets Played' };
const CAREER_TIER_STYLE = [
  { name: 'Bronze',   ring: 'from-orange-200 via-orange-500 to-orange-900', face: 'from-orange-400 to-orange-700 border-orange-200/60', shadow: 'shadow-orange-900/40', text: 'text-orange-950' },
  { name: 'Silver',   ring: 'from-slate-100 via-slate-300 to-slate-500',    face: 'from-slate-200 to-slate-400 border-white/60',       shadow: 'shadow-slate-900/40',  text: 'text-slate-900' },
  { name: 'Gold',     ring: 'from-yellow-200 via-amber-400 to-amber-700',   face: 'from-amber-300 to-amber-600 border-amber-200/60',  shadow: 'shadow-amber-900/40',  text: 'text-amber-950' },
  { name: 'Platinum', ring: 'from-teal-50 via-teal-200 to-teal-500',        face: 'from-teal-100 to-teal-300 border-white/60',        shadow: 'shadow-teal-900/40',   text: 'text-teal-950' },
  { name: 'Diamond',  ring: 'from-white via-sky-200 to-indigo-400',         face: 'from-sky-100 to-indigo-300 border-white/70',       shadow: 'shadow-indigo-900/50', text: 'text-indigo-950' },
  { name: 'Elite',    ring: 'from-rose-200 via-rose-500 to-rose-900',       face: 'from-rose-400 to-rose-700 border-rose-200/60',     shadow: 'shadow-rose-900/50',   text: 'text-rose-50' },
  { name: 'Legend',   ring: 'from-yellow-100 via-amber-400 to-black',       face: 'from-slate-800 to-black border-amber-300/70',      shadow: 'shadow-amber-900/60',  text: 'text-amber-300' },
];
// Levels past the last style (assists has 9) stay Legend.
const careerTierStyle = (level) => CAREER_TIER_STYLE[Math.min(level, CAREER_TIER_STYLE.length) - 1];

// Fresh page per player (teammate switcher): nothing cached for one player
// (e.g. past-season game rows) can leak onto the next.
export function PlayerStatsPage() {
  const { playerId } = useParams();
  return <PlayerStatsPageInner key={playerId} />;
}

function PlayerStatsPageInner() {
  const { teamId, playerId } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const pid = Number(playerId);
  const tid = Number(teamId);
  const seasonParam   = searchParams.get('season');
  const statParamEntry = STAT_PARAM_MAP[searchParams.get('stat')] ?? null;

  // Always opens on Overview. A ?stat= link still pre-picks that stat's
  // table, ready when the coach taps the Stats tab.
  const [mainTab,   setMainTab]   = useState(location.state?.tab ?? 'overview');
  const [statTab,   setStatTab]   = useState(statParamEntry?.statTab ?? 'serving');
  const [serveView, setServeView] = useState('all');
  const [loading,   setLoading]   = useState(false);
  const [stats,     setStats]     = useState(null); // { playerRow, trends, matches }

  const player = useLiveQuery(() => db.players.get(pid), [pid]);
  const playerGone = useIsGone('players', pid);
  const { session: authSession } = useAuth() ?? {};

  const awardTypes = useLiveQuery(
    () => db.accolade_types.where('team_id').equals(tid).toArray(),
    [tid]
  );
  const allTeamWinners = useLiveQuery(
    () => db.accolade_winners.where('team_id').equals(tid).toArray(),
    [tid]
  );

  const seasons = useLiveQuery(
    () => db.seasons.where('team_id').equals(tid).toArray(),
    [tid]
  );

  const seasonsWithGames = useLiveQuery(async () => {
    if (!seasons?.length) return [];
    const ids = new Set();
    await db.matches.where('season_id').anyOf(seasons.map(s => s.id))
      .filter(m => m.match_type !== 'exhibition' && m.status !== 'scheduled')
      .each(m => ids.add(m.season_id));
    return [...seasons].filter(s => ids.has(s.id)).sort(newestSeasonFirst);
  }, [seasons]);

  // Page-wide year picker (null = default). ESPN-style default: the newest
  // season that has a game, so returning players keep showing last season
  // until the new season's first match starts.
  const [pickedSeasonId, setPickedSeasonId] = useState(null);
  const newestSeason = useMemo(
    () => (seasons?.length ? [...seasons].sort(newestSeasonFirst)[0] : null),
    [seasons]
  );
  const season = useMemo(() => {
    if (!seasons?.length) return null;
    const byId = (id) => seasons.find(s => String(s.id) === String(id));
    if (pickedSeasonId != null && byId(pickedSeasonId)) return byId(pickedSeasonId);
    if (seasonParam && byId(seasonParam)) return byId(seasonParam);
    if (seasonsWithGames === undefined) return null; // still loading — avoid flashing an empty season
    return seasonsWithGames[0] ?? newestSeason;
  }, [seasons, seasonParam, pickedSeasonId, seasonsWithGames, newestSeason]);
  const showingLastSeason = !!season && !!newestSeason && season.id !== newestSeason.id
    && pickedSeasonId == null && !seasonParam;
  const seasonLabel = (s) => (s?.year ? String(s.year) : s?.name ?? '');

  // Exclude exhibition and scheduled (future) matches — they don't count toward season stats
  const matches = useLiveQuery(
    () =>
      season
        ? db.matches.where('season_id').equals(season.id)
            .filter(m => m.match_type !== 'exhibition' && m.status !== 'scheduled')
            .toArray().then(ms => ms.sort(sortByDateTime))
        : Promise.resolve([]),
    [season?.id]
  );

  // Career projection only applies to the newest season (the player's school
  // year describes "now"); every other season of this team counts as past.
  // undefined = still loading, null = no past stats.
  const isLatestSeason = !!season && season.id === newestSeason?.id;
  const [pastRow, setPastRow] = useState(undefined);
  useEffect(() => {
    if (!isLatestSeason) { setPastRow(null); return; }
    let cancelled = false;
    const pastSeasonIds = seasons.filter(s => s.id !== season.id).map(s => s.id);
    db.matches.where('season_id').anyOf(pastSeasonIds)
      .filter(m => m.match_type !== 'exhibition' && m.status !== 'scheduled')
      .primaryKeys()
      .then(async (ids) => {
        if (!ids.length) return null;
        const [contacts, positions] = await Promise.all([getContactsForMatches(ids), getPlayerPositionsForMatches(ids)]);
        return computePlayerStats(contacts, 1, positions)[pid] ?? null;
      })
      .then(row => { if (!cancelled) setPastRow(row); });
    return () => { cancelled = true; };
  }, [isLatestSeason, seasons, season?.id, pid]);

  useEffect(() => {
    if (!matches?.length) {
      setStats(null);
      return;
    }
    setLoading(true);
    const matchIds = matches.map((m) => m.id);
    Promise.all([
      getContactsForMatches(matchIds),
      getBatchSetsPlayedCount(matchIds),
      getPlayerPositionsForMatches(matchIds),
      getOurScoredForMatches(matchIds),
      getOppScoredForMatches(matchIds),
      getRalliesForMatchesWithMatchId(matchIds),
      getSetsForMatches(matchIds),
    ])
      .then(([contacts, setsPerMatch, playerPositions, teamPoints, oppPoints, rallies, sets]) => {
        const allStats  = computePlayerStats(contacts, 1, playerPositions);
        const rotApr    = computePlayerRotationPassing(contacts, pid);
        const playerRow = allStats[pid] ? { ...allStats[pid], ...rotApr } : null;
        const allRows   = Object.values(allStats).filter(r => (r.sp ?? 0) > 0);
        const trends    = computePlayerTrends(matches, contacts, setsPerMatch, playerPositions);
        const teamRow   = computeTeamStats(contacts, 1);

        // Per-match WPA: group contacts + rallies by match, compute WPA for each
        const pq = computePQ(rallies);
        const setInfo = wpaSetInfo(matches, sets);
        const contactByMatch = {};
        for (const c of contacts) (contactByMatch[c.match_id] ??= []).push(c);
        const rallyByMatch = {};
        for (const r of rallies) (rallyByMatch[r.match_id] ??= []).push(r);
        const wpaByMatch = {};
        for (const m of matches) {
          const wpa = computePlayerWPA(contactByMatch[m.id] ?? [], rallyByMatch[m.id] ?? [], pq, setInfo);
          wpaByMatch[m.id] = wpa[String(pid)] ?? null;
        }

        setStats({ playerRow, allRows, byId: allStats, trends, teamPoints, oppPoints, teamRow, wpaByMatch, contacts });
      })
      .finally(() => setLoading(false));
  }, [matches, pid]);

  // Single-row array for StatTable
  const statRow = useMemo(() => {
    if (!stats?.playerRow || !player) return [];
    return [{ id: String(pid), name: player.name, ...stats.playerRow }];
  }, [stats, player, pid]);

  // Per-match rows for By Game tab
  const byGameRows = useMemo(() => {
    if (!stats?.trends) return [];
    return buildByGameRows(stats.trends, stats.wpaByMatch, pid);
  }, [stats, pid]);

  // By Game season menu. null = the season this page is showing (newest by default).
  const [byGameSeason, setByGameSeason] = useState(null);
  const [pastGameRows, setPastGameRows] = useState({}); // seasonId -> rows (cached per visit)
  const byGameSel = byGameSeason ?? season?.id;
  useEffect(() => {
    if ((mainTab !== 'bygame' && mainTab !== 'overview') || !seasonsWithGames || !season) return;
    // Load every season (not just the one shown) so career-high tags are right.
    const want = seasonsWithGames.map(s => s.id).filter(id => id !== season.id);
    const missing = want.filter(id => !(id in pastGameRows));
    if (!missing.length) return;
    let cancelled = false;
    Promise.all(missing.map(id => loadSeasonGameRows(id, pid).catch(() => []).then(rows => [id, rows])))
      .then(pairs => { if (!cancelled) setPastGameRows(prev => ({ ...prev, ...Object.fromEntries(pairs) })); });
    return () => { cancelled = true; };
  }, [mainTab, byGameSel, seasonsWithGames, season, pid, pastGameRows]);
  const rowsForSeason = (id) => (id === season?.id ? byGameRows : pastGameRows[id]);
  // [{ season, rows }] groups to show; rows undefined = still loading
  const byGameGroups = (byGameSel === 'all' ? (seasonsWithGames ?? []) : (seasonsWithGames ?? []).filter(s => s.id === byGameSel))
    .map(s => ({ season: s, rows: rowsForSeason(s.id) }));
  const byGameLoading = byGameGroups.some(g => g.rows === undefined);
  const byGameVisible = byGameGroups.filter(g => g.rows?.length);
  const allGameGroups = (seasonsWithGames ?? []).map(s => ({ season: s, rows: rowsForSeason(s.id) }));
  const allGamesLoaded = !allGameGroups.some(g => g.rows === undefined);
  const highTags = allGamesLoaded ? gameHighTags(allGameGroups) : {};
  // Overview "Career Highs": only when 2+ seasons have games (else same as Season Highs).
  const careerHighs = allGamesLoaded && allGameGroups.filter(g => g.rows?.length).length > 1
    ? seasonHighs(allGameGroups.flatMap(g => (g.rows ?? []).map(r => ({
        ...r, date: g.season.year ? `${r.date}/${String(g.season.year).slice(-2)}` : r.date,
      }))))
    : [];
  // By Game column sort: null = date order. Tap stat: high→low, again: low→high, again: off.
  const [byGameSort, setByGameSort] = useState(null); // { key, dir: 'desc' | 'asc' }
  const tapByGameCol = (key) => {
    if (BY_GAME_TEXT_COLS.has(key)) return setByGameSort(null);
    setByGameSort(prev => prev?.key !== key ? { key, dir: 'desc' } : prev.dir === 'desc' ? { key, dir: 'asc' } : null);
  };
  const sortByGameRows = (rows) => sortStatRows(rows, byGameSort);

  const servingCols = useMemo(
    () => withoutNameCol(SERVING_COLS[serveView] ?? SERVING_COLS.all),
    [serveView]
  );

  const currentCols = useMemo(
    () => (statTab === 'serving' ? servingCols : withoutNameCol(TAB_COLUMNS[statTab] ?? [])),
    [statTab, servingCols]
  );

  const [seasonLength] = useProjectedSeasonMatches();
  const teamMatchesPlayed = matches?.length ?? 0;
  const projectedMatches = projectionLength(seasonLength, teamMatchesPlayed);
  // A finished season (ended, or an older year) has nothing left to project.
  const seasonOver = season?.status === 'ended' || !isLatestSeason;
  const projectedRow = useMemo(() => {
    if (seasonOver || !stats?.playerRow || teamMatchesPlayed < PROJECTION_MIN_MATCHES) return null;
    if ((stats.playerRow.mp ?? 0) < 1) return null;
    const factor = projectedMatches / teamMatchesPlayed;
    return buildProjectedRow(stats.playerRow, currentCols, factor, projectedMatches);
  }, [stats, currentCols, projectedMatches, teamMatchesPlayed, seasonOver]);

  // Pre-app career totals typed in on the Records page (players.pre_vbstat_*) are
  // added on top of in-app past seasons — same as the Records career board.
  const pastWithPreApp = useMemo(() => {
    if (pastRow === undefined || !player) return undefined;
    const out = { ...(pastRow ?? {}) };
    for (const key of ['k', 'ace', 'blk', 'ast', 'dig', 'sp']) {
      const v = player[`pre_vbstat_${key}`];
      if (v != null) out[key] = (out[key] ?? 0) + v;
    }
    return out;
  }, [pastRow, player]);

  const seasonsLeft = SEASONS_LEFT_BY_GRADE[player?.year];
  const careerRow = useMemo(() => {
    if (!projectedRow || !isLatestSeason || seasonsLeft == null || pastWithPreApp === undefined) return null;
    return buildCareerProjectedRow(pastWithPreApp, projectedRow, currentCols, seasonsLeft);
  }, [projectedRow, isLatestSeason, seasonsLeft, pastWithPreApp, currentCols]);

  const playerAwardGroups = useMemo(() => {
    if (!allTeamWinners?.length || !player?.name || !awardTypes?.length) return [];
    const typeMap = Object.fromEntries(awardTypes.map(t => [t.id, t]));
    const groups = {};
    for (const w of allTeamWinners) {
      if (!winnerIsPlayer(w, player)) continue;
      // Stat-leader awards split by place so each shows as "2nd in Conference in Kills".
      const t = typeMap[w.type_id];
      const key = `${w.type_id}|${w.place ?? ''}`;
      if (!groups[key]) groups[key] = { type: t && { ...t, name: winnerAwardName(t.name, w.place) }, winners: [] };
      groups[key].winners.push(w);
    }
    return Object.values(groups)
      .filter(g => g.type)
      .sort((a, b) => compareAwardPrestige(a.type.name, b.type.name))
      .map(g => ({ ...g, winners: [...g.winners].sort((a, b) => String(b.year).localeCompare(String(a.year))) }));
  }, [allTeamWinners, player, awardTypes]);

  // Years this player won awards in, newest first (Awards tab year filter).
  const awardYears = useMemo(
    () => [...new Set(playerAwardGroups.flatMap(g => g.winners.map(w => String(w.year ?? '')).filter(Boolean)))]
      .sort((a, b) => b.localeCompare(a)),
    [playerAwardGroups]
  );

  // All-time records boards (same lists as the Records page), loaded only when
  // the Awards tab is opened, for this player's record medals.
  const [recordBoards, setRecordBoards] = useState(null);
  const [awardsFilter, setAwardsFilter] = useState('all');
  const [awardsYear, setAwardsYear] = useState('all');
  useEffect(() => {
    if (mainTab !== 'awards' || recordBoards || !tid) return;
    let cancelled = false;
    (async () => {
      try {
        const { computeLeaderboards, computePlayerMatchLines, RECORD_STAT_DEFS } = await import('./RecordsPage');
        const tabs = ['match', 'season', 'career'];
        const [results, lines] = await Promise.all([
          Promise.all(tabs.map(t => computeLeaderboards(t, tid))),
          computePlayerMatchLines(tid, pid),
        ]);
        if (!cancelled) setRecordBoards({ boards: Object.fromEntries(tabs.map((t, i) => [t, results[i]])), defs: RECORD_STAT_DEFS, doubles: countDoubles(lines), career: careerClub(lines, player), verTiers: {
          elite: lines.filter(l => l.ver != null && VER_TIERS.find(t => l.ver >= t.min)?.label === 'ELITE').length,
          great: lines.filter(l => l.ver != null && VER_TIERS.find(t => l.ver >= t.min)?.label === 'GREAT').length,
        } });
      } catch (err) {
        console.warn('[PlayerStats] records load failed:', err);
      }
    })();
    return () => { cancelled = true; };
  }, [mainTab, recordBoards, tid, pid, player]);
  const playerRecords = useMemo(
    () => recordBoards ? recordsForPlayer(recordBoards.boards, player?.name, recordBoards.defs) : [],
    [recordBoards, player?.name]
  );

  // ── Pro-style profile: header, key stat strip, Overview tab ───────────
  const team = useLiveQuery(() => db.teams.get(tid), [tid]);
  // Uploaded opponent logos by name (ignoring capitals/spaces) for the Game Log Opp column.
  const oppLogos = useLiveQuery(async () => new Map(
    (await db.opponents.toArray()).filter((o) => o.logo_data_url).map((o) => [normOppName(o.name), o.logo_data_url])
  ), []);
  const school = useLiveQuery(() => (team?.org_id ? db.organizations.get(team.org_id) : Promise.resolve(null)), [team?.org_id]);
  const commit = useLiveQuery(async () => {
    const name = player?.name?.trim().toLowerCase();
    if (!name || !tid) return null;
    const rows = await db.player_commits.where('team_id').equals(tid).toArray();
    return rows.find((c) => c.player_name?.trim().toLowerCase() === name) ?? null;
  }, [tid, player?.name]);
  const overviewGames = useMemo(() => lastGames(byGameRows, matches), [byGameRows, matches]);
  const navigate = useNavigate();
  const [photoOpen, setPhotoOpen] = useState(false);
  const openMatch = (matchId) => matchId && navigate(`/matches/${matchId}/summary`);
  const overviewHighs = useMemo(() => seasonHighs(byGameRows), [byGameRows]);

  // Career table (one row per season) + achievement lines across all seasons,
  // loaded once when the Overview tab is opened.
  const [careerData, setCareerData] = useState(null); // { seasonRows, lines }
  useEffect(() => {
    if (mainTab !== 'overview' || careerData || !seasonsWithGames || !tid) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const oldestFirst = [...seasonsWithGames].reverse();
        const seasonRows = await Promise.all(oldestFirst.map(async (s) => {
          const ids = await db.matches.where('season_id').equals(s.id)
            .filter((m) => m.match_type !== 'exhibition' && m.status !== 'scheduled').primaryKeys();
          const contacts = ids.length ? await getContactsForMatches(ids) : [];
          return { year: s.year, row: computePlayerStats(contacts, 1, {})[pid] ?? null };
        }));
        const { computePlayerMatchLines } = await import('./RecordsPage');
        const lines = await computePlayerMatchLines(tid, pid);
        if (!cancelled) setCareerData({ seasonRows, lines });
      } catch (err) {
        console.warn('[PlayerStats] career load failed:', err);
      }
    })();
    return () => { cancelled = true; };
  }, [mainTab, careerData, seasonsWithGames, tid, pid]);
  const careerTable = useMemo(() => {
    if (!careerData) return null;
    // Newest season shows as a row even before its first game ("-"), then 0s.
    const current = newestSeason
      ? { year: newestSeason.year ?? newestSeason.name, started: !!seasonsWithGames?.some(s => s.id === newestSeason.id) }
      : null;
    return buildCareerTable(careerData.seasonRows, player, current);
  }, [careerData, player, newestSeason, seasonsWithGames]);
  // Header "Season Stats" box. Falls back to last season (from the career
  // rows) when this season has no sets yet.
  const snapshot = useMemo(() => {
    const done = (matches ?? []).filter(hasResult);
    const record = { w: done.filter((m) => m.our_sets_won > m.opp_sets_won).length, l: done.filter((m) => m.opp_sets_won > m.our_sets_won).length, t: done.filter((m) => m.our_sets_won === m.opp_sets_won).length };
    return seasonSnapshot({
      position: player?.position, pid,
      current: { year: season?.year, row: stats?.playerRow ?? null, byId: stats?.byId, matchesPlayed: byGameRows.length, record },
      pastRows: careerData?.seasonRows ?? [],
    });
  }, [matches, player?.position, pid, season?.year, stats, byGameRows, careerData]);
  const feed = useMemo(
    () => achievementsFeed(careerData?.lines ?? [], CAREER_CLUB_TIERS, player, playerAwardGroups),
    [careerData, player, playerAwardGroups]
  );
  const splits = useMemo(() => {
    if (mainTab !== 'splits' || !stats?.contacts) return [];
    return computeSplits(stats.contacts, matches, pid, (cs) => computePlayerStats(cs, 1, {})[pid] ?? null);
  }, [mainTab, stats, matches, pid]);

  if (playerGone) return <GoneNotice what="Player" backTo="/teams" backLabel="Back to Teams" />;
  if (!player) {
    return (
      <div className="flex items-center justify-center h-48">
        <Spinner />
      </div>
    );
  }

  const headerTitle = 'Player Profile';

  // School's main team color (skips white/black/gray when a real color exists) for the
  // ESPN-style header tint + tab underline; null = default Vantage orange.
  const teamColorIds = school?.colors?.length ? school.colors : (team?.team_jersey_color ?? []);
  const teamColorId = teamColorIds.find((c) => !['white', 'black', 'gray'].includes(c)) ?? teamColorIds[0];
  const teamHex = (teamColorId && ORG_COLOR_HEX[teamColorId]) || null;

  return (
    <div>
      <PageHeader
        title={<span className="whitespace-nowrap">{headerTitle}</span>}
        backTo={`/teams/${teamId}`}
        action={
          <TeammateSwitcher
            teamId={tid}
            seasonId={season?.id}
            playerId={pid}
            onGo={(id) => {
              // Same tab and year; replace so Back still returns to the roster.
              // Keep the season on screen: teammates in a past season only have that season's stats.
              const yr = season?.id ?? pickedSeasonId ?? seasonParam;
              navigate(`/teams/${teamId}/players/${id}${yr != null ? `?season=${yr}` : ''}`, { replace: true, state: { tab: mainTab } });
            }}
          />
        }
      />
      <PlayerHero
        player={player}
        teamName={team?.name}
        schoolName={school?.name}
        logoUrl={school?.logo_data_url ?? null}
        teamColor={teamHex}
        commit={commit}
        snapshot={snapshot}
        graduated={isFinalYear(player.year) && player.is_active === false && !player.removed}
        varsity={team?.level === 'varsity'}
        onEditPhoto={() => setPhotoOpen(true)}
      />
      {photoOpen && <PlayerPhotoEditor player={player} user={authSession?.user} onClose={() => setPhotoOpen(false)} />}

      <div className="flex">
        <div className="flex-1 min-w-0">
        <TabBar
          tabs={[
            { value: 'overview',    label: 'Overview'     },
            { value: 'season',      label: 'Stats'        },
            { value: 'bygame',      label: 'Game Log'     },
            { value: 'splits',      label: 'Splits'       },
            { value: 'report_card', label: 'Report Card'   },
            { value: 'awards',      label: 'Awards'        },
          ]}
          active={mainTab}
          onChange={setMainTab}
          espn
          accent={teamHex}
        />
        </div>
        <div className="shrink-0 flex items-center pl-2 pr-3 border-b border-slate-700">
          <PlayerShareButton player={player} teamName={team?.name} schoolName={school?.name} seasonLabel={snapshot?.title}
            commit={commit} keyStats={snapshot?.stats ?? []} highs={overviewHighs} awardCount={feed?.length ?? 0}
            topAward={playerAwardGroups[0] ? { name: playerAwardGroups[0].type.name, year: playerAwardGroups[0].winners[0]?.year } : null} />
        </div>
      </div>

      {mainTab !== 'bygame' && mainTab !== 'awards' && (seasonsWithGames?.length ?? 0) > 1 && (
        <TabBar
          tabs={seasonsWithGames.map(s => ({ value: s.id, label: seasonLabel(s) }))}
          active={season?.id}
          onChange={(id) => { setPickedSeasonId(id); setByGameSeason(null); }}
        />
      )}
      {showingLastSeason && mainTab !== 'awards' && (
        <p className="mx-4 mt-2 text-xs text-slate-400 text-center">
          Showing {seasonLabel(season)} stats until the first {seasonLabel(newestSeason)} game.
        </p>
      )}

      {loading ? (
        <div className="flex items-center justify-center h-48">
          <Spinner />
        </div>
      ) : mainTab === 'overview' ? (
        !stats?.playerRow ? (
          <EmptyState title="No stats yet" description="Record a match to see stats here." />
        ) : (
          <PlayerOverview games={overviewGames} career={careerTable} highs={overviewHighs} careerHighs={careerHighs} feed={feed} onOpenTab={setMainTab} onOpenMatch={openMatch} oppLogos={oppLogos} />
        )
      ) : mainTab === 'splits' ? (
        !stats?.playerRow ? (
          <EmptyState title="No stats yet" description="Record a match to see stats here." />
        ) : (
          <PlayerSplits splits={splits} career={careerTable} />
        )
      ) : mainTab === 'season' ? (
        !stats?.playerRow ? (
          <EmptyState title="No stats yet" description="Record a match to see stats here." />
        ) : (
          <div>
            <TabBar tabs={STAT_TABS} active={statTab} onChange={setStatTab} />

            {statTab === 'serving' && (
              <div className="flex gap-2 px-4 py-2 border-b border-slate-800">
                {[['all', 'All'], ['float', 'Float'], ['top', 'Topspin']].map(([v, label]) => (
                  <button key={v} onClick={() => setServeView(v)} className={chipClass(serveView === v)}>
                    {label}
                  </button>
                ))}
              </div>
            )}

            <div className="px-2 py-3">
              <StatTable
                columns={currentCols}
                rows={statRow}
                totalsRow={projectedRow ?? undefined}
                totalsRowLabel={projectedRow ? `Season Proj (${projectedMatches})` : undefined}
                extraTotalsRows={careerRow ? [{ row: careerRow, label: 'Career Proj' }] : undefined}
              />
              {projectedRow && (
                <p className="px-8 pt-1 text-[10px] text-slate-500">
                  Projected totals = current pace over {projectedMatches} matches ({teamMatchesPlayed} played so far). Adjust in Settings → Personalization.
                </p>
              )}
            </div>
            <PerGameTrendGraph key={`${statTab}-${serveView}`} rows={byGameRows} statTab={statTab} serveView={serveView} initialKey={statParamEntry?.trendKey} />
            {stats.contacts && ['serving', 'attacking', 'setting'].includes(statTab) && (
              <div className="px-2 py-3">
                {statTab === 'serving' && (
                  <ServeReticlePlot contacts={stats.contacts.filter((c) => c.player_id === pid)} serveType={serveView} showPlayerPills={false} />
                )}
                {statTab === 'attacking' && <PlayerShotChartBox usLogo={school?.logo_data_url || null} usLabel={ourShortName(team)} contacts={stats.contacts} playerId={pid} />}
                {statTab === 'setting' && <PlayerShotChartBox usLogo={school?.logo_data_url || null} usLabel={ourShortName(team)} contacts={stats.contacts} playerId={pid} mode="setter" title="Kills Off Sets" />}
              </div>
            )}
          </div>
        )
      ) : mainTab === 'report_card' ? (
        !stats?.playerRow ? (
          <EmptyState title="No stats yet" description="Record a match to see the report card." />
        ) : (
          <PlayerReportCard
            row={stats.playerRow}
            allRows={stats.allRows ?? []}
            teamPoints={stats.teamPoints ?? 0}
            oppPoints={stats.oppPoints ?? 0}
          />
        )
      ) : mainTab === 'bygame' ? (
        // By Game tab
        <div>
        {(seasonsWithGames?.length ?? 0) > 0 && (
          <TabBar
            tabs={[{ value: 'all', label: 'All' }, ...seasonsWithGames.map(s => ({ value: s.id, label: s.year ? String(s.year) : s.name }))]}
            active={byGameSel}
            onChange={setByGameSeason}
          />
        )}
        {byGameLoading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : byGameVisible.length === 0 ? (
          <EmptyState title="No matches" description={byGameSel === season?.id ? 'No matches recorded this season.' : 'This player has no games in this season.'} />
        ) : (
          <div className="overflow-x-auto py-3">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-700">
                  {BY_GAME_COLS.map((c) => (
                    <th
                      key={c.key}
                      onClick={() => tapByGameCol(c.key)}
                      className={`px-2 py-2 font-semibold whitespace-nowrap cursor-pointer select-none ${
                        byGameSort?.key === c.key ? 'text-primary' : 'text-slate-400'
                      } ${BY_GAME_TEXT_COLS.has(c.key) ? 'text-left' : 'text-right'}`}
                    >
                      {c.label}
                      {!BY_GAME_TEXT_COLS.has(c.key) && (
                        byGameSort?.key === c.key
                          ? <span className="ml-1 text-xs">{byGameSort.dir === 'desc' ? '↓' : '↑'}</span>
                          : <span className="ml-1 text-xs text-slate-600">↕</span>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {byGameVisible.map(({ season: gs, rows }) => [
                  byGameSel === 'all' && (
                    <tr key={`hdr-${gs.id}`} className="bg-slate-800/70">
                      <td colSpan={BY_GAME_COLS.length} className="px-2 py-1.5 text-[10px] font-black uppercase tracking-[0.18em] text-white">{gs.year ? String(gs.year) : gs.name}</td>
                    </tr>
                  ),
                  ...sortByGameRows(rows).flatMap((row, i, list) => [
                  !byGameSort && row.playoff && i > 0 && !list[i - 1].playoff && (
                    <tr key={`post-${row._key}`}>
                      <td colSpan={BY_GAME_COLS.length} className="px-2 py-1">
                        <div className="flex items-center gap-2">
                          <span className="flex-1 border-t-2 border-dotted border-slate-500" />
                          <span className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400">Postseason</span>
                          <span className="flex-1 border-t-2 border-dotted border-slate-500" />
                        </div>
                      </td>
                    </tr>
                  ),
                  <tr
                    key={row._key}
                    className={`border-b border-slate-800 ${i % 2 === 0 ? '' : 'bg-slate-900/40'} ${row._key ? 'cursor-pointer hover:bg-slate-800/60' : ''}`}
                    onClick={() => openMatch(row._key)}
                  >
                    {BY_GAME_COLS.map((c) => {
                      const v     = row[c.key];
                      const isLeft = BY_GAME_TEXT_COLS.has(c.key);
                      const tag = highTags[`${row._key}|${c.key}`];
                      return (
                        <td
                          key={c.key}
                          className={`px-2 py-2 tabular-nums ${tag ? 'text-amber-300 font-bold' : 'text-slate-300'} ${isLeft ? 'text-left' : 'text-right'}`}
                        >
                          {c.key === 'date' && row.day && <span className="text-slate-500 mr-1">{row.day}</span>}
                          {c.key === 'opp' && v && v !== '—' && <span className="text-slate-500 font-semibold mr-1">{row.away ? '@' : 'vs'}</span>}
                          {c.key === 'opp' && <TeamLogo src={oppLogos?.get(normOppName(v))} className="h-4 w-auto max-w-[1.5rem] align-[-3px] mr-1.5" />}
                          {c.key === 'result' && v ? (
                            <span className="whitespace-nowrap"><span className={`font-bold ${v === 'W' ? 'text-emerald-400' : 'text-red-400'}`}>{v}</span> ({row.score})</span>
                          ) : v == null ? '—' : c.fmt ? c.fmt(v) : v}
                          {tag && (tag === 'CH' ? '†' : '*')}
                        </td>
                      );
                    })}
                  </tr>,
                  ]),
                ])}
              </tbody>
            </table>
            {Object.keys(highTags).length > 0 && (
              <p className="px-2 pt-2 text-[10px] text-slate-400"><span className="font-bold text-amber-300">*</span> = season high · <span className="font-bold text-amber-300">†</span> = career high</p>
            )}
          </div>
        )}
        </div>
      ) : (
        // Awards tab
        playerAwardGroups.length === 0 && playerRecords.length === 0 && !(recordBoards?.career?.length > 0) && !(Object.values(recordBoards?.doubles?.byStat ?? {}).some(n => n > 0)) && !(recordBoards?.verTiers?.great > 0) && !(recordBoards?.verTiers?.elite > 0) ? (
          recordBoards
            ? <EmptyState title="No awards or records" description="Awards entered in the History page (when the player name matches) and all-time top-10 records will appear here." />
            : <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <div className="px-4 py-5 space-y-6">
            {(() => {
              const mb = recordBoards;
              const milestoneCount = mb ? Object.values(mb.doubles?.byStat ?? {}).reduce((a, n) => a + n, 0) + (mb.doubles?.doubles ?? 0) + (mb.doubles?.triples ?? 0) + (mb.verTiers?.great ?? 0) + (mb.verTiers?.elite ?? 0) : 0;
              const items = [
                ['🏆', playerAwardGroups.reduce((a, g) => a + g.winners.length, 0), 'Awards'],
                ['🥇', playerRecords.length, 'Records'],
                ['💯', (mb?.career?.length ?? 0) + comboClubs(mb?.career).length, 'Club'],
                ['⭐', milestoneCount, 'Milestones'],
              ].filter(([, n]) => n > 0);
              return (
                <div className="space-y-3">
                  {items.length > 0 && (
                    <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 rounded-xl bg-slate-800/60 border border-slate-700/60 px-3 py-2.5">
                      {items.map(([icon, n, name]) => (
                        <span key={name} className="text-xs font-bold text-white whitespace-nowrap"><span className="mr-1">{icon}</span><span className="tabular-nums">{n}</span> <span className="text-slate-400 font-semibold">{name}</span></span>
                      ))}
                    </div>
                  )}
                  <TabBar tabs={AWARDS_FILTERS} active={awardsFilter} onChange={setAwardsFilter} />
                  {awardYears.length > 1 && (awardsFilter === 'all' || awardsFilter === 'awards') && (
                    <TabBar
                      tabs={[{ value: 'all', label: 'All Years' }, ...awardYears.map(y => ({ value: y, label: y }))]}
                      active={awardsYear}
                      onChange={setAwardsYear}
                    />
                  )}
                </div>
              );
            })()}
            {(awardsFilter === 'all' || awardsFilter === 'awards') && playerAwardGroups.length > 0 && (
              <section>
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-white mb-3">Awards</p>
                <div className="grid grid-cols-3 gap-x-3 gap-y-6">
            {playerAwardGroups.flatMap(({ type, winners }) => winners.filter(w => awardsYear === 'all' || String(w.year) === awardsYear).map(w => (
              <div key={w.id} className="flex flex-col items-center text-center min-w-0">
                <div className="relative">
                  <div className="w-16 h-16 rounded-full bg-gradient-to-br from-yellow-200 via-amber-400 to-amber-700 p-[3px] shadow-lg shadow-amber-900/40">
                    <div className="w-full h-full rounded-full bg-gradient-to-br from-amber-300 to-amber-600 border border-amber-200/60 flex items-center justify-center text-2xl">
                      🏆
                    </div>
                  </div>
                  {w.times_won > 1 && (
                    <span className="absolute -top-1 -right-2 text-[10px] font-black px-1.5 py-0.5 rounded-full bg-primary text-white border-2 border-bg tabular-nums">×{w.times_won}</span>
                  )}
                </div>
                <p className="mt-2 text-[11px] font-black uppercase tracking-wide text-white leading-tight line-clamp-2 break-words w-full">{type.name}</p>
                <p className="text-xs font-bold text-amber-300 tabular-nums mt-0.5">{w.year}</p>
                {w.school_year && (
                  <span className={`mt-1 text-[10px] font-bold px-1.5 py-0.5 rounded border ${SCHOOL_YEAR_CLS[w.school_year] ?? 'bg-slate-700/60 text-slate-300 border-slate-600/50'}`}>
                    {w.school_year}
                  </span>
                )}
              </div>
            )))}
                </div>
              </section>
            )}
            {(awardsFilter === 'all' || awardsFilter === 'records') && playerRecords.length > 0 && (
              <section>
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-white mb-3">Records</p>
                <div className="space-y-5">
                {['match', 'season', 'career'].map(tab => {
                  const recs = playerRecords.filter(r => r.tab === tab);
                  if (!recs.length) return null;
                  return (
                <div key={tab}>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400 mb-3">{recs[0].tabLabel}</p>
                <div className="grid grid-cols-3 gap-x-3 gap-y-6">
                  {recs.map(r => {
                    const tier = r.rank === 1
                      ? { ring: 'from-yellow-200 via-amber-400 to-amber-700', face: 'from-amber-300 to-amber-600 border-amber-200/60', shadow: 'shadow-amber-900/40', text: 'text-amber-950' }
                      : r.rank <= 3
                        ? { ring: 'from-slate-100 via-slate-300 to-slate-500', face: 'from-slate-200 to-slate-400 border-white/60', shadow: 'shadow-slate-900/40', text: 'text-slate-900' }
                        : { ring: 'from-orange-200 via-orange-500 to-orange-800', face: 'from-orange-400 to-orange-700 border-orange-200/50', shadow: 'shadow-orange-950/40', text: 'text-orange-950' };
                    return (
                      <div key={r.key} className="flex flex-col items-center text-center min-w-0">
                        <div className={`w-16 h-16 rounded-full bg-gradient-to-br ${tier.ring} p-[3px] shadow-lg ${tier.shadow}`}>
                          <div className={`relative overflow-hidden w-full h-full rounded-full bg-gradient-to-br ${tier.face} border flex items-center justify-center leading-none ${tier.text}`}>
                            {school?.logo_data_url && (tab === 'season' || tab === 'career') && (
                              // Faded school logo stamped behind the rank (season + career records only).
                              <img src={school.logo_data_url} alt="" aria-hidden="true" className="absolute inset-0 m-auto w-[78%] h-[78%] object-contain opacity-25 pointer-events-none" />
                            )}
                            <span className="relative text-xl font-black tabular-nums">#{r.rank}</span>
                          </div>
                        </div>
                        <p className="mt-2 text-[11px] font-black uppercase tracking-wide text-white leading-tight line-clamp-2 break-words w-full">{r.label}</p>
                        <p className="text-xs font-bold text-amber-300 tabular-nums mt-0.5">{r.value}</p>
                        <p className="text-[10px] text-slate-400 leading-tight mt-0.5 line-clamp-2 break-words w-full">
                          {r.year}{r.year && r.opp && ' · '}{r.opp && <>{r.away ? '@' : 'vs'} <TeamLogo src={oppLogos?.get(normOppName(r.opp))} className="h-3.5 w-auto max-w-[1.25rem] align-[-3px] mx-0.5" />{r.opp}</>}
                        </p>
                      </div>
                    );
                  })}
                </div>
                </div>
                  );
                })}
                </div>
              </section>
            )}
            {(awardsFilter === 'all' || awardsFilter === 'career') && recordBoards?.career?.length > 0 && (
              <section>
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-white mb-3">Career Club</p>
                <div className="grid grid-cols-3 gap-x-3 gap-y-6">
                  {recordBoards.career.map(c => {
                    const tier = careerTierStyle(c.level);
                    return (
                      <div key={c.stat} className="flex flex-col items-center text-center min-w-0">
                        <div className={`w-16 h-16 rounded-full bg-gradient-to-br ${tier.ring} p-[3px] shadow-lg ${tier.shadow}`}>
                          <div className={`w-full h-full rounded-full bg-gradient-to-br ${tier.face} border flex items-center justify-center leading-none ${tier.text}`}>
                            <span className="text-lg font-black tabular-nums">{c.threshold.toLocaleString()}</span>
                          </div>
                        </div>
                        <p className="mt-2 text-[11px] font-black uppercase tracking-wide text-white leading-tight w-full">{CAREER_STAT_NAME[c.stat]}</p>
                        <p className="text-[10px] font-bold text-slate-300 leading-tight mt-0.5">{tier.name}</p>
                        <p className="text-[10px] text-slate-400 leading-tight mt-0.5 tabular-nums">{Math.round(c.total).toLocaleString()}{c.next ? ` · next ${c.next.toLocaleString()}` : ''}</p>
                      </div>
                    );
                  })}
                  {comboClubs(recordBoards.career).map(c => (
                    <div key={c.key} className="flex flex-col items-center text-center min-w-0">
                      <div className="w-16 h-16 rounded-full bg-gradient-to-br from-emerald-100 via-amber-300 to-emerald-700 p-[3px] shadow-lg shadow-emerald-900/50">
                        <div className="w-full h-full rounded-full bg-gradient-to-br from-emerald-700 to-emerald-950 border border-amber-200/60 flex items-center justify-center leading-none text-amber-200">
                          <span className="text-[13px] font-black tabular-nums">{c.label.replace(' Club', '')}</span>
                        </div>
                      </div>
                      <p className="mt-2 text-[11px] font-black uppercase tracking-wide text-white leading-tight w-full">{c.label}</p>
                      <p className="text-[10px] text-slate-400 leading-tight mt-0.5">{c.note}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}
            {(awardsFilter === 'all' || awardsFilter === 'milestones') && (Object.values(recordBoards?.doubles?.byStat ?? {}).some(n => n > 0) || recordBoards?.verTiers?.great > 0 || recordBoards?.verTiers?.elite > 0) && (
              <section>
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-white mb-3">Milestones</p>
                <div className="grid grid-cols-3 gap-x-3 gap-y-6">
                  {[
                    ...[['k', 'Kills'], ['ace', 'Aces'], ['blk', 'Blocks'], ['ast', 'Assists'], ['dig', 'Digs']].map(([k, name]) => (
                      { key: `ten-${k}`, label: `10+ ${name}`, count: recordBoards.doubles.byStat[k], note: 'in a match', ring: 'from-emerald-200 via-emerald-400 to-emerald-700', face: 'from-emerald-300 to-emerald-600 border-emerald-200/60', shadow: 'shadow-emerald-900/40', text: 'text-emerald-950' }
                    )),
                    { key: 'dd', label: 'Double-Doubles', count: recordBoards.doubles.doubles, note: '10+ in two stats', ring: 'from-sky-200 via-sky-400 to-sky-700', face: 'from-sky-300 to-sky-600 border-sky-200/60', shadow: 'shadow-sky-900/40', text: 'text-sky-950' },
                    { key: 'td', label: 'Triple-Doubles', count: recordBoards.doubles.triples, note: '10+ in three stats', ring: 'from-fuchsia-200 via-fuchsia-400 to-fuchsia-700', face: 'from-fuchsia-300 to-fuchsia-600 border-fuchsia-200/60', shadow: 'shadow-fuchsia-900/40', text: 'text-fuchsia-950' },
                    { key: 'great', label: 'GREAT VER', count: recordBoards.verTiers.great, note: 'VER 4.50–6.99', ring: 'from-violet-200 via-violet-400 to-violet-700', face: 'from-violet-300 to-violet-600 border-violet-200/60', shadow: 'shadow-violet-900/40', text: 'text-violet-950' },
                    { key: 'elite', label: 'ELITE VER', count: recordBoards.verTiers.elite, note: 'VER 7.00+', ring: 'from-cyan-100 via-cyan-300 to-cyan-600', face: 'from-cyan-200 to-cyan-500 border-cyan-100/60', shadow: 'shadow-cyan-900/40', text: 'text-cyan-950' },
                  ].filter(m => m.count > 0).map(m => (
                    <div key={m.key} className="flex flex-col items-center text-center min-w-0">
                      <div className={`w-16 h-16 rounded-full bg-gradient-to-br ${m.ring} p-[3px] shadow-lg ${m.shadow}`}>
                        <div className={`w-full h-full rounded-full bg-gradient-to-br ${m.face} border flex items-center justify-center leading-none ${m.text}`}>
                          <span className="text-xl font-black tabular-nums">×{m.count}</span>
                        </div>
                      </div>
                      <p className="mt-2 text-[11px] font-black uppercase tracking-wide text-white leading-tight line-clamp-2 break-words w-full">{m.label}</p>
                      <p className="text-[10px] text-slate-400 leading-tight mt-0.5">{m.note}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )
      )}
    </div>
  );
}
