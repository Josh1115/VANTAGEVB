import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts';

const TYPE_COLORS = {
  Earned: '#22c55e',
  Free:   '#38bdf8',
  Given:  '#f87171',
};

// The original Point Distribution pie (percent labels inside the slices).
function PointsPie({ rows, total }) {
  const data = rows.filter((r) => (r.total ?? 0) > 0).map((r) => ({ name: r.name, value: r.total }));
  const pct = (v) => `${Math.round((v / total) * 100)}%`;
  const renderLabel = ({ cx, cy, midAngle, innerRadius, outerRadius, value }) => {
    const RADIAN = Math.PI / 180;
    const r = innerRadius + (outerRadius - innerRadius) * 0.55;
    const x = cx + r * Math.cos(-midAngle * RADIAN);
    const y = cy + r * Math.sin(-midAngle * RADIAN);
    if (value / total < 0.07) return null;
    return (
      <text x={x} y={y} textAnchor="middle" dominantBaseline="central" fontSize={15} fontWeight="bold" fill="#fff">
        {pct(value)}
      </text>
    );
  };
  return (
    <ResponsiveContainer width="100%" height={240}>
      <PieChart>
        <Pie data={data} cx="50%" cy="50%" outerRadius="85%" dataKey="value" labelLine={false} label={renderLabel} isAnimationActive={false}>
          {data.map((entry) => <Cell key={entry.name} fill={TYPE_COLORS[entry.name]} />)}
        </Pie>
        <Tooltip
          contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8, fontSize: 15 }}
          itemStyle={{ color: '#fff' }}
          formatter={(value, name) => [`${value} (${pct(value)})`, name]}
        />
      </PieChart>
    </ResponsiveContainer>
  );
}

// One box: Earned / Free / Given rows (total, share, what it was made of) on
// the left, the pie chart on the right.
export function PointDistribution({ rows, divisor = 1 }) {
  const fmtN = (v) => (v == null ? '0' : divisor === 1 ? String(Math.round(v)) : v.toFixed(1));
  const total = rows.reduce((a, r) => a + (r.total ?? 0), 0);
  if (!(total > 0)) return null;
  const pct = (v) => Math.round(((v ?? 0) / total) * 100);
  return (
    <div className="bg-surface rounded-xl p-3">
      <div className="mb-1">
        <span className="text-xs text-slate-400 uppercase tracking-wide font-semibold">Point Distribution</span>
        <span className="ml-2 text-[13px] text-slate-500">% of all points, ours and theirs</span>
      </div>

      {/* The pie keeps its own space: beside the rows when this box is wide enough, else under them. */}
      <div className="flex flex-wrap items-center gap-x-4">
        <div className="min-w-0 grow basis-[26rem] pl-1 md:pl-4">
          <div className="grid grid-cols-[auto_auto_auto_auto_minmax(0,1fr)] gap-x-2 sm:gap-x-3 lg:gap-x-4 text-[17px]">
            {rows.map((r) => {
              const parts = r.items.filter(([, v]) => v != null && v > 0);
              return [
                <span key={`${r.name}-n`} className="flex items-center gap-2 py-2 border-b border-slate-700/60 font-semibold text-slate-200">
                  <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: TYPE_COLORS[r.name] }} />
                  {r.name}
                </span>,
                <span key={`${r.name}-t`} className="flex items-center justify-end py-2 border-b border-slate-700/60 font-black tabular-nums text-white text-right">{fmtN(r.total)}</span>,
                <span key={`${r.name}-p`} className="flex items-center justify-end py-2 border-b border-slate-700/60 tabular-nums text-slate-400 text-right">({pct(r.total)}%)</span>,
                <span key={`${r.name}-e`} className="flex items-center py-2 border-b border-slate-700/60 font-bold text-slate-500">=</span>,
                <span key={`${r.name}-b`} className="py-2 border-b border-slate-700/60 text-slate-400 text-center min-w-0">
                  {parts.length
                    ? parts.map(([label, v], i) => [
                        i > 0 && ' ', // the space lets a long list wrap to a new line
                        <span key={label} className="whitespace-nowrap">{label} <span className="font-bold text-slate-200 tabular-nums">{fmtN(v)}</span>{i < parts.length - 1 && <span className="text-slate-600"> ·</span>}</span>,
                      ])
                    : <span className="text-slate-600">—</span>}
                </span>,
              ];
            })}
          </div>
          <p className="mt-2 text-[13px] text-slate-500">
            {rows.map((r) => `${r.name} = ${r.hint}`).join(' · ')}
          </p>
        </div>
        <div className="min-w-0 grow basis-[13rem] flex items-center justify-center">
          <PointsPie rows={rows} total={total} />
        </div>
      </div>
    </div>
  );
}

