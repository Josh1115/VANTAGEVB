import { totalPoints } from '../stats/setPoints';
import { NextSetPrompt } from '../components/match/NextSetPrompt';
import { needsNextSetChoice } from '../stats/matchSettle';
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { weekdayOf } from '../utils/playerProfile';
import { useLogoColor, opponentColor } from '../utils/logoColor';
import { ourShortName } from '../utils/teamLabel';
import { accentHex } from '../hooks/useSettingsStorage';
import { useTrimmedLogo } from '../utils/trimLogo';
import { findMatchOpponent } from '../utils/shrinkLogo';
import { useParams, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { useOurSeed } from '../hooks/useOurSeed';
import { computeMatchStats,
         computeMatchPlayers, computeOppDisplayStats, computePlayerStats, computeTeamStats, computeRotationStats, computePointQuality, computePointGaps,
         computeServeZoneStats, computeISvsOOS, computeTransitionAttack,
         computeServingPoints, computeRunsByRotation,
         computePQ, computeSetWinProb, computeMatchWinProb, playedTo15, countSetsTracked,
         aggregateXKTeamStats, computeWinCorrelation, pickMetricVal,
         computeTimeoutEffectiveness } from '../stats/engine';
import { TeamTotalsStrip } from '../components/stats/TeamTotalsStrip';
import { getRalliesForMatch, getRalliesForMatches, findOrCreateOpponent, getContactsForMatches, getSetsByPlayer } from '../stats/queries';
// Export code (PDF/CSV libraries) loads only when a download is tapped.
const loadExport = () => import('../stats/export');
import { fmtHitting, fmtPassRating, fmtPct, fmtCount, fmtDate } from '../stats/formatters';
import { ROTATION_COLS, ROTATION_STAT_KEYS, withMinMax, SERVING_COLS, TAB_COLUMNS, ISOOS_COLS, ISOOS_STAT_KEYS, TRANS_COLS, TRANS_STAT_KEYS, RUN_COLS, RUN_STAT_KEYS } from '../stats/columns';
import { PageHeader } from '../components/layout/PageHeader';
import { TabBar } from '../components/ui/Tab';
import { Button } from '../components/ui/Button';
import { Spinner } from '../components/ui/Spinner';
import { StatTable } from '../components/stats/StatTable';
import { timeoutVsNormal } from '../stats/sampleNotes';
import { ServeReticlePlot } from '../components/stats/ServeReticlePlot';
import { ShotChartPanel } from '../components/stats/AttackShotChart';
import { RotationSpotlight } from '../components/stats/RotationSpotlight';
import { inSystemLabels, unratedNote } from '../stats/inSystem';
import { PointQualityPanel } from '../components/stats/PointQualityPanel';
import { RotationRadarChart } from '../components/charts/RotationRadarChart';
import { CourtHeatMap } from '../components/charts/CourtHeatMap';
import { RotationBarChart } from '../components/charts/RotationBarChart';
import { SideoutPieChart } from '../components/charts/SideoutPieChart';
import { SubToggle } from '../components/stats/SubToggle';
import { SetDistByRotationPanel } from '../components/stats/panels/SetDistByRotationPanel';
import { SetTrendsChart } from '../components/stats/SetTrendsChart';
import { RallyHistogram } from '../components/stats/RallyHistogram';
import { PlayerComparison } from '../components/stats/PlayerComparison';
import { TeamComparison } from '../components/stats/TeamComparison';
import { ReviseSetModal } from '../components/match/ReviseSetModal';
import { BoxScoreEntryModal } from '../components/match/BoxScoreEntryModal';
import { VideoCorrectionsModal } from '../components/match/VideoCorrectionsModal';
import { Modal } from '../components/ui/Modal';
import { TrialUnlockedModal } from '../components/match/TrialUnlockedModal';
import { usePlan } from '../hooks/usePlan';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { getMaxPrepsTeamId, maxPrepsProblems, withNoStatPlayers } from '../utils/maxPreps';
import { FORMAT, MATCH_STATUS, ORG_COLOR_HEX } from '../constants';
import { STORAGE_KEYS, getPlayoffLabel } from '../utils/storage';
import { matchDateISO, todayLocalDateStr } from '../utils/matchDate';
import { setScoreFlow, matchScoreFlow, setsLabel } from '../stats/scoreFlow';
import { TeamLogo } from '../components/shared/TeamLogo';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine,
  ResponsiveContainer,
} from 'recharts';
import { matchResult, isLoss } from '../utils/matchResult';

// Zone layout (server's perspective, top = back row)
//   [1, 6, 5]
//   [2, 3, 4]
const ZONE_ROWS = [[1, 6, 5], [2, 3, 4]];

