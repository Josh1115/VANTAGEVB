import { fmtHitting } from '../../stats/formatters';
import { useState } from 'react';
import { fmtDate } from '../../utils/playerProfile';

const box = 'bg-slate-900/60 border border-slate-700/60 rounded-xl p-3';
const head = 'text-xs font-black uppercase tracking-wider text-white';
const link = 'text-xs font-bold text-primary';
const n = (v) => (v == null ? '—' : Number.isInteger(v) ? v : Math.round(v * 10) / 10);
const CAREER_COLS = [['sp', 'SP'], ['k', 'K'], ['kps', 'K/S'], ['hit_pct', 'HIT%'], ['ace', 'ACE'], ['dig', 'DIG'], ['ast', 'AST'], ['blk', 'BLK']];
const cell = (r, k) => (k === 'hit_pct' ? (r[k] == null ? '—' : fmtHitting(r[k])) : k === 'kps' ? (r[k] == null ? '—' : r[k].toFixed(1)) : n(r[k]));

// Overview tab: recent matches, career by season, season highs, achievements.
export function PlayerOverview({ games = [], career = null, highs = [], careerHighs = [], feed = [], onOpenTab, onOpenMatch }) {
  const [showAllFeed, setShowAllFeed] = useState(false);
  return (
    <div className="p-3 space-y-3">
      <div className={box}>
        <div className="flex items-center justify-between mb-2">
          <p className={head}>Recent Matches</p>
          {games.length > 0 && <button className={link} onClick={() => onOpenTab?.('bygame')}>Full game log →</button>}
        </div>
        {games.length === 0 ? (
          <p className="text-xs text-slate-500 py-2 text-center">No matches played yet this season.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr className="text-slate-400 text-[10px] uppercase">
                  <th className="text-left font-bold py-1 pr-2">Date</th>
                  <th className="text-left font-bold py-1 pr-2">Opp</th>
                  <th className="text-left font-bold py-1 pr-2">Result</th>
                  {['K', 'HIT', 'ACE', 'DIG', 'AST'].map((h) => <th key={h} className="text-right font-bold py-1 pl-2">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {games.map((g) => (
                  <tr key={g._key} className="border-t border-slate-800">
                    <td className="py-1.5 pr-2 text-slate-300">{g.date}</td>
                    <td className="py-1.5 pr-2 text-white font-semibold truncate max-w-[7rem]">{g.opp}</td>
                    <td className="py-1.5 pr-2 font-bold">
                      {g.result ? <span className={g.result === 'W' ? 'text-emerald-400' : 'text-red-400'}>{g.result} <span className="text-slate-400 font-semibold">{g.score}</span></span> : <span className="text-slate-500">—</span>}
                    </td>
                    <td className="py-1.5 pl-2 text-right text-white">{n(g.k)}</td>
                    <td className="py-1.5 pl-2 text-right text-white">{g.hit_pct == null ? '—' : fmtHitting(g.hit_pct)}</td>
                    <td className="py-1.5 pl-2 text-right text-white">{n(g.ace)}</td>
                    <td className="py-1.5 pl-2 text-right text-white">{n(g.dig)}</td>
                    <td className="py-1.5 pl-2 text-right text-white">{n(g.ast)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {career?.rows?.length > 0 && (
        <div className={box}>
          <div className="flex items-center justify-between mb-2">
            <p className={head}>Career Stats</p>
            <button className={link} onClick={() => onOpenTab?.('season')}>All stats →</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr className="text-slate-400 text-[10px] uppercase">
                  <th className="text-left font-bold py-1 pr-2">Season</th>
                  {CAREER_COLS.map(([, l]) => <th key={l} className="text-right font-bold py-1 pl-2">{l}</th>)}
                </tr>
              </thead>
              <tbody>
                {[...career.rows, ...(career.rows.length > 1 && career.career ? [{ ...career.career, isTotal: true }] : [])].map((r) => (
                  <tr key={r.label} className={`border-t ${r.isTotal ? 'border-slate-600 font-black' : 'border-slate-800'}`}>
                    <td className={`py-1.5 pr-2 whitespace-nowrap ${r.isTotal ? 'text-white uppercase' : 'text-slate-300 font-semibold'}`}>{r.label}</td>
                    {CAREER_COLS.map(([k]) => <td key={k} className="py-1.5 pl-2 text-right text-white">{cell(r, k)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {[['Season Highs', highs], ['Career Highs', careerHighs]].map(([title, list]) => list.length > 0 && (
        <div key={title} className={box}>
          <p className={`${head} mb-2`}>{title}</p>
          <ul className="divide-y divide-slate-800">
            {list.map((h) => (
              <li key={h.key}>
                <button className="w-full flex items-center justify-between gap-2 py-1.5 text-left" onClick={() => onOpenMatch?.(h.matchId)}>
                  <span className="text-sm text-slate-300">{h.label}</span>
                  <span className="text-sm text-white font-black tabular-nums">{h.hit ? fmtHitting(h.value) : n(h.value)}
                    <span className="ml-2 text-xs font-semibold text-slate-400">vs {h.opp} · {h.date}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}

      {feed.length > 0 && (
        <div className={box}>
          <div className="flex items-center justify-between mb-2">
            <p className={head}>Achievements</p>
            <button className={link} onClick={() => onOpenTab?.('awards')}>All awards →</button>
          </div>
          <ul className="space-y-0.5">
            {feed.slice(0, showAllFeed ? feed.length : 6).map((f, i) => (
              <li key={`${f.text}-${i}`}>
                <button
                  className="w-full flex items-start gap-2.5 py-1.5 text-left disabled:cursor-default"
                  disabled={!f.matchId}
                  onClick={() => f.matchId && onOpenMatch?.(f.matchId)}
                >
                  <span className="text-base leading-none mt-0.5">{f.icon}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm text-white font-semibold">{f.text}</span>
                    <span className="block text-[11px] text-slate-400">{f.yearOnly ? 'Team award' : `vs ${f.opp ?? '—'} · ${fmtDate(f.when)}`}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {feed.length > 6 && (
            <button className={`${link} mt-1`} onClick={() => setShowAllFeed((v) => !v)}>{showAllFeed ? 'Show less' : `Show all ${feed.length}`}</button>
          )}
        </div>
      )}

    </div>
  );
}
