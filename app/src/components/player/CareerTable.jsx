import { fmtHitting, fmtPassRating } from '../../stats/formatters';

const n = (v) => (v == null ? '—' : Number.isInteger(v) ? v : Math.round(v * 10) / 10);
const CAREER_COLS = [['sp', 'SP'], ['k', 'K'], ['kps', 'K/S'], ['hit_pct', 'HIT%'], ['ace', 'ACE'], ['apr', 'APR'], ['dig', 'DIG'], ['ast', 'AST'], ['blk', 'BLK']];
const cell = (r, k) => (r.pending ? '-' : k === 'hit_pct' ? (r[k] == null ? '—' : fmtHitting(r[k])) : k === 'apr' ? fmtPassRating(r.apr) : k === 'kps' ? (r[k] == null ? '—' : r[k].toFixed(1)) : n(r[k]));

// One row per season + career total. `career` = buildCareerTable() output.
// Shown on the Overview tab ("Career Stats") and the Splits tab ("By Season").
export function CareerTable({ career, title = 'Career Stats', action = null }) {
  if (!career?.rows?.length) return null;
  const showTotal = (career.counted ?? career.rows.length) > 1 && career.career;
  const rows = [...career.rows, ...(showTotal ? [{ ...career.career, isTotal: true }] : [])];
  return (
    <div className="bg-slate-900/60 border border-slate-700/60 rounded-xl p-3">
      <div className="flex items-center justify-between mb-2">
        <p className="text-sm font-black uppercase tracking-wider text-white">{title}</p>
        {action}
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
            {rows.map((r) => (
              <tr key={r.label} className={`border-t ${r.isTotal ? 'border-slate-600 font-black' : 'border-slate-800'}`}>
                <td className={`py-1.5 pr-2 whitespace-nowrap ${r.isTotal ? 'text-white uppercase' : 'text-slate-300 font-semibold'}`}>{r.label}</td>
                {CAREER_COLS.map(([k]) => <td key={k} className="py-1.5 pl-2 text-right text-white">{cell(r, k)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