function ServeZoneGrid({ zones }) {
  const total = Object.values(zones).reduce((s, z) => s + z.sa, 0);
  if (!total) return null;
  return (
    <div className="mt-4">
      <p className="text-xs text-slate-400 mb-2 font-semibold uppercase tracking-wide">Serve Zone Distribution</p>
      <div className="grid grid-rows-2 gap-1">
        {ZONE_ROWS.map((row, ri) => (
          <div key={ri} className="grid grid-cols-3 gap-1">
            {row.map((z) => {
              const s = zones[z];
              const pct = total ? Math.round(s.sa / total * 100) : 0;
              const intensity = Math.min(pct / 40, 1); // saturate at 40%
              return (
                <div
                  key={z}
                  className="rounded-lg p-2 text-center relative overflow-hidden"
                  style={{ background: `rgba(232,83,11,${0.05 + intensity * 0.35})`, border: '1px solid rgba(232,83,11,0.2)' }}
                >
                  <div className="text-[10px] text-slate-400 font-bold">Z{z}</div>
                  <div className="text-base font-black text-white">{s.sa}</div>
                  <div className="text-[9px] text-slate-400">{pct}%</div>
                  {s.ace > 0 && <div className="text-[9px] text-yellow-400">{s.ace} ACE</div>}
                  {s.se  > 0 && <div className="text-[9px] text-red-400">{s.se} ERR</div>}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Win Probability Timeline ─────────────────────────────────────────────────

function buildWinProbTimeline(rallies, sets, format, historicalPQ = null, lastSetScore = 15) {
  if (!rallies?.length || !sets?.length) return [];
  const { p, q }    = computePQ(rallies, historicalPQ?.p, historicalPQ?.q);
  const setsToWin   = format === FORMAT.BEST_OF_3 ? 2 : 3;
  const decidingNum = format === FORMAT.BEST_OF_3 ? 3 : 5;
  // Average win prob for a regular future set (both possible serve starts)
  const pFutureSet  = (computeSetWinProb(p, q, 0, 0, 'us', false) +
                       computeSetWinProb(p, q, 0, 0, 'them', false)) / 2;
  // Separate estimate for the deciding set (to 15, unless this match plays it to 25)
  const shortLast   = playedTo15(sets.find((s) => s.set_number === decidingNum), lastSetScore);
  const pDeciderSet = (computeSetWinProb(p, q, 0, 0, 'us', shortLast) +
                       computeSetWinProb(p, q, 0, 0, 'them', shortLast)) / 2;

  const sortedSets  = [...sets].sort((a, b) => a.set_number - b.set_number);
  const rallysBySet = new Map();
  for (const r of rallies) {
    if (!rallysBySet.has(r.set_id)) rallysBySet.set(r.set_id, []);
    rallysBySet.get(r.set_id).push(r);
  }

  const points = [];
  let ourSets = 0, oppSets = 0, x = 0;

  for (const set of sortedSets) {
    const setRallies = (rallysBySet.get(set.id) ?? []).sort((a, b) => a.rally_number - b.rally_number);
    if (!setRallies.length) continue;
    const isDecider = shortLast && set.set_number === decidingNum;
    let s1 = 0, s2 = 0;

    for (const rally of setRallies) {
      const sp  = computeSetWinProb(p, q, s1, s2, rally.serve_side, isDecider);
      const mp  = computeMatchWinProb(sp, pFutureSet, ourSets, oppSets, setsToWin, pDeciderSet);
      points.push({ x, pct: Math.round(mp * 100), set: set.set_number });
      x++;
      // Guard against malformed point_winner — only count explicit 'us'/'them' values
      if (rally.point_winner === 'us') s1++;
      else if (rally.point_winner === 'them') s2++;
    }
    // Use the set record's authoritative scores and status rather than rally-reconstructed
    // tallies — rally writes are best-effort and can be missing if the DB write failed.
    if (set.status === 'complete') {
      if (set.our_score > set.opp_score) ourSets++;
      else oppSets++;
      // Add a terminal data point once the match result is decided
      if (ourSets >= setsToWin || oppSets >= setsToWin) {
        points.push({ x, pct: ourSets >= setsToWin ? 100 : 0, set: set.set_number });
        break;
      }
    }
  }

  return points;
}

function WinProbChart({ rawRallies, sets, format, historicalPQ, lastSetScore }) {
  const data = useMemo(
    () => buildWinProbTimeline(rawRallies, sets, format, historicalPQ, lastSetScore),
    [rawRallies, sets, format, historicalPQ, lastSetScore]
  );

  if (data.length < 2) {
    return <p className="text-center text-slate-500 text-sm py-8">Not enough rally data</p>;
  }

  // Find set boundaries for reference lines
  const setBoundaries = [];
  let prev = data[0]?.set;
  for (const d of data) {
    if (d.set !== prev) { setBoundaries.push(d.x); prev = d.set; }
  }

  return (
    <div>
      <p className="text-xs text-slate-400 font-semibold uppercase tracking-wide mb-3">Match Win Probability</p>
      <ResponsiveContainer width="100%" height={180}>
        <LineChart data={data} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
          <XAxis dataKey="x" hide />
          <YAxis domain={[0, 100]} ticks={[25, 50, 75]} tick={{ fill: '#64748b', fontSize: 10 }} tickFormatter={v => `${v}%`} />
          <ReferenceLine y={50} stroke="#334155" strokeDasharray="4 4" />
          {setBoundaries.map(x => (
            <ReferenceLine key={x} x={x} stroke="#334155" strokeDasharray="2 4" label={{ value: `S${data.find(d => d.x === x)?.set}`, fill: '#475569', fontSize: 9, position: 'insideTopLeft' }} />
          ))}
          <Tooltip
            contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, fontSize: 12 }}
            formatter={(val) => [`${val}%`, 'Win Prob']}
            labelFormatter={() => ''}
          />
          <Line
            type="monotone" dataKey="pct" stroke={accentHex()} strokeWidth={2} dot={false}
            activeDot={{ r: 3, fill: accentHex() }}
          />
        </LineChart>
      </ResponsiveContainer>
      <div className="flex justify-between text-[10px] text-slate-500 mt-1 px-1">
        <span>Start</span><span>End</span>
      </div>
    </div>
  );
}

function MiniTable({ cols, rows }) {
  const [sortKey, setSortKey] = useState(cols[1]?.key ?? cols[0].key);
  const [desc,    setDesc]    = useState(true);
  if (!rows.length) return null;
  const dataRows  = rows.filter(r => !r.isTotal);
  const totalRows = rows.filter(r =>  r.isTotal);
  const sorted = [...dataRows].sort((a, b) => {
    if (sortKey === 'name') return desc
      ? (b.name ?? '').localeCompare(a.name ?? '')
      : (a.name ?? '').localeCompare(b.name ?? '');
    const av = a[sortKey] ?? -Infinity, bv = b[sortKey] ?? -Infinity;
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
              <th key={c.key} onClick={() => handleSort(c.key)}
                className={`px-2 py-1.5 font-semibold whitespace-nowrap cursor-pointer select-none ${c.key === 'name' ? 'text-left' : 'text-right'} ${sortKey === c.key ? 'text-primary' : 'text-slate-400'}`}>
                {c.label}{sortKey === c.key && <span className="ml-0.5 text-[10px]">{desc ? '↓' : '↑'}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row, i) => (
            <tr key={row.rot} className={`border-b border-slate-800/60 ${i % 2 !== 0 ? 'bg-slate-900/30' : ''}`}>
              {cols.map((c) => (
                <td key={c.key} className={`px-2 py-1.5 tabular-nums text-slate-300 ${c.key === 'name' ? 'text-left' : 'text-right'}`}>
                  {c.fmt ? c.fmt(row[c.key]) : (row[c.key] ?? '—')}
                </td>
              ))}
            </tr>
          ))}
          {totalRows.map(row => (
            <tr key={row.rot} className="border-t border-slate-600 font-semibold text-white">
              {cols.map((c) => (
                <td key={c.key} className={`px-2 py-1.5 tabular-nums ${c.key === 'name' ? 'text-left' : 'text-right'}`}>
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

const TABS = [
  { value: 'scoring',   label: 'Scoring'   },
  { value: 'report',    label: 'Report'    },
  { value: 'insights',  label: 'Insights' },
  { value: 'rotation',  label: 'Rotation'  },
  { value: 'serving',   label: 'Serving'   },
  { value: 'passing',   label: 'Passing'   },
  { value: 'attacking', label: 'Attacking' },
  { value: 'setting',   label: 'Setting'   },
  { value: 'blocking',  label: 'Blocking'  },
  { value: 'defense',   label: 'Defense'   },
  { value: 'ver',       label: 'VER'       },
  { value: 'compare',   label: 'Compare'   },
];
const TAB_VALUES = TABS.map(t => t.value);

// ── Report card helpers ───────────────────────────────────────────────────────

function letterGrade(value, thresholds) {
  // thresholds: [A_min, B_min, C_min, D_min] — descending
  if (value == null) return { grade: '—', color: 'text-slate-500' };
  const [a, b, c, d] = thresholds;
  if (value >= a) return { grade: 'A', color: 'text-emerald-400' };
  if (value >= b) return { grade: 'B', color: 'text-lime-400'    };
  if (value >= c) return { grade: 'C', color: 'text-yellow-400'  };
  if (value >= d) return { grade: 'D', color: 'text-orange-400'  };
  return              { grade: 'F', color: 'text-red-400'       };
}

const GRADE_COLOR = { A: 'bg-emerald-900/40 border-emerald-700/40', B: 'bg-lime-900/40 border-lime-700/40', C: 'bg-yellow-900/40 border-yellow-700/40', D: 'bg-orange-900/40 border-orange-700/40', F: 'bg-red-900/40 border-red-700/40', '—': 'bg-slate-800 border-slate-700' };

// ── Match Notes ──────────────────────────────────────────────────────────────

function MatchNotes({ matchId, initialNotes }) {
  const [notes, setNotes] = useState(initialNotes ?? '');
  const timerRef = useRef(null);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  function handleChange(e) {
    const v = e.target.value;
    setNotes(v);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      db.matches.update(matchId, { notes: v });
    }, 600);
  }

  const [open, setOpen] = useState(false);
  if (!open) {
    // Collapsed: one-line bar; shows the first line of saved notes as a preview.
    const preview = notes.trim().split('\n')[0];
    return (
      <button
        onClick={() => setOpen(true)}
        className="mt-3 w-full flex items-center gap-2 bg-surface border border-slate-700 rounded-xl px-3 py-2 text-sm text-left hover:border-slate-500"
      >
        <span className="font-semibold text-slate-300 shrink-0">📝 Coach Notes:</span>
        <span className={`truncate ${preview ? 'text-slate-200' : 'text-slate-500'}`}>{preview || 'tap to open'}</span>
      </button>
    );
  }
  return (
    <div className="mt-3">
      <div className="flex items-center justify-between mb-1">
        <label className="text-xs text-slate-400 font-medium">Coach Notes</label>
        <button onClick={() => setOpen(false)} className="text-xs font-semibold text-primary">Done</button>
      </div>
      <textarea
        autoFocus
        value={notes}
        onChange={handleChange}
        placeholder="Add notes about this match…"
        className="w-full bg-surface border border-slate-700 rounded-xl px-3 py-2 text-sm text-white placeholder-slate-500 resize-none focus:outline-none focus:border-primary/60 transition-colors"
        rows={3}
      />
    </div>
  );
}

// ── Score Timeline Chart ─────────────────────────────────────────────────────

// Hover pop-up: each side's logo (or name when no logo is uploaded) + score.
function ScoreTip({ active, payload, teamName, opponentName, ourLogo, oppLogo }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const side = (logo, name, val, color) => (
    <div className="flex items-center gap-2">
      {logo
        ? <TeamLogo src={logo} className="h-5 w-auto max-w-[2rem]" />
        : <span className="text-xs" style={{ color }}>{name}</span>}
      <span className="font-bold tabular-nums" style={{ color }}>{val}</span>
    </div>
  );
  return (
    <div className="rounded-lg px-3 py-2 space-y-1" style={{ background: '#1e293b', border: '1px solid #334155' }}>
      {side(ourLogo, teamName || 'Us', row.us, accentHex())}
      {side(oppLogo, opponentName || 'Opp', row.opp, '#cbd5e1')}
    </div>
  );
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function FlowBox({ label, value, sub }) {
  return (
    <div className="bg-slate-800 rounded-lg px-2 py-2 text-center">
      <p className="text-xs text-slate-400 font-bold uppercase tracking-wider">{label}</p>
      <p className="text-2xl font-bold text-slate-100 tabular-nums">{value}</p>
      {sub && <p className="text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

function SetScoreChart({ setData, setLabel, teamName, opponentName, ourLogo = null, oppLogo = null, maxScore = 0, flow = null }) {
  const yMax = Math.max(25, maxScore + 2);
  const yTicks = [];
  for (let t = 5; t <= yMax; t += 5) yTicks.push(t);
  return (
    <div>
      <p className="text-xs text-slate-500 font-bold uppercase tracking-wider mb-1">{setLabel}</p>
      <ResponsiveContainer width="100%" height={130}>
        <LineChart data={setData} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#334155" vertical={false} />
          <XAxis dataKey="x" hide />
          <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} domain={[0, yMax]} ticks={yTicks} interval={0} allowDecimals={false} />
          <Tooltip content={<ScoreTip teamName={teamName} opponentName={opponentName} ourLogo={ourLogo} oppLogo={oppLogo} />} />
          <Line type="monotone" dataKey="us"  stroke={accentHex()} strokeWidth={2} dot={false} name="us" />
          <Line type="monotone" dataKey="opp" stroke="#94a3b8" strokeWidth={2} dot={false} name="opp" />
        </LineChart>
      </ResponsiveContainer>
      {flow && (
        <p className="text-[11px] text-slate-500 mt-0.5 text-center">
          {plural(flow.leadChanges, 'lead change')} · {plural(flow.ties, 'tie')}
          {flow.maxLead > 0 && ` · led by ${flow.maxLead}`}
          {flow.maxDeficit > 0 && ` · trailed by ${flow.maxDeficit}`}
        </p>
      )}
    </div>
  );
}

function ScoreTimeline({ rawRallies, sets, teamName, opponentName, ourLogo = null, oppLogo = null }) {
  const setCharts = useMemo(() => {
    if (!rawRallies?.length || !sets?.length) return [];
    return [...sets]
      .filter(s => s.status !== 'scheduled')
      .sort((a, b) => a.set_number - b.set_number)
      .map(set => {
        const setRallies = rawRallies
          .filter(r => r.set_id === set.id)
          .sort((a, b) => a.rally_number - b.rally_number);
        if (!setRallies.length) return null;

        const pts = [{ x: 0, us: 0, opp: 0 }];
        let us = 0, opp = 0;
        for (const r of setRallies) {
          if (r.point_winner === 'us') us++;
          else opp++;
          pts.push({ x: pts.length, us, opp });
        }
        const maxScore = Math.max(...pts.map(d => Math.max(d.us, d.opp)), 1);
        return { set, pts, maxScore, flow: setScoreFlow(pts) };
      })
      .filter(Boolean);
  }, [rawRallies, sets]);

  const totals = useMemo(
    () => matchScoreFlow(setCharts.map(c => ({ setNumber: c.set.set_number, flow: c.flow }))),
    [setCharts],
  );

  if (!setCharts.length) return <p className="text-slate-500 text-sm text-center py-4">No rally data yet.</p>;

  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-400 font-medium uppercase tracking-wider">Score Timeline</p>
      <div className="flex gap-4 mb-1">
        <span className="flex items-center gap-1 text-xs text-slate-400">
          <span className="inline-block w-4 h-0.5 bg-primary rounded" />
          <TeamLogo src={ourLogo} className="h-4 w-auto max-w-[1.5rem]" />
          {teamName || 'Us'}
        </span>
        <span className="flex items-center gap-1 text-xs text-slate-400">
          <span className="inline-block w-4 h-0.5 bg-slate-400 rounded" />
          <TeamLogo src={oppLogo} className="h-4 w-auto max-w-[1.5rem]" />
          {opponentName || 'Opp'}
        </span>
      </div>
      {setCharts.map(({ set, pts, maxScore, flow }) => (
        <SetScoreChart
          key={set.id}
          setData={pts}
          setLabel={`Set ${set.set_number}`}
          teamName={teamName}
          opponentName={opponentName}
          ourLogo={ourLogo}
          oppLogo={oppLogo}
          maxScore={maxScore}
          flow={flow}
        />
      ))}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
        <FlowBox label="Lead Changes" value={totals.leadChanges} />
        <FlowBox label="Ties" value={totals.ties} />
        <FlowBox label="Biggest Lead" value={totals.maxLead > 0 ? `+${totals.maxLead}` : '—'} sub={setsLabel(totals.maxLeadSets)} />
        <FlowBox label="Biggest Deficit" value={totals.maxDeficit > 0 ? `−${totals.maxDeficit}` : '—'} sub={setsLabel(totals.maxDeficitSets)} />
      </div>
    </div>
  );
}

// ── Share Card ───────────────────────────────────────────────────────────────

const SHARE_ORANGE_START = '#f2650f';
const SHARE_ORANGE_END   = '#d94e05';
const SHARE_WIN          = '#34d67a';
const SHARE_LOSS         = '#f2545b';
const SHARE_WHITE        = '#f4f5f7';

const ShareCard = ({ cardRef, match, sets, stats, teamColors, seasonRecord, playerNames, oppLogo = null }) => {
  if (!match || !stats) return null;

  const completedSets = (sets ?? []).filter(s => s.status === 'complete');
  const homeTeamName = teamColors?.orgName ?? 'Home';

  // Top performers from player stats
  const topPerformers = (() => {
    const ps = stats.players ?? {};
    const entries = Object.entries(ps);
    const getName = pid => playerNames?.[pid] ?? `#${pid}`;
    const best = (fn) => {
      const sorted = entries.map(([pid, s]) => ({ pid, val: fn(s) })).filter(e => e.val > 0);
      sorted.sort((a, b) => b.val - a.val);
      return sorted[0] ?? null;
    };
    const rows = [
      { label: 'KILLS', entry: best(s => s.k   ?? 0) },
      { label: 'ACES',  entry: best(s => s.ace  ?? 0) },
      { label: 'DIGS',  entry: best(s => s.dig  ?? 0) },
      { label: 'BLKS',  entry: best(s => s.blk ?? 0) },
      { label: 'AST',   entry: best(s => s.ast  ?? 0) },
    ];
    return rows.filter(r => r.entry !== null).map(r => ({
      label: r.label, name: getName(r.entry.pid), val: r.entry.val,
    }));
  })();

  return (
    <div
      ref={cardRef}
      style={{
        position: 'absolute', left: '-9999px', top: 0,
        width: 480,
        borderRadius: 14,
        background: 'linear-gradient(180deg, #0e121a 0%, #05070b 100%)',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        color: SHARE_WHITE,
        border: '1px solid rgba(255,255,255,0.07)',
        boxShadow: '0 24px 60px -20px rgba(0,0,0,0.6), 0 1px 0 rgba(255,255,255,0.05) inset',
        overflow: 'hidden',
      }}
    >
      {/* Top bar */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '11px 18px',
        background: `linear-gradient(90deg, ${SHARE_ORANGE_START} 0%, ${SHARE_ORANGE_END} 100%)`,
      }}>
        <div style={{ fontSize: 12, fontWeight: 400, letterSpacing: '0.08em', color: '#fff' }}>MATCH SUMMARY</div>
      </div>

      <div style={{ padding: '16px 20px 18px' }}>
        {/* Teams, date, result, record */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, marginBottom: 16, textAlign: 'center' }}>
          <div style={{ fontSize: 20, fontWeight: 900, letterSpacing: '-0.02em' }}>
            {teamColors?.logoDataUrl && <img src={teamColors.logoDataUrl} alt="" style={{ display: 'inline-block', height: 22, width: 'auto', maxWidth: 40, objectFit: 'contain', verticalAlign: 'middle', marginRight: 6 }} />}
            <span style={{ color: '#dfe2e8' }}>{homeTeamName}</span>
            <span style={{ fontSize: 13, color: '#7d8494', fontWeight: 700, margin: '0 5px' }}>{match.location === 'away' ? '@' : 'vs.'}</span>
            {oppLogo && <img src={oppLogo} alt="" style={{ display: 'inline-block', height: 22, width: 'auto', maxWidth: 40, objectFit: 'contain', verticalAlign: 'middle', marginRight: 6 }} />}
            <span>{match.opponent_name ?? 'Opponent'}</span>
          </div>
          <div style={{ fontSize: 10.5, color: SHARE_ORANGE_START, fontWeight: 400, fontVariantNumeric: 'tabular-nums' }}>
            {match.date ? fmtDate(match.date) : ''}{match.location ? ` · ${match.location}` : ''}
          </div>
          <div style={{
            fontSize: 27, fontWeight: 400, lineHeight: 0.85, fontVariantNumeric: 'tabular-nums',
            letterSpacing: '-0.02em', marginTop: 3, color: { W: SHARE_WIN, L: SHARE_LOSS, T: '#dfe2e8' }[matchResult(match).label],
            textShadow: { W: '0 0 22px rgba(52,214,122,0.35)', L: '0 0 22px rgba(242,84,91,0.35)', T: 'none' }[matchResult(match).label],
          }}>
            {matchResult(match).label}
          </div>
          <div style={{ fontSize: 18, fontWeight: 400, color: '#dfe2e8', fontVariantNumeric: 'tabular-nums', marginTop: 2 }}>
            {match.our_sets_won ?? 0}–{match.opp_sets_won ?? 0}
          </div>
          {seasonRecord && (
            <div style={{ fontSize: 11, color: '#9498a1', marginTop: 6 }}>
              Record <b style={{ color: SHARE_WHITE, fontWeight: 400, fontVariantNumeric: 'tabular-nums' }}>{seasonRecord.w}–{seasonRecord.l}</b>
            </div>
          )}
        </div>

        {/* Set score boxes */}
        <div style={{
          display: 'grid', gridTemplateColumns: `repeat(${completedSets.length || 1}, 1fr)`, gap: 1,
          background: 'rgba(255,255,255,0.06)', borderRadius: 8, overflow: 'hidden', marginBottom: 20,
        }}>
          {completedSets.map(s => {
            const sw = s.our_score > s.opp_score;
            return (
              <div key={s.id} style={{ background: '#10141c', padding: '0 0 9px', textAlign: 'center' }}>
                <div style={{ height: 3, marginBottom: 7, background: sw ? SHARE_WIN : SHARE_LOSS }} />
                <div style={{ fontSize: 8.5, color: '#5c6270', letterSpacing: '0.1em', marginBottom: 3 }}>SET {s.set_number}</div>
                <div style={{ fontSize: 14, fontWeight: 400, fontVariantNumeric: 'tabular-nums', color: sw ? SHARE_WIN : SHARE_LOSS }}>
                  {s.our_score}–{s.opp_score}
                </div>
              </div>
            );
          })}
        </div>

        {/* Top performers */}
        {topPerformers.length > 0 && (
          <>
            <div style={{
              textAlign: 'center', fontSize: 9.5, fontWeight: 400, letterSpacing: '0.16em',
              textTransform: 'uppercase', color: SHARE_ORANGE_START, marginBottom: 11,
            }}>
              Top Performers
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 18 }}>
              {topPerformers.map(({ label, name, val }) => (
                <div key={label} style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', alignItems: 'center', fontSize: 12 }}>
                  <div style={{ textAlign: 'center', color: SHARE_ORANGE_START, fontWeight: 400, fontSize: 10, letterSpacing: '0.05em' }}>{label}</div>
                  <div style={{ textAlign: 'center', fontWeight: 700, color: '#eef0f3', textTransform: 'uppercase' }}>{name}</div>
                  <div style={{ textAlign: 'center', fontWeight: 400, fontSize: 16, color: SHARE_ORANGE_START, fontVariantNumeric: 'tabular-nums' }}>{val}</div>
                </div>
              ))}
            </div>
          </>
        )}

        {/* Team stats */}
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)',
          background: 'rgba(255,255,255,0.03)', borderRadius: 8, border: '1px solid rgba(255,255,255,0.06)', overflow: 'hidden',
        }}>
          {[
            { label: 'HIT%', val: fmtHitting(stats.team.hit_pct) },
            { label: 'K%',   val: fmtPct(stats.team.k_pct)       },
            { label: 'SRV%', val: fmtPct(stats.team.si_pct)      },
            { label: 'ACE%', val: fmtPct(stats.team.ace_pct)     },
            { label: 'APR',  val: fmtPassRating(stats.team.apr)  },
          ].map(({ label, val }, i) => (
            <div key={label} style={{ textAlign: 'center', padding: '11px 1px', borderRight: i < 4 ? '1px solid rgba(255,255,255,0.06)' : 'none' }}>
              <div style={{ fontSize: 8, color: SHARE_ORANGE_START, fontWeight: 400, letterSpacing: '0.06em', marginBottom: 5 }}>{label}</div>
              <div style={{ fontSize: 15, fontWeight: 900, fontVariantNumeric: 'tabular-nums', color: SHARE_WHITE }}>{val}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Bottom bar */}
      <div style={{
        display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '12px 20px',
        background: `linear-gradient(90deg, ${SHARE_ORANGE_START} 0%, ${SHARE_ORANGE_END} 100%)`,
      }}>
        <div style={{ fontSize: 11.5, color: '#fff', letterSpacing: '0.14em', fontWeight: 400 }}>
          VANTAGEVB.NET<span style={{ fontSize: 7, verticalAlign: 'super', marginLeft: 1 }}>™</span>
        </div>
      </div>
    </div>
  );
};

// ── Scouting auto-populate ───────────────────────────────────────────────────

const TENDENCY_ICONS = {
  serve_target:      '🎯',
  attack_pattern:    '',
  defense_style:     '🛡️',
  rotation_strength: '💪',
  rotation_weakness: '⚠️',
  note:              '📝',
};



// ── Match Insights Panel ─────────────────────────────────────────────────────

const pctFmt = (v) => v != null ? `${Math.round(v * 100)}%` : '—';

const INSIGHT_METRICS = [
  { label: 'Pass Rating',         key: 'apr',        src: 'team',         fmt: (v) => v?.toFixed(2) ?? '—', higherBetter: true  },
  { label: 'Sideout %',           key: 'so_pct',     src: 'rotation',     fmt: pctFmt,                      higherBetter: true  },
  { label: 'Serving Point %',      key: 'bp_pct',     src: 'rotation',     fmt: pctFmt,                      higherBetter: true  },
  { label: '3OPT %',              key: 'win_pct',    src: 'isOos_p3',     fmt: pctFmt,                      higherBetter: true  },
  { label: 'Kill %',              key: 'k_pct',      src: 'team',         fmt: pctFmt,                      higherBetter: true  },
  { label: 'Kills / Set',         key: 'kps',        src: 'team',         fmt: (v) => v?.toFixed(1) ?? '—', higherBetter: true  },
  { label: 'Attack Errors / Set', key: 'aeps',       src: 'team',         fmt: (v) => v?.toFixed(1) ?? '—', higherBetter: false },
  { label: 'Hitting Eff.',        key: 'hit_pct',    src: 'team',         fmt: fmtHitting, higherBetter: true  },
  { label: 'Earned % of Our Pts', key: 'earned_pct', src: 'pointQuality', fmt: pctFmt,                      higherBetter: true  },
  { label: 'Share of Earned Pts',  key: 'earned_share', src: 'pointQuality', fmt: pctFmt, higherBetter: true  },
  { label: 'Ace %',               key: 'ace_pct',    src: 'team',         fmt: pctFmt,                      higherBetter: true  },
  { label: 'Serve Error %',       key: 'se_pct',     src: 'team',         fmt: pctFmt,                      higherBetter: false },
  { label: 'Blocks / Set',        key: 'bps',        src: 'team',         fmt: (v) => v?.toFixed(2) ?? '—', higherBetter: true  },
];


function MatchInsightsPanel({ matchStats, seasonId }) {
  const [corrData, setCorrData] = useState(null);
  const [loading,  setLoading]  = useState(false);
  const [barsReady, setBarsReady] = useState(false);

  useEffect(() => {
    if (!seasonId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional (reviewed 2026-12-20): resets/loading state when inputs change; works as intended
    setLoading(true);
    setBarsReady(false);
    computeWinCorrelation(Number(seasonId))
      .then(setCorrData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [seasonId]);

  useEffect(() => {
    if (!corrData) return;
    const id = requestAnimationFrame(() => setBarsReady(true));
    return () => cancelAnimationFrame(id);
  }, [corrData]);

  if (loading) return <div className="flex justify-center py-12"><span className="text-slate-500 text-sm">Computing insights…</span></div>;

  if (!corrData) return (
    <div className="text-center py-12 px-4">
      <div className="text-3xl mb-3">📊</div>
      <p className="text-slate-400 font-semibold">Not enough data yet</p>
      <p className="text-slate-600 text-sm mt-1">Need at least 2 wins and 2 losses to show win correlations.</p>
    </div>
  );

  const { win, loss } = corrData;

  return (
    <div className="space-y-4">
      <div className="px-1">
        <p className="text-xs font-black tracking-widest text-slate-500 uppercase">Win Correlation</p>
        <p className="text-xs text-slate-600 mt-0.5">
          This match vs your averages in {win.matches}W / {loss.matches}L.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-2.5">
        {INSIGHT_METRICS.map(({ label, key, src, fmt, higherBetter }) => {
          const winVal  = pickMetricVal(src, key, win);
          const lossVal = pickMetricVal(src, key, loss);
          const nowVal  = pickMetricVal(src, key, matchStats);

          if (winVal == null || lossVal == null) return null;

          const wv = higherBetter ? winVal  : -winVal;
          const lv = higherBetter ? lossVal : -lossVal;
          const nv = nowVal != null ? (higherBetter ? nowVal : -nowVal) : null;

          const range = wv - lv;
          const pos = nv != null && range !== 0 ? (nv - lv) / range : null;

          const statusColor = pos == null ? 'text-slate-500'
            : pos >= 0.65 ? 'text-emerald-400'
            : pos >= 0.35 ? 'text-amber-400'
            : 'text-red-400';
          const statusLabel = pos == null ? '—'
            : pos >= 0.65 ? '✓ On track'
            : pos >= 0.35 ? 'Close — watch this'
            : '✗ Below threshold';

          const barPct = pos != null ? Math.max(0, Math.min(100, Math.round(pos * 100))) : null;

          return (
            <div key={key} className="bg-surface rounded-xl p-3.5 border border-slate-700/40">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-black uppercase tracking-wide text-slate-300">{label}</span>
                <span className={`text-xs font-bold ${statusColor}`}>{statusLabel}</span>
              </div>

              <div className="flex items-end gap-4 mb-2.5">
                <div className="flex-1 text-center">
                  <div className="text-lg font-black text-red-400 tabular-nums leading-none">{fmt(lossVal)}</div>
                  <div className="text-[10px] text-red-900 font-bold mt-0.5 tracking-wide">LOSS AVG</div>
                </div>
                <div className="flex-1 text-center">
                  <div className={`text-lg font-black tabular-nums leading-none ${statusColor}`}>
                    {nowVal != null ? fmt(nowVal) : '—'}
                  </div>
                  <div className="text-[10px] text-slate-500 font-bold mt-0.5 tracking-wide">THIS MATCH</div>
                </div>
                <div className="flex-1 text-center">
                  <div className="text-lg font-black text-emerald-400 tabular-nums leading-none">{fmt(winVal)}</div>
                  <div className="text-[10px] text-emerald-700 font-bold mt-0.5 tracking-wide">WIN AVG</div>
                </div>
              </div>

              {barPct != null && (
                <div className="h-1.5 rounded-full bg-slate-700 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-[width] duration-700 ease-out ${
                      barPct >= 65 ? 'bg-emerald-500' : barPct >= 35 ? 'bg-amber-500' : 'bg-red-500'
                    }`}
                    style={{ width: barsReady ? `${barPct}%` : '0%' }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function MatchSummaryPage() {
  const { matchId } = useParams();
  const navigate = useNavigate();
  const id = Number(matchId);
  const playoffLabel = getPlayoffLabel();

  const [tab, setTab] = useState('scoring');
  const [serveView,     setServeView]     = useState('all');
  const [stats, setStats] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [rawRallies, setRawRallies] = useState([]);
  const [selectedSetId, setSelectedSetId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [statsError, setStatsError] = useState(null);
  const [sharingCard, setSharingCard] = useState(false);
  const shareCardRef    = useRef(null);
  const html2canvasRef  = useRef(null);
  const tabContentRef   = useRef(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfProgress, setPdfProgress] = useState(0);
  const [reviseModalSet, setReviseModalSet] = useState(null);
  const [nextSetPromptClosed, setNextSetPromptClosed] = useState(false);
  const [editMenuOpen,   setEditMenuOpen]   = useState(false);
  const [boxScoreSet, setBoxScoreSet] = useState(null);
  const [statsVersion, setStatsVersion] = useState(0);
  const [showCorrections, setShowCorrections] = useState(false);
  const [editOpen,      setEditOpen]      = useState(false);
  const [maxPrepsWarn,  setMaxPrepsWarn]  = useState(null); // warning text before a MaxPreps download
  const [editForm, setEditForm] = useState({
    opp: '', oppAbbr: '', oppRecord: '', date: '', loc: 'home',
    conf: 'non-con', matchType: 'reg-season', tourneyName: '',
    tourneyRound: 'pool', playoffRound: '', oppRank: '', oppSeed: '',
  });
  const [editSaving,    setEditSaving]    = useState(false);
  const [editResultOpen,   setEditResultOpen]   = useState(false);
  const [editOurSets,      setEditOurSets]      = useState(0);
  const [editOppSets,      setEditOppSets]      = useState(0);
  const [editResultSaving, setEditResultSaving] = useState(false);
  const [addSetOurScore,   setAddSetOurScore]   = useState('');
  const [addSetOppScore,   setAddSetOppScore]   = useState('');
  const [addSetSaving,     setAddSetSaving]     = useState(false);

  // Scouting auto-populate

  // Match + sets from Dexie (live)
  const match = useLiveQuery(() => db.matches.get(id), [id]);
  const { plan } = usePlan();
  const trialSeason = useLiveQuery(
    () => (plan === 'trial' && match?.season_id ? db.seasons.get(match.season_id) : null),
    [plan, match?.season_id],
  );
  const ourSeed = useOurSeed(match?.season_id);
  const sets   = useLiveQuery(() => db.sets.where('match_id').equals(id).sortBy('set_number'), [id]);
  const correctionContacts = useLiveQuery(
    () => db.contacts.where('match_id').equals(id).filter((c) => c.source === 'video_correction').toArray(),
    [id]
  );

  // Season averages (all completed non-exhibition matches in the same season, excluding this one)
  const seasonAvgs = useLiveQuery(async () => {
    if (!match?.season_id) return null;
    const seasonMatches = await db.matches
      .where('season_id').equals(match.season_id)
      .filter(m => m.status === 'complete' && m.match_type !== 'exhibition' && m.id !== id)
      .toArray();
    if (!seasonMatches.length) return null;
    const matchIds = seasonMatches.map(m => m.id);
    const contacts = await getContactsForMatches(matchIds);
    if (!contacts.length) return null;
    const numSets = Object.values(countSetsTracked(matchIds, contacts)).reduce((a, b) => a + b, 0) || 1;
    const ts = computeTeamStats(contacts, numSets);
    return {
      hit_pct: ts.hit_pct,
      si_pct:  ts.si_pct,
      apr:     ts.apr,
      ace_pct: ts.ace_pct,
      dig_ps:  (ts.dig ?? 0) / numSets,
      k_ps:    (ts.k   ?? 0) / numSets,
      ver_ps:  ts.ver,
      n:       seasonMatches.length,
    };
  }, [match?.season_id, id]);

  // Historical p/q prior — season rally win rates excluding this match, used to seed win prob model
  const historicalPQ = useLiveQuery(async () => {
    if (!match?.season_id) return null;
    const seasonMatches = await db.matches
      .where('season_id').equals(match.season_id)
      .filter((m) => m.id !== id && m.status === MATCH_STATUS.COMPLETE && m.match_type !== 'exhibition')
      .toArray();
    if (!seasonMatches.length) return null;
    const rallies = await getRalliesForMatches(seasonMatches.map((m) => m.id));
    if (!rallies.length) return null;
    return computePQ(rallies);
  }, [match?.season_id, id]);

  // Per-player season VER before the position multiplier. The report applies this
  // match's multiplier, so playing a new position doesn't look like a change in play.
  const playerSeasonVers = useLiveQuery(async () => {
    if (!match?.season_id) return null;
    const seasonMatches = await db.matches
      .where('season_id').equals(match.season_id)
      .filter(m => m.status === 'complete' && m.match_type !== 'exhibition' && m.id !== id)
      .toArray();
    if (!seasonMatches.length) return null;
    const matchIds = seasonMatches.map(m => m.id);
    const contacts = await getContactsForMatches(matchIds);
    if (!contacts.length) return null;
    const season = await db.seasons.get(match.season_id);
    const posMap = {};
    if (season?.team_id) {
      const ps = await db.players.where('team_id').equals(season.team_id).toArray();
      for (const p of ps) posMap[p.id] = p.position;
    }
    const playerStats = computePlayerStats(contacts, 1, posMap);
    return Object.fromEntries(Object.entries(playerStats).map(([pid, s]) => [pid, s.sp > 0 ? s.ver_raw : null]));
  }, [match?.season_id, id]);

  // Players keyed by id for name lookup (match → season → team)
  const players = useLiveQuery(async () => {
    if (!match?.season_id) return {};
    const season = await db.seasons.get(match.season_id);
    if (!season?.team_id) return {};
    const list = await db.players.where('team_id').equals(season.team_id).toArray();
    return Object.fromEntries(list.map(p => [p.id, p]));
  }, [match?.season_id]);

  // Derive team_id from the loaded players (used for player page navigation)
  const matchTeamId = useMemo(
    () => Object.values(players ?? {})[0]?.team_id ?? null,
    [players]
  );

  // Team colors + logo for share card
  const teamColors = useLiveQuery(async () => {
    if (!match?.season_id) return null;
    const season = await db.seasons.get(match.season_id);
    const team   = season?.team_id ? await db.teams.get(season.team_id) : null;
    const org    = team?.org_id    ? await db.organizations.get(team.org_id) : null;
    const colorIds = org?.colors?.length ? org.colors : (team?.team_jersey_color ?? []);
    const primary   = ORG_COLOR_HEX[colorIds[0]] ?? '#ea580c';
    const secondary = ORG_COLOR_HEX[colorIds[1]] ?? ORG_COLOR_HEX[colorIds[0]] ?? '#1e1b4b';
    return { primary, secondary, logoDataUrl: org?.logo_data_url ?? null, orgName: org?.name ?? team?.name ?? null, abbr: ourShortName(team) };
  }, [match?.season_id]);

  // Opponent's uploaded logo (Opponents page), shown after vs./@ in the match info box.
  const oppLogo = useLiveQuery(
    async () => (match ? (await findMatchOpponent(db, match))?.logo_data_url ?? null : null),
    [match?.id, match?.opponent_id, match?.opponent_name]
  );
  // Logos with empty/background edges cropped, so spacing around vs./@ is measured
  // from the visible logo itself.
  const oppLogoTrim = useTrimmedLogo(oppLogo ?? null);
  const ourLogoTrim = useTrimmedLogo(teamColors?.logoDataUrl ?? null);
  // Opponent's main color read from their logo (null → default yellow).
  const oppLogoColor = useLogoColor(oppLogo ?? null);

  // Season W–L record (includes this match)
  const seasonRecord = useLiveQuery(async () => {
    if (!match?.season_id) return null;
    const all = await db.matches
      .where('season_id').equals(match.season_id)
      .filter(m => m.status === 'complete' && m.match_type !== 'exhibition')
      .toArray();
    const w = all.filter(m => (m.our_sets_won ?? 0) > (m.opp_sets_won ?? 0)).length;
    return { w, l: all.filter(isLoss).length };
  }, [match?.season_id]);

  const handlePlayerClick = useCallback((row) => {
    if (!matchTeamId || !match?.season_id || row.id === '__totals__') return;
    navigate(`/teams/${matchTeamId}/players/${row.id}?season=${match.season_id}`);
  }, [navigate, matchTeamId, match?.season_id]);

  // Preload html2canvas so share-card handler has no cold-start delay
  useEffect(() => { import('html2canvas').then((m) => { html2canvasRef.current = m.default; }); }, []);

  // If match doesn't exist (e.g. PWA restored a stale URL), go home
  useEffect(() => { if (!loading && !match) navigate('/'); }, [loading, match, navigate]);

  // Compute stats once match data is ready (re-runs after a box score save)
  useEffect(() => {
    if (!id) return;
    setLoading(true);
    setStatsError(null);
    setSelectedSetId(null);
    Promise.all([computeMatchStats(id), getRalliesForMatch(id)])
      .then(([s, rallies]) => { setStats(s); setContacts(s.contacts); setRawRallies(rallies); })
      .catch((err) => {
        void err;
        setStatsError(err?.message ?? 'Failed to load stats');
      })
      .finally(() => setLoading(false));
  }, [id, statsVersion]);

  // Safety net: auto-scout this match if it somehow wasn't done when it finished
  // (normally it already was — see stats/autoScout.js). Never adds duplicates.
  useEffect(() => {
    if (!match || match.status !== 'complete') return;
    import('../stats/autoScout').then((m) => m.autoScoutMatch(id)).catch(() => {});
  }, [match?.status, id]); // eslint-disable-line react-hooks/exhaustive-deps


  const displayStats = useMemo(() => {
    if (!stats) return null;
    if (!selectedSetId) return stats;
    const fc = stats.contacts.filter(c => c.set_id === selectedSetId);
    const fr = rawRallies.filter(r => r.set_id === selectedSetId);
    const ft = (stats.timeouts ?? []).filter(t => t.set_id === selectedSetId);
    return {
      ...stats,
      contacts:         fc,
      ...computeMatchPlayers(fc, fr, 1, stats.playerPositions, stats.pq, stats.setInfo),
      opp:              computeOppDisplayStats(fc),
      team:             computeTeamStats(fc, 1),
      rotation:         computeRotationStats(fr),
      pointQuality:     computePointQuality(fc),
      serveZones:       computeServeZoneStats(fc),
      isOos:            computeISvsOOS(fc, fr),
      transitionAttack: computeTransitionAttack(fc, fr),
      runs:             computeRunsByRotation(fr),
      servingPoints:    computeServingPoints(fr, fc),
      timeoutEffect:    computeTimeoutEffectiveness(ft, fr),
    };
  }, [stats, rawRallies, selectedSetId]);
  // Sets covered by displayStats — the divisor for every per-set number shown.
  const setsShown = selectedSetId ? 1 : displayStats?.setsTracked ?? 1;

  const playerNames   = useMemo(() => players
    ? Object.fromEntries(Object.entries(players).map(([pid, p]) => [pid, p.name]))
    : {}, [players]);
  const playerJerseys = useMemo(() => players
    ? Object.fromEntries(Object.entries(players).map(([pid, p]) => [pid, p.jersey_number ?? '']))
    : {}, [players]);
  const playerList    = useMemo(() => players ? Object.values(players) : [], [players]);
  const shotPlayerNames = useMemo(() => players
    ? Object.fromEntries(Object.values(players).map((p) => [p.id, `${p.jersey_number ? `#${p.jersey_number} ` : ''}${p.name?.split(' ').pop() ?? ''}`.trim()]))
    : {}, [players]);
  const positionMap   = useMemo(() => players
    ? Object.fromEntries(Object.entries(players).map(([pid, p]) => [Number(pid), p.position]))
    : {}, [players]);

  // Scoreboard points for the match, or for the set picked above.
  const points = useMemo(() => {
    const shown = selectedSetId ? (sets ?? []).filter((s) => s.id === selectedSetId) : (sets ?? []);
    return shown.length ? totalPoints(shown, rawRallies) : null;
  }, [sets, selectedSetId, rawRallies]);
  const pointGaps = useMemo(() => computePointGaps(
    selectedSetId ? (sets ?? []).filter((s) => s.id === selectedSetId) : sets,
    displayStats?.contacts,
  ), [sets, selectedSetId, displayStats]);

  const correctedPlayerIds = useMemo(
    () => new Set((correctionContacts ?? []).map((c) => c.player_id)),
    [correctionContacts]
  );

  const playerRows = useMemo(() =>
    displayStats
      ? Object.entries(displayStats.players).map(([pid, s]) => ({
          id:   pid,
          name: `${playerNames[pid] ?? `#${pid}`}${correctedPlayerIds.has(Number(pid)) ? ' ✎' : ''}`,
          ...s,
          srv_pt:   displayStats.servingPoints?.[pid] ?? 0,
          att_pt:   (() => { const sp = displayStats.servingPoints?.[pid] ?? 0; return sp > 0 ? s.sa / sp : null; })(),
          f_se_pct: s.f_sa > 0 ? s.f_se / s.f_sa : null,
          t_se_pct: s.t_sa > 0 ? s.t_se / s.t_sa : null,
        }))
      : [],
    [displayStats, playerNames, correctedPlayerIds]
  );

  const xkTeam = useMemo(() => aggregateXKTeamStats(playerRows), [playerRows]);

  const statTotals = useMemo(() => {
    if (!playerRows.length) return null;
    const sum = (key) => playerRows.reduce((acc, r) => acc + (r[key] ?? 0), 0);

    // Team sets and matches, not every player's added together.
    const sp = selectedSetId ? 1 : (displayStats.setsPlayed || 1), mp = 1;
    const per = selectedSetId ? 1 : (displayStats.setsTracked || 1); // per-set averages: sets with stats only

    // Serving
    const sa = sum('sa'), ace = sum('ace'), se = sum('se'),
          se_ob = sum('se_ob'), se_net = sum('se_net'), se_foot = sum('se_foot');
    const f_sa = sum('f_sa'), f_ace = sum('f_ace'), f_se = sum('f_se');
    const t_sa = sum('t_sa'), t_ace = sum('t_ace'), t_se = sum('t_se');

    // Passing & setting
    const pa = sum('pa'), p0 = sum('p0'), p1 = sum('p1'),
          p2 = sum('p2'), p3 = sum('p3');
    const rated = p0 + p1 + p2 + p3; // typed-in receptions have no rating
    const ast = sum('ast'), bhe = sum('bhe'), lift = sum('lift'), dbl = sum('dbl');

    // Attacking & blocking
    const ta = sum('ta'), k = sum('k'), ae = sum('ae');
    const ae_ob = sum('ae_ob'), ae_net = sum('ae_net'), ae_blk = sum('ae_blk'), ae_bra = sum('ae_bra');
    const k_pure = sum('k_pure'), k_tool = sum('k_tool'), k_over = sum('k_over'),
          k_tip  = sum('k_tip'),  k_bk   = sum('k_bk'),   k_touch = sum('k_touch');
    const bs = sum('bs'), ba = sum('ba'), be = sum('be');

    // Defense
    const dig = sum('dig'), fb_dig = sum('fb_dig'), de = sum('de'),
          fbr = sum('fbr'), fbs = sum('fbs'), fbe = sum('fbe');

    // Same formula as the season average it's compared with (no position multiplier).
    const teamVer = displayStats.team?.ver ?? null;

    return {
      // Serving views
      all: {
        name: 'TOTAL', sp, mp, sa, ace, srv_pt: sum('srv_pt'), att_pt: sum('srv_pt') > 0 ? sa / sum('srv_pt') : null, se, se_ob, se_net, se_foot,
        ace_pct:  sa > 0 ? ace / sa : null,
        se_pct:   sa > 0 ? se / sa : null,
        si_pct:   sa > 0 ? (sa - se) / sa : null,
        sob_pct:  sa > 0 ? se_ob / sa : null,
        snet_pct: sa > 0 ? se_net / sa : null,
      },
      float: {
        name: 'TOTAL', sp, mp, f_sa, f_ace, f_se,
        f_ace_pct: f_sa > 0 ? f_ace / f_sa : null,
        f_se_pct:  f_sa > 0 ? f_se / f_sa : null,
        f_si_pct:  f_sa > 0 ? (f_sa - f_se) / f_sa : null,
      },
      top: {
        name: 'TOTAL', sp, mp, t_sa, t_ace, t_se,
        t_ace_pct: t_sa > 0 ? t_ace / t_sa : null,
        t_se_pct:  t_sa > 0 ? t_se / t_sa : null,
        t_si_pct:  t_sa > 0 ? (t_sa - t_se) / t_sa : null,
      },
      // Passing views
      passing: {
        name: 'TOTAL', sp, mp, pa, p0, p1, p2, p3,
        apr:    rated > 0 ? (p1 + p2 * 2 + p3 * 3) / rated : null,
        pp_pct: rated > 0 ? p3 / rated : null,
      },
      setting: {
        name: 'TOTAL', sp, mp, set_att: ast + bhe, ast, bhe, lift, dbl,
        aps: ast / per,
      },
      // Attacking views
      attacking: {
        name: 'TOTAL', sp, mp, ta, k,
        k_pure, k_pure_pct: k > 0 ? k_pure / k : null,
        k_tool, k_tool_pct: k > 0 ? k_tool / k : null,
        k_over, k_over_pct: k > 0 ? k_over / k : null,
        k_tip,   k_tip_pct:   k > 0 ? k_tip   / k : null,
        k_bk,    k_bk_pct:    k > 0 ? k_bk    / k : null,
        k_touch, k_touch_pct: k > 0 ? k_touch / k : null,
        ae, ae_ob, ae_net, ae_blk, ae_bra,
        ae_ob_pct:  ae > 0 ? ae_ob  / ae : null,
        ae_net_pct: ae > 0 ? ae_net / ae : null,
        ae_blk_pct: ae > 0 ? ae_blk / ae : null,
        ae_bra_pct: ae > 0 ? ae_bra / ae : null,
        fbs,
        hit_pct:   ta > 0 ? (k - ae) / ta : null,
        k_pct:     ta > 0 ? k / ta : null,
        att_k:     k > 0 ? ta / k : null,
        kps:       k / per,
        pos_label: null, pos_mult: null, ver: teamVer,
      },
      blocking: {
        name: 'TOTAL', sp, mp, bs, ba, be,
        bps: (bs + ba * 0.5) / per,
      },
      // Defense view
      defense: {
        name: 'TOTAL', sp, mp, dig, fb_dig, de, fbr, fbs, fbe,
        dips: dig / per,
      },
      // VER tab totals row
      ver: {
        name: 'TOTAL', sp, mp, k, ace, bs, ba, ast, dig, ae, se, bhe,
        // Team rating has no position multiplier, so it goes under VER, not wVER.
        pos_label: null, pos_mult: null, ver_raw: teamVer, ver: null,
      },
    };
  }, [playerRows, displayStats, selectedSetId]);

  const topPerformers = useMemo(() => {
    if (!playerRows.length) return null;
    const best = (key, minVal = 1, fmt = (v) => v) => {
      const row = playerRows.reduce((best, r) => {
        const v = r[key] ?? 0;
        return (!best || v > (best[key] ?? 0)) ? r : best;
      }, null);
      if (!row || (row[key] ?? 0) < minVal) return null;
      const name   = playerNames[row.id] ?? `#${row.id}`;
      const jersey = playerJerseys[row.id] ?? '';
      return { id: row.id, name, jersey, value: fmt(row[key] ?? 0) };
    };
    const blocks = playerRows.reduce((best, r) => {
      const v = (r.bs ?? 0) + (r.ba ?? 0) * 0.5;
      const bv = (best?.bs ?? 0) + (best?.ba ?? 0) * 0.5;
      return (!best || v > bv) ? r : best;
    }, null);
    const blockVal = blocks ? (blocks.bs ?? 0) + (blocks.ba ?? 0) * 0.5 : 0;
    const blockEntry = blockVal >= 0.5 ? {
      id: blocks.id,
      name: playerNames[blocks.id] ?? `#${blocks.id}`,
      jersey: playerJerseys[blocks.id] ?? '',
      value: blockVal % 1 === 0 ? String(blockVal) : blockVal.toFixed(1),
    } : null;
    return [
      { label: 'Kills',   entry: best('k',   1) },
      { label: 'Aces',    entry: best('ace', 1) },
      { label: 'Digs',    entry: best('dig',  1) },
      { label: 'Blocks',  entry: blockEntry },
      { label: 'APR',     entry: best('apr',  0.1, (v) => v.toFixed(2)) },
      { label: 'Assists', entry: best('ast',  1) },
      { label: 'wVER',    entry: best('ver',  0.1, (v) => v.toFixed(1)) },
    ];
  }, [playerRows, playerNames, playerJerseys]);

  const rotationRows = useMemo(() => {
    if (!displayStats) return [];
    const rows = Object.entries(displayStats.rotation.rotations).map(([n, r]) => ({
      id: n,
      name: `R${n}`,
      ...r,
    }));
    return withMinMax(rows, ROTATION_STAT_KEYS);
  }, [displayStats]);

  const isOosRows = useMemo(() => {
    if (!displayStats?.isOos) return [];
    const { byRotation, total } = displayStats.isOos;
    const toRow = (rot, label, d) => ({
      rot, name: label,
      is_ta: d.is.ta, is_k_pct: d.is.k_pct, is_hit_pct: d.is.hit_pct, is_win_pct: d.is.win_pct,
      oos_ta: d.oos.ta, oos_k_pct: d.oos.k_pct, oos_hit_pct: d.oos.hit_pct, oos_win_pct: d.oos.win_pct,
    });
    const rows = [
      ...Object.entries(byRotation).map(([r, d]) => toRow(r, `R${r}`, d)),
      { ...toRow('total', 'Total', total), isTotal: true },
    ];
    withMinMax(rows.filter(r => !r.isTotal), ISOOS_STAT_KEYS);
    return rows;
  }, [displayStats]);

  const transRows = useMemo(() => {
    if (!displayStats?.transitionAttack) return [];
    const { free, transition } = displayStats.transitionAttack;
    const toRow = (rot, label, f, t) => ({
      rot, name: label,
      free_ta: f.ta, free_k_pct: f.k_pct, free_hit_pct: f.hit_pct, free_win_pct: f.win_pct,
      trans_ta: t.ta, trans_k_pct: t.k_pct, trans_hit_pct: t.hit_pct, trans_win_pct: t.win_pct,
    });
    const rows = [];
    for (let r = 1; r <= 6; r++) {
      rows.push(toRow(String(r), `R${r}`, free.byRotation[r], transition.byRotation[r]));
    }
    rows.push({ ...toRow('total', 'Total', free.total, transition.total), isTotal: true });
    withMinMax(rows.filter(r => !r.isTotal), TRANS_STAT_KEYS);
    return rows;
  }, [displayStats]);

  const runRows = useMemo(() => {
    if (!displayStats?.runs) return [];
    const { byRotation, total } = displayStats.runs;
    const toRow = (rot, label, d) => ({
      rot, name: label,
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
  }, [displayStats]);

  function openEditModal() {
    setEditForm({
      opp:          match.opponent_name ?? '',
      oppAbbr:      match.opponent_abbr ?? '',
      oppRecord:    match.opponent_record ?? '',
      date:         match.date ? match.date.slice(0, 10) : todayLocalDateStr(),
      loc:          match.location ?? 'home',
      conf:         match.conference ?? 'non-con',
      matchType:    match.match_type ?? 'reg-season',
      tourneyName:  match.tournament_name ?? '',
      tourneyRound: match.tournament_round ?? 'pool',
      playoffRound: match.playoff_round ?? '',
      oppRank:      match.opponent_maxpreps_rank != null ? String(match.opponent_maxpreps_rank) : '',
      oppSeed:      match.opponent_playoff_seed != null ? String(match.opponent_playoff_seed) : '',
    });
    ourSeed.reset();
    setEditOpen(true);
  }

  async function handleEditSave() {
    if (!editForm.opp.trim()) return;
    setEditSaving(true);
    try {
      // Keep opponent_id in sync with the typed name — otherwise renaming the
      // opponent here only changes what's displayed and leaves opponent_id
      // pointing at the old opponent record.
      const oppRecord = await findOrCreateOpponent(editForm.opp);
      await db.matches.update(id, {
        opponent_id:     oppRecord.id,
        opponent_name:   oppRecord.name,
        opponent_abbr:   editForm.oppAbbr.trim().toUpperCase() || null,
        opponent_record: editForm.oppRecord.trim() || null,
        date:            editForm.date ? matchDateISO(editForm.date) : match.date,
        location:        editForm.loc,
        conference:      editForm.conf,
        match_type:       editForm.matchType,
        tournament_name:  editForm.matchType === 'tourney' ? editForm.tourneyName.trim() || null : null,
        tournament_round: editForm.matchType === 'tourney' ? editForm.tourneyRound : null,
        playoff_round:    editForm.matchType === 'ihsa-playoffs' ? editForm.playoffRound.trim() || null : null,
        opponent_playoff_seed: editForm.matchType === 'ihsa-playoffs' && String(editForm.oppSeed).trim() !== '' ? parseInt(editForm.oppSeed, 10) || null : null,
        opponent_maxpreps_rank: editForm.oppRank.trim() !== '' ? parseInt(editForm.oppRank, 10) || null : null,
      });
      if (editForm.matchType === 'ihsa-playoffs') await ourSeed.save();
      setEditOpen(false);
    } finally {
      setEditSaving(false);
    }
  }

  async function handleResultSave() {
    setEditResultSaving(true);
    try {
      await db.matches.update(id, {
        our_sets_won: Math.max(0, parseInt(editOurSets, 10) || 0),
        opp_sets_won: Math.max(0, parseInt(editOppSets, 10) || 0),
      });
      setEditResultOpen(false);
    } finally {
      setEditResultSaving(false);
    }
  }

  async function handleAddSet() {
    const ourScore = parseInt(addSetOurScore, 10);
    const oppScore = parseInt(addSetOppScore, 10);
    if (isNaN(ourScore) || isNaN(oppScore) || ourScore < 0 || oppScore < 0) return;
    setAddSetSaving(true);
    try {
      const existingSets = await db.sets.where('match_id').equals(id).sortBy('set_number');
      const nextSetNumber = existingSets.length > 0 ? existingSets[existingSets.length - 1].set_number + 1 : 1;
      await db.sets.add({
        match_id:   id,
        set_number: nextSetNumber,
        status:     'complete',
        our_score:  ourScore,
        opp_score:  oppScore,
      });
      setAddSetOurScore('');
      setAddSetOppScore('');
    } finally {
      setAddSetSaving(false);
    }
  }

  // Waits a couple of animation frames so React has actually painted the tab
  // we just switched to (setTab() alone doesn't guarantee the DOM is updated yet).
  function waitFrames(n = 3) {
    return new Promise((resolve) => {
      let count = 0;
      function step() { if (++count >= n) resolve(); else requestAnimationFrame(step); }
      requestAnimationFrame(step);
    });
  }

  // Downloads a visual copy of this page: one screenshot per tab, stitched into a PDF.
  // Slower than a data-table report (has to switch tabs, let charts render, and
  // screenshot each one) but it's a real copy of what's on screen, not a re-typed report.
  async function handlePDF() {
    if (!stats || !match || pdfBusy) return;
    const originalTab = tab;
    setPdfBusy(true);
    setPdfProgress(0);
    try {
      const html2canvas = html2canvasRef.current ?? (await import('html2canvas')).default;
      const { jsPDF } = await import('jspdf');
      const { addPageHeader } = await loadExport();
      const PAGE_WIDTH = 210; // mm, A4 width
      const MARGIN = 8;
      const HEADER_H = 30;
      const imgWidthMM = PAGE_WIDTH - MARGIN * 2;
      let doc = null;

      for (let i = 0; i < TABS.length; i++) {
        const t = TABS[i];
        setTab(t.value);
        await waitFrames(3);
        await new Promise((r) => setTimeout(r, 400)); // let charts finish animating in
        if (!tabContentRef.current) { setPdfProgress(i + 1); continue; }

        const canvas = await html2canvas(tabContentRef.current, {
          backgroundColor: '#020617', // slate-950, matches the app shell
          scale: 2,
          useCORS: true,
          logging: false,
        });
        const imgHeightMM = canvas.height * (imgWidthMM / canvas.width);
        const pageFormat = [PAGE_WIDTH, HEADER_H + imgHeightMM + MARGIN];

        if (!doc) {
          doc = new jsPDF({ unit: 'mm', format: pageFormat });
        } else {
          doc.addPage(pageFormat, 'p');
        }
        await addPageHeader(doc, `${match.location === 'away' ? '@' : 'vs.'} ${match.opponent_name ?? 'Opponent'}`,
          `${t.label}  ·  ${match.date ? fmtDate(match.date) : ''}`);
        doc.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', MARGIN, HEADER_H + 2, imgWidthMM, imgHeightMM);
        setPdfProgress(i + 1);
      }

      doc?.save(`match-${id}-summary.pdf`);
    } finally {
      setTab(originalTab);
      setPdfBusy(false);
    }
  }

  async function handleCSV() {
    const { exportMatchCSV } = await loadExport();
    if (!stats) return;
    exportMatchCSV(stats.players, playerNames, `match-${id}-stats.csv`);
  }

  const maxPrepsRef = useRef(null); // { uuid, rows, setCounts } for the pending download
  async function downloadMaxPreps() {
    const { exportMaxPrepsCSV, maxPrepsFilename } = await loadExport();
    const { uuid, rows, setCounts } = maxPrepsRef.current;
    exportMaxPrepsCSV(rows, playerNames, playerJerseys, setCounts, uuid, maxPrepsFilename(match));
  }

  // MaxPreps matches players by jersey # and needs this team's ID on line 1 —
  // warn before downloading a file it would reject.
  async function handleMaxPreps() {
    if (!stats || !match) return;
    const season = match.season_id != null ? await db.seasons.get(match.season_id) : null;
    const team   = season ? await db.teams.get(season.team_id) : null;
    const uuid = getMaxPrepsTeamId(team);
    const setCounts = await getSetsByPlayer(id);
    const rows = withNoStatPlayers(stats.players, setCounts, playerNames, stats.servingPoints);
    maxPrepsRef.current = { uuid, rows, setCounts };
    const problems = maxPrepsProblems(uuid, Object.keys(rows), playerNames, playerJerseys);
    if (problems.length) {
      setMaxPrepsWarn(`${problems.join(' ')} MaxPreps may reject this file.`);
      return;
    }
    downloadMaxPreps();
  }

  // Media-ready one-page box score PDF: active roster (by jersey #) + team totals,
  // always the full match regardless of any on-screen per-set filter.
  async function handleBoxScore() {
    const { exportBoxScorePDF, boxScoreFilename } = await loadExport();
    if (!stats || !match) return;
    const roster = playerList
      .filter((p) => p.is_active)
      .sort((a, b) => (Number(a.jersey_number) || 0) - (Number(b.jersey_number) || 0));
    await exportBoxScorePDF(
      match, sets, teamColors?.orgName ?? '',
      roster, stats.players, stats.team, boxScoreFilename(match),
      teamColors?.logoDataUrl ?? null, oppLogo ?? null,
    );
  }

  async function captureCard() {
    const html2canvas = html2canvasRef.current ?? (await import('html2canvas')).default;
    const canvas = await html2canvas(shareCardRef.current, {
      backgroundColor: null,
      scale: 2,
      useCORS: true,
      logging: false,
    });
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  }

  async function handleShareCard() {
    if (!shareCardRef.current || !stats || !match) return;
    setSharingCard(true);
    try {
      const blob = await captureCard();
      if (!blob) return;
      const filename = `vantage-vs-${(match.opponent_name ?? 'opponent').replace(/\s+/g, '-').toLowerCase()}.png`;
      if (navigator.share && navigator.canShare?.({ files: [new File([blob], filename, { type: 'image/png' })] })) {
        await navigator.share({ files: [new File([blob], filename, { type: 'image/png' })], title: 'Match Result' });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = filename; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } finally {
      setSharingCard(false);
    }
  }

  async function handleDownloadCard() {
    if (!shareCardRef.current || !stats || !match) return;
    setSharingCard(true);
    try {
      const blob = await captureCard();
      if (!blob) return;
      const filename = `vantage-vs-${(match.opponent_name ?? 'opponent').replace(/\s+/g, '-').toLowerCase()}.png`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setSharingCard(false);
    }
  }

  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  // Shown in the box score's top-left corner: date, then location · conference · type.
  const matchDate = match?.date ? [weekdayOf(match.date)?.slice(0, 3), fmtDate(match.date)].filter(Boolean).join(' ') : '';
  const matchInfo = match ? [
    match.location && match.location[0].toUpperCase() + match.location.slice(1),
    match.conference && (match.conference === 'conference' ? 'Conf' : 'Non-Con'),
    match.match_type && { 'reg-season': 'Reg Szn', 'tourney': 'Tourney', 'ihsa-playoffs': playoffLabel, 'exhibition': 'Exhib' }[match.match_type],
  ].filter(Boolean) : [];

  return (
    <div>
      <TrialUnlockedModal
        show={plan === 'trial' && match?.status === 'complete'}
        teamId={trialSeason?.team_id}
        seasonId={match?.season_id}
      />
      <PageHeader
        title={match?.opponent_name
          ? `Match Summary ${match.location === 'away' ? '@' : 'vs.'} ${match.opponent_name}`
          : 'Match Summary'}
        action={stats && (
          <div className="relative flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setShowCorrections(true)}>✎ Stat Correct</Button>
            <Button size="sm" variant="secondary" data-tip="summary-downloads" disabled={pdfBusy || sharingCard} onClick={() => setDownloadMenuOpen((o) => !o)}>
              {pdfBusy ? `Generating ${pdfProgress}/${TABS.length}…` : sharingCard ? '…' : '⬇ Download ▾'}
            </Button>
            {downloadMenuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setDownloadMenuOpen(false)} />
                <div className="absolute right-0 top-full mt-2 z-40 w-44 bg-surface border border-slate-600 rounded-xl shadow-xl py-1 text-sm">
                  {[
                    ['PDF', handlePDF],
                    ['CSV', handleCSV],
                    ['MaxPreps', handleMaxPreps],
                    ['Box Score', handleBoxScore],
                    ['📲 Share Card', handleShareCard],
                    ['⬇ Save Card', handleDownloadCard],
                  ].map(([label, fn]) => (
                    <button
                      key={label}
                      onClick={() => { setDownloadMenuOpen(false); fn(); }}
                      className="block w-full text-left px-4 py-2 text-slate-200 hover:bg-slate-700"
                    >{label}</button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
        backTo="/"
      />

      {loading && !stats && (
        <div className="flex justify-center py-16"><Spinner size="lg" /></div>
      )}

      {!loading && statsError && (
        <div className="flex flex-col items-center py-16 gap-4 px-4 text-center">
          <p className="text-slate-400 text-sm">Could not load match stats.</p>
          <p className="text-slate-600 text-xs">{statsError}</p>
          <Button variant="secondary" onClick={() => setStatsVersion((v) => v + 1)}>Retry</Button>
        </div>
      )}

      {!statsError && match && stats && (
        <>
          {/* Match header */}
          <div className="px-4 pt-4 pb-2">
            {/* Match info + Top Performers: side by side on wide screens, stacked on
                upright tablets/phones, where both don't fit across. */}
            <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[1fr_24rem] gap-4 items-stretch">
              {/* Left: match identity + set scores. One ✎ opens the edit menu. */}
              {(() => {
                const complete = match.status === 'complete';
                const won = (match.our_sets_won ?? 0) > (match.opp_sets_won ?? 0);
                const doneSets = (sets ?? []).filter(s => s.status === 'complete');
                return (
                  <div className="relative bg-surface rounded-xl border border-slate-700/60 p-3 pr-8 h-full flex flex-col items-center justify-center gap-1 text-center">
                    <button
                      data-tip="summary-edit"
                      onClick={() => setEditMenuOpen(true)}
                      title="Edit match"
                      className="absolute top-2 right-2.5 text-slate-400 hover:text-orange-400 text-base transition-colors"
                    >✎</button>
                    {(() => {
                      // ESPN-style line score filling the box: one row per team (logo + name),
                      // one column per played set (columns stretch to fill), then sets won.
                      // Winning score per set is bright/bold, losing grey; white arrow marks the match winner (ESPN style).
                      const cols = doneSets;
                      const rows = [
                        { key: 'us',   name: teamColors?.orgName || match.team_name || 'Us', logo: teamColors?.logoDataUrl ? ourLogoTrim : null, mine: true,  sets: match.our_sets_won ?? 0, winner: complete && won },
                        { key: 'them', name: match.opponent_name || 'Opponent', logo: oppLogo ? oppLogoTrim : null,                mine: false, sets: match.opp_sets_won ?? 0, winner: complete && isLoss(match) },
                      ];
                      return (
                        <table className="w-full text-3xl tabular-nums border-collapse">
                          <thead>
                            <tr className="text-sm text-white">
                              <th colSpan={2} className="pb-1.5 border-b border-slate-600 text-center align-bottom font-normal leading-snug">
                                {matchDate && <div className="text-sm font-semibold text-white">{matchDate}</div>}
                                {matchInfo.length > 0 && <div className="text-xs text-slate-400 whitespace-nowrap">{matchInfo.join(' · ')}</div>}
                              </th>
                              {cols.map((s) => (
                                <th key={s.id} className="px-2 pb-1.5 font-semibold border-l border-b border-slate-600">
                                  <div className={`h-0.5 mb-1 rounded ${s.our_score > s.opp_score ? 'bg-emerald-500' : 'bg-red-500'}`} />
                                  {s.set_number}
                                </th>
                              ))}
                              <th className="px-3 pb-1.5 font-semibold border-l-2 border-b border-slate-600">SETS</th>
                            </tr>
                          </thead>
                          <tbody>
                            {rows.map((r, ri) => (
                              <tr key={r.key} className={ri === 0 ? 'border-b border-slate-600' : ''}>
                                {/* Logo centered between the box edge and the start of the name column. */}
                                <td className="w-28 py-3">
                                  {r.logo && <img src={r.logo} alt="" className="h-14 w-[4.5rem] object-contain mx-auto" />}
                                </td>
                                <td className={`pr-3 py-3 text-center whitespace-nowrap text-2xl leading-tight ${r.winner ? 'font-bold text-white' : 'text-slate-300'}`}>
                                  {r.name}
                                </td>
                                {cols.map((s) => {
                                  const mine = r.mine ? s.our_score : s.opp_score;
                                  const theirs = r.mine ? s.opp_score : s.our_score;
                                  return (
                                    <td key={s.id} className={`px-2 py-3 text-center font-mono border-l border-slate-600 ${mine > theirs ? 'font-bold text-white' : 'text-slate-500'}`}>
                                      {mine}
                                    </td>
                                  );
                                })}
                                <td className={`relative px-9 py-3 text-center font-mono border-l-2 border-slate-600 ${r.winner ? 'font-black text-white' : 'text-slate-400'}`}>
                                  {r.sets}{r.winner && <svg viewBox="0 0 10 12" role="img" aria-label="Winner" className="absolute right-2.5 top-1/2 -translate-y-1/2 w-2.5 h-3 fill-white"><path d="M10 0v12L0 6z" /></svg>}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      );
                    })()}
                  </div>
                );
              })()}

              {/* Right: Top Performers */}
              {topPerformers && (
                <div className="bg-surface rounded-xl border border-slate-700/60 p-3 h-full flex flex-col">
                  <p className="text-xs font-black uppercase tracking-widest text-orange-500 mb-2 text-center">Top Performers</p>
                  <div className="flex-1 flex flex-col justify-between divide-y divide-slate-700/60">
                    {topPerformers.map(({ label, entry }) => entry && (
                      <div
                        key={label}
                        className="flex items-center py-1 cursor-pointer hover:bg-slate-700/40 rounded"
                        onClick={() => entry.id != null && handlePlayerClick({ id: entry.id })}
                      >
                        <span className="text-xs font-semibold text-white w-16 shrink-0">{label}</span>
                        {/* Fixed-width jersey column so the numbers line up row to row. */}
                        <span className="relative left-2 text-xs font-bold text-primary w-9 shrink-0 text-right tabular-nums">{entry.jersey ? `#${entry.jersey}` : ''}</span>
                        <span className="text-xs font-bold text-slate-200 flex-1 text-center truncate px-2">{entry.name}</span>
                        <span className="text-xs font-black text-primary tabular-nums w-10 text-right shrink-0">{entry.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Below the two-column row: coach notes (Stat Correct + Download live in the page header) */}
            <MatchNotes matchId={id} initialNotes={match.notes ?? ''} />
          </div>

          {/* Set filter picker */}
          {sets && sets.length > 1 && stats && (
            <div className="flex gap-1.5 mx-4 mt-3 mb-3">
              <button
                onClick={() => setSelectedSetId(null)}
                className={`px-3 py-1 rounded-full text-xs font-bold transition-colors ${
                  !selectedSetId ? 'bg-orange-500 text-white' : 'bg-slate-800 text-slate-400 hover:bg-slate-700'
                }`}
              >
                ALL
              </button>
              {sets.filter(s => s.status !== 'scheduled').map(s => (
                <button
                  key={s.id}
                  onClick={() => setSelectedSetId(s.id)}
                  className={`px-3 py-1 rounded-full text-xs font-bold transition-colors ${
                    selectedSetId === s.id ? 'bg-orange-500 text-white' : 'bg-slate-800 text-slate-400 hover:bg-slate-700'
                  }`}
                >
                  S{s.set_number}
                </button>
              ))}
            </div>
          )}

          {/* Team totals strip */}
          {displayStats && (
            <TeamTotalsStrip
              team={displayStats.team}
              seasonAvgs={seasonAvgs}
              setCount={setsShown}
            />
          )}

          {/* Tab bar */}
          <TabBar tabs={TABS} active={tab} onChange={setTab} />

          {/* Tab position dots */}
          <div className="flex justify-center gap-1 py-2">
            {TAB_VALUES.map((v) => (
              <button
                key={v}
                onClick={() => setTab(v)}
                className={`rounded-full transition-all duration-200 ${
                  v === tab
                    ? 'w-4 h-1.5 bg-primary'
                    : 'w-1.5 h-1.5 bg-slate-700 hover:bg-slate-500'
                }`}
                aria-label={v}
              />
            ))}
          </div>

          {/* Tab content */}
          <div key={tab} ref={tabContentRef} className="p-4 md:p-6 animate-fade-in">
            {tab === 'scoring' && displayStats && (
              <div className="space-y-6">
                <>
                    <PointQualityPanel pq={displayStats.pointQuality} ourScored={points?.us} oppScored={points?.them} gaps={pointGaps} />
                    <ScoreTimeline
                      rawRallies={selectedSetId ? rawRallies.filter(r => r.set_id === selectedSetId) : rawRallies}
                      sets={selectedSetId ? (sets ?? []).filter(s => s.id === selectedSetId) : (sets ?? [])}
                      teamName={teamColors?.abbr || match?.team_name}
                      opponentName={match?.opponent_name}
                      ourLogo={teamColors?.logoDataUrl ?? null}
                      oppLogo={oppLogo ?? null}
                    />
                    {(xkTeam.xk1 != null || xkTeam.xk2 != null || xkTeam.xk3 != null) && (
                      <div className="bg-surface rounded-xl p-3">
                        <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3">Attack by Pass Rating</p>
                        <div className="grid grid-cols-3 gap-2">
                          {[
                            { label: 'xK1%',  val: fmtPct(xkTeam.xk1)       },
                            { label: 'xK2%',  val: fmtPct(xkTeam.xk2)       },
                            { label: 'xK3%',  val: fmtPct(xkTeam.xk3)       },
                            { label: 'xHIT1', val: fmtHitting(xkTeam.xhit1)  },
                            { label: 'xHIT2', val: fmtHitting(xkTeam.xhit2)  },
                            { label: 'xHIT3', val: fmtHitting(xkTeam.xhit3)  },
                          ].map(({ label, val }) => (
                            <div key={label} className="bg-slate-800/60 rounded-lg p-2 text-center">
                              <div className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide">{label}</div>
                              <div className="text-lg font-black text-primary mt-0.5">{val}</div>
                            </div>
                          ))}
                        </div>
                        <div className="grid grid-cols-3 gap-2 mt-2">
                          {[
                            { label: 'P1 ATT', val: xkTeam.xk1_ta ?? 0 },
                            { label: 'P2 ATT', val: xkTeam.xk2_ta ?? 0 },
                            { label: 'P3 ATT', val: xkTeam.xk3_ta ?? 0 },
                          ].map(({ label, val }) => (
                            <div key={label} className="text-center">
                              <div className="text-[10px] text-slate-500 font-semibold uppercase tracking-wide">{label}</div>
                              <div className="text-sm font-bold text-slate-400">{val}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                </>
                {/* Timeout Effectiveness */}
                {(() => {
                  const EMPTY = { count: 0, win3: 0, total3: 0, win_pct: null };
                  const te = displayStats.timeoutEffect ?? { us: EMPTY, them: EMPTY };
                  const noData = te.us.count === 0 && te.them.count === 0;
                  const basePct = te.base_pct != null ? Math.round(te.base_pct * 100) : null;
                  return (
                    <div className="bg-surface rounded-xl p-3 space-y-2">
                      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Timeout Effectiveness</p>
                      <p className="text-[11px] text-slate-500 -mt-1 mb-2">Win % in the 3 rallies immediately following each timeout{basePct != null && <>, next to our normal {basePct}% of all rallies</>}</p>
                      {noData ? (
                        <p className="text-xs text-slate-500 text-center py-2">No timeout data</p>
                      ) : (
                        <div className="grid grid-cols-2 gap-3">
                          {[
                            { label: 'Our Timeouts', who: 'Our', logo: teamColors?.logoDataUrl ?? null, d: te.us   },
                            { label: 'Opp Timeouts', who: 'Opp', logo: oppLogo ?? null,                 d: te.them },
                          ].map(({ label, who, logo, d }) => {
                            const pct   = d.win_pct != null ? Math.round(d.win_pct * 100) : null;
                            const vs    = timeoutVsNormal(pct, basePct);
                            const color = { good: 'text-emerald-400', same: 'text-yellow-400', bad: 'text-red-400' }[vs?.tone] ?? 'text-slate-400';
                            return (
                              <div key={label} className="bg-slate-800/60 rounded-lg p-3 text-center">
                                <div className="text-sm md:text-lg text-slate-400 mb-1 min-h-8 md:min-h-10 flex items-center justify-center gap-2">
                                  {/* Team logo in place of "Our" / "Opp" when uploaded */}
                                  {logo ? <TeamLogo src={logo} className="h-8 md:h-10 w-auto max-w-[3rem] md:max-w-[4rem]" /> : who} Timeouts
                                </div>
                                <div className={`text-2xl font-black ${color}`}>
                                  {pct != null ? `${pct}%` : '—'}
                                </div>
                                {vs && <div className={`text-xs md:text-sm font-bold ${color}`}>{vs.text}</div>}
                                <div className="text-sm md:text-lg text-white mt-1">
                                  {d.win3}/{d.total3} pts · {d.count} TO{d.count !== 1 ? 's' : ''}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {!noData && te.list?.length > 0 && (() => {
                        // Each timeout, in match order: set, score when called, who called it,
                        // and how many of the next 3 rallies we won.
                        const setNum = Object.fromEntries((sets ?? []).map(s => [s.id, s.set_number]));
                        const rows = [...te.list].sort((a, b) =>
                          ((setNum[a.set_id] ?? 0) - (setNum[b.set_id] ?? 0)) || (a.rally_number - b.rally_number));
                        const ourLabel = teamColors?.abbr || 'Our';
                        return (
                          <div className="pt-1 divide-y divide-slate-700/60">
                            {rows.map((t, i) => {
                              const hasScore = t.our_score != null && t.opp_score != null;
                              const state = !hasScore ? '' : t.our_score > t.opp_score ? 'Up' : t.our_score < t.opp_score ? 'Down' : 'Tied';
                              const good = t.of > 0 && t.won * 2 > t.of;
                              const logo = t.side === 'us' ? (teamColors?.logoDataUrl ?? null) : (oppLogo ?? null);
                              return (
                                <div key={i} className="grid grid-cols-4 items-center gap-x-3 py-2 text-sm">
                                  <span className="text-slate-400">Set {setNum[t.set_id] ?? '?'}</span>
                                  <span className="text-slate-300 tabular-nums text-center">{hasScore ? `${state} ${t.our_score}–${t.opp_score}` : '—'}</span>
                                  <span className="flex items-center justify-center gap-1 text-slate-200 font-semibold">
                                    {logo ? <TeamLogo src={logo} className="h-4 w-auto max-w-[1.5rem]" /> : (t.side === 'us' ? ourLabel : 'Opp')} TO
                                  </span>
                                  <span className={`text-right font-semibold ${t.of === 0 ? 'text-slate-500' : good ? 'text-emerald-400' : 'text-red-400'}`}>
                                    {t.of === 0 ? 'No rallies after' : `→ Won ${t.won} of next ${t.of}`}{t.of > 0 && good ? ' ✓' : ''}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })()}
                {displayStats.opp && displayStats.team && (
                  <div className="space-y-3">
                    <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Team vs Opponent</p>
                    <TeamComparison
                      team={displayStats.team}
                      opp={displayStats.opp}
                      teamName={teamColors?.abbr || match?.team_name || 'Us'}
                      oppName={match?.opponent_name || 'Opponent'}
                      oppColor={opponentColor(oppLogoColor, accentHex())}
                    />
                  </div>
                )}
              </div>
            )}

            {tab === 'insights' && (
              <MatchInsightsPanel matchStats={displayStats} seasonId={match?.season_id} />
            )}

            {tab === 'rotation' && displayStats?.rotation && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 gap-4 text-center">
                  <SideoutPieChart so_pct={displayStats.rotation.so_pct} label="Sideout" />
                  <SideoutPieChart so_pct={displayStats.rotation.bp_pct} label="Serving Point" />
                </div>
                <RotationBarChart rotationRows={rotationRows} />
                <RotationRadarChart rotationStats={displayStats.rotation} />
                <RotationSpotlight rows={rotationRows} />
                <StatTable columns={ROTATION_COLS} rows={rotationRows} />
                {isOosRows.length > 0 && (
                  <div className="bg-surface rounded-xl p-3">
                    <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3">In System ({inSystemLabels().is}) vs Out of System ({inSystemLabels().oos}) by Rotation</p>
                    <MiniTable cols={ISOOS_COLS} rows={isOosRows} />
                  </div>
                )}
                {transRows.length > 0 && (
                  <div className="bg-surface rounded-xl p-3">
                    <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3">Transition &amp; Free Ball Offense by Rotation</p>
                    <MiniTable cols={TRANS_COLS} rows={transRows} />
                  </div>
                )}
                {runRows.length > 0 && (
                  <div className="bg-surface rounded-xl p-3">
                    <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3">Scoring Runs by Rotation</p>
                    <p className="text-xs text-slate-500 mb-2">Runs of 2+ consecutive points, grouped by the rotation where the run started.</p>
                    <MiniTable cols={RUN_COLS} rows={runRows} />
                  </div>
                )}
                <SetDistByRotationPanel contacts={displayStats.contacts} positionMap={positionMap} />
                <CourtHeatMap contacts={contacts} />
              </div>
            )}

            {tab === 'serving' && (
              <>
                <SubToggle
                  options={[['all', 'ALL'], ['float', 'FLOAT'], ['top', 'TOP SPIN']]}
                  value={serveView}
                  onChange={(v) => { setServeView(v); }}
                />
                <StatTable
                  columns={SERVING_COLS[serveView]}
                  rows={playerRows}
                  totalsRow={statTotals?.[serveView]}
                  onNameClick={handlePlayerClick}
                  showGlossary
                />
                {displayStats?.serveZones && (
                  <ServeZoneGrid zones={displayStats.serveZones} />
                )}
                {displayStats?.contacts && (
                  <ServeReticlePlot contacts={displayStats.contacts} serveType={serveView} playerNames={shotPlayerNames} />
                )}
              </>
            )}

            {tab === 'passing' && (
              <StatTable columns={TAB_COLUMNS['passing']} rows={playerRows} totalsRow={statTotals?.passing} onNameClick={handlePlayerClick} showGlossary />
            )}

            {tab === 'attacking' && (
              <div className="space-y-4">
                <StatTable columns={TAB_COLUMNS['attacking']} rows={playerRows} totalsRow={statTotals?.attacking} onNameClick={handlePlayerClick} showGlossary />

                {/* Attack shot chart (hit-from → landing spot) */}
                {displayStats?.contacts && (
                  <div className="bg-slate-900/60 border border-slate-700/60 rounded-xl p-3">
                    <p className="text-xs font-black uppercase tracking-wider text-white text-center mb-2">Shot Chart</p>
                    <ShotChartPanel contacts={displayStats.contacts} playerNames={shotPlayerNames} usLabel={teamColors?.abbr} usLogo={teamColors?.logoDataUrl ?? null} themLogo={oppLogo ?? null} />
                  </div>
                )}

                {/* Set Distribution by Position */}
                {(() => {
                  const POS_ORDER  = ['OH', 'MB', 'OPP', 'S'];
                  const POS_LABELS = { OH: 'Outside', MB: 'Middle', OPP: 'Opposite/RS', S: 'Setter' };
                  // Normalize RS → OPP (same role, different label conventions)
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

                {/* In System vs Out of System */}
                {displayStats?.isOos && (
                  (displayStats.isOos.total.is.ta > 0 || displayStats.isOos.total.oos.ta > 0)
                ) && (
                  <div className="bg-surface rounded-xl p-3">
                    <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3">In System ({inSystemLabels().is}) vs Out of System ({inSystemLabels().oos})</p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { label: 'IS ATK',  val: fmtCount(displayStats.isOos.total.is.ta)        },
                        { label: 'IS Win%', val: fmtPct(displayStats.isOos.total.is.win_pct)     },
                        { label: 'IS K%',   val: fmtPct(displayStats.isOos.total.is.k_pct)       },
                        { label: 'IS HIT%', val: fmtHitting(displayStats.isOos.total.is.hit_pct) },
                        { label: 'OOS ATK',  val: fmtCount(displayStats.isOos.total.oos.ta)         },
                        { label: 'OOS Win%', val: fmtPct(displayStats.isOos.total.oos.win_pct)      },
                        { label: 'OOS K%',   val: fmtPct(displayStats.isOos.total.oos.k_pct)        },
                        { label: 'OOS HIT%', val: fmtHitting(displayStats.isOos.total.oos.hit_pct)  },
                      ].map(({ label, val }) => (
                        <div key={label} className="bg-slate-800/60 rounded-lg p-2 text-center">
                          <div className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide">{label}</div>
                          <div className="text-lg font-black text-primary mt-0.5">{val}</div>
                        </div>
                      ))}
                    </div>
                    {displayStats.isOos.total.unrated > 0 && <p className="text-xs text-slate-400 mt-2">{unratedNote(displayStats.isOos.total.unrated)}</p>}
                  </div>
                )}

                {/* Freeball & Transition Attack */}
                {displayStats?.transitionAttack && (
                  (displayStats.transitionAttack.free.total.ta > 0 || displayStats.transitionAttack.transition.total.ta > 0)
                ) && (
                  <div className="bg-surface rounded-xl p-3">
                    <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3">Freeball &amp; Transition Attack</p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { label: 'FB ATK',  val: fmtCount(displayStats.transitionAttack.free.total.ta)            },
                        { label: 'FB Win%', val: fmtPct(displayStats.transitionAttack.free.total.win_pct)         },
                        { label: 'FB K%',   val: fmtPct(displayStats.transitionAttack.free.total.k_pct)           },
                        { label: 'FB HIT%', val: fmtHitting(displayStats.transitionAttack.free.total.hit_pct)     },
                        { label: 'TR ATK',  val: fmtCount(displayStats.transitionAttack.transition.total.ta)       },
                        { label: 'TR Win%', val: fmtPct(displayStats.transitionAttack.transition.total.win_pct)   },
                        { label: 'TR K%',   val: fmtPct(displayStats.transitionAttack.transition.total.k_pct)     },
                        { label: 'TR HIT%', val: fmtHitting(displayStats.transitionAttack.transition.total.hit_pct) },
                      ].map(({ label, val }) => (
                        <div key={label} className="bg-slate-800/60 rounded-lg p-2 text-center">
                          <div className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide">{label}</div>
                          <div className="text-lg font-black text-primary mt-0.5">{val}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Kill% by Pass Rating (xK%) */}
                {(() => {
                  const xkRows = playerRows.filter(r => (r.xk1_ta ?? 0) > 0 || (r.xk2_ta ?? 0) > 0 || (r.xk3_ta ?? 0) > 0);
                  if (!xkRows.length) return null;
                  return (
                    <div className="bg-surface rounded-xl p-3">
                      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3">Kill% by Pass Rating (xK%)</p>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="border-b border-slate-700">
                              <th className="px-2 py-1.5 text-left font-semibold text-slate-400">Player</th>
                              <th className="px-2 py-1.5 text-right font-semibold text-slate-400">xK1%</th>
                              <th className="px-2 py-1.5 text-right font-semibold text-slate-400">xK2%</th>
                              <th className="px-2 py-1.5 text-right font-semibold text-slate-400">xK3%</th>
                            </tr>
                          </thead>
                          <tbody>
                            {xkRows.map((r, i) => (
                              <tr key={r.id} className={`border-b border-slate-800/60 ${i % 2 !== 0 ? 'bg-slate-900/30' : ''}`}>
                                <td className="px-2 py-1.5 text-slate-300">{r.name}</td>
                                <td className="px-2 py-1.5 text-right tabular-nums text-slate-300">{fmtPct(r.xk1)}</td>
                                <td className="px-2 py-1.5 text-right tabular-nums text-slate-300">{fmtPct(r.xk2)}</td>
                                <td className="px-2 py-1.5 text-right tabular-nums text-slate-300">{fmtPct(r.xk3)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })()}

                {(() => {
                  const xkRows = playerRows.filter(r => (r.xk1_ta ?? 0) > 0 || (r.xk2_ta ?? 0) > 0 || (r.xk3_ta ?? 0) > 0);
                  if (!xkRows.length) return null;
                  return (
                    <div className="bg-surface rounded-xl p-3">
                      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3">Hit% by Pass Rating (xHIT%)</p>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="border-b border-slate-700">
                              <th className="px-2 py-1.5 text-left font-semibold text-slate-400">Player</th>
                              <th className="px-2 py-1.5 text-right font-semibold text-slate-400">xHIT1</th>
                              <th className="px-2 py-1.5 text-right font-semibold text-slate-400">xHIT2</th>
                              <th className="px-2 py-1.5 text-right font-semibold text-slate-400">xHIT3</th>
                            </tr>
                          </thead>
                          <tbody>
                            {xkRows.map((r, i) => (
                              <tr key={r.id} className={`border-b border-slate-800/60 ${i % 2 !== 0 ? 'bg-slate-900/30' : ''}`}>
                                <td className="px-2 py-1.5 text-slate-300">{r.name}</td>
                                <td className="px-2 py-1.5 text-right tabular-nums text-slate-300">{fmtHitting(r.xhit1)}</td>
                                <td className="px-2 py-1.5 text-right tabular-nums text-slate-300">{fmtHitting(r.xhit2)}</td>
                                <td className="px-2 py-1.5 text-right tabular-nums text-slate-300">{fmtHitting(r.xhit3)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })()}

                {/* Dig-to-Kill% */}
              </div>
            )}

            {tab === 'setting' && (
              <StatTable columns={TAB_COLUMNS['setting']} rows={playerRows} totalsRow={statTotals?.setting} onNameClick={handlePlayerClick} showGlossary />
            )}

            {tab === 'blocking' && (
              <StatTable columns={TAB_COLUMNS['blocking']} rows={playerRows} totalsRow={statTotals?.blocking} onNameClick={handlePlayerClick} showGlossary />
            )}

            {tab === 'defense' && (
              <StatTable columns={TAB_COLUMNS['defense']} rows={playerRows} totalsRow={statTotals?.defense} onNameClick={handlePlayerClick} showGlossary />
            )}

            {tab === 'ver' && (
              <StatTable columns={TAB_COLUMNS['ver']} rows={playerRows} totalsRow={statTotals?.ver} onNameClick={handlePlayerClick} showGlossary />
            )}

            {tab === 'compare' && (
              <PlayerComparison playerRows={playerRows} />
            )}

            {tab === 'report' && displayStats && (() => {
              const t = displayStats.team;
              const numSets = setsShown;
              const blkPerSet = ((t.bs ?? 0) + (t.ba ?? 0) * 0.5) / numSets;
              const digPerSet = (t.dig ?? 0) / numSets;

              const teamVer = statTotals?.ver?.ver_raw ?? null;

              const categories = [
                {
                  label: 'Serving',
                  icon: '🏐',
                  ...letterGrade(t.si_pct, [0.80, 0.72, 0.63, 0.55]),
                  stats: [
                    { label: 'Srv In%',  val: fmtPct(t.si_pct)      },
                    { label: 'Ace%',     val: fmtPct(t.ace_pct)     },
                    { label: 'Aces',     val: t.ace ?? 0             },
                    { label: 'Errors',   val: t.se  ?? 0             },
                  ],
                  note: t.si_pct >= 0.80 ? 'Elite serving pressure' : t.si_pct >= 0.63 ? 'Acceptable in-play rate' : 'Too many serve errors',
                },
                {
                  label: 'Passing',
                  icon: '🤲',
                  ...letterGrade(t.apr, [2.4, 2.1, 1.8, 1.5]),
                  stats: [
                    { label: 'APR',      val: t.apr != null ? t.apr.toFixed(2) : '—' },
                    { label: '3-Opt%',   val: fmtPct(t.pp_pct)     },
                    { label: 'Passes',   val: t.pa  ?? 0             },
                    { label: 'Aced',     val: t.p0  ?? 0             },
                  ],
                  note: t.apr == null ? 'Passes were not rated' : t.apr >= 2.4 ? 'Excellent ball control' : t.apr >= 1.8 ? 'Serviceable passing' : 'Passing broke down',
                },
                {
                  label: 'Attacking',
                  icon: '',
                  ...letterGrade(t.hit_pct, [0.300, 0.200, 0.100, 0.000]),
                  stats: [
                    { label: 'HIT%',     val: fmtHitting(t.hit_pct) },
                    { label: 'K%',       val: fmtPct(t.k_pct)       },
                    { label: 'Kills',    val: t.k   ?? 0             },
                    { label: 'Errors',   val: t.ae  ?? 0             },
                  ],
                  note: (t.hit_pct ?? 0) >= 0.300 ? 'Dominant offense' : (t.hit_pct ?? 0) >= 0.100 ? 'Solid first-ball offense' : 'Offense struggled to convert',
                },
                {
                  label: 'Blocking',
                  icon: '🛡',
                  ...letterGrade(blkPerSet, [2.5, 1.8, 1.2, 0.6]),
                  stats: [
                    { label: 'BS',       val: t.bs  ?? 0             },
                    { label: 'BA',       val: t.ba  ?? 0             },
                    { label: 'Blk/Set',  val: blkPerSet.toFixed(1)   },
                    { label: 'Errors',   val: t.be  ?? 0             },
                  ],
                  note: blkPerSet >= 2.5 ? 'Strong net presence' : blkPerSet >= 1.2 ? 'Adequate blocking' : 'Net game needs work',
                },
                {
                  label: 'Defense',
                  icon: '🔒',
                  ...letterGrade(digPerSet, [15, 12, 9, 6]),
                  stats: [
                    { label: 'Digs',     val: t.dig    ?? 0          },
                    { label: 'Free',     val: t.fb_dig ?? 0          },
                    { label: 'Dig/Set',  val: digPerSet.toFixed(1)   },
                    { label: 'Errors',   val: t.de     ?? 0          },
                    { label: 'FBR',      val: t.fbr    ?? 0          },
                  ],
                  note: digPerSet >= 15 ? 'Outstanding floor defense' : digPerSet >= 9 ? 'Solid defensive effort' : 'Defense gave up too much',
                },
              ];

              const gradePoints = { A: 4, B: 3, C: 2, D: 1, F: 0, '—': null };
              const validGrades = categories.map(c => gradePoints[c.grade]).filter(g => g != null);
              const gpa = validGrades.length ? validGrades.reduce((s, g) => s + g, 0) / validGrades.length : null;
              const overallGrade = gpa == null ? '—' :
                gpa >= 3.7 ? 'A' : gpa >= 3.3 ? 'A-' : gpa >= 3.0 ? 'B+' :
                gpa >= 2.7 ? 'B' : gpa >= 2.3 ? 'B-' : gpa >= 2.0 ? 'C+' :
                gpa >= 1.7 ? 'C' : gpa >= 1.3 ? 'C-' : gpa >= 1.0 ? 'D' : 'F';
              const overallColor = gpa == null ? 'text-slate-500' : gpa >= 3.0 ? 'text-emerald-400' : gpa >= 2.0 ? 'text-yellow-400' : 'text-red-400';

              return (
                <div className="space-y-4">
                  {/* Season comparison strip */}
                  {seasonAvgs && (() => {
                    const t = displayStats.team;
                    const comparisons = [
                      { label: 'HIT%',    today: t.hit_pct,             avg: seasonAvgs.hit_pct,  fmt: fmtHitting, higherBetter: true  },
                      { label: 'SRV%',    today: t.si_pct,              avg: seasonAvgs.si_pct,   fmt: fmtPct,     higherBetter: true  },
                      { label: 'APR',     today: t.apr,                 avg: seasonAvgs.apr,      fmt: v => v != null ? v.toFixed(2) : '—', higherBetter: true },
                      { label: 'ACE%',    today: t.ace_pct,             avg: seasonAvgs.ace_pct,  fmt: fmtPct,     higherBetter: true  },
                      { label: 'DIG/S',   today: (t.dig ?? 0) / numSets, avg: seasonAvgs.dig_ps,  fmt: v => v != null ? v.toFixed(1) : '—', higherBetter: true },
                      { label: 'K/S',     today: (t.k ?? 0) / numSets,  avg: seasonAvgs.k_ps,    fmt: v => v != null ? v.toFixed(1) : '—', higherBetter: true },
                      { label: 'VER/S',   today: teamVer,               avg: seasonAvgs.ver_ps,   fmt: v => v != null ? v.toFixed(1) : '—', higherBetter: true },
                    ];
                    return (
                      <div className="bg-surface rounded-xl overflow-hidden">
                        <div className="px-3 py-2 border-b border-slate-700/60">
                          <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">vs Season Avg</span>
                          <span className="text-[10px] text-slate-600 ml-1">({seasonAvgs.n} prior matches)</span>
                        </div>
                        <div className="grid grid-cols-7 divide-x divide-slate-700/40">
                          {comparisons.map(({ label, today, avg, fmt, higherBetter }) => {
                            const delta = today != null && avg != null ? (today - avg) * (higherBetter ? 1 : -1) : null;
                            const up   = delta != null && delta > 0.005;
                            const down = delta != null && delta < -0.005;
                            return (
                              <div key={label} className="p-2.5 text-center">
                                <div className="text-[11.5px] font-bold uppercase tracking-wider text-white mb-1">{label}</div>
                                <div className="text-[17.5px] font-black text-slate-200 tabular-nums leading-none">{fmt(today)}</div>
                                <div className={`text-[12.5px] font-bold tabular-nums mt-0.5 ${up ? 'text-emerald-400' : down ? 'text-red-400' : 'text-slate-500'}`}>
                                  {up ? '▲' : down ? '▼' : '—'} {avg != null ? fmt(avg) : '—'}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Overall GPA */}
                  <div className="bg-surface rounded-2xl p-4 flex items-center gap-4">
                    <div className="text-center shrink-0">
                      <div className={`text-5xl font-black leading-none ${overallColor}`} style={{ fontFamily: "'Orbitron', sans-serif" }}>{overallGrade}</div>
                      <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mt-1">Overall</div>
                    </div>
                    <div className="flex-1 grid divide-x divide-slate-700/50 border-l border-slate-700/50"
                      style={{ gridTemplateColumns: `repeat(${categories.length || 1}, minmax(0, 1fr))` }}>
                      {categories.map(c => (
                        <div key={c.label} className="flex flex-col items-center justify-center px-1 text-center">
                          <span className={`text-3xl font-black leading-none ${c.color}`} style={{ fontFamily: "'Orbitron', sans-serif" }}>{c.grade}</span>
                          <span className="text-xs text-slate-400 mt-1.5 truncate max-w-full">{c.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Category cards */}
                  {categories.map(({ label, grade, color, stats, note }) => (
                    <div key={label} className={`rounded-xl border overflow-hidden ${GRADE_COLOR[grade] ?? 'bg-slate-800 border-slate-700'}`}>
                      <div className="flex items-center gap-3 px-4 py-2.5 border-b border-white/5">
                        <span className="font-bold text-sm text-white">{label}</span>
                        <span className="text-slate-500 font-bold">-</span>
                        <span className={`text-2xl font-black ${color}`} style={{ fontFamily: "'Orbitron', sans-serif" }}>{grade}</span>
                      </div>
                      <div className="grid grid-cols-4 divide-x divide-white/5 px-0 py-2">
                        {stats.map(({ label: sl, val }) => (
                          <div key={sl} className="text-center px-2">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{sl}</div>
                            <div className="text-base font-black text-slate-200 tabular-nums">{val}</div>
                          </div>
                        ))}
                      </div>
                      <div className="px-4 pb-2.5 text-[11px] text-slate-400 italic">{note}</div>
                    </div>
                  ))}

                  {/* Player VER — this match vs season avg */}
                  {(() => {
                    const verRows = playerRows
                      .filter(r => r.sp > 0 && r.ver != null)
                      .map(r => ({
                        name: r.name,
                        id:   r.id,
                        ver:  r.ver,
                        avg:  playerSeasonVers?.[r.id] != null ? playerSeasonVers[r.id] * (r.pos_mult ?? 1) : null,
                      }))
                      .sort((a, b) => (b.ver ?? -999) - (a.ver ?? -999));
                    if (!verRows.length) return null;
                    return (
                      <div className="bg-slate-800 rounded-xl overflow-hidden border border-slate-700/50">
                        <div className="flex items-center gap-3 px-4 py-2.5 border-b border-slate-700/60">
                          <span className="text-lg">📊</span>
                          <span className="font-bold text-sm text-white flex-1">Player wVER</span>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">vs season avg</span>
                        </div>
                        <div className="divide-y divide-slate-700/30">
                          {verRows.map(({ name, ver, avg }) => {
                            const delta = ver != null && avg != null ? ver - avg : null;
                            const up    = delta != null && delta > 0.5;
                            const down  = delta != null && delta < -0.5;
                            return (
                              <div key={name} className="flex items-center gap-3 px-4 py-2.5">
                                <span className="text-sm text-slate-300 flex-1 truncate">{name}</span>
                                {avg != null && (
                                  <span className="text-xs text-slate-500 tabular-nums">avg {avg.toFixed(1)}</span>
                                )}
                                <span className={`text-sm font-black tabular-nums w-16 text-right ${
                                  up ? 'text-emerald-400' : down ? 'text-red-400' : 'text-slate-200'
                                }`}>
                                  {ver.toFixed(1)}{up ? ' ▲' : down ? ' ▼' : ''}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  <div className="space-y-8 pt-2">
                    <SetTrendsChart contacts={contacts} sets={sets ?? []} />
                    <div className="border-t border-slate-700/50 pt-6">
                      <RallyHistogram contacts={contacts} />
                    </div>
                    <div className="border-t border-slate-700/50 pt-6">
                      <WinProbChart
                        rawRallies={rawRallies}
                        sets={sets ?? []}
                        format={match?.format ?? FORMAT.BEST_OF_5}
                        historicalPQ={historicalPQ}
                        lastSetScore={match?.last_set_score}
                      />
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="pt-6">
              <Button size="lg" className="w-full" onClick={() => navigate('/')}>
                Done
              </Button>
            </div>
          </div>
        </>
      )}

      {!loading && !match && (
        <div className="p-4 text-slate-400">Match not found.</div>
      )}

      {/* Off-screen share card — rendered for html2canvas capture */}
      <ShareCard
        cardRef={shareCardRef}
        match={match}
        sets={sets}
        stats={stats}
        teamColors={teamColors}
        seasonRecord={seasonRecord}
        playerNames={playerNames}
        oppLogo={oppLogo}
      />

      {editMenuOpen && (
        <Modal title="Edit Match" onClose={() => setEditMenuOpen(false)}>
          <div className="space-y-2">
            {[
              { label: 'Match Details', sub: 'Date, opponent, record, location, type', go: openEditModal },
              ...(match.status === 'complete' ? [{
                label: 'Result / Add Set', sub: `Sets won ${match.our_sets_won ?? 0}–${match.opp_sets_won ?? 0}`,
                go: () => {
                  setEditOurSets(match.our_sets_won ?? 0);
                  setEditOppSets(match.opp_sets_won ?? 0);
                  setAddSetOurScore('');
                  setAddSetOppScore('');
                  setEditResultOpen(true);
                },
              }] : []),
              ...(sets ?? []).filter(s => s.status === 'complete').map(s => ({
                label: `Set ${s.set_number}`, sub: `${s.our_score}–${s.opp_score}`, go: () => setReviseModalSet(s),
              })),
            ].map(item => (
              <button
                key={item.label}
                onClick={() => { setEditMenuOpen(false); item.go(); }}
                className="w-full flex items-center justify-between rounded-lg bg-slate-800 hover:bg-slate-700 px-4 py-3 text-left transition-colors"
              >
                <span>
                  <span className="block text-sm font-bold text-white">{item.label}</span>
                  <span className="block text-xs text-slate-400">{item.sub}</span>
                </span>
                <span className="text-slate-500 text-lg">›</span>
              </button>
            ))}
          </div>
        </Modal>
      )}

      {maxPrepsWarn && (
        <ConfirmDialog
          title="MaxPreps file may not upload"
          message={maxPrepsWarn}
          confirmLabel="Download anyway"
          onCancel={() => setMaxPrepsWarn(null)}
          onConfirm={() => { setMaxPrepsWarn(null); downloadMaxPreps(); }}
        />
      )}
      {editOpen && (
        <Modal
          title="Edit Match Details"
          onClose={() => setEditOpen(false)}
          footer={
            <>
              <button onClick={() => setEditOpen(false)} className="px-4 py-2 text-sm text-slate-400 hover:text-white transition-colors">
                Cancel
              </button>
              <button
                onClick={handleEditSave}
                disabled={editSaving || !editForm.opp.trim()}
                className="px-4 py-2 text-sm font-semibold bg-primary text-white rounded-lg disabled:opacity-50"
              >
                {editSaving ? 'Saving…' : 'Save'}
              </button>
            </>
          }
        >
          <div className="space-y-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Date</label>
              <input type="date" value={editForm.date} onChange={(e) => setEditForm(f => ({ ...f, date: e.target.value }))}
                className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary" />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Opponent</label>
              <input type="text" value={editForm.opp} onChange={(e) => setEditForm(f => ({ ...f, opp: e.target.value }))}
                className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary" />
            </div>
            <div className="flex gap-3">
              <div className="flex-1">
                <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Abbr</label>
                <input type="text" value={editForm.oppAbbr} maxLength={3}
                  onChange={(e) => setEditForm(f => ({ ...f, oppAbbr: e.target.value.toUpperCase() }))}
                  className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary" />
              </div>
              <div className="flex-1">
                <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Record</label>
                <input type="text" value={editForm.oppRecord} placeholder="12-3"
                  onChange={(e) => setEditForm(f => ({ ...f, oppRecord: e.target.value }))}
                  className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary" />
              </div>
              <div style={{ width: '5rem' }}>
                <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Rank</label>
                <input type="number" min="1" value={editForm.oppRank} placeholder="—"
                  onChange={(e) => setEditForm(f => ({ ...f, oppRank: e.target.value }))}
                  className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary" />
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Location</label>
              <div className="flex gap-2">
                {['home', 'away', 'neutral'].map((loc) => (
                  <button key={loc} onClick={() => setEditForm(f => ({ ...f, loc }))}
                    className={`flex-1 py-2 rounded-lg text-sm font-semibold capitalize transition-colors
                      ${editForm.loc === loc ? 'bg-primary text-white' : 'bg-slate-800 text-slate-400 hover:bg-slate-700'}`}>
                    {loc}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Conference</label>
              <div className="flex gap-2">
                {[['conference', 'Con'], ['non-con', 'Non-Con']].map(([val, label]) => (
                  <button key={val} onClick={() => setEditForm(f => ({ ...f, conf: val }))}
                    className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-colors
                      ${editForm.conf === val ? 'bg-primary text-white' : 'bg-slate-800 text-slate-400 hover:bg-slate-700'}`}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Type</label>
              <div className="grid grid-cols-2 gap-2">
                {[['reg-season', 'Reg Season'], ['tourney', 'Tourney'], ['ihsa-playoffs', playoffLabel], ['exhibition', 'Exhibition']].map(([val, label]) => (
                  <button key={val} onClick={() => setEditForm(f => ({ ...f, matchType: val }))}
                    className={`py-2 rounded-lg text-sm font-semibold transition-colors
                      ${editForm.matchType === val ? 'bg-primary text-white' : 'bg-slate-800 text-slate-400 hover:bg-slate-700'}`}>
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Tournament Name + Round */}
            {editForm.matchType === 'tourney' && (
              <>
                <div>
                  <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
                    Tournament Name <span className="text-slate-500 normal-case font-normal">(optional)</span>
                  </label>
                  <input
                    type="text"
                    value={editForm.tourneyName}
                    onChange={(e) => setEditForm(f => ({ ...f, tourneyName: e.target.value }))}
                    placeholder="ex: Holiday Classic, IHSA Sectional…"
                    className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary placeholder-slate-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Round</label>
                  <div className="flex gap-2">
                    {[['pool', 'Pool Play'], ['bracket', 'Bracket / Playoffs']].map(([val, label]) => (
                      <button
                        key={val}
                        onClick={() => setEditForm(f => ({ ...f, tourneyRound: val }))}
                        className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-colors
                          ${editForm.tourneyRound === val ? 'bg-primary text-white' : 'bg-slate-800 text-slate-400 hover:bg-slate-700'}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* Playoff Round */}
            {editForm.matchType === 'ihsa-playoffs' && (
              <div>
                <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Playoff Round</label>
                <input
                  type="text"
                  value={editForm.playoffRound}
                  onChange={(e) => setEditForm(f => ({ ...f, playoffRound: e.target.value }))}
                  placeholder="ex: Regional, Sectional, Super-Sectional, State…"
                  className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary placeholder-slate-500"
                />
                <label className="block text-xs text-slate-400 mb-1 mt-3 font-semibold uppercase tracking-wide">Opponent Playoff Seed</label>
                <input
                  type="number"
                  min="1"
                  inputMode="numeric"
                  value={editForm.oppSeed}
                  onChange={(e) => setEditForm(f => ({ ...f, oppSeed: e.target.value }))}
                  placeholder="ex: 3"
                  className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary placeholder-slate-500"
                />
                <label className="block text-xs text-slate-400 mb-1 mt-3 font-semibold uppercase tracking-wide">Our Playoff Seed</label>
                <input
                  type="number"
                  min="1"
                  inputMode="numeric"
                  value={ourSeed.value}
                  onChange={ourSeed.onChange}
                  placeholder="ex: 2"
                  className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary placeholder-slate-500"
                />
              </div>
            )}
          </div>
        </Modal>
      )}

      {editResultOpen && (
        <Modal
          title="Correct Set Result"
          onClose={() => setEditResultOpen(false)}
          footer={
            <>
              <button onClick={() => setEditResultOpen(false)} className="px-4 py-2 text-sm text-slate-400 hover:text-white transition-colors">
                Cancel
              </button>
              <button
                onClick={handleResultSave}
                disabled={editResultSaving}
                className="px-4 py-2 text-sm font-semibold bg-primary text-white rounded-lg disabled:opacity-50"
              >
                {editResultSaving ? 'Saving…' : 'Save'}
              </button>
            </>
          }
        >
          <div className="space-y-5">
            <div className="space-y-3">
              <p className="text-sm text-slate-400">
                Correct the sets-won count if the final result was recorded incorrectly.
              </p>
              <div className="flex gap-4 items-end">
                <div className="flex-1">
                  <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
                    {match.team_name || 'Our Sets'}
                  </label>
                  <input
                    type="number" min="0" max="5" value={editOurSets}
                    onChange={(e) => setEditOurSets(Math.max(0, parseInt(e.target.value, 10) || 0))}
                    className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm text-center font-bold focus:outline-none focus:border-primary"
                  />
                </div>
                <span className="text-xl font-black text-slate-500 pb-2">–</span>
                <div className="flex-1">
                  <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
                    {match.opponent_name || 'Their Sets'}
                  </label>
                  <input
                    type="number" min="0" max="5" value={editOppSets}
                    onChange={(e) => setEditOppSets(Math.max(0, parseInt(e.target.value, 10) || 0))}
                    className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm text-center font-bold focus:outline-none focus:border-primary"
                  />
                </div>
              </div>
            </div>
            <div className="border-t border-slate-700 pt-4 space-y-3">
              <p className="text-sm text-slate-400">
                Add a missing set if stat-taking had issues for one set.
              </p>
              <div className="flex gap-3 items-end">
                <div className="flex-1">
                  <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Us</label>
                  <input
                    type="number" min="0" value={addSetOurScore} placeholder="—"
                    onChange={(e) => setAddSetOurScore(e.target.value)}
                    className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm text-center font-bold focus:outline-none focus:border-primary"
                  />
                </div>
                <span className="text-xl font-black text-slate-500 pb-2">–</span>
                <div className="flex-1">
                  <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Them</label>
                  <input
                    type="number" min="0" value={addSetOppScore} placeholder="—"
                    onChange={(e) => setAddSetOppScore(e.target.value)}
                    className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm text-center font-bold focus:outline-none focus:border-primary"
                  />
                </div>
                <button
                  onClick={handleAddSet}
                  disabled={addSetSaving || addSetOurScore === '' || addSetOppScore === ''}
                  className="pb-0.5 px-4 py-2 text-sm font-semibold bg-slate-700 hover:bg-slate-600 text-white rounded-lg disabled:opacity-40 transition-colors self-end"
                >
                  {addSetSaving ? 'Adding…' : 'Add Set'}
                </button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {reviseModalSet && (
        <ReviseSetModal
          set={reviseModalSet}
          matchId={id}
          onClose={() => setReviseModalSet(null)}
          onBoxScore={(s) => { setReviseModalSet(null); setBoxScoreSet(s); }}
        />
      )}

      {match && sets && !nextSetPromptClosed && !reviseModalSet && !boxScoreSet && !addSetSaving
        && needsNextSetChoice(match, sets) && (
        <NextSetPrompt matchId={id} match={match} sets={sets} onClose={() => setNextSetPromptClosed(true)} />
      )}

      {boxScoreSet && (
        <BoxScoreEntryModal
          set={boxScoreSet}
          matchId={id}
          players={playerList}
          onClose={() => setBoxScoreSet(null)}
          onSaved={() => { setBoxScoreSet(null); setNextSetPromptClosed(false); setStatsVersion((v) => v + 1); }}
        />
      )}

      {showCorrections && stats && (
        <VideoCorrectionsModal
          matchId={id}
          sets={sets ?? []}
          playerList={playerList}
          displayStats={displayStats}
          onCorrect={() => setStatsVersion((v) => v + 1)}
          onClose={() => setShowCorrections(false)}
        />
      )}

    </div>
  );
}
