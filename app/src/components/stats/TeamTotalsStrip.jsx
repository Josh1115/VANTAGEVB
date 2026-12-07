import { fmtCount, fmtHitting, fmtPassRating, fmtPct } from '../../stats/formatters';

// "▲ 4.0%" against the season average; green = better, red = worse.
function Delta({ today, avg, fmt }) {
  if (today == null || avg == null) return null;
  const diff = today - avg;
  const text = fmt(Math.abs(diff));
  const even = parseFloat(text) === 0;
  return (
    <div className={`text-xs md:text-sm font-bold tabular-nums mt-1 ${even ? 'text-slate-400' : diff > 0 ? 'text-emerald-400' : 'text-red-400'}`}>
      {even ? 'Even' : `${diff > 0 ? '▲' : '▼'} ${text}`}
    </div>
  );
}

// Match Summary team totals: one box, four skill columns. Each has a main
// number, how it compares to the season average, then the supporting stats.
// `setCount` = sets covered by `team` (1 when a single set is picked), so digs
// compare per set. No `seasonAvgs` (first match of the season) = no arrows.
export function TeamTotalsStrip({ team, seasonAvgs = null, setCount = 1 }) {
  const blocks = (team.bs ?? 0) + (team.ba ?? 0) * 0.5;
  // Score-only matches have no stats: 0 digs there isn't a bad night.
  const hasStats = team.si_pct != null || team.hit_pct != null || team.apr != null;
  const columns = [
    {
      title: 'Serving', label: 'Serve %', val: fmtPct(team.si_pct),
      delta: { today: team.si_pct, avg: seasonAvgs?.si_pct, fmt: fmtPct },
      more: [[fmtCount(team.ace), 'Aces']],
    },
    {
      title: 'Passing', label: 'APR', val: fmtPassRating(team.apr),
      delta: { today: team.apr, avg: seasonAvgs?.apr, fmt: fmtPassRating },
      more: [],
    },
    {
      title: 'Attack', label: 'Hit %', val: fmtHitting(team.hit_pct),
      delta: { today: team.hit_pct, avg: seasonAvgs?.hit_pct, fmt: (v) => v.toFixed(3) },
      more: [[fmtCount(team.k), 'Kills'], [fmtPct(team.k_pct), 'Kill %']],
    },
    {
      title: 'Defense', label: 'Digs', val: fmtCount(team.dig),
      delta: { today: hasStats ? (team.dig ?? 0) / (setCount || 1) : null, avg: seasonAvgs?.dig_ps, fmt: (v) => `${v.toFixed(1)}/set` },
      more: [[blocks % 1 === 0 ? String(blocks) : blocks.toFixed(1), 'Blocks']],
    },
  ];
  return (
    <div className="mx-4 mb-2 bg-surface rounded-xl py-3">
      <div className="grid grid-cols-4 divide-x divide-slate-700/60 text-center">
        {columns.map(({ title, label, val, delta, more }) => (
          <div key={title} className="px-1 min-w-0">
            <div className="text-[11px] md:text-sm font-black uppercase tracking-wide text-white">{title}</div>
            <div className="text-xl md:text-3xl font-black text-primary tabular-nums leading-none mt-2">{val}</div>
            <div className="text-[11px] md:text-xs font-semibold text-slate-400 mt-1">{label}</div>
            <Delta {...delta} />
            {more.map(([v, l]) => (
              <div key={l} className="text-xs md:text-sm text-white mt-1">
                <span className="font-bold tabular-nums">{v}</span> {l}
              </div>
            ))}
          </div>
        ))}
      </div>
      {seasonAvgs && hasStats && (
        <p className="text-[11px] md:text-xs text-slate-400 text-center mt-3">
          <span className="text-emerald-400">▲</span><span className="text-red-400">▼</span> compared to your other matches this season
        </p>
      )}
    </div>
  );
}
