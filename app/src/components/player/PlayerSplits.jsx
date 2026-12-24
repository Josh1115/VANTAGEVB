import { Fragment } from 'react';
import { fmtHitting, fmtPassRating } from '../../stats/formatters';
import { CareerTable } from './CareerTable';

const COLS = [['mp', 'MP'], ['sp', 'SP'], ['k', 'K'], ['kps', 'K/S'], ['hit_pct', 'HIT%'], ['ace', 'ACE'], ['apr', 'APR'], ['dig', 'DIG'], ['ast', 'AST'], ['blk', 'BLK']];
const GROUP_TITLE = { Season: 'Overall', Recent: 'Overall', Location: 'Home / Away', Result: 'Wins / Losses', Month: 'By Month', Postseason: 'Regular Season / Postseason', Weekday: 'By Day of Week', Rotation: 'By Rotation' };
const n = (v) => (v == null ? '—' : Number.isInteger(v) ? v : Math.round(v * 10) / 10);

function cell(split, key) {
  const r = split.row;
  if (key === 'mp') return split.mp ?? '—';
  if (!split.perSet && (key === 'sp' || key === 'kps')) return '—'; // rotations: totals only
  if (key === 'hit_pct') return r.hit_pct == null ? '—' : fmtHitting(r.hit_pct);
  if (key === 'apr') return fmtPassRating(r.apr);
  if (key === 'kps') return r.kps == null ? '—' : r.kps.toFixed(1);
  return n(r[key]);
}

// Splits tab: the player's numbers broken out by place, result, recent form,
// and our rotation. `splits` = computeSplits() rows. `career` = every season
// side by side, shown right under Overall.
export function PlayerSplits({ splits = [], career = null }) {
  if (!splits.length) return <p className="text-center text-xs text-slate-500 py-8">No stats to split yet.</p>;
  const groups = [];
  for (const s of splits) {
    const title = GROUP_TITLE[s.group] ?? s.group;
    const g = groups.find((x) => x.title === title);
    if (g) g.rows.push(s); else groups.push({ title, rows: [s] });
  }
  return (
    <div className="p-3 space-y-3">
      {groups.map((g, i) => (
        <Fragment key={g.title}>
          <div className="bg-slate-900/60 border border-slate-700/60 rounded-xl p-3">
            <p className="text-sm font-black uppercase tracking-wider text-white mb-2">{g.title}</p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm tabular-nums">
                <thead>
                  <tr className="text-slate-400 text-xs uppercase">
                    <th className="text-left font-bold py-1 pr-2">Split</th>
                    {COLS.map(([, l]) => <th key={l} className="text-right font-bold py-1 pl-2">{l}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((s) => (
                    <tr key={s.label} className="border-t border-slate-800">
                      <td className="py-1.5 pr-2 text-slate-300 font-semibold whitespace-nowrap">{s.label}</td>
                      {COLS.map(([k]) => <td key={k} className="py-1.5 pl-2 text-right text-white">{cell(s, k)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {g.title === 'By Rotation' && <p className="mt-1.5 text-xs text-slate-500">Totals while we were in each rotation (per-set numbers don't apply).</p>}
          </div>
          {i === 0 && <CareerTable career={career} title="By Season" />}
        </Fragment>
      ))}
    </div>
  );
}
