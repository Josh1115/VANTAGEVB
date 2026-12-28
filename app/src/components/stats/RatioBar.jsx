// Two-way split ("47% | 53%") in one bar, each side's name above it in its color.
// The cards underneath repeat the colors on their top edge (ratioEdge.js).
const MIN_INSIDE = 10; // a slice smaller than this can't hold its number on a phone

export function RatioBar({ left, right, leftName, rightName }) {
  const total = left + right;
  if (!(total > 0)) return null;
  const l = Math.round((left / total) * 100);
  const r = 100 - l;
  const outside = (pct) => pct < MIN_INSIDE && (
    <span className="shrink-0 text-base font-black text-white tabular-nums">{pct}%</span>
  );
  const slice = (pct, color, textColor) => pct > 0 && (
    <div className={`h-full flex items-center justify-center ${color}`} style={{ width: `${pct}%` }}>
      {pct >= MIN_INSIDE && <span className={`text-base font-black tabular-nums leading-none ${textColor}`}>{pct}%</span>}
    </div>
  );
  return (
    <div role="img" aria-label={`${leftName} ${l}%, ${rightName} ${r}%`}>
      <div className="flex items-baseline justify-between gap-2 mb-1 text-sm font-bold uppercase tracking-wide leading-tight">
        <span className="text-cyan-300">{leftName}</span>
        <span className="text-xs font-normal normal-case tracking-normal text-slate-400">% of attacks</span>
        <span className="text-primary text-right">{rightName}</span>
      </div>
      <div className="flex items-center gap-2">
        {outside(l)}
        <div className="flex-1 min-w-0 h-7 flex gap-0.5 rounded-lg overflow-hidden">
          {slice(l, 'bg-cyan-300', 'text-slate-900')}
          {slice(r, 'bg-primary', 'text-white')}
        </div>
        {outside(r)}
      </div>
    </div>
  );
}
