import { fmtHitting } from '../../stats/formatters';
import { useState } from 'react';
import { fmtDate } from '../../utils/playerProfile';
import { TeamLogo } from '../shared/TeamLogo';
import { normOppName } from '../../stats/queries';

const box = 'bg-slate-900/60 border border-slate-700/60 rounded-xl p-3';
const head = 'text-xs font-black uppercase tracking-wider text-white';
const headLg = head.replace('text-xs', 'text-sm');
const link = 'text-xs font-bold text-primary';
const n = (v) => (v == null ? '—' : Number.isInteger(v) ? v : Math.round(v * 10) / 10);
const CAREER_COLS = [['sp', 'SP'], ['k', 'K'], ['kps', 'K/S'], ['hit_pct', 'HIT%'], ['ace', 'ACE'], ['dig', 'DIG'], ['ast', 'AST'], ['blk', 'BLK']];
const cell = (r, k) => (r.pending ? '-' : k === 'hit_pct' ? (r[k] == null ? '—' : fmtHitting(r[k])) : k === 'kps' ? (r[k] == null ? '—' : r[k].toFixed(1)) : n(r[k]));

// Overview tab: recent matches, career by season, season highs, achievements.
export function PlayerOverview({ games = [], career = null, highs = [], careerHighs = [], feed = [], onOpenTab, onOpenMatch, oppLogos = null }) {
  const logoFor = (name) => oppLogos?.get(normOppName(name)) ?? null;
  const [showAllFeed, setShowAllFeed] = useState(false);
  return (
    <div className="p-3 space-y-3">
      <div className={box}>
        <div className="flex items-center justify-between mb-2">
          <p className={headLg}>Recent Matches</p>
          {games.length > 0 && <button className={link} onClick={() => onOpenTab?.('bygame')}>Full game log →</button>}
        </div>
        {games.length === 0 ? (
          <p className="text-xs text-slate-500 py-2 text-center">No matches played yet this season.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="text-slate-400 text-xs uppercase">
                  <th className="text-left font-bold py-1 pr-2">Date</th>
                  <th className="text-left font-bold py-1 pr-2">Opp</th>
                  <th className="text-left font-bold py-1 pr-2">Result</th>
                  {['K', 'HIT', 'ACE', 'DIG', 'AST'].map((h) => <th key={h} className="text-right font-bold py-1 pl-2">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {games.map((g) => (
                  <tr
                    key={g._key}
                    className={`border-t border-slate-800 ${g._key && onOpenMatch ? 'cursor-pointer hover:bg-slate-800/60' : ''}`}
                    onClick={() => g._key && onOpenMatch?.(g._key)}
                  >
                    <td className="py-1.5 pr-2 text-slate-300 whitespace-nowrap">{g.day && <span className="text-slate-500 mr-1">{g.day}</span>}{g.date}</td>
                    <td className="py-1.5 pr-2 text-white font-semibold truncate max-w-[8.5rem]"><span className="text-slate-500 mr-1">{g.away ? '@' : 'vs'}</span><TeamLogo src={logoFor(g.opp)} className="h-4 w-auto max-w-[1.5rem] align-[-3px] mr-1.5" />{g.opp}</td>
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
            <p className={headLg}>Career Stats</p>
            <button className={link} onClick={() => onOpenTab?.('season')}>All stats →</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="text-slate-400 text-xs uppercase">
                  <th className="text-left font-bold py-1 pr-2">Season</th>
                  {CAREER_COLS.map(([, l]) => <th key={l} className="text-right font-bold py-1 pl-2">{l}</th>)}
                </tr>
              </thead>
              <tbody>
                {[...career.rows, ...((career.counted ?? career.rows.length) > 1 && career.career ? [{ ...career.career, isTotal: true }] : [])].map((r) => (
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

      {/* Wide screens: highs on the left, achievements on the right (stacked on phones,
          full width when one side is empty). */}
      {(highs.length > 0 || careerHighs.length > 0 || feed.length > 0) && (
        <div className={`grid gap-3 items-start ${(highs.length > 0 || careerHighs.length > 0) && feed.length > 0 ? 'md:grid-cols-2' : ''}`}>
          {(highs.length > 0 || careerHighs.length > 0) && (
            <div className="space-y-3 min-w-0">
              {[['Season Highs', highs], ['Career Highs', careerHighs]].map(([title, list]) => list.length > 0 && (
                <div key={title} className={box}>
                  <p className={`${headLg} mb-2`}>{title}</p>
                  <ul className="divide-y divide-slate-800">
                    {list.map((h) => (
                      <li key={h.key}>
                        <button className="w-full flex items-center gap-2 py-1.5 text-left" onClick={() => onOpenMatch?.(h.matchId)}>
                          <span className="w-20 shrink-0 text-sm text-slate-300">{h.label}</span>
                          <span className="shrink-0 text-sm text-white font-black tabular-nums">{h.hit ? fmtHitting(h.value) : n(h.value)}</span>
                          <span className="ml-auto min-w-0 truncate text-right text-sm font-semibold text-slate-400">{h.away ? '@' : 'vs'} <TeamLogo src={logoFor(h.opp)} className="h-4 w-auto max-w-[1.5rem] align-[-3px] mx-1" />{h.opp} · {h.date}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {feed.length > 0 && (
            <div className={`${box} min-w-0`}>
              <div className="flex items-center justify-between mb-2">
                <p className={headLg}>Achievements</p>
                <button className={link} onClick={() => onOpenTab?.('awards')}>All awards →</button>
              </div>
              <ul className="space-y-0.5">
                {feed.slice(0, showAllFeed ? feed.length : 6).map((f, i) => (
                  <li key={`${f.text}-${i}`}>
                    <button
                      className="w-full flex items-center gap-2.5 py-1.5 text-left disabled:cursor-default"
                      disabled={!f.matchId}
                      onClick={() => f.matchId && onOpenMatch?.(f.matchId)}
                    >
                      <span className="text-lg leading-none">{f.icon}</span>
                      {/* One line: achievement on the left, match info on the right (achievement wraps if long). */}
                      <span className="flex-1 min-w-0 flex items-center gap-3">
                        <span className="flex-1 min-w-0 text-base text-white font-semibold">{f.text}</span>
                        <span className="shrink-0 whitespace-nowrap text-xs text-slate-400">{f.yearOnly ? 'Team award' : <>{f.away ? '@' : 'vs'} <TeamLogo src={logoFor(f.opp)} className="h-4 w-auto max-w-[1.5rem] align-[-4px] mx-1" />{f.opp ?? '—'} · {fmtDate(f.when)}</>}</span>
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
      )}

    </div>
  );
}