function EarnedVsGiven({ earned, given, divisor = 1 }) {
  if (!earned && !given) return null;
  const fmtN = (v) => v == null ? '0' : divisor === 1 ? String(Math.round(v)) : v.toFixed(1);

  const ratio = given > 0 ? earned / given : Infinity;

  let label, labelColor, labelBg;
  if (ratio >= 3.0) {
    label = 'Dominant';    labelColor = 'text-emerald-300'; labelBg = 'bg-emerald-900/50';
  } else if (ratio >= 2.0) {
    label = 'In Control';  labelColor = 'text-green-300';   labelBg = 'bg-green-900/50';
  } else if (ratio >= 1.5) {
    label = 'Competitive'; labelColor = 'text-lime-300';    labelBg = 'bg-lime-900/50';
  } else if (ratio >= 1.0) {
    label = 'Balanced';    labelColor = 'text-yellow-300';  labelBg = 'bg-yellow-900/40';
  } else if (ratio >= 0.67) {
    label = 'Struggling';  labelColor = 'text-orange-300';  labelBg = 'bg-orange-900/40';
  } else {
    label = 'Giving Away'; labelColor = 'text-red-300';     labelBg = 'bg-red-900/40';
  }

  const ratioStr = ratio === Infinity ? '∞ : 1' : `${ratio.toFixed(2)} : 1`;
  const earnedPct = Math.round((earned / (earned + given)) * 100);

  return (
    <div className="bg-surface rounded-xl p-4 flex flex-col items-center text-center">
      <span className="text-xs text-slate-400 uppercase tracking-wide font-semibold mb-2">Earned vs Given</span>
      <div className="flex items-baseline gap-3 mb-1">
        <span className="text-4xl font-black text-emerald-400 tabular-nums">{fmtN(earned)}</span>
        <span className="text-slate-500 font-bold text-2xl">:</span>
        <span className="text-4xl font-black text-red-400 tabular-nums">{fmtN(given)}</span>
      </div>
      <span className="text-base font-bold text-slate-300 tabular-nums mb-3">{ratioStr}</span>
      <div className="w-full h-3.5 rounded-full bg-red-900/40 overflow-hidden mb-1">
        <div
          className="h-full rounded-full bg-emerald-500 transition-[width] duration-500"
          style={{ width: `${earnedPct}%` }}
        />
      </div>
      <div className="flex justify-between w-full mb-3">
        <span className="text-[10px] text-emerald-500/60 font-semibold">EARNED</span>
        <span className="text-[10px] text-red-400/60 font-semibold">GIVEN</span>
      </div>
      <span className={`text-sm font-bold px-3 py-1 rounded-full ${labelBg} ${labelColor}`}>{label}</span>
    </div>
  );
}

const signed = (n) => (n > 0 ? `+${n}` : String(n));
const MAX_GAP_SETS = 6;

// Says why the tags and the scoreboard disagree. gaps = computePointGaps() from
// the engine; setLabel(set) names a set for the coach.
function GapReasons({ gaps, setLabel }) {
  const { corrections, sets } = gaps;
  if (!corrections && !sets.length) return null;
  return (
    <div className="mt-1 text-center text-xs text-slate-400 space-y-1">
      {corrections !== 0 && (
        <p><span className="font-bold text-slate-200">{signed(corrections)}</span> from video corrections. They change stats, not the score, so there is nothing to fix.</p>
      )}
      {sets.length > 0 && (
        <p>
          Check the score or plays in: {sets.slice(0, MAX_GAP_SETS).map(({ set, diff }) => `${setLabel(set)} (${signed(diff)})`).join(', ')}
          {sets.length > MAX_GAP_SETS && ` and ${sets.length - MAX_GAP_SETS} more`}
        </p>
      )}
    </div>
  );
}

// ourScored / oppScored come from the scoreboard. The breakdown below counts tagged
// plays, so when the two disagree a small line says by how much.
export function PointQualityPanel({ pq, ourScored, oppScored, divisor = 1, gaps = null, setLabel = (s) => `Set ${s.set_number}` }) {
  const ours     = ourScored ?? pq.scored;
  const untagged = Math.round(ours - pq.scored);
  const sc  = (v) => (v == null ? null : divisor === 1 ? v : v / divisor);
  const fmt = (v) => {
    if (v == null) return '—';
    const n = divisor === 1 ? v : v / divisor;
    return divisor === 1 ? String(Math.round(n)) : n.toFixed(1);
  };
  const fmtDiff = (v) => {
    if (v == null) return '—';
    const n = divisor === 1 ? v : v / divisor;
    const s = divisor === 1 ? String(Math.abs(Math.round(n))) : Math.abs(n).toFixed(1);
    return n > 0 ? `+${s}` : n < 0 ? `-${s}` : s;
  };

  const scored    = sc(ours);
  const opp       = sc(oppScored);
  const diff      = scored != null && opp != null ? scored - opp : null;
  const diffColor = diff == null || diff === 0 ? 'text-slate-400' : diff > 0 ? 'text-emerald-400' : 'text-red-400';

  const scItems = (items) => items.map(([label, val]) => [label, sc(val)]);

  return (
    <div className="space-y-3">
      <div className="bg-surface rounded-xl p-3">
        <div className="flex justify-around">
          <div className="flex flex-col items-center">
            <div className="text-xs text-slate-400 mb-1 uppercase tracking-wide">Points Scored</div>
            <div className="text-3xl font-black text-white">{fmt(ours)}</div>
          </div>
          <div className="w-px bg-slate-700 self-stretch" />
          <div className="flex flex-col items-center">
            <div className="text-xs text-slate-400 mb-1 uppercase tracking-wide">Pts Diff</div>
            <div className={`text-3xl font-black ${diffColor}`}>{fmtDiff(oppScored != null ? ours - oppScored : null)}</div>
          </div>
          <div className="w-px bg-slate-700 self-stretch" />
          <div className="flex flex-col items-center">
            <div className="text-xs text-slate-400 mb-1 uppercase tracking-wide">Opp Points</div>
            <div className="text-3xl font-black text-slate-400">{oppScored != null ? fmt(oppScored) : '—'}</div>
          </div>
        </div>
        {untagged !== 0 && (
          <p className="mt-2 text-center text-xs text-slate-400">
            {untagged > 0
              ? `${untagged} of our points ${untagged === 1 ? 'was' : 'were'} not tagged to a play`
              : `Tagged plays add up to ${-untagged} more than the scoreboard`}
          </p>
        )}
        {untagged !== 0 && gaps && <GapReasons gaps={gaps} setLabel={setLabel} />}
      </div>

      <EarnedVsGiven earned={sc(pq.earned.total)} given={sc(pq.given.total)} divisor={divisor} />

      <PointDistribution
        divisor={divisor}
        rows={[
          { name: 'Earned', hint: 'we scored',  total: sc(pq.earned.total), items: scItems([['ACE', pq.earned.ace], ['K', pq.earned.k], ['SBLK', pq.earned.sblk], ['HBLK', pq.earned.hblk]]) },
          { name: 'Free',   hint: 'opp error',  total: sc(pq.free.total),   items: scItems([['SE', pq.free.se], ['AE', pq.free.ae], ['BHE', pq.free.bhe], ['NET', pq.free.net]]) },
          { name: 'Given',  hint: 'our error',  total: sc(pq.given.total),  items: scItems([['SE', pq.given.se], ['AE', pq.given.ae], ['P0', pq.given.p0], ['LIFT', pq.given.lift], ['DBL', pq.given.dbl], ['NET', pq.given.net], ['ROT', pq.given.rot]]) },
        ]}
      />
    </div>
  );
}
